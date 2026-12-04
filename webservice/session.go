package webservice

import (
	"context"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"

	"webscrcpy/scrcpy"
)

// The screen protocol is carried exclusively by a same-origin WebSocket.
// Server messages: JSON metadata/errors/clipboard; binary [kind, flags, uint64 PTS us, payload].
// Client binary messages are the validated native scrcpy control packets.
const (
	tcpVideo      byte = 1
	tcpAudio      byte = 2
	tcpHeaderSize      = 10
	tcpWriteWait       = 5 * time.Second
	tcpPongWait        = 50 * time.Second
	tcpPingPeriod      = 20 * time.Second
	tcpQueueSize       = 64
	tcpQueueBytes      = scrcpy.MaxVideoPacketBytes + 4*1024*1024
)

var tcpUpgrader = websocket.Upgrader{
	HandshakeTimeout: 10 * time.Second,
	// Default CheckOrigin restricts browsers to the host serving the UI.
}

type streamMessage struct {
	typ    int
	header [tcpHeaderSize]byte
	data   []byte
}

func (m streamMessage) size() int {
	if m.typ == websocket.BinaryMessage {
		return len(m.header) + len(m.data)
	}
	return len(m.data)
}

var (
	sessionReplaced = errors.New("session replaced")
	sessionBusy     = errors.New("another browser owns the active session")
	queueCongested  = errors.New("stream queue congested")
)

type streamError struct {
	Code    string `json:"error_code"`
	Message string `json:"error"`
}

func writeStreamError(conn *websocket.Conn, code, message string) {
	_ = conn.WriteJSON(streamError{Code: code, Message: message})
}

type streamSession struct {
	browser  string
	conn     *websocket.Conn
	ctx      context.Context
	cancel   context.CancelCauseFunc
	released chan struct{}

	queue chan streamMessage
	bytes atomic.Int64
}

// Disconnect a slow reader instead of dropping dependent interframes.
func (s *streamSession) enqueue(m streamMessage) bool {
	if s.ctx.Err() != nil {
		return false
	}
	size := int64(m.size())
	if s.bytes.Add(size) <= tcpQueueBytes {
		select {
		case s.queue <- m:
			return true
		default:
		}
	}
	s.bytes.Add(-size)
	s.cancel(queueCongested)
	return false
}

func (s *streamSession) writeStream(capture *scrcpy.Session) {
	ticker := time.NewTicker(tcpPingPeriod)
	defer ticker.Stop()
	for s.ctx.Err() == nil {
		select {
		case <-s.ctx.Done():
			return
		case <-capture.Done():
			s.cancel(capture.Err())
			return
		case m := <-s.queue:
			s.bytes.Add(-int64(m.size()))
			_ = s.conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
			if err := s.write(m); err != nil {
				s.cancel(err)
				return
			}
		case <-ticker.C:
			if err := s.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(tcpWriteWait)); err != nil {
				s.cancel(err)
				return
			}
		}
	}
}

// Write the header and owned payload directly without assembling a second copy.
func (s *streamSession) write(m streamMessage) error {
	if m.typ != websocket.BinaryMessage {
		return s.conn.WriteMessage(m.typ, m.data)
	}
	w, err := s.conn.NextWriter(m.typ)
	if err != nil {
		return err
	}
	if _, err = w.Write(m.header[:]); err != nil {
		_ = w.Close()
		return err
	}
	if _, err = w.Write(m.data); err != nil {
		_ = w.Close()
		return err
	}
	return w.Close()
}

func tcpMedia(kind byte, frame scrcpy.Frame) streamMessage {
	m := streamMessage{typ: websocket.BinaryMessage, data: frame.Data}
	m.header[0] = kind
	if frame.ConfigOnly {
		m.header[1] = 1
	}
	binary.BigEndian.PutUint64(m.header[2:], frame.PTS)
	return m
}

func tcpJSON(v any) streamMessage {
	data, _ := json.Marshal(v)
	return streamMessage{typ: websocket.TextMessage, data: data}
}

const (
	replacedCloseCode  = 4001
	unlockCloseCode    = 4401
	congestedCloseCode = 4002
)

// Automatic retries may resume the same browser, but cannot steal a new session.
func canTakeover(current, incoming string, explicit bool) bool {
	return explicit || current == incoming
}

// Only the reservation changes under the mutex. The successor waits for its
// predecessor to release capture and restore brightness before starting.
func (srv *Server) reserve(s *streamSession, takeover bool) (*streamSession, error) {
	srv.tcpMu.Lock()
	defer srv.tcpMu.Unlock()
	if srv.closing {
		return nil, errors.New("server is stopping")
	}
	old := srv.session
	if old != nil {
		if !canTakeover(old.browser, s.browser, takeover) {
			return nil, sessionBusy
		}
		old.cancel(sessionReplaced)
	}
	srv.session = s
	return old, nil
}

func (srv *Server) handleScreenTCP(w http.ResponseWriter, r *http.Request) {
	authorized := srv.authorized(r)
	if !authorized && !websocket.IsWebSocketUpgrade(r) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	conn, err := tcpUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetReadLimit(1024 * 1024)
	if !authorized {
		deadline := time.Now().Add(time.Second)
		if err := conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(
			unlockCloseCode, "PIN required"), deadline); err != nil {
			return
		}
		// Let the peer acknowledge the close, including when it already sent settings.
		_ = conn.SetReadDeadline(deadline)
		for {
			if _, _, err := conn.NextReader(); err != nil {
				return
			}
		}
	}
	_ = conn.SetReadDeadline(time.Now().Add(15 * time.Second))
	_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
	request := struct {
		scrcpy.CaptureConfig
		Browser  string `json:"browser"`
		Takeover bool   `json:"takeover"`
	}{CaptureConfig: scrcpy.DefaultCaptureConfig()}
	if err := conn.ReadJSON(&request); err != nil {
		writeStreamError(conn, "invalid_config", "Invalid capture configuration")
		return
	}
	if id, err := hex.DecodeString(request.Browser); err != nil || len(id) != 16 {
		writeStreamError(conn, "invalid_config", "Invalid browser identity")
		return
	}
	plan, err := request.Prepare()
	if err != nil {
		writeStreamError(conn, "invalid_config", err.Error())
		return
	}

	srv.serveStream(r.Context(), conn, request.Browser, request.Takeover, plan)
}

func (srv *Server) serveStream(parent context.Context, conn *websocket.Conn, browser string, takeover bool, plan scrcpy.CapturePlan) {
	ctx, cancel := context.WithCancelCause(parent)
	defer cancel(nil)
	s := &streamSession{browser: browser, conn: conn, ctx: ctx, cancel: cancel,
		released: make(chan struct{}), queue: make(chan streamMessage, tcpQueueSize)}
	previous, err := srv.reserve(s, takeover)
	if err != nil {
		code := "capture_failed"
		if errors.Is(err, sessionBusy) {
			code = "session_busy"
		}
		writeStreamError(conn, code, err.Error())
		return
	}
	connClosed := make(chan struct{})
	context.AfterFunc(ctx, func() {
		switch context.Cause(ctx) {
		case sessionReplaced:
			_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(replacedCloseCode, "Session replaced"), time.Now().Add(time.Second))
		case queueCongested:
			_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(congestedCloseCode, "Stream queue congested"), time.Now().Add(time.Second))
		}
		_ = conn.Close()
		close(connClosed)
	})

	// Read during startup too, so a closed browser cancels socket initialization.
	ready := make(chan *scrcpy.Session, 1)
	readerDone := make(chan struct{})
	_ = conn.SetReadDeadline(time.Now().Add(tcpPongWait))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(tcpPongWait)) })
	go func() {
		defer close(readerDone)
		defer cancel(nil)
		srv.readControl(s, ready)
	}()

	var capture *scrcpy.Session
	defer func() {
		cancel(nil)
		if cause := context.Cause(ctx); cause != nil && !errors.Is(cause, context.Canceled) {
			log.Printf("[stream] session ended: %v", cause)
		}
		<-connClosed
		<-readerDone
		if capture != nil {
			capture.Stop()
		}
		// A canceled reservation must not touch its predecessor’s backlight.
		if capture != nil && len(srv.backlight.saved) != 0 {
			if err := srv.backlight.restore(); err != nil {
				log.Printf("[backlight] restore failed: %v", err)
			}
		}
		srv.tcpMu.Lock()
		if srv.session == s {
			srv.session = nil
		}
		close(s.released)
		srv.tcpMu.Unlock()
	}()
	if previous != nil {
		<-previous.released
	}
	if ctx.Err() != nil {
		return
	}
	capture, err = plan.Open(ctx)
	_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
	if err != nil {
		if ctx.Err() == nil {
			writeStreamError(conn, "capture_failed", err.Error())
		}
		return
	}
	_ = capture.KeyFrameRequest()
	_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
	if conn.WriteJSON(capture.Info()) != nil {
		return
	}
	if capture.Info().Control && len(srv.backlight.saved) != 0 {
		if conn.WriteJSON(map[string]any{"backlight_off": srv.backlight.isOff, "backlight_pending": true, "backlight_error": "brightness recovery pending"}) != nil {
			return
		}
	}
	ready <- capture
	capture.Run(
		func(frame scrcpy.Frame) bool { return s.enqueue(tcpMedia(tcpVideo, frame)) },
		func(frame scrcpy.Frame) bool { return s.enqueue(tcpMedia(tcpAudio, frame)) },
		func(text string) bool { return s.enqueue(tcpJSON(map[string]string{"clipboard": text})) },
	)
	s.writeStream(capture)
}

func (srv *Server) readControl(s *streamSession, ready <-chan *scrcpy.Session) {
	var capture *scrcpy.Session
	for s.ctx.Err() == nil {
		typ, data, err := s.conn.ReadMessage()
		if err != nil {
			return
		}
		if capture == nil {
			select {
			case capture = <-ready:
			default:
				continue
			}
		}
		switch typ {
		case websocket.BinaryMessage:
			if err := capture.WriteControl(data); err != nil {
				log.Printf("[tcp] control event rejected: %v", err)
			}
		case websocket.TextMessage:
			var req struct {
				Backlight *bool `json:"backlight_off"`
			}
			if json.Unmarshal(data, &req) != nil || req.Backlight == nil || !capture.Info().Control {
				continue
			}
			err := srv.backlight.setOff(*req.Backlight)
			reply := map[string]any{"backlight_off": srv.backlight.isOff}
			if err != nil {
				reply["backlight_error"] = err.Error()
				reply["backlight_pending"] = len(srv.backlight.saved) != 0 && !srv.backlight.isOff
			}
			s.enqueue(tcpJSON(reply))
		}
	}
}

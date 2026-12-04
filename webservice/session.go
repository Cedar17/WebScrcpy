package webservice

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"webscrcpy/scrcpy"
)

// The screen protocol is carried exclusively by a same-origin WebSocket.
// Server messages: JSON metadata/errors/clipboard; binary [kind, flags, uint64 PTS us, payload].
// Client binary messages are the validated native scrcpy control packets.
const (
	videoMessage    byte = 1
	audioMessage    byte = 2
	mediaHeaderSize      = 10
	writeWait            = 5 * time.Second
	pongWait             = 50 * time.Second
	pingPeriod           = 20 * time.Second
)

var upgrader = websocket.Upgrader{
	HandshakeTimeout: 10 * time.Second,
	// Default CheckOrigin restricts browsers to the host serving the UI.
}

var (
	sessionReplaced = errors.New("session replaced")
	sessionBusy     = errors.New("another browser owns the active session")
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

	writeMu sync.Mutex
}

// One writer lock serializes media and control replies without a gateway queue.
func (s *streamSession) send(write func() error) bool {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if s.ctx.Err() != nil {
		return false
	}
	_ = s.conn.SetWriteDeadline(time.Now().Add(writeWait))
	if err := write(); err != nil {
		s.cancel(err)
		return false
	}
	return true
}

func (s *streamSession) sendMedia(kind byte, frame scrcpy.Frame) bool {
	var header [mediaHeaderSize]byte
	header[0] = kind
	if frame.ConfigOnly {
		header[1] = 1
	}
	binary.BigEndian.PutUint64(header[2:], frame.PTS)
	return s.send(func() error {
		w, err := s.conn.NextWriter(websocket.BinaryMessage)
		if err != nil {
			return err
		}
		if _, err = w.Write(header[:]); err != nil {
			_ = w.Close()
			return err
		}
		if _, err = w.Write(frame.Data); err != nil {
			_ = w.Close()
			return err
		}
		return w.Close()
	})
}

func (s *streamSession) sendJSON(v any) bool {
	return s.send(func() error { return s.conn.WriteJSON(v) })
}

func (s *streamSession) waitStream(capture *scrcpy.Session) {
	ticker := time.NewTicker(pingPeriod)
	defer ticker.Stop()
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-capture.Done():
			s.cancel(capture.Err())
			return
		case <-ticker.C:
			if err := s.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeWait)); err != nil {
				s.cancel(err)
				return
			}
		}
	}
}

const (
	replacedCloseCode = 4001
	unlockCloseCode   = 4401
)

// Only the reservation changes under the mutex. The successor waits for its
// predecessor to release capture and restore brightness before starting.
func (srv *Server) reserve(s *streamSession, takeover bool) (*streamSession, error) {
	srv.streamMu.Lock()
	defer srv.streamMu.Unlock()
	if srv.closing {
		return nil, errors.New("server is stopping")
	}
	old := srv.session
	if old != nil {
		if !takeover && old.browser != s.browser {
			return nil, sessionBusy
		}
		old.cancel(sessionReplaced)
	}
	srv.session = s
	return old, nil
}

func (srv *Server) handleStream(w http.ResponseWriter, r *http.Request) {
	authorized := srv.authorized(r)
	if !authorized && !websocket.IsWebSocketUpgrade(r) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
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
	_ = conn.SetWriteDeadline(time.Now().Add(writeWait))
	request := struct {
		scrcpy.CaptureConfig
		Browser  string `json:"browser"`
		Takeover bool   `json:"takeover"`
	}{CaptureConfig: scrcpy.DefaultCaptureConfig()}
	if err := conn.ReadJSON(&request); err != nil {
		writeStreamError(conn, "invalid_config", "Invalid capture configuration")
		return
	}
	if request.Browser == "" {
		writeStreamError(conn, "invalid_config", "Invalid browser identity")
		return
	}
	if err := request.Validate(); err != nil {
		writeStreamError(conn, "invalid_config", err.Error())
		return
	}

	srv.serveStream(r.Context(), conn, request.Browser, request.Takeover, request.CaptureConfig)
}

func (srv *Server) serveStream(parent context.Context, conn *websocket.Conn, browser string, takeover bool, config scrcpy.CaptureConfig) {
	ctx, cancel := context.WithCancelCause(parent)
	defer cancel(nil)
	s := &streamSession{browser: browser, conn: conn, ctx: ctx, cancel: cancel,
		released: make(chan struct{})}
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
		if errors.Is(context.Cause(ctx), sessionReplaced) {
			_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(replacedCloseCode, "Session replaced"), time.Now().Add(time.Second))
		}
		_ = conn.Close()
		close(connClosed)
	})

	// Read during startup too, so a closed browser cancels socket initialization.
	ready := make(chan *scrcpy.Session, 1)
	readerDone := make(chan struct{})
	_ = conn.SetReadDeadline(time.Now().Add(pongWait))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(pongWait)) })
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
		srv.streamMu.Lock()
		if srv.session == s {
			srv.session = nil
		}
		close(s.released)
		srv.streamMu.Unlock()
	}()
	if previous != nil {
		<-previous.released
	}
	if ctx.Err() != nil {
		return
	}
	capture, err = config.Open(ctx)
	_ = conn.SetWriteDeadline(time.Now().Add(writeWait))
	if err != nil {
		if ctx.Err() == nil {
			writeStreamError(conn, "capture_failed", err.Error())
		}
		return
	}
	if err := capture.KeyFrameRequest(); err != nil {
		writeStreamError(conn, "capture_failed", err.Error())
		return
	}
	_ = conn.SetWriteDeadline(time.Now().Add(writeWait))
	if conn.WriteJSON(capture.Info()) != nil {
		return
	}
	if capture.Info().Control && len(srv.backlight.saved) != 0 {
		if conn.WriteJSON(map[string]string{"backlight": srv.backlight.status(), "backlight_error": "brightness recovery pending"}) != nil {
			return
		}
	}
	ready <- capture
	capture.Run(
		func(frame scrcpy.Frame) bool { return s.sendMedia(videoMessage, frame) },
		func(frame scrcpy.Frame) bool { return s.sendMedia(audioMessage, frame) },
		func(text string) bool { return s.sendJSON(map[string]string{"clipboard": text}) },
	)
	s.waitStream(capture)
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
				log.Printf("[stream] control event rejected: %v", err)
			}
		case websocket.TextMessage:
			var req struct {
				Backlight *bool `json:"backlight_off"`
			}
			if json.Unmarshal(data, &req) != nil || req.Backlight == nil || !capture.Info().Control {
				continue
			}
			err := srv.backlight.setOff(*req.Backlight)
			reply := map[string]string{"backlight": srv.backlight.status()}
			if err != nil {
				reply["backlight_error"] = err.Error()
			}
			s.sendJSON(reply)
		}
	}
}

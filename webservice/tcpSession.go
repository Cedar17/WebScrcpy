package webservice

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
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
	tcpVideo      byte = 1
	tcpAudio      byte = 2
	tcpHeaderSize      = 10
	tcpWriteWait       = 5 * time.Second
	tcpPongWait        = 50 * time.Second
	tcpPingPeriod      = 20 * time.Second
	tcpQueueSize       = 64
	tcpQueueBytes      = 16 * 1024 * 1024
)

var tcpUpgrader = websocket.Upgrader{
	HandshakeTimeout: 10 * time.Second,
	// Default CheckOrigin restricts browsers to the host serving the UI.
}

type tcpMessage struct {
	typ    int
	header [tcpHeaderSize]byte
	data   []byte
}

func (m tcpMessage) size() int {
	if m.typ == websocket.BinaryMessage {
		return len(m.header) + len(m.data)
	}
	return len(m.data)
}

type tcpSession struct {
	id      uint64
	browser string
	capture *scrcpy.Session
	conn    *websocket.Conn

	queue chan tcpMessage
	done  chan struct{}
	mu    sync.Mutex
	bytes int
}

func (s *tcpSession) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.done:
	default:
		close(s.done)
		_ = s.conn.Close()
	}
}

// Do not let a slow browser stall the encoder. Do
// not drop dependent interframes: close the slow connection and let it rejoin.
func (s *tcpSession) enqueue(m tcpMessage) bool {
	s.mu.Lock()
	select {
	case <-s.done:
		s.mu.Unlock()
		return false
	default:
	}
	if s.bytes+m.size() <= tcpQueueBytes {
		select {
		case s.queue <- m:
			s.bytes += m.size()
			s.mu.Unlock()
			return true
		default:
		}
	}
	s.mu.Unlock()
	s.close()
	return false
}

func (s *tcpSession) writer() {
	defer s.close()
	ticker := time.NewTicker(tcpPingPeriod)
	defer ticker.Stop()
	for {
		select {
		case <-s.done:
			return
		case <-s.capture.Done():
			return
		case m := <-s.queue:
			s.mu.Lock()
			s.bytes -= m.size()
			s.mu.Unlock()
			_ = s.conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
			if err := s.write(m); err != nil {
				return
			}
		case <-ticker.C:
			if err := s.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(tcpWriteWait)); err != nil {
				return
			}
		}
	}
}

// Write the header and owned payload directly without assembling a second copy.
func (s *tcpSession) write(m tcpMessage) error {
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

func tcpMedia(kind byte, frame scrcpy.Frame) tcpMessage {
	m := tcpMessage{typ: websocket.BinaryMessage, data: frame.Data}
	m.header[0] = kind
	if frame.NoDuration {
		m.header[1] = 1
	}
	binary.BigEndian.PutUint64(m.header[2:], frame.PTS)
	return m
}

func tcpJSON(v any) tcpMessage {
	data, _ := json.Marshal(v)
	return tcpMessage{typ: websocket.TextMessage, data: data}
}

func startCapture(config scrcpy.CaptureConfig) (*scrcpy.Session, error) {
	var lastErr error
	for attempt := 1; attempt <= 3; attempt++ {
		capture, err := scrcpy.New(config)
		if err == nil {
			return capture, nil
		}
		lastErr = err
		log.Printf("Failed to initialize scrcpy (attempt %d/3): %v", attempt, err)
		if attempt < 3 {
			time.Sleep(time.Duration(attempt) * 500 * time.Millisecond)
		}
	}
	return nil, lastErr
}

func (s *tcpSession) start() {
	go s.writer()
	s.capture.Start(
		func(frame scrcpy.Frame) bool { return s.enqueue(tcpMedia(tcpVideo, frame)) },
		func(frame scrcpy.Frame) bool { return s.enqueue(tcpMedia(tcpAudio, frame)) },
		func(text string) bool { return s.enqueue(tcpJSON(map[string]string{"clipboard": text})) },
	)
}

const replacedCloseCode = 4001

// Automatic retries may resume the same browser, but cannot steal a new session.
func canTakeover(current, incoming string, explicit bool) bool {
	return explicit || current == incoming
}

func (s *tcpSession) stop(replaced bool) {
	if replaced {
		// WriteControl is safe concurrently with the writer. The old browser
		// must not reconnect automatically and steal the session back.
		_ = s.conn.WriteControl(websocket.CloseMessage,
			websocket.FormatCloseMessage(replacedCloseCode, "Session replaced"), time.Now().Add(time.Second))
	}
	s.close()
	s.capture.Stop()
}

func (wm *WebMaster) joinTCP(config scrcpy.CaptureConfig, browser string, takeover bool, conn *websocket.Conn) (*tcpSession, error) {
	if _, err := config.Args("00000000"); err != nil {
		return nil, err
	}
	wm.tcpMu.Lock()
	defer wm.tcpMu.Unlock()
	if wm.closing {
		return nil, fmt.Errorf("server is stopping")
	}
	if old := wm.session; old != nil {
		if !canTakeover(old.browser, browser, takeover) {
			return nil, fmt.Errorf("another browser owns the active session; reconnect manually to take over")
		}
		wm.stopTCP(true)
	}
	capture, err := startCapture(config)
	if err != nil {
		return nil, err
	}
	wm.sessionID++
	// Queue metadata before starting the writer and the media readers.
	s := &tcpSession{
		id: wm.sessionID, browser: browser, capture: capture, conn: conn,
		queue: make(chan tcpMessage, tcpQueueSize), done: make(chan struct{}),
	}
	s.enqueue(tcpJSON(map[string]any{"status": "ok", "stage": "tcp_metainfo", "session": s.id, "capabilities": capture.Capabilities(), "media_meta": capture.MediaMeta()}))
	wm.session = s
	s.start()
	return s, nil
}

func (wm *WebMaster) leaveTCP(s *tcpSession) {
	wm.tcpMu.Lock()
	defer wm.tcpMu.Unlock()
	if wm.session == s {
		wm.stopTCP(false)
	}
}

// Caller holds tcpMu.
func (wm *WebMaster) stopTCP(replaced bool) {
	if s := wm.session; s != nil {
		s.stop(replaced)
		wm.session = nil
	}
	wm.restoreBacklight()
}

func (wm *WebMaster) handleScreenTCP(w http.ResponseWriter, r *http.Request) {
	conn, err := tcpUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetReadLimit(1024 * 1024)
	_ = conn.SetReadDeadline(time.Now().Add(15 * time.Second))
	request := struct {
		scrcpy.CaptureConfig
		Browser  string `json:"browser"`
		Takeover bool   `json:"takeover"`
	}{CaptureConfig: scrcpy.DefaultCaptureConfig()}
	if err := conn.ReadJSON(&request); err != nil || len(request.Browser) != 32 {
		_ = conn.WriteJSON(map[string]any{"status": "error", "message": "Invalid capture configuration"})
		return
	}
	s, err := wm.joinTCP(request.CaptureConfig, request.Browser, request.Takeover, conn)
	if err != nil {
		_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
		_ = conn.WriteJSON(map[string]any{"status": "error", "message": err.Error(), "stage": "tcp_init"})
		return
	}
	defer wm.leaveTCP(s)
	_ = s.capture.KeyFrameRequest()
	_ = conn.SetReadDeadline(time.Now().Add(tcpPongWait))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(tcpPongWait)) })
	for {
		typ, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		if typ != websocket.BinaryMessage || len(data) == 0 {
			continue
		}
		if err := s.capture.WriteControl(data); err != nil {
			log.Printf("[tcp] control event rejected: %v", err)
		}
	}
}

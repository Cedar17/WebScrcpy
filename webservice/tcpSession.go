package webservice

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"net/http"

	"webscrcpy/sdriver"
	"webscrcpy/sdriver/scrcpy"
)

// The screen protocol is carried exclusively by a same-origin WebSocket.
// Server messages: JSON metadata/errors; binary [kind, flags, uint64 PTS us, payload].
// Client binary messages are the validated native scrcpy control packets.
const (
	tcpVideo      byte = 1
	tcpAudio      byte = 2
	tcpFeedback   byte = 3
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
	typ  int
	data []byte
}

type tcpClient struct {
	conn   *websocket.Conn
	queue  chan tcpMessage
	done   chan struct{}
	mu     sync.Mutex
	bytes  int
	closed bool
}

func newTCPClient(conn *websocket.Conn) *tcpClient {
	return &tcpClient{conn: conn, queue: make(chan tcpMessage, tcpQueueSize), done: make(chan struct{})}
}

func (c *tcpClient) close() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.closed {
		c.closed = true
		close(c.done)
		_ = c.conn.Close()
	}
}

// Do not let a slow browser stall the encoder. Do
// not drop dependent interframes: close the slow connection and let it rejoin.
func (c *tcpClient) enqueue(m tcpMessage) bool {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return false
	}
	if c.bytes+len(m.data) <= tcpQueueBytes {
		select {
		case c.queue <- m:
			c.bytes += len(m.data)
			c.mu.Unlock()
			return true
		default:
		}
	}
	c.mu.Unlock()
	c.close()
	return false
}

func (c *tcpClient) writer() {
	defer c.close()
	ticker := time.NewTicker(tcpPingPeriod)
	defer ticker.Stop()
	for {
		select {
		case <-c.done:
			return
		case m := <-c.queue:
			c.mu.Lock()
			c.bytes -= len(m.data)
			c.mu.Unlock()
			_ = c.conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
			if err := c.conn.WriteMessage(m.typ, m.data); err != nil {
				return
			}
		case <-ticker.C:
			if err := c.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(tcpWriteWait)); err != nil {
				return
			}
		}
	}
}

func tcpMedia(kind byte, box sdriver.AVBox) tcpMessage {
	data := make([]byte, tcpHeaderSize+len(box.Data))
	data[0] = kind
	if box.NoDuration {
		data[1] = 1
	}
	binary.BigEndian.PutUint64(data[2:10], box.PTS)
	copy(data[tcpHeaderSize:], box.Data)
	return tcpMessage{websocket.BinaryMessage, data}
}

func tcpJSON(v any) tcpMessage {
	data, _ := json.Marshal(v)
	return tcpMessage{websocket.TextMessage, data}
}

func startDriver(config scrcpy.CaptureConfig) (*scrcpy.ScrcpyDriver, error) {
	var lastErr error
	for attempt := 1; attempt <= 3; attempt++ {
		driver, err := scrcpy.New(config)
		if err == nil {
			return driver, nil
		}
		lastErr = err
		log.Printf("Failed to initialize scrcpy (attempt %d/3): %v", attempt, err)
		if attempt < 3 {
			time.Sleep(time.Duration(attempt) * 500 * time.Millisecond)
		}
	}
	return nil, lastErr
}

func relayFrames(done <-chan struct{}, frames <-chan sdriver.AVBox, send func(sdriver.AVBox)) {
	for {
		select {
		case <-done:
			return
		case frame, ok := <-frames:
			if !ok {
				return
			}
			send(frame)
		}
	}
}

type tcpSession struct {
	id uint64
	browser string
	driver *scrcpy.ScrcpyDriver
	client *tcpClient
}

func (s *tcpSession) start() {
	d, c := s.driver, s.client
	d.Start()
	go func() {
		defer c.close()
		ready := false
		relayFrames(d.Done(), d.VideoChan, func(box sdriver.AVBox) {
			// Never begin playback with an interframe or an old cached keyframe.
			ready = ready || box.KeyFrame
			if ready {
				c.enqueue(tcpMedia(tcpVideo, box))
			}
		})
	}()
	go relayFrames(d.Done(), d.AudioChan, func(box sdriver.AVBox) {
		if len(box.Data) != 0 {
			c.enqueue(tcpMedia(tcpAudio, box))
		}
	})
	go func() {
		for {
			select {
			case <-d.Done():
				return
			case <-c.done:
				return
			case data := <-d.ControlChan:
				c.enqueue(tcpMedia(tcpFeedback, sdriver.AVBox{Data: data}))
			}
		}
	}()
	d.KeyFrameRequest()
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
		_ = s.client.conn.WriteControl(websocket.CloseMessage,
			websocket.FormatCloseMessage(replacedCloseCode, "Session replaced"), time.Now().Add(time.Second))
	}
	s.client.close()
	s.driver.Stop()
}

func (wm *WebMaster) joinTCP(config scrcpy.CaptureConfig, browser string, takeover bool, c *tcpClient) (*tcpSession, error) {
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
		old.stop(true)
		wm.session = nil
		wm.restoreBacklight()
	}
	driver, err := startDriver(config)
	if err != nil {
		return nil, err
	}
	wm.sessionID++
	s := &tcpSession{id: wm.sessionID, browser: browser, driver: driver, client: c}
	c.enqueue(tcpJSON(map[string]any{"status": "ok", "stage": "tcp_metainfo", "session": s.id, "capabilities": driver.Capabilities(), "media_meta": driver.MediaMeta()}))
	wm.session = s
	s.start()
	return s, nil
}

func (wm *WebMaster) leaveTCP(s *tcpSession) {
	wm.tcpMu.Lock()
	defer wm.tcpMu.Unlock()
	if wm.session == s {
		s.stop(false)
		wm.session = nil
		wm.restoreBacklight()
	}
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
		Browser string `json:"browser"`
		Takeover bool `json:"takeover"`
	}{CaptureConfig: scrcpy.DefaultCaptureConfig()}
	if err := conn.ReadJSON(&request); err != nil || len(request.Browser) != 32 {
		_ = conn.WriteJSON(map[string]any{"status": "error", "message": "Invalid capture configuration"})
		return
	}
	c := newTCPClient(conn)
	// Start the writer only after joining; metadata is queued before media.
	s, err := wm.joinTCP(request.CaptureConfig, request.Browser, request.Takeover, c)
	if err != nil {
		_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
		_ = conn.WriteJSON(map[string]any{"status": "error", "message": err.Error(), "stage": "tcp_init"})
		return
	}
	defer wm.leaveTCP(s)
	go c.writer()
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
		if err := s.driver.HandleEvent(data); err != nil {
			log.Printf("[tcp] control event rejected: %v", err)
		}
	}
}

package webservice

import (
	"bytes"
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
// Client binary messages are the existing browser control packets, unmodified.
const (
	maxClients         = 4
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

// Do not let one slow browser stall the encoder or other subscribers. Do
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

type streamConfig struct {
	DriverConfig map[string]string `json:"driver_config"`
}

func startDriver(config map[string]string) (*scrcpy.ScrcpyDriver, error) {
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

func (s *tcpSession) start() {
	d := s.driver
	d.Start()
	go func() {
		defer s.finish()
		relayFrames(d.Done(), d.VideoChan, s.video)
	}()
	go relayFrames(d.Done(), d.AudioChan, s.audio)
	go func() {
		for {
			select {
			case <-s.done:
				return
			case event, ok := <-d.ControlChan:
				if !ok {
					return
				}
				var content []byte
				switch e := event.(type) {
				case sdriver.ReceiveClipboardEvent:
					content = e.Content
				case sdriver.TextMsgEvent:
					content = []byte(e.Msg)
				default:
					continue
				}
				s.feedback(append([]byte{byte(event.Type())}, content...))
			}
		}
	}()
	d.KeyFrameRequest()
}

type tcpSession struct {
	driver      *scrcpy.ScrcpyDriver
	configKey   string
	meta        tcpMessage
	mu          sync.Mutex
	controlMu   sync.Mutex
	clients     map[*tcpClient]bool // false until a random-access video frame
	audioConfig tcpMessage
	done        chan struct{}
	ended       bool
}

func (s *tcpSession) video(box sdriver.AVBox) {
	m := tcpMedia(tcpVideo, box)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ended {
		return
	}
	for c, ready := range s.clients {
		if ready || box.KeyFrame {
			s.clients[c] = c.enqueue(m)
		}
	}
}

func (s *tcpSession) audio(box sdriver.AVBox) {
	if len(box.Data) == 0 {
		return
	}
	m := tcpMedia(tcpAudio, box)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ended {
		return
	}
	if box.NoDuration || bytes.HasPrefix(box.Data, []byte("OpusHead")) {
		s.audioConfig = m
	}
	for c := range s.clients {
		c.enqueue(m)
	}
}

func (s *tcpSession) feedback(data []byte) {
	box := sdriver.AVBox{Data: data}
	m := tcpMedia(tcpFeedback, box)
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clients {
		c.enqueue(m)
	}
}

func (s *tcpSession) finish() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ended {
		return
	}
	s.ended = true
	close(s.done)
	for c := range s.clients {
		c.close()
	}
}

func (wm *WebMaster) joinTCP(config streamConfig, c *tcpClient) (*tcpSession, error) {
	if config.DriverConfig == nil {
		config.DriverConfig = map[string]string{}
	}
	codec := config.DriverConfig["video_codec"]
	if codec == "" {
		codec = "h264"
		config.DriverConfig["video_codec"] = codec
	}
	if codec != "h264" && codec != "h265" {
		return nil, fmt.Errorf("unsupported TCP video codec %q", codec)
	}
	// Playback preferences are applied by each browser. Only capture settings
	// determine whether the existing local scrcpy session can be shared.
	key, _ := json.Marshal(config.DriverConfig)
	wm.tcpMu.Lock()
	defer wm.tcpMu.Unlock()
	if wm.closing {
		return nil, fmt.Errorf("server is stopping")
	}
	s := wm.session
	if s != nil {
		s.mu.Lock()
		ended := s.ended
		s.mu.Unlock()
		if ended || !s.driver.Alive() || s.configKey != string(key) {
			s.finish()
			s.driver.Stop()
			wm.session = nil
			s = nil
		}
	}
	newSession := s == nil
	if newSession {
		driver, err := startDriver(config.DriverConfig)
		if err != nil {
			return nil, err
		}
		s = &tcpSession{driver: driver, configKey: string(key), clients: make(map[*tcpClient]bool), done: make(chan struct{})}
		s.meta = tcpJSON(map[string]any{"status": "ok", "stage": "tcp_metainfo", "capabilities": driver.Capabilities(), "media_meta": driver.MediaMeta()})
		wm.session = s
	}
	s.mu.Lock()
	if s.ended || len(s.clients) >= maxClients {
		s.mu.Unlock()
		return nil, fmt.Errorf("TCP session unavailable or too many subscribers")
	}
	c.enqueue(s.meta)
	if len(s.audioConfig.data) > 0 {
		c.enqueue(s.audioConfig)
	}
	frame := s.driver.CachedKeyFrame()
	s.clients[c] = frame.KeyFrame && c.enqueue(tcpMedia(tcpVideo, frame))
	s.mu.Unlock()
	if newSession {
		s.start()
	} else {
		s.controlMu.Lock()
		s.driver.KeyFrameRequest()
		s.controlMu.Unlock()
	}
	return s, nil
}

func (wm *WebMaster) leaveTCP(s *tcpSession, c *tcpClient) {
	c.close()
	wm.tcpMu.Lock()
	defer wm.tcpMu.Unlock()
	s.mu.Lock()
	delete(s.clients, c)
	empty := len(s.clients) == 0
	s.mu.Unlock()
	if empty && wm.session == s {
		s.finish()
		s.driver.Stop()
		wm.session = nil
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
	var config streamConfig
	if err := conn.ReadJSON(&config); err != nil {
		return
	}
	c := newTCPClient(conn)
	// Start the writer only after joining; metadata is queued before media.
	s, err := wm.joinTCP(config, c)
	if err != nil {
		_ = conn.SetWriteDeadline(time.Now().Add(tcpWriteWait))
		_ = conn.WriteJSON(map[string]any{"status": "error", "message": err.Error(), "stage": "tcp_init"})
		return
	}
	defer wm.leaveTCP(s, c)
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
		s.controlMu.Lock()
		if data[0] == 0x63 {
			s.driver.KeyFrameRequest()
		} else if err := s.driver.HandleEvent(data); err != nil {
			log.Printf("[tcp] control event rejected: %v", err)
		}
		s.controlMu.Unlock()
	}
}

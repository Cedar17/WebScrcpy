package webservice

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"webscrcpy/scrcpy"
)

func TestTakeoverPolicy(t *testing.T) {
	for _, tc := range []struct {
		current, incoming string
		explicit, want    bool
	}{
		{"a", "b", false, false},
		{"a", "b", true, true},
		{"a", "a", false, true},
	} {
		if got := canTakeover(tc.current, tc.incoming, tc.explicit); got != tc.want {
			t.Fatalf("unexpected takeover policy: %+v", tc)
		}
	}
}

func TestMediaWireAndOwnership(t *testing.T) {
	payload := bytes.Repeat([]byte{0x41, 0x42}, 10000)
	frame := scrcpy.Frame{Data: payload, PTS: 123456, ConfigOnly: true}
	message := tcpMedia(tcpAudio, frame)
	if &message.data[0] != &payload[0] || message.size() != len(payload)+tcpHeaderSize {
		t.Fatal("media payload was copied or queue accounting is wrong")
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := tcpUpgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
		_ = (&streamSession{conn: conn}).write(message)
	}))
	defer server.Close()
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	kind, data, err := conn.ReadMessage()
	if err != nil {
		t.Fatal(err)
	}
	if kind != websocket.BinaryMessage || len(data) != message.size() ||
		data[0] != tcpAudio || data[1] != 1 ||
		binary.BigEndian.Uint64(data[2:10]) != frame.PTS ||
		!bytes.Equal(data[10:], payload) {
		t.Fatal("media wire format changed")
	}
}

func TestTakeoverCancelsThePreviousReservationImmediately(t *testing.T) {
	wm := &Server{}
	session := func(browser string) *streamSession {
		ctx, cancel := context.WithCancelCause(context.Background())
		return &streamSession{ctx: ctx, cancel: cancel, browser: browser, released: make(chan struct{})}
	}
	first, second, third := session("first"), session("second"), session("third")
	if old, err := wm.reserve(first, true); old != nil || err != nil {
		t.Fatal("first browser could not reserve capture", err)
	}
	if _, err := wm.reserve(second, false); err == nil || first.ctx.Err() != nil {
		t.Fatal("automatic retry displaced the owner")
	}
	if old, err := wm.reserve(second, true); old != first || err != nil || !errors.Is(context.Cause(first.ctx), sessionReplaced) {
		t.Fatal("the second reservation did not immediately cancel the first", err)
	}
	if old, err := wm.reserve(third, true); old != second || err != nil || !errors.Is(context.Cause(second.ctx), sessionReplaced) {
		t.Fatal("the third reservation did not inherit the second release barrier", err)
	}
}

func TestScreenRequiresPINOverTheWebSocket(t *testing.T) {
	wm := &Server{sessions: map[string]time.Time{"valid": time.Now().Add(time.Minute)}}
	server := httptest.NewServer(http.HandlerFunc(wm.handleScreenTCP))
	defer server.Close()
	url := "ws" + strings.TrimPrefix(server.URL, "http")

	conn, _, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.WriteJSON(map[string]string{"browser": strings.Repeat("a", 32)})
	_, _, err = conn.ReadMessage()
	var closeErr *websocket.CloseError
	if !errors.As(err, &closeErr) || closeErr.Code != unlockCloseCode {
		t.Fatalf("expected unlock close code, got %v", err)
	}

	headers := http.Header{"Cookie": {"auth_token=valid"}}
	authorized, _, err := websocket.DefaultDialer.Dial(url, headers)
	if err != nil {
		t.Fatal(err)
	}
	defer authorized.Close()
	if err := authorized.WriteJSON(map[string]string{"video_codec": "unsupported", "browser": strings.Repeat("a", 32)}); err != nil {
		t.Fatal(err)
	}
	var response map[string]string
	if err := authorized.ReadJSON(&response); err != nil || response["error_code"] != "invalid_config" || !strings.Contains(response["error"], "unsupported video codec") {
		t.Fatalf("expected authenticated request to reach config validation: %v, %v", response, err)
	}
}

func TestQueueCongestionCancelsSession(t *testing.T) {
	ctx, cancel := context.WithCancelCause(context.Background())
	defer cancel(nil)
	s := &streamSession{ctx: ctx, cancel: cancel, queue: make(chan streamMessage, 1)}
	frame := tcpMedia(tcpVideo, scrcpy.Frame{Data: make([]byte, 20*1024*1024)})
	if !s.enqueue(frame) {
		t.Fatal("valid maximum-sized video packet rejected")
	}
	if s.enqueue(tcpMedia(tcpAudio, scrcpy.Frame{Data: []byte{1}})) || ctx.Err() == nil {
		t.Fatal("full queue did not terminate the session")
	}
	if s.bytes.Load() != int64(frame.size()) {
		t.Fatalf("incorrect queue accounting: %d", s.bytes.Load())
	}
}

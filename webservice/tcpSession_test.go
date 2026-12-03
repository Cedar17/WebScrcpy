package webservice

import (
	"bytes"
	"encoding/binary"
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
	frame := scrcpy.Frame{Data: payload, PTS: 123456, NoDuration: true}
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
		_ = (&tcpSession{conn: conn}).write(message)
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

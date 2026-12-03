package scrcpy

import "testing"

func TestBrowserClipboardPacketLength(t *testing.T) {
	d := &ScrcpyDriver{}
	for _, raw := range [][]byte{{8}, {8, 0, 0}} {
		if _, err := d.parseEvent(raw); err == nil {
			t.Fatalf("accepted malformed clipboard packet %v", raw)
		}
	}
	if _, err := d.parseEvent([]byte{8, 0}); err != nil {
		t.Fatal(err)
	}
}

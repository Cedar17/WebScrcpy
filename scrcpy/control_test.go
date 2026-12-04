package scrcpy

import (
	"encoding/binary"
	"testing"
)

func TestControlPackets(t *testing.T) {
	touch := make([]byte, 32)
	touch[0] = 2
	binary.BigEndian.PutUint16(touch[18:20], 1080)
	binary.BigEndian.PutUint16(touch[20:22], 1920)
	scroll := make([]byte, 21)
	scroll[0] = 3
	binary.BigEndian.PutUint16(scroll[9:11], 1080)
	binary.BigEndian.PutUint16(scroll[11:13], 1920)
	for _, p := range [][]byte{make([]byte, 14), touch, scroll, {8, 0}, {11}, {17}, {9, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 65}, {12, 0, 1, 0, 0, 0, 0, 0, 0, 1, 42}, {13, 0, 1, 0, 1, 42}, {14, 0, 1}} {
		if err := validateControl(p); err != nil {
			t.Fatalf("valid packet rejected: %v: %v", p, err)
		}
		if err := validateControl(p[:len(p)-1]); err == nil {
			t.Fatalf("truncated packet accepted: %v", p)
		}
		if err := validateControl(append(append([]byte(nil), p...), 0)); err == nil {
			t.Fatalf("trailing data accepted: %v", p)
		}
	}
	for _, p := range [][]byte{{99}, {10, 0}, {8, 3}, {12, 0, 1, 0, 0, 0, 0, 255, 0, 0}} {
		if validateControl(p) == nil {
			t.Fatalf("invalid packet accepted: %v", p)
		}
	}
}

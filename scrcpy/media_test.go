package scrcpy

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func TestKeyFrameCarriesParameters(t *testing.T) {
	for _, test := range []struct {
		codec  string
		params []byte
		key    []byte
	}{
		{"h264", []byte{0, 0, 1, 0x68, 0xce}, []byte{0, 0, 0, 1, 0x65, 0x12}},
		{"h265", []byte{0, 0, 0, 1, 0x40, 1, 0x12, 0, 0, 1, 0x44, 1, 0x23}, []byte{0, 0, 1, 0x26, 1, 0x34}},
	} {
		t.Run(test.codec, func(t *testing.T) {
			driver := &Session{info: StreamInfo{VideoCodec: test.codec}}
			config := driver.videoFrame(test.params, mediaHeader{IsConfig: true})
			if !config.ConfigOnly || config.KeyFrame {
				t.Fatal("parameter sets must not be treated as a key frame")
			}
			frame := driver.videoFrame(test.key, mediaHeader{IsKeyFrame: true, PTS: 123})
			if !frame.KeyFrame || frame.ConfigOnly || !bytes.Contains(frame.Data, test.params[len(test.params)-2:]) {
				t.Fatalf("expected a decodable key frame prefixed with parameters, got %#v", frame)
			}
		})
	}
}

func TestParameterUpdatePrecedesNextFrame(t *testing.T) {
	d := &Session{info: StreamInfo{VideoCodec: "h264"}}
	d.videoFrame([]byte{0, 0, 1, 0x68, 0xce}, mediaHeader{IsConfig: true})
	picture := []byte{0, 0, 0, 1, 0x41, 0x22}
	frame := d.videoFrame(picture, mediaHeader{PTS: 10})
	if frame.ConfigOnly || !bytes.HasPrefix(frame.Data, []byte{0, 0, 0, 1, 0x68, 0xce}) {
		t.Fatalf("missing updated parameter set: %x", frame.Data)
	}
	if next := d.videoFrame(picture, mediaHeader{PTS: 20}); !bytes.Equal(next.Data, picture) {
		t.Fatalf("unexpected repeated parameter set: %x", next.Data)
	}
}

func TestReadMediaPacketSkipsVideoSessionHeader(t *testing.T) {
	const pts = 123456
	var stream [26]byte
	stream[0] = 0x80 // Video session packet, with no separate payload.
	binary.BigEndian.PutUint64(stream[12:20], 1<<61|pts)
	binary.BigEndian.PutUint32(stream[20:24], 2)
	copy(stream[24:], []byte{0x65, 0x12})
	header, payload, err := readMediaPacket(bytes.NewReader(stream[:]), true)
	if err != nil || !header.IsKeyFrame || header.PTS != pts || !bytes.Equal(payload, stream[24:]) {
		t.Fatalf("header=%+v payload=%x err=%v", header, payload, err)
	}
}

func TestVideoRetainsMixedAnnexBStartCodesInOwnedFrame(t *testing.T) {
	session := &Session{info: StreamInfo{VideoCodec: "h264"}}
	payload := []byte{0, 0, 1, 0x41, 1, 0, 0, 0, 1, 0x41, 2}
	want := bytes.Clone(payload)
	frame := session.videoFrame(payload, mediaHeader{})
	if !bytes.Equal(frame.Data, want) || &frame.Data[0] != &payload[0] {
		t.Fatalf("expected unchanged, owned Annex B bytes, got %x", frame.Data)
	}
}

func TestOversizedAndTruncatedMediaPackets(t *testing.T) {
	var header [12]byte
	binary.BigEndian.PutUint32(header[8:], MaxVideoPacketBytes+1)
	if _, _, err := readMediaPacket(bytes.NewReader(header[:]), true); err == nil {
		t.Fatal("accepted oversized packet")
	}
	binary.BigEndian.PutUint32(header[8:], 4)
	if _, _, err := readMediaPacket(bytes.NewReader(header[:]), true); err == nil {
		t.Fatal("accepted truncated payload")
	}
}

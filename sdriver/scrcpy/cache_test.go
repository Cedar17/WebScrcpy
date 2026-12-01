package scrcpy

import (
	"bytes"
	"testing"
	"webscrcpy/sdriver"
)

func TestKeyFrameCarriesParametersAndCanBeReplayed(t *testing.T) {
	for _, test := range []struct {
		codec  string
		params []byte
		key    []byte
	}{
		{"h264", []byte{0, 0, 1, 0x68, 0xce}, []byte{0, 0, 0, 1, 0x65, 0x12}},
		{"h265", []byte{0, 0, 0, 1, 0x40, 1, 0x12, 0, 0, 1, 0x44, 1, 0x23}, []byte{0, 0, 1, 0x26, 1, 0x34}},
	} {
		t.Run(test.codec, func(t *testing.T) {
			driver := &ScrcpyDriver{mediaMeta: sdriver.MediaMeta{VideoCodec: test.codec}}
			config := driver.videoFrame(test.params, ScrcpyFrameHeader{IsConfig: true})
			if !config.NoDuration || config.KeyFrame || driver.CachedKeyFrame().KeyFrame {
				t.Fatal("parameter sets must not be treated as a cached key frame")
			}
			frame := driver.videoFrame(test.key, ScrcpyFrameHeader{IsKeyFrame: true, PTS: 123})
			if !frame.KeyFrame || frame.NoDuration || !bytes.HasPrefix(frame.Data, config.Data) {
				t.Fatalf("expected a decodable key frame prefixed with parameters, got %#v", frame)
			}
			replay := driver.CachedKeyFrame()
			if !replay.KeyFrame || replay.PTS != 123 || !bytes.Equal(replay.Data, frame.Data) {
				t.Fatalf("unexpected replay: %#v", replay)
			}
			driver.updateSize(1080, 1920)
			if driver.CachedKeyFrame().KeyFrame {
				t.Fatal("a display size change must invalidate the old key frame")
			}
		})
	}
}

package scrcpy

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestCaptureConfig(t *testing.T) {
	config := DefaultCaptureConfig()
	if err := json.Unmarshal([]byte(`{"audio":false,"video_codec":"h265","max_fps":30}`), &config); err != nil {
		t.Fatal(err)
	}
	if err := config.Validate(); err != nil {
		t.Fatal(err)
	}
	scid := newSCID()
	args := config.serverArgs(scid, config.Audio)
	for _, arg := range []string{"audio=false", "control=true", "video_codec=h265", "video_bit_rate=4000000", "max_fps=30", "scid=" + scid} {
		if !slices.Contains(args, arg) {
			t.Fatalf("missing %s in %v", arg, args)
		}
	}
	for _, value := range []int{-1, 0, 2147484} {
		config.VideoBitrateKbps = value
		if err := config.Validate(); err == nil {
			t.Fatalf("accepted invalid bitrate %d", value)
		}
	}
}

func TestParseNativeEncoders(t *testing.T) {
	list := parseEncoderList(`[server] INFO: List of video encoders:
    --video-codec=h264 --video-encoder=c2.vendor.avc.encoder (hw)
    --video-codec=h265 --video-encoder='c2.vendor.hevc.encoder' [vendor]
    --video-codec=h265 --video-encoder='c2.vendor.hevc.encoder'
[server] INFO: List of audio encoders:
    --audio-codec=opus --audio-encoder=c2.android.opus.encoder
`)
	if !list.known || !list.opus || len(list.video) != 2 || list.video[1] != (VideoEncoder{Name: "c2.vendor.hevc.encoder", Codec: "h265"}) {
		t.Fatalf("unexpected encoder list: %+v", list)
	}
}

func TestUnlimitedCaptureHasNominalPlaybackFPS(t *testing.T) {
	config := DefaultCaptureConfig()
	config.MaxFPS = 0
	if config.playbackFPS() != defaultMaxFPS || !slices.Contains(config.serverArgs("12345678", true), "max_fps=0") {
		t.Fatal("unlimited capture changed the nominal playback FPS")
	}
}

func TestVirtualDisplayUsesResolutionNotFPS(t *testing.T) {
	config := DefaultCaptureConfig()
	config.NewDisplay = true
	config.Resolution = "1920x1080"
	if !slices.Contains(config.serverArgs("12345678", true), "new_display=1920x1080") {
		t.Fatal("virtual display resolution contains an unrelated FPS value")
	}
}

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
	plan, err := config.Prepare()
	if err != nil {
		t.Fatal(err)
	}
	if plan.audio || len(plan.scid) != 8 {
		t.Fatalf("unexpected capture plan: %+v", plan)
	}
	for _, arg := range []string{"control=true", "video_codec=h265", "video_bit_rate=4000000", "max_fps=30", "scid=" + plan.scid} {
		if !slices.Contains(plan.args, arg) {
			t.Fatalf("missing %s in %v", arg, plan.args)
		}
	}
	for _, value := range []string{"-1", "0", "999999999999999999G", "abc", "3.5M"} {
		config.VideoBitrate = value
		if _, err := config.Prepare(); err == nil {
			t.Fatalf("accepted invalid bitrate %q", value)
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
	plan, err := config.Prepare()
	if err != nil || plan.fps != defaultMaxFPS || !slices.Contains(plan.args, "max_fps=0") {
		t.Fatalf("unlimited capture: %+v, %v", plan, err)
	}
}

func TestVirtualDisplayUsesResolutionNotFPS(t *testing.T) {
	config := DefaultCaptureConfig()
	config.NewDisplay = true
	config.Resolution = "1920x1080"
	plan, err := config.Prepare()
	if err != nil || !slices.Contains(plan.args, "new_display=1920x1080") {
		t.Fatalf("virtual display: %+v, %v", plan, err)
	}
}

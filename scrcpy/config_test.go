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
	args, err := config.Args("12345678")
	if err != nil {
		t.Fatal(err)
	}
	for _, arg := range []string{"audio=false", "control=true", "video_codec=h265", "video_bit_rate=4000000", "max_fps=30", "scid=12345678"} {
		if !slices.Contains(args, arg) {
			t.Fatalf("missing %s in %v", arg, args)
		}
	}
	for _, value := range []string{"-1", "0", "999999999999999999G", "abc", "3.5M"} {
		config.VideoBitrate = value
		if _, err := config.Args("12345678"); err == nil {
			t.Fatalf("accepted invalid bitrate %q", value)
		}
	}
}

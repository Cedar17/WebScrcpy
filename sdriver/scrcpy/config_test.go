package scrcpy

import (
	"reflect"
	"testing"
)

func TestNormalizeConfig(t *testing.T) {
	defaults := NormalizeConfig(nil)
	explicit := NormalizeConfig(map[string]string{
		"audio": "true", "control": "true", "video_codec": "h264",
		"video_bit_rate": "4M", "max_size": "3840", "max_fps": "120",
		"new_display": "false", "resolution": "1920x1080", "video_encoder": "",
	})
	if !reflect.DeepEqual(defaults, explicit) {
		t.Fatalf("equivalent capture settings differ: %v / %v", defaults, explicit)
	}
	if got := NormalizeConfig(map[string]string{"audio": "false", "video_codec": "h265", "new_display": "true", "resolution": "1920x1080"}); got["audio"] != "false" || got["video_codec"] != "h265" || got["resolution"] != "1920x1080" {
		t.Fatalf("lost explicit settings: %v", got)
	}
}

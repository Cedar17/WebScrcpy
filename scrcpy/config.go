package scrcpy

import (
	"crypto/rand"
	_ "embed"
	"encoding/binary"
	"fmt"
	"strconv"
)

const (
	// Must match the embedded scrcpy server version.
	scrcpyVersion      = "5.0.1"
	defaultBitrateKbps = 4000
	defaultMaxSize     = 3840
	defaultMaxFPS      = 120
)

//go:embed bin/scrcpy-server-v5.0.1
var scrcpyServerData []byte

type CaptureConfig struct {
	Audio             bool   `json:"audio"`
	Control           bool   `json:"control"`
	VideoCodec        string `json:"video_codec"`
	VideoEncoder      string `json:"video_encoder"`
	VideoBitrateKbps  int    `json:"video_bit_rate_kbps"`
	VideoCodecOptions string `json:"video_codec_options"`
	MaxSize           int    `json:"max_size"`
	MaxFPS            int    `json:"max_fps"`
	NewDisplay        bool   `json:"new_display"`
	Resolution        string `json:"resolution"`
}

func DefaultCaptureConfig() CaptureConfig {
	return CaptureConfig{Audio: true, Control: true, VideoCodec: "h264", VideoBitrateKbps: defaultBitrateKbps, MaxSize: defaultMaxSize, MaxFPS: defaultMaxFPS}
}

func (c CaptureConfig) Validate() error {
	if c.VideoCodec != "h264" && c.VideoCodec != "h265" {
		return fmt.Errorf("unsupported video codec %q", c.VideoCodec)
	}
	if c.MaxSize < 0 || c.MaxFPS < 0 || c.MaxSize > 65535 || c.MaxFPS > 2147483647 {
		return fmt.Errorf("max size or FPS outside supported range")
	}
	if c.VideoBitrateKbps <= 0 || c.VideoBitrateKbps > 2147483 {
		return fmt.Errorf("invalid video bitrate: %d kbps", c.VideoBitrateKbps)
	}
	return nil
}

func newSCID() string {
	var id [4]byte
	_, _ = rand.Read(id[:])
	return fmt.Sprintf("%08x", binary.BigEndian.Uint32(id[:])&0x7fffffff)
}

func (c CaptureConfig) serverArgs(scid string, audio bool) []string {
	args := []string{
		"audio=" + strconv.FormatBool(audio),
		"audio_codec=opus", "scid=" + scid, "video=true", "cleanup=true", "log_level=info",
		"tunnel_forward=true", "send_dummy_byte=false",
		"control=" + strconv.FormatBool(c.Control),
		"video_codec=" + c.VideoCodec, "video_bit_rate=" + strconv.Itoa(c.VideoBitrateKbps*1000),
		"max_size=" + strconv.Itoa(c.MaxSize), "max_fps=" + strconv.Itoa(c.MaxFPS),
	}
	if c.VideoEncoder != "" {
		args = append(args, "video_encoder="+c.VideoEncoder)
	}
	if c.VideoCodecOptions != "" {
		args = append(args, "video_codec_options="+c.VideoCodecOptions)
	}
	if c.NewDisplay {
		args = append(args, "new_display="+c.Resolution)
	}
	return args
}

func (c CaptureConfig) playbackFPS() uint32 {
	if c.MaxFPS == 0 {
		return defaultMaxFPS // zero means unlimited capture
	}
	return uint32(c.MaxFPS)
}

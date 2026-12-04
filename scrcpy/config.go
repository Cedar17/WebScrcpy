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

type CapturePlan struct {
	scid    string
	args    []string
	audio   bool
	control bool
	fps     uint32
	encoder VideoEncoder
}

func (c CaptureConfig) Prepare() (CapturePlan, error) {
	if c.VideoCodec != "h264" && c.VideoCodec != "h265" {
		return CapturePlan{}, fmt.Errorf("unsupported video codec %q", c.VideoCodec)
	}
	if c.MaxSize < 0 || c.MaxFPS < 0 || c.MaxSize > 65535 || c.MaxFPS > 2147483647 {
		return CapturePlan{}, fmt.Errorf("max size or FPS outside supported range")
	}
	if c.VideoBitrateKbps <= 0 || c.VideoBitrateKbps > 2147483 {
		return CapturePlan{}, fmt.Errorf("invalid video bitrate: %d kbps", c.VideoBitrateKbps)
	}
	var id [4]byte
	if _, err := rand.Read(id[:]); err != nil {
		return CapturePlan{}, err
	}
	scid := fmt.Sprintf("%08x", binary.BigEndian.Uint32(id[:])&0x7fffffff)
	args := []string{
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
	fps := c.MaxFPS
	if fps == 0 {
		fps = defaultMaxFPS // nominal playback rate; zero still means unlimited capture
	}
	return CapturePlan{
		scid: scid, args: args, audio: c.Audio, control: c.Control, fps: uint32(fps),
		encoder: VideoEncoder{Name: c.VideoEncoder, Codec: c.VideoCodec},
	}, nil
}

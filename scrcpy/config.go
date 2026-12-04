package scrcpy

import (
	"crypto/rand"
	_ "embed"
	"encoding/binary"
	"fmt"
	"strconv"
	"strings"
)

const (
	// ⚠️ scrcpy server 会强制校验客户端版本（server 端 Options.java 里比对
	// BuildConfig.VERSION_NAME），本常量必须与内嵌 jar 的版本**精确一致**，
	// 否则 server 会以 "The server version (X) does not match the client (Y)"
	// 直接拒绝启动 —— 表现为所有串流全部失败。换 jar 时务必同步修改此处与
	// 下面的 //go:embed 路径。
	scrcpyVersion  = "5.0.1"
	defaultBitrate = "4M"
	defaultMaxSize = 3840
	defaultMaxFPS  = 120
)

//go:embed bin/scrcpy-server-v5.0.1
var scrcpyServerData []byte

type CaptureConfig struct {
	Audio             bool   `json:"audio"`
	Control           bool   `json:"control"`
	VideoCodec        string `json:"video_codec"`
	VideoEncoder      string `json:"video_encoder"`
	VideoBitrate      string `json:"video_bit_rate"`
	VideoCodecOptions string `json:"video_codec_options"`
	MaxSize           int    `json:"max_size"`
	MaxFPS            int    `json:"max_fps"`
	NewDisplay        bool   `json:"new_display"`
	Resolution        string `json:"resolution"`
}

func DefaultCaptureConfig() CaptureConfig {
	return CaptureConfig{Audio: true, Control: true, VideoCodec: "h264", VideoBitrate: defaultBitrate, MaxSize: defaultMaxSize, MaxFPS: defaultMaxFPS}
}

func parseBitrate(value string) (int64, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		value = defaultBitrate
	}
	multiplier := int64(1)
	switch value[len(value)-1] {
	case 'k', 'K':
		multiplier = 1000
	case 'm', 'M':
		multiplier = 1000000
	case 'g', 'G':
		multiplier = 1000000000
	}
	number := value
	if multiplier != 1 {
		number = value[:len(value)-1]
	}
	n, err := strconv.ParseInt(number, 10, 64)
	if err != nil || n <= 0 || n > 2147483647/multiplier {
		return 0, fmt.Errorf("invalid video bitrate %q", value)
	}
	return n * multiplier, nil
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
	bitrate, err := parseBitrate(c.VideoBitrate)
	if err != nil {
		return CapturePlan{}, err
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
		"video_codec=" + c.VideoCodec, "video_bit_rate=" + strconv.FormatInt(bitrate, 10),
		"max_size=" + strconv.Itoa(c.MaxSize), "max_fps=" + strconv.Itoa(c.MaxFPS),
	}
	if c.VideoEncoder != "" {
		args = append(args, "video_encoder="+c.VideoEncoder)
	}
	if c.VideoCodecOptions != "" {
		args = append(args, "video_codec_options="+c.VideoCodecOptions)
	}
	if c.NewDisplay {
		args = append(args, fmt.Sprintf("new_display=%s/%d", c.Resolution, c.MaxFPS))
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

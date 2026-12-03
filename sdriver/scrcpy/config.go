package scrcpy

import (
	_ "embed"
	"fmt"
	"strconv"
	"strings"
	"webscrcpy/sdriver"
)

const (
	// ⚠️ scrcpy server 会强制校验客户端版本（server 端 Options.java 里比对
	// BuildConfig.VERSION_NAME），本常量必须与内嵌 jar 的版本**精确一致**，
	// 否则 server 会以 "The server version (X) does not match the client (Y)"
	// 直接拒绝启动 —— 表现为所有串流全部失败。换 jar 时务必同步修改此处与
	// 下面的 //go:embed 路径。
	SCRCPY_VERSION = "5.0.1"
	defaultBitrate = "4M"
	defaultMaxSize = 3840
	defaultMaxFPS  = 120
)

//go:embed bin/scrcpy-server-v5.0.1
var scrcpyServerData []byte

func ConfigDescription() []sdriver.ConfigParamDescription {
	defaults := DefaultCaptureConfig()
	encoderList := LocalVideoEncoderList()

	return []sdriver.ConfigParamDescription{
		{
			Name:        "audio",
			Type:        "boolean",
			Required:    true,
			Default:     defaults.Audio,
			Badge:       true,
			Description: "enable audio stream",
		},
		{
			Name:        "control",
			Type:        "boolean",
			Required:    true,
			Default:     defaults.Control,
			Badge:       true,
			Description: "enable control stream",
		},
		{
			Name:        "video_codec",
			Type:        "string",
			Required:    true,
			Default:     defaults.VideoCodec,
			Options:     []string{"h264", "h265"},
			Badge:       true,
			Description: "video codec to use",
		},
		{
			Name:        "video_encoder",
			Type:        "string",
			Required:    false,
			Badge:       true,
			Options:     encoderList,
			Description: "video encoder to use (available Android MediaCodec encoders)",
		},
		{
			Name:        "video_bit_rate",
			Type:        "string",
			Required:    true,
			Default:     defaults.VideoBitrate,
			Badge:       true,
			Description: "video bit rate in bits per second, e.g. 20M for 20,000,000 bps",
		},
		{
			Name:        "video_codec_options",
			Type:        "string",
			Required:    false,
			Description: "additional options for the video codec, e.g. 'profile=1' for h264",
		},
		{
			Name:        "max_size",
			Type:        "integer",
			Required:    false,
			Default:     defaults.MaxSize,
			Description: "maximum video dimension (width or height) in pixels, e.g. 1920",
		},
		{
			Name:        "max_fps",
			Type:        "integer",
			Required:    false,
			Default:     defaults.MaxFPS,
			Description: "maximum video frames per second, e.g. 60",
		},

		{
			Name:        "new_display",
			Type:        "boolean",
			Required:    false,
			Default:     defaults.NewDisplay,
			Description: "whether to create a new virtual display for the session (Android 10+)",
		},
		{
			Name:        "resolution",
			Type:        "string",
			Required:    false,
			Description: "new display resolution, e.g. 1920x1080",
		},
	}
}

type CaptureConfig struct {
	Audio bool `json:"audio"`
	Control bool `json:"control"`
	VideoCodec string `json:"video_codec"`
	VideoEncoder string `json:"video_encoder"`
	VideoBitrate string `json:"video_bit_rate"`
	VideoCodecOptions string `json:"video_codec_options"`
	MaxSize int `json:"max_size"`
	MaxFPS int `json:"max_fps"`
	NewDisplay bool `json:"new_display"`
	Resolution string `json:"resolution"`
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

func (c CaptureConfig) Args(scid string) ([]string, error) {
	if c.VideoCodec != "h264" && c.VideoCodec != "h265" {
		return nil, fmt.Errorf("unsupported video codec %q", c.VideoCodec)
	}
	if c.MaxSize < 0 || c.MaxFPS < 0 {
		return nil, fmt.Errorf("max size and FPS must not be negative")
	}
	bitrate, err := parseBitrate(c.VideoBitrate)
	if err != nil {
		return nil, err
	}
	args := []string{
		"scid=" + scid, "video=true", "cleanup=true", "log_level=info",
		"tunnel_forward=true", "send_dummy_byte=false",
		"audio=" + strconv.FormatBool(c.Audio), "control=" + strconv.FormatBool(c.Control),
		"video_codec=" + c.VideoCodec, "video_bit_rate=" + strconv.FormatInt(bitrate, 10),
		"max_size=" + strconv.Itoa(c.MaxSize), "max_fps=" + strconv.Itoa(c.MaxFPS),
	}
	if c.VideoEncoder != "" {
		args = append(args, "video_encoder=" + c.VideoEncoder)
	}
	if c.VideoCodecOptions != "" {
		args = append(args, "video_codec_options=" + c.VideoCodecOptions)
	}
	if c.NewDisplay {
		args = append(args, fmt.Sprintf("new_display=%s/%d", c.Resolution, c.MaxFPS))
	}
	return args, nil
}

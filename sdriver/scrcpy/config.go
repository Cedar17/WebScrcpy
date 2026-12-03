package scrcpy

import (
	_ "embed"
	"strconv"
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
	encoderList := LocalVideoEncoderList()

	return []sdriver.ConfigParamDescription{
		{
			Name:        "audio",
			Type:        "boolean",
			Required:    true,
			Default:     true,
			Badge:       true,
			Description: "enable audio stream",
		},
		{
			Name:        "control",
			Type:        "boolean",
			Required:    true,
			Default:     true,
			Badge:       true,
			Description: "enable control stream",
		},
		{
			Name:        "video_codec",
			Type:        "string",
			Required:    true,
			Default:     "h264",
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
			Default:     defaultBitrate,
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
			Default:     defaultMaxSize,
			Description: "maximum video dimension (width or height) in pixels, e.g. 1920",
		},
		{
			Name:        "max_fps",
			Type:        "integer",
			Required:    false,
			Default:     defaultMaxFPS,
			Description: "maximum video frames per second, e.g. 60",
		},

		{
			Name:        "new_display",
			Type:        "boolean",
			Required:    false,
			Default:     false,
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

// NormalizeConfig gives omitted and explicitly selected defaults the same session identity.
func NormalizeConfig(config map[string]string) map[string]string {
	result := map[string]string{
		"audio": "true", "control": "true", "video_codec": "h264",
		"video_bit_rate": defaultBitrate, "max_size": strconv.Itoa(defaultMaxSize),
		"max_fps": strconv.Itoa(defaultMaxFPS), "new_display": "false",
	}
	for _, key := range []string{"audio", "control", "video_codec", "video_bit_rate", "max_size", "max_fps", "new_display", "resolution", "video_encoder", "video_codec_options"} {
		if value := config[key]; value != "" {
			result[key] = value
		}
	}
	if result["new_display"] != "true" {
		delete(result, "resolution")
	}
	return result
}

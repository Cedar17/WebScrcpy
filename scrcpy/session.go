package scrcpy

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"net"
	"sync/atomic"
	"time"
)

type MediaMeta struct {
	VideoCodec string `json:"video_codec"`
	FPS        uint32 `json:"fps"`
	AudioCodec string `json:"audio_codec"`
	Warning    string `json:"warning,omitempty"`
}

type Capabilities struct {
	CanAudio   bool `json:"can_audio"`
	CanControl bool `json:"can_control"`
}

// Session owns one local scrcpy process and its sockets.
type Session struct {
	mediaMeta MediaMeta

	videoConn   net.Conn
	audioConn   net.Conn
	controlConn net.Conn

	capabilities Capabilities

	ctx    context.Context
	cancel context.CancelFunc

	// handle of the locally started scrcpy server
	localServerDone chan struct{}

	// dead becomes true as soon as the scrcpy session is gone, so that a new
	// session rebuilds the pipeline instead of reusing a dead one.
	dead  atomic.Bool
	cache videoCache
}

// 一个Session对应一个scrcpy实例，通过本地端口建立三个连接：视频、音频、控制
func New(parent context.Context, config CaptureConfig) (*Session, error) {
	da := &Session{}
	da.ctx, da.cancel = context.WithCancel(parent)
	setupOK := false
	defer func() {
		if !setupOK {
			da.Stop()
		}
	}()
	var id [4]byte
	if _, err := rand.Read(id[:]); err != nil {
		return nil, err
	}
	scid := fmt.Sprintf("%08x", binary.BigEndian.Uint32(id[:])&0x7fffffff)

	if config.Audio {
		if encoders := localEncoders(); encoders.known && !encoders.opus {
			config.Audio = false
			da.mediaMeta.Warning = "Device does not support Opus audio encoding; audio disabled."
		}
	}

	args, err := config.Args(scid)
	if err != nil {
		return nil, err
	}
	if err := da.startLocalScrcpyServer(args); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(da.ctx, LOCAL_CONNECT_TIMEOUT)
	defer cancel()
	deadline, _ := ctx.Deadline()
	name := "scrcpy_" + scid
	for _, stream := range []struct {
		on     bool
		socket *net.Conn
	}{
		{true, &da.videoConn},
		{config.Audio, &da.audioConn},
		{config.Control, &da.controlConn},
	} {
		if !stream.on {
			continue
		}
		conn, err := dialLocal(ctx, name)
		if err != nil {
			return nil, err
		}
		*stream.socket = conn
		conn.SetReadDeadline(deadline)
	}

	conns := []net.Conn{da.videoConn, da.audioConn, da.controlConn}
	stopReadTimeout := context.AfterFunc(ctx, func() {
		for _, conn := range conns {
			if conn != nil {
				_ = conn.SetReadDeadline(time.Now())
			}
		}
	})
	defer stopReadTimeout()

	var deviceName [64]byte
	if _, err := io.ReadFull(da.videoConn, deviceName[:]); err != nil {
		return nil, fmt.Errorf("reading scrcpy device metadata: %w", err)
	}
	codec, err := readCodecID(da.videoConn)
	if err != nil {
		return nil, fmt.Errorf("reading video codec: %w", err)
	}
	if codec != "h264" && codec != "h265" {
		return nil, fmt.Errorf("unexpected video codec %q", codec)
	}
	da.mediaMeta.VideoCodec = codec
	da.mediaMeta.FPS = uint32(config.MaxFPS)
	if da.audioConn != nil {
		codec, err := readCodecID(da.audioConn)
		if err != nil {
			return nil, fmt.Errorf("reading audio codec: %w", err)
		}
		if codec == "opus" || codec == "aac " {
			da.mediaMeta.AudioCodec = codec
			da.capabilities.CanAudio = true
		} else {
			da.audioConn.Close()
			da.audioConn = nil
		}
	}
	stopReadTimeout()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	da.capabilities.CanControl = da.controlConn != nil
	for _, conn := range []net.Conn{da.videoConn, da.audioConn, da.controlConn} {
		if conn != nil {
			conn.SetReadDeadline(time.Time{})
		}
	}

	setupOK = true
	return da, nil
}

// markDead flags the session as broken exactly once.
func (da *Session) markDead(reason string) {
	if da.dead.CompareAndSwap(false, true) {
		log.Printf("[scrcpy] session is dead: %s", reason)
		da.cancel()
	}
}

func readCodecID(conn net.Conn) (string, error) {
	var codec [4]byte
	_, err := io.ReadFull(conn, codec[:])
	return string(codec[:]), err
}

// Start the three readers. Each callback transfers ownership of its payload to
// the sole consumer; false means the browser has closed or its queue is full.
func (sd *Session) Start(video, audio func(Frame) bool, clipboard func(string) bool) {
	go sd.convertVideoFrame(video)
	if sd.audioConn != nil {
		go sd.convertAudioFrame(audio)
	}
	if sd.controlConn != nil {
		go sd.transferControlMsg(clipboard)
	}
}

func (sd *Session) Capabilities() Capabilities {
	return sd.capabilities
}

func (sd *Session) MediaMeta() MediaMeta {
	return sd.mediaMeta
}

func (sd *Session) Done() <-chan struct{} { return sd.ctx.Done() }

func (sd *Session) Stop() {
	sd.markDead("会话已停止")
	if sd.videoConn != nil {
		sd.videoConn.Close()
	}
	if sd.audioConn != nil {
		sd.audioConn.Close()
	}
	if sd.controlConn != nil {
		sd.controlConn.Close()
	}
	if sd.localServerDone != nil {
		<-sd.localServerDone
	}
}

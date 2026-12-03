package scrcpy

import (
	"context"
	"fmt"
	"io"
	"log"
	"net"
	"strconv"
	"sync/atomic"
	"time"
)

type StreamInfo struct {
	VideoCodec string `json:"video_codec"`
	FPS        uint32 `json:"fps"`
	AudioCodec string `json:"audio_codec,omitempty"`
	Control    bool   `json:"control"`
	Warning    string `json:"warning,omitempty"`
}

// Session owns one local scrcpy process and its sockets.
type Session struct {
	info StreamInfo

	videoConn   net.Conn
	audioConn   net.Conn
	controlConn net.Conn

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
func (plan CapturePlan) Start(parent context.Context) (*Session, error) {
	if err := parent.Err(); err != nil {
		return nil, err
	}
	da := &Session{}
	da.ctx, da.cancel = context.WithCancel(parent)
	setupOK := false
	defer func() {
		if !setupOK {
			da.Stop()
		}
	}()
	audio := plan.audio
	if audio {
		if encoders := localEncoders(); encoders.known && !encoders.opus {
			audio = false
			da.info.Warning = "Device does not support Opus audio encoding; audio disabled."
		}
	}
	args := append([]string{"audio=" + strconv.FormatBool(audio)}, plan.args...)
	if err := da.startLocalScrcpyServer(args); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(da.ctx, LOCAL_CONNECT_TIMEOUT)
	defer cancel()
	deadline, _ := ctx.Deadline()
	name := "scrcpy_" + plan.scid
	for _, stream := range []struct {
		on     bool
		socket *net.Conn
	}{
		{true, &da.videoConn},
		{audio, &da.audioConn},
		{plan.control, &da.controlConn},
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
	da.info.VideoCodec = codec
	da.info.FPS = plan.fps
	if da.audioConn != nil {
		codec, err := readCodecID(da.audioConn)
		if err != nil {
			return nil, fmt.Errorf("reading audio codec: %w", err)
		}
		if codec == "opus" || codec == "aac " {
			da.info.AudioCodec = codec
		} else {
			da.audioConn.Close()
			da.audioConn = nil
		}
	}
	stopReadTimeout()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	da.info.Control = da.controlConn != nil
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

func (sd *Session) Info() StreamInfo { return sd.info }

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

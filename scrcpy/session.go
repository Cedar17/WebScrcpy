package scrcpy

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"slices"
	"strconv"
	"sync"
	"time"
)

type StreamInfo struct {
	VideoCodec string `json:"video_codec"`
	FPS        uint32 `json:"fps"`
	AudioCodec string `json:"audio_codec,omitempty"`
	Control    bool   `json:"control"`
	Warning    string `json:"warning_code,omitempty"`
	MaxPacket  int    `json:"max_video_packet_bytes"`
}

// Session owns one local scrcpy process and its sockets.
type Session struct {
	info StreamInfo

	videoConn   net.Conn
	audioConn   net.Conn
	controlConn net.Conn

	ctx    context.Context
	cancel context.CancelCauseFunc

	// handle of the locally started scrcpy server
	localServerDone chan struct{}

	readers sync.WaitGroup
	cache   videoCache
}

// Open starts one scrcpy instance and connects its enabled abstract sockets.
func (plan CapturePlan) Open(parent context.Context) (*Session, error) {
	if err := parent.Err(); err != nil {
		return nil, err
	}
	s := &Session{}
	s.ctx, s.cancel = context.WithCancelCause(parent)
	setupOK := false
	defer func() {
		if !setupOK {
			s.Stop()
		}
	}()
	audio := plan.audio
	if audio || plan.encoder.Name != "" {
		encoders := localEncoders(s.ctx)
		if plan.encoder.Name != "" && len(encoders.video) > 0 && !slices.Contains(encoders.video, plan.encoder) {
			return nil, fmt.Errorf("encoder %q does not support %s", plan.encoder.Name, plan.encoder.Codec)
		}
		if audio && encoders.known && !encoders.opus {
			audio = false
			s.info.Warning = "audio_unavailable"
		}
	}
	if err := s.ctx.Err(); err != nil {
		return nil, err
	}
	args := append([]string{"audio=" + strconv.FormatBool(audio)}, plan.args...)
	if err := s.startLocalScrcpyServer(args); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(s.ctx, connectTimeout)
	defer cancel()
	deadline, _ := ctx.Deadline()
	name := "scrcpy_" + plan.scid
	for _, stream := range []struct {
		on     bool
		socket *net.Conn
	}{
		{true, &s.videoConn},
		{audio, &s.audioConn},
		{plan.control, &s.controlConn},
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

	conns := []net.Conn{s.videoConn, s.audioConn, s.controlConn}
	readTimeoutDone := make(chan struct{})
	stopReadTimeout := context.AfterFunc(ctx, func() {
		defer close(readTimeoutDone)
		for _, conn := range conns {
			if conn != nil {
				_ = conn.SetReadDeadline(time.Now())
			}
		}
	})
	defer stopReadTimeout()

	if _, err := io.CopyN(io.Discard, s.videoConn, 64); err != nil {
		return nil, fmt.Errorf("reading scrcpy device metadata: %w", err)
	}
	codec, err := readCodecID(s.videoConn)
	if err != nil {
		return nil, fmt.Errorf("reading video codec: %w", err)
	}
	if codec != "h264" && codec != "h265" {
		return nil, fmt.Errorf("unexpected video codec %q", codec)
	}
	s.info.VideoCodec = codec
	s.info.FPS = plan.fps
	s.info.MaxPacket = MaxVideoPacketBytes
	if s.audioConn != nil {
		codec, err := readCodecID(s.audioConn)
		if err != nil {
			return nil, fmt.Errorf("reading audio codec: %w", err)
		}
		if codec == "opus" {
			s.info.AudioCodec = codec
		} else {
			s.audioConn.Close()
			s.audioConn = nil
			s.info.Warning = "audio_unavailable"
		}
	}
	if !stopReadTimeout() {
		<-readTimeoutDone
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.info.Control = s.controlConn != nil
	for _, conn := range []net.Conn{s.videoConn, s.audioConn, s.controlConn} {
		if conn != nil {
			conn.SetReadDeadline(time.Time{})
		}
	}

	setupOK = true
	return s, nil
}

// Cancellation retains the first termination cause.
func (s *Session) markDead(reason string) {
	s.cancel(errors.New(reason))
}

func readCodecID(conn net.Conn) (string, error) {
	var codec [4]byte
	_, err := io.ReadFull(conn, codec[:])
	return string(codec[:]), err
}

// Run starts the three readers. Each callback transfers ownership of its payload to
// the sole consumer; false means the browser has closed or its queue is full.
func (s *Session) Run(video, audio func(Frame) bool, clipboard func(string) bool) {
	s.readers.Go(func() { s.readVideo(video) })
	if s.audioConn != nil {
		s.readers.Go(func() { s.readAudio(audio) })
	}
	if s.controlConn != nil {
		s.readers.Go(func() { s.readControl(clipboard) })
	}
}

func (s *Session) Info() StreamInfo { return s.info }

func (s *Session) Done() <-chan struct{} { return s.ctx.Done() }

func (s *Session) Err() error { return context.Cause(s.ctx) }

func (s *Session) Stop() {
	s.markDead("会话已停止")
	if s.videoConn != nil {
		s.videoConn.Close()
	}
	if s.audioConn != nil {
		s.audioConn.Close()
	}
	if s.controlConn != nil {
		s.controlConn.Close()
	}
	s.readers.Wait()
	if s.localServerDone != nil {
		<-s.localServerDone
	}
}

package scrcpy

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"net"
	"os/exec"
	"sync"
	"sync/atomic"
	"time"
	"webscrcpy/sdriver"
	"webscrcpy/sdriver/comm"
)

type ScrcpyDriver struct {
	VideoChan   chan sdriver.AVBox
	AudioChan   chan sdriver.AVBox
	ControlChan chan []byte

	mediaMeta sdriver.MediaMeta

	videoConn   net.Conn
	audioConn   net.Conn
	controlConn net.Conn
	controlMu sync.Mutex

	capabilities sdriver.DriverCaps

	ctx    context.Context
	cancel context.CancelFunc
	scid   string

	// handle of the locally started scrcpy server
	localServerCmd *exec.Cmd
	localServerDone chan struct{}

	// dead becomes true as soon as the scrcpy session is gone, so that a new
	// session rebuilds the pipeline instead of reusing a dead one.
	dead atomic.Bool

	cacheMutex sync.RWMutex
	cache      videoCache
}

// 一个ScrcpyDriver对应一个scrcpy实例，通过本地端口建立三个连接：视频、音频、控制
func New(config CaptureConfig) (*ScrcpyDriver, error) {
	da := &ScrcpyDriver{
		VideoChan:   make(chan sdriver.AVBox, 10),
		AudioChan:   make(chan sdriver.AVBox, 10),
		ControlChan: make(chan []byte, 10),

	}
	da.ctx, da.cancel = context.WithCancel(context.Background())
	var id [4]byte
	if _, err := rand.Read(id[:]); err != nil {
		da.cancel()
		return nil, err
	}
	da.scid = fmt.Sprintf("%08x", binary.BigEndian.Uint32(id[:]) & 0x7fffffff)


	scrcpyServerPath, err := writeLocalScrcpyServer(scrcpyServerData)
	if err != nil {
		da.cancel()
		return nil, err
	}
	if config.Audio && !LocalSupportsOpusAudio() {
		config.Audio = false
		log.Println("[scrcpy] Device does not support Opus audio encoding, disabling audio.")
		da.ControlChan <- append([]byte{0x64}, "[scrcpy] Device does not support Opus audio encoding, disabling audio."...)
	}

	setupOK := false
	defer func() {
		if !setupOK {
			da.Stop()
		}
	}()

	args, err := config.Args(da.scid)
	if err != nil {
		return nil, err
	}
	if err := da.startLocalScrcpyServer(scrcpyServerPath, args); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(da.ctx, LOCAL_CONNECT_TIMEOUT)
	defer cancel()
	deadline, _ := ctx.Deadline()
	name := "scrcpy_" + da.scid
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
func (da *ScrcpyDriver) markDead(reason string) {
	if da.dead.CompareAndSwap(false, true) {
		log.Printf("[scrcpy] session is dead: %s", reason)
		da.cancel()
		// Non blocking: tell the connected browsers why the stream stopped.
		select {
		case da.ControlChan <- append([]byte{0x64}, ("[scrcpy] " + reason + "，请重新连接")...):
		default:
		}
	}
}

func (da *ScrcpyDriver) updateVideoMetaFromSPS(sps []byte, codec string) {
	var spsInfo comm.SPSInfo
	var err error
	switch codec {
	case "h264":
		spsInfo, err = comm.ParseSPS_H264(sps)
	case "h265":
		spsInfo, err = comm.ParseSPS_H265(sps)
	default:
		log.Println("Unknown codec type for SPS parsing:", codec)
		return
	}

	if err != nil {
		log.Println("Failed to parse SPS for video meta update:", err)
		return
	}
	da.updateSize(spsInfo.Width, spsInfo.Height)
}

// updateSize is called with cacheMutex held.
func (da *ScrcpyDriver) updateSize(width, height uint32) {
	if da.mediaMeta.Width != width || da.mediaMeta.Height != height {
		da.mediaMeta.Width = width
		da.mediaMeta.Height = height
	}
}

func readScrcpyFrameHeader(headerBuf []byte, header *ScrcpyFrameHeader) {

	ptsAndFlags := binary.BigEndian.Uint64(headerBuf[0:8])
	packetSize := binary.BigEndian.Uint32(headerBuf[8:12])

	header.IsConfig = headerBuf[0]&0x40 != 0
	header.IsKeyFrame = headerBuf[0]&0x20 != 0
	header.PTS = ptsAndFlags & 0x1FFFFFFFFFFFFFFF
	header.Size = packetSize
}

func readCodecID(conn net.Conn) (string, error) {
	var codec [4]byte
	_, err := io.ReadFull(conn, codec[:])
	return string(codec[:]), err
}

func (sd *ScrcpyDriver) Start() {
	log.Println("ScrcpyDriver: Start called")
	if sd.videoConn != nil {
		go sd.convertVideoFrame()
	}
	if sd.audioConn != nil {
		go sd.convertAudioFrame()
	}
	if sd.controlConn != nil {
		go sd.transferControlMsg()
	}
}

func (sd *ScrcpyDriver) Capabilities() sdriver.DriverCaps {
	return sd.capabilities
}

func (sd *ScrcpyDriver) MediaMeta() sdriver.MediaMeta {
	sd.cacheMutex.RLock()
	defer sd.cacheMutex.RUnlock()
	return sd.mediaMeta
}

func (sd *ScrcpyDriver) Done() <-chan struct{} { return sd.ctx.Done() }

func (sd *ScrcpyDriver) Stop() {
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
	sd.stopLocalServer()
}

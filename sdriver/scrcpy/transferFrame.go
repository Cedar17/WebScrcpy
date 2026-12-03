package scrcpy

import (
	"encoding/binary"
	"io"
	"log"

	"webscrcpy/sdriver"
)

type ScrcpyFrameHeader struct {
	IsConfig   bool
	IsKeyFrame bool
	PTS        uint64
	Size       uint32
}

func (da *ScrcpyDriver) convertVideoFrame() {
	var headerBuf [12]byte
	header := ScrcpyFrameHeader{}
	var scratch []byte

	for {
		// read frame header
		if _, err := io.ReadFull(da.videoConn, headerBuf[:]); err != nil {
			log.Println("Failed to read scrcpy frame header:", err)
			da.markDead("视频流中断")
			return
		}

		// check if it's a session packet (MSB == 1)
		if (headerBuf[0] & 0x80) != 0 {
			width := binary.BigEndian.Uint32(headerBuf[4:8])
			height := binary.BigEndian.Uint32(headerBuf[8:12])
			log.Printf("Received session packet, new size: %dx%d", width, height)
			da.cacheMutex.Lock()
			da.updateSize(width, height)
			da.cacheMutex.Unlock()
			continue
		}

		readScrcpyFrameHeader(headerBuf[:], &header)

		frameSize := int(header.Size)

		if frameSize > 20*1024*1024 {
			da.markDead("视频帧过大")
			return
		}
		if cap(scratch) < frameSize {
			scratch = make([]byte, frameSize)
		}
		payloadBuf := scratch[:frameSize]

		if _, err := io.ReadFull(da.videoConn, payloadBuf); err != nil {
			log.Println("Failed to read video frame payload:", err)
			da.markDead("视频流中断")
			return
		}

		frame := da.videoFrame(payloadBuf, header)
		if len(frame.Data) > 0 {
			da.sendVideo(frame)
		}
	}
}

func (da *ScrcpyDriver) convertAudioFrame() {
	var headerBuf [12]byte
	header := ScrcpyFrameHeader{}
	for {
		// read frame header
		if _, err := io.ReadFull(da.audioConn, headerBuf[:]); err != nil {
			log.Println("Failed to read scrcpy audio frame header:", err)
			da.markDead("音频流中断")
			return
		}
		readScrcpyFrameHeader(headerBuf[:], &header)
		frameSize := int(header.Size)
		if frameSize > 4*1024*1024 {
			da.markDead("音频帧过大")
			return
		}
		payloadBuf := make([]byte, frameSize)

		// read frame payload
		if _, err := io.ReadFull(da.audioConn, payloadBuf); err != nil {
			da.markDead("音频流中断")
			return
		}
		select {
		case da.AudioChan <- sdriver.AVBox{Data: payloadBuf, PTS: header.PTS, NoDuration: header.IsConfig}:
		case <-da.Done():
			return
		}

	}
}

func (da *ScrcpyDriver) transferControlMsg() {
	header := make([]byte, 5) // Type (1) + Length (4)
	for {
		_, err := io.ReadFull(da.controlConn, header)
		if err != nil {
			log.Println("Control connection read error:", err)
			da.markDead("控制通道中断")
			return
		}

		msgType := header[0]
		length := binary.BigEndian.Uint32(header[1:])

		switch msgType {
		case DEVICE_MSG_TYPE_CLIPBOARD:
			content := make([]byte, length)
			_, err := io.ReadFull(da.controlConn, content)
			if err != nil {
				log.Println("Control connection read content error:", err)
				return
			}
			select {
			case da.ControlChan <- sdriver.ReceiveClipboardEvent{Content: content}:
			case <-da.Done():
				return
			}
		default:
			// Skip unknown message
			if length > 0 {
				io.CopyN(io.Discard, da.controlConn, int64(length))
			}
		}
	}
}

func (da *ScrcpyDriver) sendVideo(frame sdriver.AVBox) {
	select {
	case da.VideoChan <- frame:
	case <-da.Done():
	}
}

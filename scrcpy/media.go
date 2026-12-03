package scrcpy

import (

	"io"
	"log"

)

type ScrcpyFrameHeader struct {
	IsConfig   bool
	IsKeyFrame bool
	PTS        uint64
	Size       uint32
}

func (da *Session) convertVideoFrame() {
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

		// Session packets carry dimensions; the browser uses the decoded video size.
		if headerBuf[0]&0x80 != 0 {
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

func (da *Session) convertAudioFrame() {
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
		case da.AudioChan <- Frame{Data: payloadBuf, PTS: header.PTS, NoDuration: header.IsConfig}:
		case <-da.Done():
			return
		}

	}
}

func (da *Session) transferControlMsg() {
	defer da.markDead("控制通道中断")
	for {
		var kind [1]byte
		if _, err := io.ReadFull(da.controlConn, kind[:]); err != nil {
			return
		}
		switch kind[0] {
		case 0: // clipboard: uint32 length, UTF-8 text
			var size [4]byte
			if _, err := io.ReadFull(da.controlConn, size[:]); err != nil {
				return
			}
			length := binary.BigEndian.Uint32(size[:])
			if length > 1024*1024 {
				return
			}
			content := make([]byte, int(length)+1)
			content[0] = 0x17 // browser clipboard feedback
			if _, err := io.ReadFull(da.controlConn, content[1:]); err != nil {
				return
			}
			select {
			case da.ControlChan <- content:
			case <-da.Done():
				return
			}
		case 1: // clipboard acknowledgement: uint64 sequence
			if _, err := io.CopyN(io.Discard, da.controlConn, 8); err != nil {
				return
			}
		case 2: // UHID output: uint16 id, uint16 length, bytes
			var header [4]byte
			if _, err := io.ReadFull(da.controlConn, header[:]); err != nil {
				return
			}
			if _, err := io.CopyN(io.Discard, da.controlConn, int64(binary.BigEndian.Uint16(header[2:]))); err != nil {
				return
			}
		default:
			log.Printf("Unknown scrcpy device message: %d", kind[0])
			return
		}
	}
}

func (da *Session) sendVideo(frame Frame) {
	select {
	case da.VideoChan <- frame:
	case <-da.Done():
	}
}

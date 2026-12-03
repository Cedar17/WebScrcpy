package scrcpy

import (
	"bytes"
	"encoding/binary"
	"io"
	"log"
)

// Frame owns its media payload; the consumer may retain it.
type Frame struct {
	Data []byte
	PTS uint64
	KeyFrame bool
	NoDuration bool
}

type ScrcpyFrameHeader struct {
	IsConfig   bool
	IsKeyFrame bool
	PTS        uint64
	Size       uint32
}

func (da *Session) convertVideoFrame(send func(Frame) bool) {
	var headerBuf [12]byte
	header := ScrcpyFrameHeader{}
	var scratch []byte
	ready := false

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
		ready = ready || frame.KeyFrame
		if ready && !frame.NoDuration && len(frame.Data) > 0 && !send(frame) {
			return
		}
	}
}

func (da *Session) convertAudioFrame(send func(Frame) bool) {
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
		if len(payloadBuf) > 0 && !send(Frame{Data: payloadBuf, PTS: header.PTS, NoDuration: header.IsConfig}) {
			return
		}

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

var startCode = []byte{0, 0, 0, 1}

type videoCache struct {
	params [3][]byte // VPS (HEVC only), SPS, PPS
	pending bool
}

// annexB walks NAL units with either a three- or four-byte start code.
func annexB(data []byte) func(func([]byte) bool) {
	return func(yield func([]byte) bool) {
		delimiter := []byte{0, 0, 1}
		index := bytes.Index(data, delimiter)
		for index >= 0 {
			data = data[index+3:]
			index = bytes.Index(data, delimiter)
			end := len(data)
			if index >= 0 {
				end = index
				if end > 0 && data[end-1] == 0 {
					end--
				}
			}
			if end > 0 && !yield(data[:end]) {
				return
			}
		}
	}
}

func (da *Session) videoFrame(payload []byte, header ScrcpyFrameHeader) Frame {
	frame := Frame{PTS: header.PTS, NoDuration: header.IsConfig}
	hevc := da.mediaMeta.VideoCodec == "h265"
	for nal := range annexB(payload) {
		var slot int
		if hevc {
			typ := nal[0] >> 1 & 63
			if header.IsKeyFrame && (typ == 35 || typ == 39 || typ == 40) {
				continue // HEVC AUD / SEI
			}
			slot = int(typ) - 32
			frame.KeyFrame = frame.KeyFrame || typ >= 16 && typ <= 21
		} else {
			typ := nal[0] & 31
			if header.IsKeyFrame && (typ == 6 || typ == 9) {
				continue // AVC SEI / AUD
			}
			slot = -1
			if typ == 7 || typ == 8 {
				slot = int(typ) - 6 // AVC SPS and PPS occupy slots 1 and 2.
			}
			frame.KeyFrame = frame.KeyFrame || typ == 5
		}

		if slot >= 0 && slot < len(da.cache.params) {
			if !bytes.Equal(da.cache.params[slot], nal) {
				da.cache.params[slot] = bytes.Clone(nal)
				da.cache.pending = true
			}
			continue
		}
		frame.Data = append(frame.Data, startCode...)
		frame.Data = append(frame.Data, nal...)
	}
	frame.NoDuration = frame.NoDuration || len(frame.Data) == 0
	if frame.NoDuration {
		da.cache.pending = true
	}
	if frame.KeyFrame || da.cache.pending {
		var params []byte
		for _, nal := range da.cache.params {
			if len(nal) > 0 {
				params = append(params, startCode...)
				params = append(params, nal...)
			}
		}
		frame.Data = append(params, frame.Data...)
	}
	if frame.KeyFrame {
		frame.NoDuration = false
	}
	if !frame.NoDuration {
		da.cache.pending = false
	}
	return frame
}


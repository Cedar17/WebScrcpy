package scrcpy

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"log"
)

// Frame owns its media payload; the consumer may retain it.
type Frame struct {
	Data       []byte
	PTS        uint64
	KeyFrame   bool
	NoDuration bool
}

type ScrcpyFrameHeader struct {
	IsConfig   bool
	IsKeyFrame bool
	PTS        uint64
}

func (s *Session) convertVideoFrame(send func(Frame) bool) {
	var scratch []byte
	ready := false
	for {
		header, payload, err := readMediaPacket(s.videoConn, scratch, true)
		if err != nil {
			log.Printf("[scrcpy] video: %v", err)
			s.markDead("视频流中断")
			return
		}
		scratch = payload
		frame := s.videoFrame(payload, header)
		ready = ready || frame.KeyFrame
		if ready && !frame.NoDuration && !send(frame) {
			return
		}
	}
}

func (s *Session) convertAudioFrame(send func(Frame) bool) {
	for {
		header, payload, err := readMediaPacket(s.audioConn, nil, false)
		if err != nil {
			log.Printf("[scrcpy] audio: %v", err)
			s.markDead("音频流中断")
			return
		}
		if len(payload) > 0 && !send(Frame{Data: payload, PTS: header.PTS, NoDuration: header.IsConfig}) {
			return
		}
	}
}

// Video assembly may reuse its input buffer. Audio transfers the freshly
// allocated payload directly to the WebSocket queue.
func readMediaPacket(r io.Reader, buffer []byte, video bool) (ScrcpyFrameHeader, []byte, error) {
	var raw [12]byte
	for {
		if _, err := io.ReadFull(r, raw[:]); err != nil {
			return ScrcpyFrameHeader{}, nil, err
		}
		// Video session packets carry dimensions in the header itself.
		// The browser gets dimensions from the decoder.
		if !video || raw[0]&0x80 == 0 {
			break
		}
	}
	header := ScrcpyFrameHeader{
		IsConfig:   raw[0]&0x40 != 0,
		IsKeyFrame: raw[0]&0x20 != 0,
		PTS:        binary.BigEndian.Uint64(raw[:8]) & 0x1FFFFFFFFFFFFFFF,
	}
	limit := uint32(4 * 1024 * 1024)
	if video {
		limit = 20 * 1024 * 1024
	}
	size := binary.BigEndian.Uint32(raw[8:])
	if size > limit {
		return header, nil, fmt.Errorf("media payload exceeds limit: %d bytes", size)
	}
	if cap(buffer) < int(size) {
		buffer = make([]byte, size)
	}
	payload := buffer[:size]
	_, err := io.ReadFull(r, payload)
	return header, payload, err
}

var startCode = []byte{0, 0, 0, 1}

type videoCache struct {
	params  [3][]byte // VPS (HEVC only), SPS, PPS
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

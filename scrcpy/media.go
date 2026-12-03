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
	ready := false
	for {
		header, payload, err := readMediaPacket(s.videoConn, true)
		if err != nil {
			log.Printf("[scrcpy] video: %v", err)
			s.markDead("视频流中断")
			return
		}
		frame := s.videoFrame(payload, header)
		ready = ready || frame.KeyFrame
		if ready && !frame.NoDuration && !send(frame) {
			return
		}
	}
}

func (s *Session) convertAudioFrame(send func(Frame) bool) {
	for {
		header, payload, err := readMediaPacket(s.audioConn, false)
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

// A media packet owns its payload all the way to the WebSocket writer.
func readMediaPacket(r io.Reader, video bool) (ScrcpyFrameHeader, []byte, error) {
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
	payload := make([]byte, size)
	_, err := io.ReadFull(r, payload)
	return header, payload, err
}

var startCode = []byte{0, 0, 0, 1}

type videoCache struct {
	params  [3][]byte // VPS (HEVC only), SPS, PPS
	pending bool
}

// annexB returns the original Annex B unit and its NAL payload.
func annexB(data []byte) func(func([]byte, []byte) bool) {
	return func(yield func([]byte, []byte) bool) {
		delimiter := []byte{0, 0, 1}
		start := bytes.Index(data, delimiter)
		if start < 0 {
			return
		}
		prefix := start
		if prefix > 0 && data[prefix-1] == 0 {
			prefix--
		}
		for start >= 0 {
			nalStart := start + len(delimiter)
			next := bytes.Index(data[nalStart:], delimiter)
			end := len(data)
			if next >= 0 {
				next += nalStart
				end = next
				if end > nalStart && data[end-1] == 0 {
					end--
				}
			}
			if end > nalStart && !yield(data[prefix:end], data[nalStart:end]) {
				return
			}
			start, prefix = next, end
		}
	}
}

func (da *Session) videoFrame(payload []byte, header ScrcpyFrameHeader) Frame {
	frame := Frame{Data: payload[:0], PTS: header.PTS, NoDuration: header.IsConfig}
	hevc := da.mediaMeta.VideoCodec == "h265"
	for unit, nal := range annexB(payload) {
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
		// Compact into the owned packet. An ordinary frame needs no new buffer.
		frame.Data = append(frame.Data, unit...)
	}
	frame.NoDuration = frame.NoDuration || len(frame.Data) == 0
	if frame.NoDuration && !frame.KeyFrame {
		da.cache.pending = true
		frame.Data = nil
		return frame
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

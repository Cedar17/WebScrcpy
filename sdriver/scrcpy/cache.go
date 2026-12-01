package scrcpy

import (
	"bytes"

	"webscrcpy/sdriver"
)

var startCode = []byte{0, 0, 0, 1}

type videoCache struct {
	params [3][]byte // VPS (HEVC only), SPS, PPS
	key    sdriver.AVBox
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

func (da *ScrcpyDriver) videoFrame(payload []byte, header ScrcpyFrameHeader) sdriver.AVBox {
	da.cacheMutex.Lock()
	defer da.cacheMutex.Unlock()

	frame := sdriver.AVBox{PTS: header.PTS, NoDuration: header.IsConfig}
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
				da.cache.key = sdriver.AVBox{}
				if slot == 1 {
					da.updateVideoMetaFromSPS(nal, da.mediaMeta.VideoCodec)
				}
			}
			continue
		}
		frame.Data = append(frame.Data, startCode...)
		frame.Data = append(frame.Data, nal...)
	}
	frame.NoDuration = frame.NoDuration || len(frame.Data) == 0
	if frame.KeyFrame || frame.NoDuration {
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
		da.cache.key = frame
	}
	return frame
}

func (da *ScrcpyDriver) CachedKeyFrame() sdriver.AVBox {
	da.cacheMutex.RLock()
	defer da.cacheMutex.RUnlock()
	return da.cache.key
}

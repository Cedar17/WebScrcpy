package scrcpy

import (
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"time"
)

// Only the scrcpy control messages implemented by our browser are accepted.
// Exact length checks prevent a truncated or concatenated packet from
// desynchronizing the native control socket.
func validateControl(p []byte) error {
	if len(p) == 0 {
		return fmt.Errorf("empty control packet")
	}
	n := len(p)
	valid := false
	switch p[0] {
	case 0: // inject keycode
		valid = n == 14 && p[1] <= 1
	case 2: // inject touch
		valid = n == 32 && p[1] <= 3 && binary.BigEndian.Uint16(p[18:20]) != 0 && binary.BigEndian.Uint16(p[20:22]) != 0
	case 3: // inject scroll
		valid = n == 21 && binary.BigEndian.Uint16(p[9:11]) != 0 && binary.BigEndian.Uint16(p[11:13]) != 0
	case 8: // get clipboard
		valid = n == 2 && p[1] <= 2
	case 9: // set clipboard
		valid = n >= 14 && p[9] <= 1 && uint64(binary.BigEndian.Uint32(p[10:14])) == uint64(n-14)
	case 11, 17: // rotate, reset video
		valid = n == 1
	case 12: // UHID create
		if n >= 10 {
			offset := 8 + int(p[7])
			valid = n >= offset+2 && int(binary.BigEndian.Uint16(p[offset:offset+2])) == n-offset-2
		}
	case 13: // UHID input
		valid = n >= 5 && int(binary.BigEndian.Uint16(p[3:5])) == n-5
	case 14: // UHID destroy
		valid = n == 3
	}
	if !valid {
		return fmt.Errorf("invalid or unsupported scrcpy control packet: type=%d length=%d", p[0], n)
	}
	return nil
}

// WriteControl has exactly one caller at a time: the active WebSocket reader.
func (d *Session) WriteControl(p []byte) error {
	if err := validateControl(p); err != nil {
		return err
	}
	if d.controlConn == nil {
		return fmt.Errorf("control disabled")
	}
	_ = d.controlConn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	n, err := d.controlConn.Write(p)
	if err == nil && n != len(p) {
		err = io.ErrShortWrite
	}
	if err != nil {
		d.markDead("控制通道写入失败")
	}
	return err
}

func (d *Session) KeyFrameRequest() error {
	if d.controlConn == nil {
		return nil
	}
	return d.WriteControl([]byte{17})
}

func (da *Session) transferControlMsg(clipboard func(string) bool) {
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
			content := make([]byte, int(length))
			if _, err := io.ReadFull(da.controlConn, content); err != nil {
				return
			}
			if !clipboard(string(content)) {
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


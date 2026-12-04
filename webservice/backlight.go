package webservice

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// Access sysfs directly: the Go service is already root. The snapshot is
// persisted before writes so a later service start can recover after a kill.
type backlightState struct {
	pattern  string
	snapshot string
	saved    map[string]string
	isOff    bool
}

func (b *backlightState) persist() error {
	if len(b.saved) == 0 {
		if err := os.Remove(b.snapshot); err != nil && !os.IsNotExist(err) {
			return err
		}
		return nil
	}
	data, err := json.Marshal(b.saved)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(b.snapshot), ".backlight-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	err = errors.Join(err, tmp.Close())
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), b.snapshot)
}

func (b *backlightState) recover() error {
	data, err := os.ReadFile(b.snapshot)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	var saved map[string]string
	if err := json.Unmarshal(data, &saved); err != nil {
		return err
	}
	b.saved = saved
	return b.restore()
}

func (b *backlightState) off() error {
	if b.isOff {
		return nil
	}
	if len(b.saved) != 0 {
		if err := b.restore(); err != nil {
			return err
		}
	}
	paths, err := filepath.Glob(b.pattern)
	if err != nil {
		return err
	}
	b.saved = make(map[string]string)
	for _, path := range paths {
		value, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		brightness := strings.TrimSpace(string(value))
		n, err := strconv.Atoi(brightness)
		if err == nil && n > 0 {
			b.saved[path] = brightness
		}
	}
	if len(b.saved) == 0 {
		return fmt.Errorf("no lit backlight nodes found")
	}
	if err := b.persist(); err != nil {
		b.saved = nil
		return err
	}
	for path := range b.saved {
		if err := os.WriteFile(path, []byte("0"), 0); err != nil {
			return errors.Join(err, b.restore())
		}
	}
	b.isOff = true
	return nil
}

func (b *backlightState) restore() error {
	b.isOff = false
	var result error
	// Only restore current sysfs backlight paths, never arbitrary snapshot paths.
	paths, err := filepath.Glob(b.pattern)
	if err != nil {
		return err
	}
	for path, value := range b.saved {
		allowed := slices.Contains(paths, path)
		n, err := strconv.Atoi(value)
		if !allowed || err != nil || n <= 0 {
			delete(b.saved, path)
			continue
		}
		if err := os.WriteFile(path, []byte(value), 0); err != nil {
			result = errors.Join(result, err)
		} else {
			delete(b.saved, path)
		}
	}
	return errors.Join(result, b.persist())
}

func (b *backlightState) status() string {
	if b.isOff {
		return "off"
	}
	if len(b.saved) != 0 {
		return "pending"
	}
	return "on"
}

func (b *backlightState) setOff(off bool) error {
	if off {
		return b.off()
	}
	return b.restore()
}

package scrcpy

import (
	"context"
	"fmt"
	"log"
	"net"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	workDir        = "/data/local/tmp/webscrcpy"
	serverPath     = workDir + "/scrcpy-server"
	uhidDevice     = "/dev/uhid"
	aidUHID        = 3011
	connectTimeout = 15 * time.Second
)

// Install extracts the bundled server once, before accepting requests.
func Install() error { return os.WriteFile(serverPath, scrcpyServerData, 0644) }

// The server accepts every enabled socket before sending metadata.
func dialLocal(ctx context.Context, name string) (net.Conn, error) {
	var dialer net.Dialer
	for {
		conn, err := dialer.DialContext(ctx, "unix", "@"+name)
		if err == nil {
			return conn, nil
		}
		select {
		case <-ctx.Done():
			return nil, fmt.Errorf("connecting to %s: %w", name, ctx.Err())
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// appProcessPath returns the app_process binary on the device.
func appProcessPath() string {
	if _, err := os.Stat("/system/bin/app_process64"); err == nil {
		return "/system/bin/app_process64"
	}
	return "/system/bin/app_process"
}

// shellQuote single-quotes a value for /system/bin/sh.
func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

// ART on Android 16 requires the classpath environment set through the shell.
func serverCommand(ctx context.Context, args ...string) *exec.Cmd {
	argv := append([]string{"/", "com.genymobile.scrcpy.Server", scrcpyVersion}, args...)
	for i, a := range argv {
		argv[i] = shellQuote(a)
	}
	command := fmt.Sprintf("CLASSPATH=%s ANDROID_ROOT=/system ANDROID_DATA=/data TMPDIR=%s exec %s %s",
		shellQuote(serverPath), workDir, appProcessPath(), strings.Join(argv, " "))
	cmd := exec.CommandContext(ctx, "/system/bin/sh", "-c", command)
	cmd.Dir = workDir
	cmd.SysProcAttr = localSysProcAttr()
	return cmd
}

// Preserve supplementary groups after scrcpy drops to the shell uid.
func localSysProcAttr() *syscall.SysProcAttr {
	groups := []uint32{0}
	if current, err := os.Getgroups(); err == nil {
		for _, g := range current {
			if !slices.Contains(groups, uint32(g)) {
				groups = append(groups, uint32(g))
			}
		}
	}
	gid := uint32(aidUHID)
	if fi, err := os.Stat(uhidDevice); err == nil {
		if st := fi.Sys().(*syscall.Stat_t); st.Gid != 0 {
			gid = st.Gid
		}
	}
	if !slices.Contains(groups, gid) {
		groups = append(groups, gid)
	}
	return &syscall.SysProcAttr{Credential: &syscall.Credential{Groups: groups}}
}

func (s *Session) startLocalScrcpyServer(args []string) error {
	cmd := serverCommand(s.ctx, args...)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start scrcpy server failed: %v", err)
	}
	s.localServerDone = make(chan struct{})

	go func() {
		defer close(s.localServerDone)
		err := cmd.Wait()
		if err != nil {
			log.Printf("[scrcpy] local scrcpy server exited: %v", err)
		} else {
			log.Println("[scrcpy] local scrcpy server exited normally")
		}
		s.markDead("scrcpy server 已退出")
	}()

	return nil
}

type VideoEncoder struct {
	Name  string `json:"name"`
	Codec string `json:"codec"`
}

type encoderList struct {
	video []VideoEncoder
	opus  bool
	known bool
}

func parseEncoderList(output string) encoderList {
	result := encoderList{video: []VideoEncoder{}, known: strings.Contains(output, "List of audio encoders:")}
	for line := range strings.SplitSeq(output, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		if name, ok := strings.CutPrefix(fields[1], "--video-encoder="); ok && strings.HasPrefix(fields[0], "--video-codec=") {
			name = strings.Trim(name, "'\"")
			encoder := VideoEncoder{Name: name, Codec: strings.TrimPrefix(fields[0], "--video-codec=")}
			if !slices.Contains(result.video, encoder) {
				result.video = append(result.video, encoder)
			}
		}
		if fields[0] == "--audio-codec=opus" && strings.HasPrefix(fields[1], "--audio-encoder=") {
			result.opus = true
		}
	}
	return result
}

var encoderMu sync.Mutex
var cachedEncoders *encoderList

func localEncoders(parent context.Context) encoderList {
	encoderMu.Lock()
	defer encoderMu.Unlock()
	if cachedEncoders != nil {
		return *cachedEncoders
	}
	ctx, cancel := context.WithTimeout(parent, 4*time.Second)
	defer cancel()
	output, err := serverCommand(ctx, "list_encoders=true").CombinedOutput()
	if err == nil {
		list := parseEncoderList(string(output))
		if list.known || len(list.video) != 0 {
			cachedEncoders = &list
			return list
		}
		err = fmt.Errorf("empty encoder list")
	}
	log.Printf("[scrcpy] could not enumerate device encoders: %v", err)
	return encoderList{video: []VideoEncoder{}}
}

func LocalVideoEncoderList(ctx context.Context) []VideoEncoder { return localEncoders(ctx).video }

var LocalDeviceName = sync.OnceValue(func() string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "/system/bin/getprop", "ro.product.model").Output()
	if name := strings.TrimSpace(string(out)); err == nil && name != "" {
		return name
	}
	return "local"
})

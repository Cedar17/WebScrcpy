package scrcpy

// Local Android transport (root, no adb):
//
//   - scrcpy-server is started locally with app_process (webscrcpy is already
//     running as root there, the server drops back to the shell uid itself);
//   - the server is asked for tunnel_forward=true, which makes it create the
//     abstract unix socket "scrcpy_<scid>" and accept the three connections
//     (video, audio, control) on it;
//   - we simply connect to that abstract socket three times.
//
// The three connections carry device metadata, framed media and control messages.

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
	"time"
)

const (
	// workDir is a writable and executable location on the device.
	workDir = "/data/local/tmp/webscrcpy"
	// serverPath is where scrcpy-server is stored on the device.
	serverPath = workDir + "/scrcpy-server"
	// uhidDevice is the uinput/hid device scrcpy uses for virtual input.
	uhidDevice = "/dev/uhid"
	// aidUHID is the Android uid/gid owning the uhid device group.
	aidUHID = 3011

	// connectTimeout is how long we wait for the scrcpy server to
	// create its listener.
	connectTimeout = 15 * time.Second
)

// localServerGroups and the SysProcAttr used to keep the uhid group live in
// platform specific files (local_groups_unix.go / local_groups_other.go):
// syscall.Credential and os.Getgroups only exist on unix, and the on-device
// transport is only meaningful on Linux/Android anyway.

// The APK bundles one immutable JAR for enumeration and capture.
var installMu sync.Mutex
var serverInstalled bool

func installServer() error {
	installMu.Lock()
	defer installMu.Unlock()
	if serverInstalled {
		return nil
	}
	if err := os.MkdirAll(workDir, 0755); err != nil {
		return err
	}
	if err := os.WriteFile(serverPath, scrcpyServerData, 0644); err != nil {
		return err
	}
	serverInstalled = true
	return nil
}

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

// startLocalScrcpyServer runs the scrcpy server on this device.
//
// It is started through /system/bin/sh on purpose: app_process resolves the
// main class from the classpath environment prepared by the shell. Executing
// app_process directly from the Go process makes ART abort with
// ClassNotFoundException: com.genymobile.scrcpy.Server (verified on Android 16).
func serverCommand(ctx context.Context, args ...string) (*exec.Cmd, error) {
	if err := installServer(); err != nil {
		return nil, err
	}
	argv := append([]string{"/", "com.genymobile.scrcpy.Server", scrcpyVersion}, args...)
	for i, a := range argv {
		argv[i] = shellQuote(a)
	}
	command := fmt.Sprintf("CLASSPATH=%s ANDROID_ROOT=/system ANDROID_DATA=/data TMPDIR=%s exec %s %s",
		shellQuote(serverPath), workDir, appProcessPath(), strings.Join(argv, " "))
	cmd := exec.CommandContext(ctx, "/system/bin/sh", "-c", command)
	cmd.Dir = workDir
	if os.Geteuid() == 0 {
		cmd.SysProcAttr = localSysProcAttr(localServerGroups())
	}
	return cmd, nil
}

func (s *Session) startLocalScrcpyServer(args []string) error {
	cmd, err := serverCommand(s.ctx, args...)
	if err != nil {
		return err
	}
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
	cmd, err := serverCommand(ctx, "list_encoders=true")
	if err == nil {
		var output []byte
		output, err = cmd.CombinedOutput()
		if err == nil {
			list := parseEncoderList(string(output))
			if list.known || len(list.video) != 0 {
				cachedEncoders = &list
				return list
			}
			err = fmt.Errorf("empty encoder list")
		}
	}
	log.Printf("[scrcpy] could not enumerate device encoders: %v", err)
	return encoderList{video: []VideoEncoder{}}
}

func LocalVideoEncoderList(ctx context.Context) []VideoEncoder { return localEncoders(ctx).video }

func LocalDeviceName() string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "/system/bin/getprop", "ro.product.model").Output()
	if name := strings.TrimSpace(string(out)); err == nil && name != "" {
		return name
	}
	return "local"
}

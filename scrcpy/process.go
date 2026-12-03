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
	// LOCAL_WORK_DIR is a writable and executable location on the device.
	LOCAL_WORK_DIR = "/data/local/tmp/webscrcpy"
	// LOCAL_SERVER_PATH is where scrcpy-server is stored on the device.
	LOCAL_SERVER_PATH = LOCAL_WORK_DIR + "/scrcpy-server"
	// UHID_DEVICE is the uinput/hid device scrcpy uses for virtual input.
	UHID_DEVICE = "/dev/uhid"
	// AID_UHID is the Android uid/gid owning the uhid device group.
	AID_UHID = 3011

	// LOCAL_CONNECT_TIMEOUT is how long we wait for the scrcpy server to
	// create its listener.
	LOCAL_CONNECT_TIMEOUT = 15 * time.Second
)

// localServerGroups and the SysProcAttr used to keep the uhid group live in
// platform specific files (local_groups_unix.go / local_groups_other.go):
// syscall.Credential and os.Getgroups only exist on unix, and the on-device
// transport is only meaningful on Linux/Android anyway.

// The APK bundles one immutable JAR for enumeration and capture.
var installServer = sync.OnceValue(func() error {
	if err := os.MkdirAll(LOCAL_WORK_DIR, 0755); err != nil {
		return err
	}
	return os.WriteFile(LOCAL_SERVER_PATH, scrcpyServerData, 0644)
})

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
	argv := append([]string{"/", "com.genymobile.scrcpy.Server", SCRCPY_VERSION}, args...)
	for i, a := range argv {
		argv[i] = shellQuote(a)
	}
	command := fmt.Sprintf("CLASSPATH=%s ANDROID_ROOT=/system ANDROID_DATA=/data TMPDIR=%s exec %s %s",
		shellQuote(LOCAL_SERVER_PATH), LOCAL_WORK_DIR, appProcessPath(), strings.Join(argv, " "))
	cmd := exec.CommandContext(ctx, "/system/bin/sh", "-c", command)
	cmd.Dir = LOCAL_WORK_DIR
	if os.Geteuid() == 0 {
		cmd.SysProcAttr = localSysProcAttr(localServerGroups())
	}
	return cmd, nil
}

func (da *Session) startLocalScrcpyServer(args []string) error {
	cmd, err := serverCommand(da.ctx, args...)
	if err != nil {
		return err
	}
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start scrcpy server failed: %v", err)
	}
	da.localServerDone = make(chan struct{})

	go func() {
		defer close(da.localServerDone)
		err := cmd.Wait()
		if err != nil {
			log.Printf("[scrcpy] local scrcpy server exited: %v", err)
		} else {
			log.Println("[scrcpy] local scrcpy server exited normally")
		}
		da.markDead("scrcpy server 已退出")
	}()

	return nil
}

type encoderList struct {
	video []string
	opus  bool
	known bool
}

func parseEncoderList(output string) encoderList {
	result := encoderList{video: []string{}, known: strings.Contains(output, "List of audio encoders:")}
	for line := range strings.SplitSeq(output, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		if name, ok := strings.CutPrefix(fields[1], "--video-encoder="); ok && strings.HasPrefix(fields[0], "--video-codec=") {
			name = strings.Trim(name, "'\"")
			if !slices.Contains(result.video, name) {
				result.video = append(result.video, name)
			}
		}
		if fields[0] == "--audio-codec=opus" && strings.HasPrefix(fields[1], "--audio-encoder=") {
			result.opus = true
		}
	}
	return result
}

var localEncoders = sync.OnceValue(func() encoderList {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	cmd, err := serverCommand(ctx, "list_encoders=true")
	if err == nil {
		var output []byte
		output, err = cmd.CombinedOutput()
		if err == nil {
			return parseEncoderList(string(output))
		}
	}
	log.Printf("[scrcpy] could not enumerate device encoders: %v", err)
	return encoderList{video: []string{}}
})

func LocalVideoEncoderList() []string { return localEncoders().video }

var LocalDeviceName = sync.OnceValue(func() string {
	out, err := exec.Command("/system/bin/getprop", "ro.product.model").Output()
	if name := strings.TrimSpace(string(out)); err == nil && name != "" {
		return name
	}
	return "local"
})

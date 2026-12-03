package webservice

import (
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"sync"
	"time"

	"webscrcpy/scrcpy"
)

type WebMaster struct {
	http.Handler
	closing  bool
	tcpMu    sync.Mutex
	session  *tcpSession
	sessionID uint64
	backlight backlightState
	pin      string
	authMu   sync.Mutex
	sessions map[string]time.Time
	attempts map[string]unlockAttempt
}

func New(staticFS fs.FS, pin string) *WebMaster {
	wm := &WebMaster{pin: pin, sessions: make(map[string]time.Time), attempts: make(map[string]unlockAttempt)}
	wm.backlight = backlightState{pattern: "/sys/class/backlight/*/brightness", snapshot: "/data/local/tmp/webscrcpy/backlight.json"}
	if err := wm.backlight.recover(); err != nil {
		log.Printf("[backlight] recovery failed: %v", err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /static/", http.FileServerFS(staticFS))
	page := func(name string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			http.ServeFileFS(w, r, staticFS, name)
		}
	}
	mux.HandleFunc("GET /unlock", page("unlock.html"))
	mux.HandleFunc("POST /api/unlock", wm.handleUnlock)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("WebScrcpy ready"))
	})
	mux.HandleFunc("GET /{$}", wm.requireAuth(page("console.html"), true))
	mux.HandleFunc("GET /screen", wm.requireAuth(page("screen.html"), true))
	mux.HandleFunc("GET /screen/ws", wm.requireAuth(wm.handleScreenTCP, false))
	mux.HandleFunc("GET /api/local", wm.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"name": scrcpy.LocalDeviceName(),
			"encoders": scrcpy.LocalVideoEncoderList(),
			"defaults": scrcpy.DefaultCaptureConfig(),
		})
	}, false))
	mux.HandleFunc("POST /api/screen/backlight", wm.requireAuth(wm.handleBacklight, false))
	wm.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, r)
	})
	return wm
}

func (wm *WebMaster) Close() {
	wm.tcpMu.Lock()
	defer wm.tcpMu.Unlock()
	wm.closing = true
	if s := wm.session; s != nil {
		s.stop(false)
		wm.session = nil
	}
	wm.restoreBacklight()
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

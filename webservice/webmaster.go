package webservice

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"sync"
	"time"

	"webscrcpy/sdriver/scrcpy"
	sagent "webscrcpy/streamAgent"
)

type WebMaster struct {
	http.Handler
	closing  bool
	tcpMu    sync.Mutex
	session  *tcpSession
	pin      string
	authMu   sync.Mutex
	sessions map[string]time.Time
	attempts map[string]unlockAttempt
}

func New(staticFS fs.FS, pin string) *WebMaster {
	wm := &WebMaster{pin: pin, sessions: make(map[string]time.Time), attempts: make(map[string]unlockAttempt)}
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
	console := wm.requireAuth(page("console.html"), true)
	mux.HandleFunc("GET /{$}", console)
	mux.HandleFunc("GET /console", console)
	mux.HandleFunc("GET /screen", wm.requireAuth(page("screen.html"), true))
	mux.HandleFunc("GET /screen/ws", wm.requireAuth(wm.handleScreenTCP, false))
	mux.HandleFunc("GET /api/local", wm.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"name":     scrcpy.LocalDeviceName(),
			"driver":   scrcpy.ConfigDescription(),
			"playback": sagent.ConfigDescription(),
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
		s.finish()
		s.agent.Close()
		wm.session = nil
	}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

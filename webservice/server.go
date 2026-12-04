package webservice

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	"webscrcpy/scrcpy"
)

type Server struct {
	http.Handler
	closing   bool
	streamMu  sync.Mutex
	session   *streamSession
	backlight backlightState
	pin       string
	authMu    sync.Mutex
	sessions  map[string]time.Time
}

func New(staticFS fs.FS, pin, palette string) *Server {
	return newServer(staticFS, pin, palette, backlightState{pattern: "/sys/class/backlight/*/brightness", snapshot: "/data/local/tmp/webscrcpy/backlight.json"})
}

func newServer(staticFS fs.FS, pin, palette string, backlight backlightState) *Server {
	srv := &Server{pin: pin, sessions: make(map[string]time.Time), backlight: backlight}
	if err := srv.backlight.recover(); err != nil {
		log.Printf("[backlight] recovery failed: %v", err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /static/", http.FileServerFS(staticFS))
	theme := themeCSS(palette)
	mux.HandleFunc("GET /static/theme.css", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
		fmt.Fprint(w, theme)
	})
	page := func(name string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			http.ServeFileFS(w, r, staticFS, name)
		}
	}
	if pin == "" {
		mux.Handle("GET /unlock", http.RedirectHandler("/", http.StatusSeeOther))
	} else {
		mux.HandleFunc("GET /unlock", page("unlock.html"))
		mux.HandleFunc("POST /api/unlock", srv.handleUnlock)
	}
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "WebScrcpy ready %d", os.Getpid())
	})
	mux.HandleFunc("GET /{$}", srv.requireAuth(page("console.html"), true))
	mux.HandleFunc("GET /screen", srv.requireAuth(page("screen.html"), true))
	mux.HandleFunc("GET /screen/ws", srv.handleStream)
	mux.HandleFunc("GET /api/local", srv.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"name":     scrcpy.LocalDeviceName(),
			"encoders": scrcpy.LocalVideoEncoderList(r.Context()),
			"defaults": scrcpy.DefaultCaptureConfig(),
		})
	}, false))
	srv.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, r)
	})
	return srv
}

func (srv *Server) Close() {
	srv.streamMu.Lock()
	srv.closing = true
	session := srv.session
	srv.streamMu.Unlock()
	if session != nil {
		session.cancel(nil)
		<-session.released
	}
	if len(srv.backlight.saved) != 0 {
		if err := srv.backlight.restore(); err != nil {
			log.Printf("[backlight] shutdown recovery failed: %v", err)
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

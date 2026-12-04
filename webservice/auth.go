package webservice

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"time"
)

// A session authorizes new HTTP requests and WebSocket handshakes; established streams are not interrupted.
const sessionLifetime = 2 * time.Hour

type unlockAttempt struct {
	count int
	until time.Time
}

func (wm *Server) authorized(r *http.Request) bool {
	cookie, err := r.Cookie("auth_token")
	if err != nil {
		return false
	}
	wm.authMu.Lock()
	defer wm.authMu.Unlock()
	return time.Now().Before(wm.sessions[cookie.Value])
}

func (wm *Server) requireAuth(next http.HandlerFunc, page bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if wm.authorized(r) {
			next(w, r)
			return
		}
		if page {
			http.Redirect(w, r, "/unlock", http.StatusSeeOther)
			return
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
	}
}

func (wm *Server) handleUnlock(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PIN string `json:"pin"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"result": "error"})
		return
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	now := time.Now()
	wm.authMu.Lock()

	for token, expires := range wm.sessions {
		if !now.Before(expires) {
			delete(wm.sessions, token)
		}
	}
	for client, attempt := range wm.attempts {
		if !now.Before(attempt.until) {
			delete(wm.attempts, client)
		}
	}
	attempt := wm.attempts[ip]
	if attempt.count >= 5 || req.PIN != wm.pin {
		if attempt.count < 5 {
			attempt.count++
			attempt.until = now.Add(10 * time.Minute)
			wm.attempts[ip] = attempt
		}
		wm.authMu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{
			"result": "failed", "leftTries": 5 - attempt.count, "lockUntil": attempt.until,
		})
		return
	}

	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		wm.authMu.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"result": "error"})
		return
	}
	token := hex.EncodeToString(secret[:])
	if previous, err := r.Cookie("auth_token"); err == nil {
		delete(wm.sessions, previous.Value)
	}
	wm.sessions[token] = now.Add(sessionLifetime)
	delete(wm.attempts, ip)
	wm.authMu.Unlock()
	http.SetCookie(w, &http.Cookie{
		Name: "auth_token", Value: token, Path: "/", HttpOnly: true,
		SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil, MaxAge: int(sessionLifetime.Seconds()),
	})
	writeJSON(w, http.StatusOK, map[string]string{"result": "success"})
}

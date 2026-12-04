package webservice

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"time"
)

// A session authorizes new HTTP requests and WebSocket handshakes; established streams are not interrupted.
const sessionLifetime = 2 * time.Hour

func (srv *Server) authorized(r *http.Request) bool {
	cookie, err := r.Cookie("auth_token")
	if err != nil {
		return false
	}
	srv.authMu.Lock()
	defer srv.authMu.Unlock()
	if time.Now().Before(srv.sessions[cookie.Value]) {
		return true
	}
	delete(srv.sessions, cookie.Value)
	return false
}

func (srv *Server) requireAuth(next http.HandlerFunc, page bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if srv.authorized(r) {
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

func (srv *Server) handleUnlock(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PIN string `json:"pin"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	if err := decoder.Decode(&req); err != nil || decoder.Decode(new(any)) != io.EOF {
		writeJSON(w, http.StatusBadRequest, map[string]string{"result": "error"})
		return
	}
	if req.PIN != srv.pin {
		writeJSON(w, http.StatusOK, map[string]string{"result": "failed"})
		return
	}

	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"result": "error"})
		return
	}
	token := hex.EncodeToString(secret[:])
	now := time.Now()
	srv.authMu.Lock()
	for token, expires := range srv.sessions {
		if !now.Before(expires) {
			delete(srv.sessions, token)
		}
	}
	if previous, err := r.Cookie("auth_token"); err == nil {
		delete(srv.sessions, previous.Value)
	}
	srv.sessions[token] = now.Add(sessionLifetime)
	srv.authMu.Unlock()
	http.SetCookie(w, &http.Cookie{
		Name: "auth_token", Value: token, Path: "/", HttpOnly: true,
		SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil, MaxAge: int(sessionLifetime.Seconds()),
	})
	writeJSON(w, http.StatusOK, map[string]string{"result": "success"})
}

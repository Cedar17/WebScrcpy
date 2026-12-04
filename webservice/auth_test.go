package webservice

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func TestPINSession(t *testing.T) {
	wm := newServer(fstest.MapFS{"console.html": {Data: []byte("console")}}, "012345", "", backlightState{})
	defer wm.Close()
	request := func(method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		wm.ServeHTTP(w, r)
		return w
	}
	if w := request("GET", "/", "", nil); w.Code != http.StatusSeeOther {
		t.Fatalf("unauthenticated page: %d", w.Code)
	}
	if w := request("GET", "/screen/ws", "", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated WebSocket: %d", w.Code)
	}
	if w := request("POST", "/api/unlock", `{"pin":"012345"} {}`, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("accepted trailing JSON: %d", w.Code)
	}
	w := request("POST", "/api/unlock", `{"pin":"012345"}`, nil)
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly {
		t.Fatalf("expected HttpOnly session cookie: %v", cookies)
	}
	cookie := cookies[0]
	if w := request("GET", "/", "", cookie); w.Code != http.StatusOK {
		t.Fatalf("authenticated page: %d", w.Code)
	}
	wm.sessions[cookie.Value] = time.Now().Add(-time.Second)
	if w := request("GET", "/screen/ws", "", cookie); w.Code != http.StatusUnauthorized {
		t.Fatalf("expired session: %d", w.Code)
	}
	for i := 0; i < 20; i++ {
		w := request("POST", "/api/unlock", `{"pin":"999999"}`, nil)
		if w.Code != http.StatusOK || len(w.Result().Cookies()) != 0 || strings.TrimSpace(w.Body.String()) != `{"result":"failed"}` {
			t.Fatalf("unlock failure exposed extra details: %s", w.Body.String())
		}
	}
	if w := request("POST", "/api/unlock", `{"pin":"012345"}`, nil); len(w.Result().Cookies()) != 1 {
		t.Fatal("correct PIN must succeed regardless of previous failures")
	}
}

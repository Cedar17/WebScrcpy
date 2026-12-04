package webservice

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/gorilla/websocket"
)

func TestAccessWithoutPIN(t *testing.T) {
	wm := newServer(fstest.MapFS{
		"console.html": {Data: []byte("console")},
		"screen.html":  {Data: []byte("screen")},
	}, "", "", backlightState{})
	defer wm.Close()
	for _, path := range []string{"/", "/screen"} {
		w := httptest.NewRecorder()
		wm.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != http.StatusOK {
			t.Errorf("GET %s: got %d, want %d", path, w.Code, http.StatusOK)
		}
	}
	w := httptest.NewRecorder()
	wm.ServeHTTP(w, httptest.NewRequest("GET", "/unlock", nil))
	if w.Code != http.StatusSeeOther || w.Header().Get("Location") != "/" {
		t.Errorf("old unlock URL did not redirect to the console: %d %s", w.Code, w.Header().Get("Location"))
	}

	server := httptest.NewServer(wm)
	defer server.Close()
	url := "ws" + strings.TrimPrefix(server.URL, "http") + "/screen/ws"
	conn, _, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	if err := conn.WriteJSON(map[string]string{"video_codec": "unsupported", "browser": strings.Repeat("a", 32)}); err != nil {
		t.Fatal(err)
	}
	var response map[string]string
	if err := conn.ReadJSON(&response); err != nil || response["error_code"] != "invalid_config" {
		t.Fatalf("expected request without cookie to reach config validation: %v, %v", response, err)
	}
}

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

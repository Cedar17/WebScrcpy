package webservice

import (
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestThemeCSS(t *testing.T) {
	palette := "121212,1e1f20,2c2e30,4db6ac,2f6e68,ececec,9aa0a6,d98b72"
	srv := newServer(fstest.MapFS{}, "012345", palette, backlightState{})
	defer srv.Close()
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, httptest.NewRequest("GET", "/static/theme.css", nil))
	if w.Code != 200 || w.Header().Get("Content-Type") != "text/css; charset=utf-8" ||
		!strings.Contains(w.Body.String(), "--primary:#4db6ac;") ||
		!strings.Contains(w.Body.String(), "--surface:#121212;") {
		t.Fatalf("theme response: %d %s", w.Code, w.Body.String())
	}
	for _, invalid := range []string{"", "123456", strings.Replace(palette, "4db6ac", "};x{xx", 1)} {
		if themeCSS(invalid) != "" {
			t.Fatalf("accepted invalid palette %q", invalid)
		}
	}
}

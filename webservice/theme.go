package webservice

import (
	"encoding/hex"
	"strings"
)

// The Android service supplies resolved resource colors. Reject malformed
// palettes instead of interpolating arbitrary CSS into an unauthenticated page.
func themeCSS(palette string) string {
	names := [...]string{"surface", "card", "field", "primary", "secondary", "text", "muted", "error"}
	colors := strings.Split(palette, ",")
	if len(colors) != len(names) {
		return ""
	}
	var css strings.Builder
	css.WriteString(":root{")
	for i, color := range colors {
		if len(color) != 6 {
			return ""
		}
		if _, err := hex.DecodeString(color); err != nil {
			return ""
		}
		css.WriteString("--" + names[i] + ":#" + color + ";")
	}
	css.WriteByte('}')
	return css.String()
}

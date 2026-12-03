package webservice

import "testing"

func TestTakeoverPolicy(t *testing.T) {
	for _, tc := range []struct {
		current, incoming string
		explicit, want bool
	}{
		{"a", "b", false, false},
		{"a", "b", true, true},
		{"a", "a", false, true},
	} {
		if got := canTakeover(tc.current, tc.incoming, tc.explicit); got != tc.want {
			t.Fatalf("unexpected takeover policy: %+v", tc)
		}
	}
}

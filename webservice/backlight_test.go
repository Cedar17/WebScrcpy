package webservice

import (
	"os"
	"path/filepath"
	"testing"
)

func TestBacklightSnapshot(t *testing.T) {
	root := t.TempDir()
	node := filepath.Join(root, "brightness")
	snapshot := filepath.Join(root, "saved.json")
	if err := os.WriteFile(node, []byte("123"), 0600); err != nil {
		t.Fatal(err)
	}
	b := backlightState{pattern: node, snapshot: snapshot}
	read := func(want string) {
		t.Helper()
		data, err := os.ReadFile(node)
		if err != nil || string(data) != want {
			t.Fatalf("brightness %q, want %q: %v", data, want, err)
		}
	}
	if err := b.off(); err != nil {
		t.Fatal(err)
	}
	read("0")
	if err := b.off(); err != nil {
		t.Fatal(err)
	}
	read("0")
	restarted := backlightState{pattern: node, snapshot: snapshot}
	if err := restarted.recover(); err != nil {
		t.Fatal(err)
	}
	read("123")
	if _, err := os.Stat(snapshot); !os.IsNotExist(err) {
		t.Fatalf("snapshot not removed: %v", err)
	}
	if err := os.Remove(node); err != nil {
		t.Fatal(err)
	}
	if err := restarted.off(); err == nil {
		t.Fatal("reported success with no backlight node")
	}
}

func TestBacklightPartialRestoreIsNotOff(t *testing.T) {
	root := t.TempDir()
	node := filepath.Join(root, "brightness")
	b := backlightState{pattern: node, snapshot: filepath.Join(root, "saved.json")}
	if err := os.WriteFile(node, []byte("123"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := b.off(); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(node); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(node, 0700); err != nil {
		t.Fatal(err)
	}
	if err := b.restore(); err == nil || b.isOff || len(b.saved) != 1 {
		t.Fatalf("partial recovery: err=%v off=%v saved=%v", err, b.isOff, b.saved)
	}
	if err := b.off(); err == nil {
		t.Fatal("reported success while the recovery was still pending")
	}
	if err := os.Remove(node); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(node, []byte("0"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := b.restore(); err != nil || len(b.saved) != 0 {
		t.Fatalf("restore: %v", err)
	}
	if data, err := os.ReadFile(node); err != nil || string(data) != "123" {
		t.Fatalf("restored brightness %q: %v", data, err)
	}
}

package main

import (
	"os"
	"path/filepath"
	"testing"
)

// The engine remuxes with the ffmpeg and ffprobe beside the service, or on
// the PATH (#1940); without both, the site is told it cannot.
func TestRemuxNeedsFfmpegAndFfprobe(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("PATH", t.TempDir())
	if canRemux(dir) {
		t.Fatal("remuxes without ffmpeg")
	}
	write := func(name string) {
		if err := os.WriteFile(filepath.Join(dir, name+exeSuffix()), []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	write("ffmpeg")
	if canRemux(dir) {
		t.Fatal("remuxes without ffprobe")
	}
	write("ffprobe")
	if !canRemux(dir) {
		t.Fatal("ffmpeg and ffprobe beside the service are not found")
	}
	// On the PATH counts too.
	t.Setenv("PATH", dir)
	if !canRemux(t.TempDir()) {
		t.Fatal("ffmpeg and ffprobe on the PATH are not found")
	}
}

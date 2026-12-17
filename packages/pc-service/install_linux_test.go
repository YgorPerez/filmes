//go:build linux

package main

import (
	"os"
	"path/filepath"
	"testing"
)

// TestInstallAndUninstall installs a build of the service (this test binary
// and a stand-in engine) into a temporary layout, without starting it, and
// removes it again. It registers the start on login for real: on Windows the
// user's Run key, on Linux the XDG autostart entry (under a temporary
// XDG_CONFIG_HOME). CI runs it; set FILMES_MOTOR_INSTALL_TEST=1 to run it
// on a machine of your own.
func TestInstallAndUninstall(t *testing.T) {
	if os.Getenv("FILMES_MOTOR_INSTALL_TEST") != "1" {
		t.Skip("touches the login items; set FILMES_MOTOR_INSTALL_TEST=1")
	}
	self, _ := os.Executable()
	if _, err := os.Stat(filepath.Join(filepath.Dir(self), engineName())); err != nil {
		if err := os.WriteFile(filepath.Join(filepath.Dir(self), engineName()), []byte("engine"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// The build's ffmpeg goes along (#1940).
	ffmpeg := filepath.Join(filepath.Dir(self), "ffmpeg")
	if err := os.WriteFile(ffmpeg, []byte("ffmpeg"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Remove(ffmpeg) })
	root := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(root, "config"))
	l := Layout{Dir: filepath.Join(root, "programs"), Data: filepath.Join(root, "data")}
	if err := Install(l, InstallOptions{}); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{l.Service(), l.Engine(), filepath.Join(l.Dir, "ffmpeg")} {
		if _, err := os.Stat(f); err != nil {
			t.Fatal(err)
		}
	}
	command, err := startCommand()
	if err != nil {
		t.Fatal(err)
	}
	if want := `"` + l.Service() + `" run`; command != want {
		t.Fatalf("starts on login with %q, want %q", command, want)
	}
	if err := Uninstall(l); err != nil {
		t.Fatal(err)
	}
	if _, err := startCommand(); err == nil {
		t.Fatal("still starts on login")
	}
	for _, f := range []string{l.Dir, l.Data} {
		if _, err := os.Stat(f); !os.IsNotExist(err) {
			t.Fatalf("%s left behind", f)
		}
	}
}

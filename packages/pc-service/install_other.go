//go:build !windows && !linux

package main

import (
	"errors"
	"os"
	"path/filepath"
)

const isWindows = false

var errNoInstaller = errors.New("no installer for this system: Windows and Linux only")

func DefaultLayout() Layout {
	home, _ := os.UserHomeDir()
	return Layout{Dir: filepath.Join(home, serviceName), Data: filepath.Join(home, "."+serviceName)}
}

func Uninstall(Layout) error        { return errNoInstaller }
func installCommand([]string) error { return errNoInstaller }
func setup() error                  { return run(nil) }

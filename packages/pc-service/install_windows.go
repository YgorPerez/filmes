package main

import (
	"errors"
	"os"
	"path/filepath"
)

const isWindows = true

// DefaultLayout: the MSI puts the programs in %LOCALAPPDATA%\Programs\
// filmes-motor and writes the user's Run key; the data lives in
// %LOCALAPPDATA%\filmes-motor.
func DefaultLayout() Layout {
	local := os.Getenv("LOCALAPPDATA")
	return Layout{
		Dir:  filepath.Join(local, "Programs", serviceName),
		Data: filepath.Join(local, serviceName),
	}
}

// Uninstall is what the MSI runs before removing the programs: it stops the
// service and removes its data. The MSI removes the files and the Run key.
func Uninstall(l Layout) error {
	stopRunning()
	return os.RemoveAll(l.Data)
}

func installCommand([]string) error {
	return errors.New("on Windows, install with filmes-motor.msi")
}

// setup is the double click on the installed program: it runs.
func setup() error { return run(nil) }

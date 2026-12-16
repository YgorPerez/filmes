package main

import (
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Layout is where an installed service lives, for the person who logs in:
// nothing needs administrator rights, and nothing is shared between users.
// On Windows the MSI (windows/filmes-motor.wxs) installs it; on Linux the
// service installs itself (install_linux.go).
type Layout struct {
	// Dir holds the two executables.
	Dir string
	// Data holds the engine's state and the logs.
	Data string
}

func (l Layout) Service() string { return filepath.Join(l.Dir, serviceName+exeSuffix()) }
func (l Layout) Engine() string  { return filepath.Join(l.Dir, engineName()) }

func engineName() string { return "rivulet-engine" + exeSuffix() }

func exeSuffix() string {
	if isWindows {
		return ".exe"
	}
	return ""
}

func same(a, b string) bool {
	x, errA := os.Stat(a)
	y, errB := os.Stat(b)
	return errA == nil && errB == nil && os.SameFile(x, y)
}

// stopRunning asks a running service to quit and waits until its port is
// free, so its files can be replaced or removed.
func stopRunning() {
	client := http.Client{Timeout: 2 * time.Second}
	base := "http://127.0.0.1:" + strconv.Itoa(DefaultPort)
	res, err := client.Post(base+"/filmes/quit", "text/plain", strings.NewReader(""))
	if err != nil {
		return
	}
	res.Body.Close()
	for range 50 {
		if _, err := client.Get(base + "/filmes"); err != nil {
			// Give the process a moment to release its files.
			time.Sleep(300 * time.Millisecond)
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

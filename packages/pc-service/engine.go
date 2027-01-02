package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

// EngineVersion is the rivulet-engine version beside the service, the one
// pinned in packages/finder/modules/finder-device/android/engine/pin.env (build.sh sets it).
var EngineVersion = "dev"

// Engine keeps rivulet-engine running on a random loopback port, restarting
// it when it exits, until the service stops.
type Engine struct {
	// Binary is the engine's executable, beside the service's.
	Binary string
	// Data holds the engine's state and log; its piece cache stays in memory.
	Data    string
	Origins []string
	// Memory bounds the piece cache: a read-ahead window of half of it per
	// stream. A disk cache would grow to the whole film being played (#1936).
	Memory int64
	base   atomic.Pointer[url.URL]
	// Ready, when set, hears each time the engine starts answering or stops.
	Ready func(bool)
}

// Base is the engine's URL while it answers, or nil.
func (e *Engine) Base() *url.URL { return e.base.Load() }

// Run starts the engine and starts it again after it exits, waiting longer
// after each quick failure, until ctx ends; then it stops the engine.
func (e *Engine) Run(ctx context.Context) {
	wait := time.Second
	for ctx.Err() == nil {
		started := time.Now()
		err := e.once(ctx)
		if ctx.Err() != nil {
			return
		}
		logf("engine exited: %v", err)
		if time.Since(started) > time.Minute {
			wait = time.Second
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = min(wait*2, time.Minute)
	}
}

func (e *Engine) once(ctx context.Context) error {
	port, err := freePort()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(e.Data, 0o700); err != nil {
		return err
	}
	log, err := os.Create(filepath.Join(e.Data, "engine.log"))
	if err != nil {
		return err
	}
	defer log.Close()
	cmd := exec.Command(e.Binary)
	cmd.Env = e.environment(port)
	cmd.Stdout, cmd.Stderr = log, log
	cmd.Dir = e.Data
	hideChild(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	bindChild(cmd)
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()

	base := &url.URL{Scheme: "http", Host: "127.0.0.1:" + strconv.Itoa(port), Path: "/"}
	if gone, err := answers(ctx, base, exited); err != nil {
		if !gone {
			stopChild(cmd, exited)
		}
		return err
	}
	e.set(base)
	defer e.set(nil)
	select {
	case <-ctx.Done():
		stopChild(cmd, exited)
		return ctx.Err()
	case err := <-exited:
		return err
	}
}

func (e *Engine) set(base *url.URL) {
	e.base.Store(base)
	if e.Ready != nil {
		e.Ready(base != nil)
	}
}

func (e *Engine) environment(port int) []string {
	own, _ := os.Executable()
	path := filepath.Dir(own) + string(os.PathListSeparator) + os.Getenv("PATH")
	settings := map[string]string{
		"BIND_ADDRESS": "127.0.0.1",
		"HTTP_PORT":    strconv.Itoa(port),
		"HTTPS_PORT":   "0",
		"APP_PATH":     e.Data,
		// Only the RAM cache is used; this keeps any spill inside our folder.
		"RIVULET_CACHE_ROOT":        filepath.Join(e.Data, "cache"),
		"RIVULET_MEMORY_CACHE_SIZE": strconv.FormatInt(e.Memory, 10),
		"RIVULET_ALLOWED_ORIGINS":   strings.Join(e.Origins, ","),
		// The site removes a torrent when playback closes; a closed tab
		// cannot, so the engine drops it a minute after its last reader.
		"RIVULET_TORRENT_IDLE_TIMEOUT": "60",
		"RIVULET_LOG_LEVEL":            "warn",
		// What a source is asked by (naming.patch, #6101).
		"RIVULET_USER_AGENT": "filmes-motor/" + Version,
		// An ffmpeg beside the service is the one the engine remuxes with.
		"PATH": path,
	}
	env := []string{}
	for _, kv := range os.Environ() {
		name, _, _ := strings.Cut(kv, "=")
		if _, ours := settings[strings.ToUpper(name)]; !ours {
			env = append(env, kv)
		}
	}
	for name, value := range settings {
		env = append(env, name+"="+value)
	}
	return env
}

// answers waits until the engine's /settings answers (nil), it exits (gone),
// or 30 s pass.
func answers(ctx context.Context, base *url.URL, exited <-chan error) (gone bool, err error) {
	client := http.Client{Timeout: 2 * time.Second}
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		res, err := client.Get(base.JoinPath("settings").String())
		if err == nil {
			_, _ = io.Copy(io.Discard, res.Body)
			res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return false, nil
			}
		}
		select {
		case <-ctx.Done():
			return false, ctx.Err()
		case err := <-exited:
			return true, fmt.Errorf("exited before answering: %v", err)
		case <-time.After(100 * time.Millisecond):
		}
	}
	return false, errors.New("did not answer in 30 s")
}

func freePort() (int, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port, nil
}

// stopChild ends the engine: politely where the OS allows, then for good.
func stopChild(cmd *exec.Cmd, exited <-chan error) {
	if interrupt(cmd) == nil {
		select {
		case <-exited:
			return
		case <-time.After(5 * time.Second):
		}
	}
	_ = cmd.Process.Kill()
	<-exited
}

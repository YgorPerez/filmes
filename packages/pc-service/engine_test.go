package main

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

// TestMain doubles as a fake rivulet-engine: Engine runs this test binary
// with FILMES_FAKE_ENGINE set, and it serves /settings on HTTP_PORT, its
// environment on /env, and exits on /exit.
func TestMain(m *testing.M) {
	if os.Getenv("FILMES_FAKE_ENGINE") == "1" {
		fakeEngine()
		return
	}
	os.Exit(m.Run())
}

func fakeEngine() {
	mux := http.NewServeMux()
	mux.HandleFunc("/settings", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{}`)) })
	mux.HandleFunc("/env", func(w http.ResponseWriter, _ *http.Request) {
		env := map[string]string{}
		for _, kv := range os.Environ() {
			k, v, _ := strings.Cut(kv, "=")
			env[strings.ToUpper(k)] = v
		}
		_ = json.NewEncoder(w).Encode(env)
	})
	mux.HandleFunc("/exit", func(http.ResponseWriter, *http.Request) { os.Exit(3) })
	_ = http.ListenAndServe(os.Getenv("BIND_ADDRESS")+":"+os.Getenv("HTTP_PORT"), mux)
}

func until(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for " + what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestTheEngineRunsOnTheLoopbackAndComesBack(t *testing.T) {
	t.Setenv("FILMES_FAKE_ENGINE", "1")
	t.Setenv("HTTP_PORT", "1") // ours must win
	self, _ := os.Executable()
	e := &Engine{Binary: self, Data: t.TempDir(), Origins: []string{site}, Memory: 64 << 20}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		e.Run(ctx)
		close(done)
	}()
	defer func() {
		cancel()
		<-done
	}()

	until(t, "the engine", func() bool { return e.Base() != nil })
	first := e.Base()
	res, err := http.Get(first.JoinPath("env").String())
	if err != nil {
		t.Fatal(err)
	}
	var env map[string]string
	_ = json.NewDecoder(res.Body).Decode(&env)
	res.Body.Close()
	want := map[string]string{
		"BIND_ADDRESS":                 "127.0.0.1",
		"HTTPS_PORT":                   "0",
		"HTTP_PORT":                    first.Port(),
		"RIVULET_MEMORY_CACHE_SIZE":    "67108864",
		"RIVULET_ALLOWED_ORIGINS":      site,
		"RIVULET_TORRENT_IDLE_TIMEOUT": "60",
		"RIVULET_USER_AGENT":           "filmes-motor/" + Version,
		"APP_PATH":                     e.Data,
	}
	for k, v := range want {
		if env[k] != v {
			t.Errorf("%s = %q, want %q", k, env[k], v)
		}
	}

	// It dies; the service starts it again.
	_, _ = http.Get(first.JoinPath("exit").String())
	until(t, "the engine to go", func() bool { return e.Base() == nil })
	until(t, "the engine to come back", func() bool { return e.Base() != nil })
	second := e.Base()

	// The service stops: so does the engine.
	cancel()
	<-done
	if e.Base() != nil {
		t.Fatal("still marked as running")
	}
	client := http.Client{Timeout: time.Second}
	if res, err := client.Get(second.JoinPath("settings").String()); err == nil {
		res.Body.Close()
		t.Fatal("the engine outlived the service")
	}
}

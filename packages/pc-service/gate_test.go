package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

var fixedTime = time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC)

const site = "https://finder.temestudo.cloud"

// engineStub stands in for rivulet-engine: it streams a file by Range and
// answers CORS as the engine does, which the gate must replace.
func engineStub(t *testing.T) *url.URL {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("X-Seen-Origin", r.Header.Get("Origin"))
		w.Header().Set("X-Seen-Host", r.Host)
		http.ServeContent(w, r, "film.mp4", fixedTime, strings.NewReader("0123456789"))
	}))
	t.Cleanup(server.Close)
	base, _ := url.Parse(server.URL + "/")
	return base
}

func gate(engine *url.URL) *Gate {
	return &Gate{
		Port:    DefaultPort,
		Origins: allowedOrigins(""),
		Version: "test",
		Engine:  func() *url.URL { return engine },
	}
}

func request(g *Gate, method, path string, headers map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "http://127.0.0.1:11471"+path, nil)
	for k, v := range headers {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	g.ServeHTTP(w, r)
	return w
}

func TestOurOriginStreamsAFileByRange(t *testing.T) {
	g := gate(engineStub(t))
	w := request(g, "GET", "/abc/0", map[string]string{"Origin": site, "Range": "bytes=2-4", "Sec-Fetch-Site": "cross-site"})
	if w.Code != http.StatusPartialContent || w.Body.String() != "234" {
		t.Fatalf("got %d %q", w.Code, w.Body.String())
	}
	h := w.Header()
	if v := h.Values("Access-Control-Allow-Origin"); len(v) != 1 || v[0] != site {
		t.Fatalf("CORS %v", v)
	}
	if !strings.Contains(h.Get("Access-Control-Expose-Headers"), "Content-Range") {
		t.Fatal("Content-Range not exposed")
	}
	if h.Get("X-Seen-Origin") != "" {
		t.Fatal("the engine saw the browser's Origin")
	}
	if h.Get("X-Seen-Host") != "127.0.0.1:11471" {
		t.Fatalf("the engine saw Host %q, not the gate's", h.Get("X-Seen-Host"))
	}
}

func TestAnotherSiteIsRefused(t *testing.T) {
	g := gate(engineStub(t))
	for _, origin := range []string{"https://web.stremio.com", "https://finder.temestudo.cloud.evil.com", "null", "http://finder.temestudo.cloud"} {
		w := request(g, "GET", "/abc/0", map[string]string{"Origin": origin})
		if w.Code != http.StatusForbidden || w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Errorf("%s: %d", origin, w.Code)
		}
	}
	// A page elsewhere that loads the URL in a plain <video>: no Origin.
	w := request(g, "GET", "/abc/0", map[string]string{"Sec-Fetch-Site": "cross-site"})
	if w.Code != http.StatusForbidden {
		t.Errorf("cross-site without Origin: %d", w.Code)
	}
}

func TestANativePlayerOnThisMachinePlays(t *testing.T) {
	w := request(gate(engineStub(t)), "GET", "/abc/0", nil)
	if w.Code != http.StatusOK || w.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("%d %q", w.Code, w.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestARebindingHostIsRefused(t *testing.T) {
	g := gate(engineStub(t))
	for _, host := range []string{"evil.example:11471", "127.0.0.1:11470", "127.0.0.1", "192.168.0.2:11471"} {
		r := httptest.NewRequest("GET", "http://127.0.0.1:11471/filmes", nil)
		r.Host = host
		r.Header.Set("Origin", site)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != http.StatusForbidden {
			t.Errorf("%s: %d", host, w.Code)
		}
	}
	for _, host := range []string{"localhost:11471", "[::1]:11471"} {
		r := httptest.NewRequest("GET", "http://127.0.0.1:11471/filmes", nil)
		r.Host = host
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Errorf("%s: %d", host, w.Code)
		}
	}
}

func TestPrivateNetworkPreflight(t *testing.T) {
	g := gate(nil)
	w := request(g, "OPTIONS", "/abc/create", map[string]string{
		"Origin":                                 site,
		"Access-Control-Request-Method":          "POST",
		"Access-Control-Request-Headers":         "content-type",
		"Access-Control-Request-Private-Network": "true",
	})
	h := w.Header()
	if w.Code != http.StatusNoContent || h.Get("Access-Control-Allow-Private-Network") != "true" ||
		h.Get("Access-Control-Allow-Origin") != site || h.Get("Access-Control-Allow-Headers") != "content-type" ||
		!strings.Contains(h.Get("Access-Control-Allow-Methods"), "POST") {
		t.Fatalf("%d %v", w.Code, h)
	}
	w = request(g, "OPTIONS", "/abc/create", map[string]string{
		"Origin": "https://evil.example", "Access-Control-Request-Private-Network": "true",
	})
	if w.Code != http.StatusForbidden || w.Header().Get("Access-Control-Allow-Private-Network") != "" {
		t.Fatalf("foreign preflight: %d", w.Code)
	}
}

func TestStatusTellsTheSiteTheServiceIsHere(t *testing.T) {
	var engine *url.URL
	g := gate(nil)
	g.Engine = func() *url.URL { return engine }
	read := func() Status {
		w := request(g, "GET", "/filmes", map[string]string{"Origin": site})
		var s Status
		_ = json.NewDecoder(w.Body).Decode(&s)
		if w.Header().Get("Access-Control-Allow-Origin") != site {
			t.Fatal("status without CORS")
		}
		return s
	}
	if s := read(); s.Service != "filmes-motor" || s.Ready {
		t.Fatalf("%+v", s)
	}
	if w := request(g, "GET", "/abc/0", map[string]string{"Origin": site}); w.Code != http.StatusServiceUnavailable {
		t.Fatalf("engine down: %d", w.Code)
	}
	engine = engineStub(t)
	if s := read(); !s.Ready || s.Remux {
		t.Fatalf("%+v", s)
	}
	// With ffmpeg beside it, the site sends it what a browser cannot open.
	g.Remux = true
	if s := read(); !s.Remux {
		t.Fatalf("%+v", s)
	}
}

func TestTheSiteMayEndARemuxSession(t *testing.T) {
	w := request(gate(engineStub(t)), "OPTIONS", "/hlsv2/abc", map[string]string{
		"Origin":                        site,
		"Access-Control-Request-Method": "DELETE",
	})
	if !strings.Contains(w.Header().Get("Access-Control-Allow-Methods"), "DELETE") {
		t.Fatalf("methods %q", w.Header().Get("Access-Control-Allow-Methods"))
	}
}

func TestOnlyALocalProcessStopsTheService(t *testing.T) {
	quits := 0
	done := make(chan struct{}, 2)
	g := gate(nil)
	g.Quit = func() { quits++; done <- struct{}{} }
	if w := request(g, "POST", "/filmes/quit", map[string]string{"Origin": site}); w.Code != http.StatusNotFound {
		t.Fatalf("from the site: %d", w.Code)
	}
	if w := request(g, "POST", "/filmes/quit", nil); w.Code != http.StatusNoContent {
		t.Fatalf("local: %d", w.Code)
	}
	<-done
	if quits != 1 {
		t.Fatal(quits)
	}
}

func TestAllowedOrigins(t *testing.T) {
	got := allowedOrigins(" http://localhost:3000/ ,,")
	if !got[site] || !got["http://localhost:3000"] || len(got) != 2 {
		t.Fatal(got)
	}
}

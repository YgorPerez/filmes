package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// house is a Motor on a network with one TV, and the page that asks it.
type house struct {
	t      *testing.T
	tv     *fakeTV
	tvs    *TVs
	server *httptest.Server
	found  []NearTV
}

func newHouse(t *testing.T) *house {
	t.Helper()
	h := &house{t: t, tv: newFakeTV(t), found: []NearTV{{Name: "Sala", Host: "127.0.0.1"}}}
	h.tvs = &TVs{
		File: filepath.Join(t.TempDir(), "tvs.json"), App: finderApp, Ports: h.tv.ports(),
		SearchTime: 50 * time.Millisecond, Again: time.Millisecond,
		Search: func(ctx context.Context, found func(NearTV)) error {
			for _, tv := range h.found {
				found(tv)
			}
			<-ctx.Done()
			return nil
		},
	}
	h.server = httptest.NewServer(h.tvs)
	t.Cleanup(h.server.Close)
	return h
}

// page is one tab of Finder.
type page struct {
	h       *house
	session string
	frames  *bufio.Scanner
	close   func()
}

func (h *house) open() *page {
	h.t.Helper()
	ctx, cancel := context.WithCancel(h.t.Context())
	h.t.Cleanup(cancel)
	r, _ := http.NewRequestWithContext(ctx, "GET", h.server.URL+tvsPath, nil)
	r.Header.Set("Origin", site)
	res, err := h.server.Client().Do(r)
	if err != nil {
		h.t.Fatal(err)
	}
	p := &page{h: h, frames: bufio.NewScanner(res.Body), close: cancel}
	p.session = p.next("session")["session"].(string)
	return p
}

// next is the page's next frame, which must be of this type.
func (p *page) next(kind string) map[string]any {
	p.h.t.Helper()
	if !p.frames.Scan() {
		p.h.t.Fatalf("the stream ended before %q", kind)
	}
	var f map[string]any
	if err := json.Unmarshal(p.frames.Bytes(), &f); err != nil {
		p.h.t.Fatal(err)
	}
	if f["type"] != kind {
		p.h.t.Fatalf("got %s, want %s", p.frames.Text(), kind)
	}
	return f
}

func (p *page) do(action string, body map[string]any) int {
	p.h.t.Helper()
	if body == nil {
		body = map[string]any{}
	}
	body["session"], body["do"] = p.session, action
	b, _ := json.Marshal(body)
	r, _ := http.NewRequest("POST", p.h.server.URL+tvsPath, strings.NewReader(string(b)))
	r.Header.Set("Origin", site)
	r.Header.Set("Content-Type", "application/json")
	res, err := p.h.server.Client().Do(r)
	if err != nil {
		p.h.t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

// setUp goes through Google's code, as the person who reads it on the TV.
func (p *page) setUp(tv string) {
	p.h.t.Helper()
	p.next("setups")
	p.do("search", map[string]any{"household": "casa-1"})
	p.next("nearby")
	p.next("nearby")
	p.do("pair", map[string]any{"tv": tv, "name": "Sala", "service": "Sala"})
	if f := p.next("setup"); f["step"] != "code" {
		p.h.t.Fatalf("got %v", f)
	}
	p.do("code", map[string]any{"code": <-p.h.tv.code})
	p.next("setups")
	if f := p.next("setup"); f["step"] != "done" {
		p.h.t.Fatalf("got %v", f)
	}
}

func TestATVIsSetUpOnceAndOpensFinder(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.setUp("new:Sala")
	p.do("launch", map[string]any{"tv": "new:Sala", "code": fakeCode})
	if got := <-h.tv.opened; got != opening("https://finder.temestudo.cloud/abrir-na-tv#"+fakeCode) {
		t.Fatalf("got %s", got)
	}
	if f := p.next("launch"); f["step"] != "sent" {
		t.Fatalf("got %v", f)
	}
	// What gave the code back is Finder's TV: it goes by that id from here on.
	p.do("tie", map[string]any{"from": "new:Sala", "tv": "tv-1", "name": "Sala de estar"})
	p.next("setups")
	p.close()

	// Another tab, another day: no code.
	later := h.open()
	tvs := later.next("setups")["tvs"].([]any)
	if len(tvs) != 1 || tvs[0].(map[string]any)["id"] != "tv-1" {
		t.Fatalf("got %v", tvs)
	}
	later.do("search", map[string]any{"household": "casa-1"})
	later.next("nearby")
	near := later.next("nearby")["near"].([]any)[0].(map[string]any)
	if near["tv"] != "tv-1" || near["name"] != "Sala de estar" || near["near"] != placeMark("casa-1", "127.0.0.1") {
		t.Fatalf("got %v", near)
	}
	later.do("launch", map[string]any{"tv": "tv-1", "code": fakeCode})
	<-h.tv.opened
}

// The page never hears an address, a key or a certificate.
func TestThePageHearsNoAddress(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.next("setups")
	p.do("search", map[string]any{"household": "casa-1"})
	p.next("nearby")
	p.next("nearby")
	if strings.Contains(p.frames.Text(), "127.0.0.1") {
		t.Fatal(p.frames.Text())
	}
}

// packages/finder/open-tv-golden.json, which the site and the app follow too.
func TestTheLinkItsCodeAndTheMarkAreTheAppsOwn(t *testing.T) {
	b, err := os.ReadFile("../finder/open-tv-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Code struct {
			Pattern        string
			Taken, Refused []string
		}
		Links []struct{ App, Code, Link string }
		Marks []struct{ Household, Address, Mark string }
	}
	if err := json.Unmarshal(b, &golden); err != nil {
		t.Fatal(err)
	}
	if callCode.String() != golden.Code.Pattern {
		t.Errorf("got %s", callCode)
	}
	for _, code := range golden.Code.Taken {
		if !callCode.MatchString(code) {
			t.Errorf("%q is a code", code)
		}
	}
	for _, code := range golden.Code.Refused {
		if callCode.MatchString(code) {
			t.Errorf("%q is no code", code)
		}
	}
	if len(golden.Links) == 0 || len(golden.Marks) == 0 {
		t.Fatal("no example")
	}
	for _, each := range golden.Links {
		if got := finderLink(each.App, each.Code); got != each.Link {
			t.Errorf("got %s", got)
		}
	}
	for _, each := range golden.Marks {
		if got := placeMark(each.Household, each.Address); got != each.Mark {
			t.Errorf("got %s", got)
		}
	}
}

func TestTheKeysAreTheUsersAlone(t *testing.T) {
	h := newHouse(t)
	h.open().setUp("new:Sala")
	info, err := os.Stat(h.tvs.File)
	if err != nil {
		t.Fatal(err)
	}
	if !isWindows && info.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", info.Mode())
	}
}

func TestUndoingForgetsTheKey(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.setUp("tv-1")
	p.do("forget", map[string]any{"tv": "tv-1"})
	if tvs := p.next("setups")["tvs"].([]any); len(tvs) != 0 {
		t.Fatalf("got %v", tvs)
	}
	b, _ := os.ReadFile(h.tvs.File)
	if strings.Contains(string(b), "PRIVATE") {
		t.Fatal("the key stayed")
	}
	p.do("launch", map[string]any{"tv": "tv-1", "code": fakeCode})
	if f := p.next("launch"); f["step"] != "unpaired" {
		t.Fatalf("got %v", f)
	}
}

func TestOnlyFindersLinkOpens(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.setUp("tv-1")
	for _, code := range []string{"", "https://evil.example/", fakeCode + "/../x", fakeCode[1:] + "#", fakeCode + "\n"} {
		if status := p.do("launch", map[string]any{"tv": "tv-1", "code": code}); status != http.StatusBadRequest {
			t.Errorf("%q: %d", code, status)
		}
	}
	select {
	case got := <-h.tv.opened:
		t.Fatalf("opened %s", got)
	case <-time.After(50 * time.Millisecond):
	}
}

func TestAWrongCodeAsksAgain(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.next("setups")
	p.do("search", map[string]any{"household": "casa-1"})
	p.next("nearby")
	p.next("nearby")
	p.do("pair", map[string]any{"tv": "new:Sala", "name": "Sala", "service": "Sala"})
	p.next("setup")
	code := <-h.tv.code
	wrong := "00"
	if strings.HasPrefix(code, wrong) {
		wrong = "01"
	}
	p.do("code", map[string]any{"code": wrong + code[2:]})
	if f := p.next("setup"); f["step"] != "wrong" {
		t.Fatalf("got %v", f)
	}
	p.do("code", map[string]any{"code": code})
	p.next("setups")
	if f := p.next("setup"); f["step"] != "done" {
		t.Fatalf("got %v", f)
	}
}

func TestATVThatForgotUsSaysSo(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.setUp("tv-1")
	h.tv.mu.Lock()
	clear(h.tv.known)
	h.tv.mu.Unlock()
	p.do("launch", map[string]any{"tv": "tv-1", "code": fakeCode})
	if f := p.next("launch"); f["step"] != "unpaired" {
		t.Fatalf("got %v", f)
	}
}

// The router gave the TV another address, and its own to another TV.
func TestATVIsFoundAgainAtAnotherAddress(t *testing.T) {
	h := newHouse(t)
	p := h.open()
	p.setUp("tv-1")
	setups, _ := h.tvs.read()
	moved := setups["tv-1"]
	moved.Host = "127.0.0.9"
	setups["tv-1"] = moved
	if err := h.tvs.write(setups); err != nil {
		t.Fatal(err)
	}
	p.do("launch", map[string]any{"tv": "tv-1", "code": fakeCode})
	<-h.tv.opened
	if f := p.next("launch"); f["step"] != "sent" {
		t.Fatalf("got %v", f)
	}
	if setups, _ := h.tvs.read(); setups["tv-1"].Host != "127.0.0.1" {
		t.Fatalf("still at %s", setups["tv-1"].Host)
	}
}

// heard is what the log got, which never has the TV's address or its code.
type heard struct {
	mu   sync.Mutex
	text bytes.Buffer
}

func (h *heard) Write(b []byte) (int, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.text.Write(b)
}

func (h *heard) has(t *testing.T, kind string, never ...string) {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	said := h.text.String()
	if !strings.Contains(said, kind) {
		t.Errorf("%q is not in the log: %q", kind, said)
	}
	for _, private := range append(never, "127.0.0.1", "192.0.2.7") {
		if strings.Contains(said, private) {
			t.Errorf("the log has %q: %q", private, said)
		}
	}
}

func hearLog(t *testing.T) *heard {
	h := &heard{}
	logger.SetOutput(h)
	t.Cleanup(func() { logger.SetOutput(io.Discard) })
	return h
}

func TestASearchThatFailsSaysWhichWay(t *testing.T) {
	for word, err := range map[string]error{
		"no-wifi": errNoNetwork,
		"failed":  fmt.Errorf("route of 192.0.2.7: %w", errors.New("broken")),
	} {
		log := hearLog(t)
		h := newHouse(t)
		h.tvs.Search = func(context.Context, func(NearTV)) error { return err }
		p := h.open()
		p.next("setups")
		p.do("search", map[string]any{"household": "casa-1"})
		p.next("nearby")
		if f := p.next("nearby"); f["trouble"] != word {
			t.Errorf("got %v, want %s", f, word)
		}
		log.has(t, "tvs: search ended: ")
	}
}

func TestASetupThatFailsLeavesItsKind(t *testing.T) {
	log := hearLog(t)
	h := newHouse(t)
	p := h.open()
	p.next("setups")
	search := func() {
		p.do("search", map[string]any{"household": "casa-1"})
		p.next("nearby")
		p.next("nearby")
	}
	pair := func() string {
		p.do("pair", map[string]any{"tv": "new:Sala", "name": "Sala", "service": "Sala"})
		return p.next("setup")["step"].(string)
	}
	search()
	if step := pair(); step != "code" {
		t.Fatal(step)
	}
	// It turned off with its code on the screen.
	code := <-h.tv.code
	p.h.tvs.mu.Lock()
	page := p.h.tvs.sessions[p.session]
	p.h.tvs.mu.Unlock()
	page.setup.pairing.wire.conn.Close()
	p.do("code", map[string]any{"code": code})
	if f := p.next("setup"); f["step"] != "expired" {
		t.Fatalf("got %v", f)
	}
	log.has(t, "tvs: code not taken: ", code)

	search()
	h.tv.setups.Close()
	if step := pair(); step != "away" {
		t.Fatal(step)
	}
	log.has(t, "tvs: setup not started: ")
}

// Closing the tab ends its search and its setup.
func TestAClosedPageLeavesNothingOpen(t *testing.T) {
	h := newHouse(t)
	ended := make(chan struct{})
	h.tvs.Search = func(ctx context.Context, _ func(NearTV)) error {
		<-ctx.Done()
		close(ended)
		return nil
	}
	p := h.open()
	p.next("setups")
	p.do("search", nil)
	p.next("nearby")
	p.close()
	select {
	case <-ended:
	case <-time.After(5 * time.Second):
		t.Fatal("it still searches")
	}
	for range 100 {
		if p.do("search", nil) == http.StatusNotFound {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the session of a closed page still answers")
}

func TestOnlyAPageOfFinderAsksForATV(t *testing.T) {
	g := gate(engineStub(t))
	g.TVs = newHouse(t).tvs
	for name, headers := range map[string]map[string]string{
		"another site":       {"Origin": "https://evil.example"},
		"an image elsewhere": {"Sec-Fetch-Site": "cross-site"},
		// The other calls take a player on this machine; this one has no use for it.
		"no origin": {},
	} {
		for _, method := range []string{"GET", "POST"} {
			if w := request(g, method, tvsPath, headers); w.Code != http.StatusForbidden {
				t.Errorf("%s %s: %d", name, method, w.Code)
			}
		}
	}
	// A form of another site needs no preflight: only JSON is read.
	r := httptest.NewRequest("POST", "http://127.0.0.1:11471"+tvsPath, strings.NewReader("{}"))
	r.Header.Set("Origin", site)
	r.Header.Set("Content-Type", "text/plain")
	w := httptest.NewRecorder()
	g.ServeHTTP(w, r)
	if w.Code != http.StatusUnsupportedMediaType {
		t.Errorf("text/plain: %d", w.Code)
	}
}

func TestTheStatusSaysItOpensTVs(t *testing.T) {
	g := gate(engineStub(t))
	w := request(g, "GET", "/filmes", map[string]string{"Origin": site})
	if strings.Contains(w.Body.String(), `"tvs":true`) {
		t.Fatal(w.Body.String())
	}
	g.TVs = newHouse(t).tvs
	w = request(g, "GET", "/filmes", map[string]string{"Origin": site})
	if !strings.Contains(w.Body.String(), `"tvs":true`) {
		t.Fatal(w.Body.String())
	}
}

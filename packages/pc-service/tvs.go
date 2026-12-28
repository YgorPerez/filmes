package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"mime"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"sync"
	"syscall"
	"time"
)

// TVs opens Finder on an Android TV where it is closed, for the site's Ver na
// TV (#4937): a web page speaks to no TV by itself. The Finder app does it on a
// phone (WholeTv.kt), and the page asks both the same way (open-tv.ts):
//
//	GET  /filmes/tvs   one page's frames, a JSON a line, for as long as it is
//	                   open; the first is {"type":"session","session"}
//	POST /filmes/tvs   {"session", "do", ...}:
//	                   search {household}; pair {tv, name, service}; code {code};
//	                   launch {tv, code}; tie {from, tv, name}; forget {tv};
//	                   cancel
//
// It opens nothing but finderLink, and only on a TV that was set up with the
// code on its screen. The keys and the TV's address stay on this computer:
// neither is said to the page or logged.
type TVs struct {
	// File keeps the setups, the person's alone.
	File string
	// App is the Finder that the link opens on the TV.
	App   string
	Ports tvPorts
	// Search finds the TVs of this network until ctx ends.
	Search func(ctx context.Context, found func(NearTV)) error
	// SearchTime is how long a TV that left its address is looked for.
	SearchTime time.Duration
	// Again is the wait before a second try of a TV that refused.
	Again time.Duration

	// files holds each change of File together.
	files    sync.Mutex
	mu       sync.Mutex
	sessions map[string]*tvPage
}

type tvPorts struct{ Keys, Setup int }

func newTVs(file, app string) *TVs {
	return &TVs{
		File: file, App: app, Ports: tvPorts{Keys: 6466, Setup: 6467}, Search: searchTVs,
		SearchTime: 5 * time.Second, Again: time.Second,
	}
}

const (
	tvsPath = "/filmes/tvs"
	// longestAsk bounds what a page may send.
	longestAsk = 4 << 10
	// mostSetups bounds the file: more TVs than a house has.
	mostSetups = 32
	// longestName is of a TV, as a page or the network says it.
	longestName = 120
)

// tvSetup is a TV this computer was set up on.
type tvSetup struct {
	Name    string `json:"name"`
	Service string `json:"service"`
	Host    string `json:"host"`
	Pin     string `json:"pin"`
	tvIdentity
}

func (t *TVs) read() (map[string]tvSetup, error) {
	setups := map[string]tvSetup{}
	b, err := os.ReadFile(t.File)
	if errors.Is(err, fs.ErrNotExist) {
		return setups, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &setups)
	}
	if err != nil {
		// A file that broke costs each TV its code again. The error may quote
		// the file: only its kind is said.
		logf("tvs: setups not read: %T", err)
		return map[string]tvSetup{}, err
	}
	return setups, nil
}

func (t *TVs) write(setups map[string]tvSetup) error {
	b, err := json.Marshal(setups)
	if err != nil {
		return err
	}
	part := t.File + ".part"
	if err := os.WriteFile(part, b, 0o600); err != nil {
		return err
	}
	return os.Rename(part, t.File)
}

func (t *TVs) change(with func(map[string]tvSetup)) error {
	t.files.Lock()
	defer t.files.Unlock()
	setups, _ := t.read()
	with(setups)
	err := t.write(setups)
	if err != nil {
		logf("tvs: setups not kept: %s", tvErrorKind(err))
	}
	return err
}

// tvFrame is what a page hears: the frames of whole-tv.ts.
type tvFrame map[string]any

// tvPage is one open page: what it asked for ends with it.
type tvPage struct {
	ctx    context.Context
	frames chan tvFrame

	mu sync.Mutex
	// near are the TVs its search found, by name.
	near      map[string]NearTV
	household string
	search    context.CancelFunc
	setup     *tvPageSetup
	launch    context.CancelFunc
}

type tvPageSetup struct {
	tv, name string
	place    NearTV
	identity tvIdentity
	cancel   context.CancelFunc

	// typing holds one code at a time; pairing is there once the TV shows it.
	typing  sync.Mutex
	pairing *tvPairing
}

func (p *tvPage) say(f tvFrame) {
	select {
	case p.frames <- f:
	case <-p.ctx.Done():
	}
}

func (t *TVs) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		t.stream(w, r)
	case http.MethodPost:
		t.act(w, r)
	default:
		http.NotFound(w, r)
	}
}

func (t *TVs) stream(w http.ResponseWriter, r *http.Request) {
	page := &tvPage{ctx: r.Context(), frames: make(chan tvFrame, 16), near: map[string]NearTV{}}
	session := rand.Text()
	t.mu.Lock()
	if t.sessions == nil {
		t.sessions = map[string]*tvPage{}
	}
	t.sessions[session] = page
	t.mu.Unlock()
	defer func() {
		t.mu.Lock()
		delete(t.sessions, session)
		t.mu.Unlock()
		page.cancel()
	}()
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-store")
	out := http.NewResponseController(w)
	send := func(f tvFrame) bool { return json.NewEncoder(w).Encode(f) == nil && out.Flush() == nil }
	if !send(tvFrame{"type": "session", "session": session}) || !send(t.setups()) {
		return
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case f := <-page.frames:
			if !send(f) {
				return
			}
		}
	}
}

type tvAsk struct {
	Session   string `json:"session"`
	Do        string `json:"do"`
	Household string `json:"household"`
	TV        string `json:"tv"`
	Name      string `json:"name"`
	Service   string `json:"service"`
	Code      string `json:"code"`
	From      string `json:"from"`
}

func (t *TVs) act(w http.ResponseWriter, r *http.Request) {
	// JSON makes a browser ask first which site this is from.
	if kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); kind != "application/json" {
		jsonError(w, http.StatusUnsupportedMediaType, "not json")
		return
	}
	var ask tvAsk
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, longestAsk)).Decode(&ask) != nil {
		jsonError(w, http.StatusBadRequest, "not an ask")
		return
	}
	t.mu.Lock()
	page := t.sessions[ask.Session]
	t.mu.Unlock()
	if page == nil {
		jsonError(w, http.StatusNotFound, "no session")
		return
	}
	if !t.do(page, ask) {
		jsonError(w, http.StatusBadRequest, "not an ask")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func named(names ...string) bool {
	return !slices.ContainsFunc(names, func(n string) bool { return n == "" || len(n) > longestName })
}

// do starts what the page asked; what comes of it goes by the stream.
func (t *TVs) do(page *tvPage, ask tvAsk) bool {
	switch ask.Do {
	case "search":
		t.search(page, ask.Household)
	case "pair":
		if !named(ask.TV, ask.Name, ask.Service) {
			return false
		}
		t.pair(page, ask)
	case "code":
		go t.code(page, ask.Code)
	case "launch":
		if !callCode.MatchString(ask.Code) {
			return false
		}
		t.launch(page, ask.TV, finderLink(t.App, ask.Code))
	case "tie":
		if !named(ask.TV, ask.Name) {
			return false
		}
		t.tie(page, ask)
	case "forget":
		_ = t.change(func(setups map[string]tvSetup) { delete(setups, ask.TV) })
		page.say(t.setups())
	case "cancel":
		page.cancel()
	default:
		return false
	}
	return true
}

func (t *TVs) setups() tvFrame {
	setups, _ := t.read()
	tvs := []tvFrame{}
	for _, id := range slices.Sorted(maps.Keys(setups)) {
		tvs = append(tvs, tvFrame{"id": id, "name": setups[id].Name})
	}
	return tvFrame{"type": "setups", "tvs": tvs}
}

// cancel ends the page's search, setup and opening.
func (p *tvPage) cancel() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, end := range []context.CancelFunc{p.search, p.launch} {
		if end != nil {
			end()
		}
	}
	if p.setup != nil {
		p.setup.cancel()
	}
	p.search, p.launch, p.setup = nil, nil, nil
}

// placeMark is where a TV is on the house's network, said without its address:
// the TV's Finder says its own and the page compares (WholeTvSearch.kt).
func placeMark(household, address string) string {
	sum := sha256.Sum256([]byte(household + "|" + address))
	return hex.EncodeToString(sum[:8])
}

func (t *TVs) search(page *tvPage, household string) {
	ctx, cancel := context.WithCancel(page.ctx)
	page.mu.Lock()
	if page.search != nil {
		page.search()
	}
	page.search, page.household = cancel, household
	clear(page.near)
	page.mu.Unlock()
	page.say(t.nearby(page, ""))
	go func() {
		err := t.Search(ctx, func(tv NearTV) {
			if len(tv.Name) > longestName || ctx.Err() != nil {
				return
			}
			page.mu.Lock()
			known := page.near[tv.Name] == tv
			page.near[tv.Name] = tv
			page.mu.Unlock()
			if !known {
				page.say(t.nearby(page, ""))
			}
		})
		if err == nil || ctx.Err() != nil {
			return
		}
		logf("tvs: search ended: %s", tvErrorKind(err))
		if errors.Is(err, errNoNetwork) {
			page.say(t.nearby(page, "no-wifi"))
		} else {
			page.say(t.nearby(page, "failed"))
		}
	}()
}

// nearby are the TVs around, each with its setup, found by its name or its
// address: only its certificate proves it, when it is opened.
func (t *TVs) nearby(page *tvPage, trouble string) tvFrame {
	setups, _ := t.read()
	page.mu.Lock()
	defer page.mu.Unlock()
	names := slices.Sorted(maps.Keys(page.near))
	near := []tvFrame{}
	for _, name := range names {
		tv := page.near[name]
		each := tvFrame{"service": name, "near": placeMark(page.household, tv.Host)}
		for _, id := range slices.Sorted(maps.Keys(setups)) {
			if setups[id].Service == name || setups[id].Host == tv.Host {
				each["tv"], each["name"] = id, setups[id].Name
				break
			}
		}
		near = append(near, each)
	}
	f := tvFrame{"type": "nearby", "tvs": append([]string{}, names...), "near": near}
	if trouble != "" {
		f["trouble"] = trouble
	}
	return f
}

func (t *TVs) pair(page *tvPage, ask tvAsk) {
	page.mu.Lock()
	place, found := page.near[ask.Service]
	page.mu.Unlock()
	if !found {
		page.say(tvFrame{"type": "setup", "step": "away"})
		return
	}
	page.cancel()
	ctx, cancel := context.WithCancel(page.ctx)
	setup := &tvPageSetup{tv: ask.TV, name: ask.Name, place: place, cancel: cancel}
	page.mu.Lock()
	page.setup = setup
	page.mu.Unlock()
	setup.typing.Lock()
	go func() {
		defer setup.typing.Unlock()
		identity, err := newTVIdentity()
		if err == nil {
			setup.identity = identity
			setup.pairing, err = startPairing(ctx, identity, net.JoinHostPort(place.Host, strconv.Itoa(t.Ports.Setup)))
		}
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			logf("tvs: setup not started: %s", tvErrorKind(err))
			page.say(tvFrame{"type": "setup", "step": "away"})
			return
		}
		page.say(tvFrame{"type": "setup", "step": "code"})
	}()
}

// code is what she read on the TV: it goes to the TV and is not kept.
func (t *TVs) code(page *tvPage, code string) {
	page.mu.Lock()
	setup := page.setup
	page.mu.Unlock()
	step := func(s string) { page.say(tvFrame{"type": "setup", "step": s}) }
	if setup == nil {
		step("expired")
		return
	}
	setup.typing.Lock()
	defer setup.typing.Unlock()
	if setup.pairing == nil {
		step("expired")
		return
	}
	err := setup.pairing.Finish(code)
	if errors.Is(err, errWrongCode) {
		step("wrong")
		return
	}
	setup.pairing.Close()
	pin := setup.pairing.Pin
	setup.pairing = nil
	if err == nil {
		err = t.change(func(setups map[string]tvSetup) {
			for id := range setups {
				if len(setups) < mostSetups {
					break
				}
				delete(setups, id)
			}
			setups[setup.tv] = tvSetup{
				Name: setup.name, Service: setup.place.Name, Host: setup.place.Host, Pin: pin, tvIdentity: setup.identity,
			}
		})
	}
	if err != nil {
		logf("tvs: code not taken: %s", tvErrorKind(err))
		step("expired")
		return
	}
	page.say(t.setups())
	step("done")
}

// tie: the TV that opened by from's link is Finder's tv, and its setup goes by
// that id from here on.
func (t *TVs) tie(page *tvPage, ask tvAsk) {
	_ = t.change(func(setups map[string]tvSetup) {
		mine, ok := setups[ask.From]
		if !ok {
			return
		}
		delete(setups, ask.From)
		mine.Name = ask.Name
		setups[ask.TV] = mine
	})
	page.say(t.setups())
}

func (t *TVs) launch(page *tvPage, tv, link string) {
	ctx, cancel := context.WithCancel(page.ctx)
	page.mu.Lock()
	for _, end := range []context.CancelFunc{page.search, page.launch} {
		if end != nil {
			end()
		}
	}
	page.search, page.launch = nil, cancel
	page.mu.Unlock()
	go func() {
		err := t.open(ctx, tv, link)
		if errors.Is(err, errRefused) {
			// A connection that broke can look the same: believe the second one.
			select {
			case <-ctx.Done():
			case <-time.After(t.Again):
				err = t.open(ctx, tv, link)
			}
		}
		if ctx.Err() != nil {
			return
		}
		step := launchStep(err)
		if step != "sent" {
			logf("tvs: not opened: %s", step)
		}
		page.say(tvFrame{"type": "launch", "step": step})
	}()
}

var errNoSetup = errors.New("not set up")

// tvErrorKind is what the log says of err: its text may have the TV's address,
// its code or a path.
func tvErrorKind(err error) string {
	for _, own := range []error{errOtherTV, errRefused, errNoLinks, errSetup, errNoNetwork, errNoSetup} {
		if errors.Is(err, own) {
			return own.Error()
		}
	}
	if late, ok := errors.AsType[net.Error](err); ok && late.Timeout() {
		return "timeout"
	}
	if code, ok := errors.AsType[syscall.Errno](err); ok {
		return fmt.Sprintf("system error %d", code)
	}
	return fmt.Sprintf("%T", err)
}

func launchStep(err error) string {
	switch {
	case err == nil:
		return "sent"
	case errors.Is(err, errRefused), errors.Is(err, errNoSetup):
		return "unpaired"
	case errors.Is(err, errOtherTV):
		return "changed"
	case errors.Is(err, errNoLinks):
		return "unsupported"
	case errors.Is(err, errNoNetwork):
		return "no-wifi"
	}
	return "away"
}

// open finds the TV that was set up and opens the link on it.
func (t *TVs) open(ctx context.Context, tv, link string) error {
	setups, _ := t.read()
	setup, ok := setups[tv]
	if !ok {
		return errNoSetup
	}
	at := func(host string) error {
		return openLink(ctx, setup.tvIdentity, setup.Pin, net.JoinHostPort(host, strconv.Itoa(t.Ports.Keys)), link)
	}
	first := at(setup.Host)
	if step := launchStep(first); step != "away" && step != "changed" {
		return first
	}
	// The router may have given the TV another address, and its own to
	// something else.
	last := error(errors.New("not found"))
	places, err := t.around(ctx, setup.Service)
	if err != nil {
		return err
	}
	for _, place := range places {
		said := first
		if place.Host != setup.Host {
			said = at(place.Host)
		}
		switch step := launchStep(said); {
		case step == "sent":
			_ = t.change(func(setups map[string]tvSetup) {
				if mine, ok := setups[tv]; ok {
					mine.Host = place.Host
					setups[tv] = mine
				}
			})
			return nil
		case step == "changed" && place.Name == setup.Service:
			last = said
		case step != "changed" && step != "away":
			// Another TV of the house is no news about this one: with the pin,
			// only this one gets here.
			return said
		}
	}
	return last
}

// around are the TVs on the network now, the one with this name first.
func (t *TVs) around(ctx context.Context, service string) ([]NearTV, error) {
	ctx, cancel := context.WithTimeout(ctx, t.SearchTime)
	defer cancel()
	var mu sync.Mutex
	var found []NearTV
	err := t.Search(ctx, func(tv NearTV) {
		mu.Lock()
		defer mu.Unlock()
		if slices.Contains(found, tv) {
			return
		}
		if tv.Name == service {
			found = append([]NearTV{tv}, found...)
			cancel()
			return
		}
		found = append(found, tv)
	})
	mu.Lock()
	defer mu.Unlock()
	return slices.Clone(found), err
}

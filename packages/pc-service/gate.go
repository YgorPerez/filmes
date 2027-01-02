package main

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
)

// Gate is the only door to the engine: it listens on the loopback at a fixed
// port the site knows, and lets a browser in only from our origin.
//
// The engine itself trusts anything that reaches its port and lets Stremio's
// own sites in, so it listens on a random loopback port behind the gate.
type Gate struct {
	native   nativeVideos
	Episodes http.Handler
	Cast     http.Handler
	Port     int
	Origins  map[string]bool
	Version  string
	// Engine gives the engine's base URL while it answers, or nil.
	Engine func() *url.URL
	// Quit stops the service; a local process asks for it on uninstall.
	Quit func()
	// Remux says the engine has ffmpeg and ffprobe to remux a file the
	// browser cannot open into HLS (#1940).
	Remux bool
	// Thumbnails answers /filmes/thumbnails (#1948); nil without them.
	Thumbnails http.Handler
	// Fingerprints answers /filmes/fingerprint (#1947); nil without it.
	Fingerprints http.Handler
	// Listening answers /filmes/listen (#1945); nil without it.
	Listening http.Handler
	// TVs answers /filmes/tvs (#4937); nil without it.
	TVs http.Handler
}

// Status is what GET /filmes answers: how the site tells the service is here.
type Status struct {
	Matroska bool   `json:"matroska"`
	Episodes bool   `json:"episodes,omitempty"`
	Cast     bool   `json:"cast,omitempty"`
	Service  string `json:"service"`
	Version  string `json:"version"`
	Engine   string `json:"engine"`
	Ready    bool   `json:"ready"`
	// Remux: the site may send it an MKV, AC3 or DTS file to play as HLS.
	Remux bool `json:"remux"`
	// TVs: the site may ask it to open Finder on a TV.
	TVs bool `json:"tvs"`
}

const serviceName = "filmes-motor"

func (g *Gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !g.loopbackHost(r.Host) {
		// A DNS name pointing at 127.0.0.1 (rebinding) is not us.
		refuse(w, "host not allowed")
		return
	}
	origin := r.Header.Get("Origin")
	if !g.allowed(r, origin) {
		refuse(w, "origin not allowed")
		return
	}
	if origin != "" {
		cors(w.Header(), origin)
	}
	if r.Method == http.MethodOptions {
		preflight(w, r)
		return
	}
	if r.URL.Path == nativePath || strings.HasPrefix(r.URL.Path, nativePath+"/") {
		g.native.serve(w, r, g.Engine())
		return
	}
	if r.URL.Path == episodePath || strings.HasPrefix(r.URL.Path, episodePath+"/") {
		if origin == "" || g.Episodes == nil {
			refuse(w, "episodes unavailable")
			return
		}
		g.Episodes.ServeHTTP(w, r)
		return
	}
	switch r.URL.Path {
	case "/filmes/cast":
		if origin == "" || g.Cast == nil {
			refuse(w, "cast unavailable")
			return
		}
		g.Cast.ServeHTTP(w, r)
		return
	case "/filmes":
		g.status(w)
		return
	case "/filmes/quit":
		// Only a process on this machine (no browser sends this without an
		// Origin) stops the service: the uninstaller does.
		if r.Method == http.MethodPost && origin == "" && r.Header.Get("Sec-Fetch-Site") == "" && g.Quit != nil {
			w.WriteHeader(http.StatusNoContent)
			go g.Quit()
			return
		}
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == tvsPath {
		// Only a page of Finder: a player on this machine has no use for it.
		if origin == "" {
			refuse(w, "origin not allowed")
			return
		}
		if g.TVs == nil {
			http.NotFound(w, r)
			return
		}
		g.TVs.ServeHTTP(w, r)
		return
	}
	if r.URL.Path == fingerprintPath {
		if g.Fingerprints == nil {
			http.NotFound(w, r)
			return
		}
		g.Fingerprints.ServeHTTP(w, r)
		return
	}
	if r.URL.Path == listenPath || r.URL.Path == embeddedPath {
		if g.Listening == nil {
			http.NotFound(w, r)
			return
		}
		g.Listening.ServeHTTP(w, r)
		return
	}
	if r.URL.Path == thumbnailsPath || strings.HasPrefix(r.URL.Path, thumbnailsPath+"/") {
		if g.Thumbnails == nil {
			http.NotFound(w, r)
			return
		}
		g.Thumbnails.ServeHTTP(w, r)
		return
	}
	engine := g.Engine()
	if engine == nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":"engine starting"}`))
		return
	}
	g.forward(engine).ServeHTTP(w, r)
}

// allowed says whether a request may reach the engine. A browser always sends
// Origin on a fetch and on a crossorigin media element; a page elsewhere that
// loads the URL in a plain <img> or <video> sends no Origin but a
// cross-site Sec-Fetch-Site, and is refused. A request with neither header
// is a native client on this machine (a player handed the URL), which could
// reach the engine anyway.
func (g *Gate) allowed(r *http.Request, origin string) bool {
	if origin != "" {
		return g.Origins[origin]
	}
	switch r.Header.Get("Sec-Fetch-Site") {
	case "", "none", "same-origin":
		return true
	}
	return false
}

func (g *Gate) loopbackHost(host string) bool {
	name, port, err := net.SplitHostPort(host)
	if err != nil || port != strconv.Itoa(g.Port) {
		return false
	}
	switch name {
	case "127.0.0.1", "localhost", "::1":
		return true
	}
	return false
}

func (g *Gate) status(w http.ResponseWriter) {
	engine := g.Engine()
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(Status{
		Service:  serviceName,
		Matroska: true,
		Episodes: g.Episodes != nil,
		Cast:     g.Cast != nil,
		Version:  g.Version,
		Engine:   EngineVersion,
		Ready:    engine != nil,
		Remux:    g.Remux,
		TVs:      g.TVs != nil,
	})
}

func (g *Gate) forward(engine *url.URL) *httputil.ReverseProxy {
	return &httputil.ReverseProxy{
		Rewrite: func(p *httputil.ProxyRequest) {
			p.SetURL(engine)
			// The engine builds playlist and stream URLs from Host: keep the
			// gate's, so they come back through the gate.
			p.Out.Host = p.In.Host
			// The gate already decided; to the engine this is a local client.
			for _, h := range []string{"Origin", "Referer", "Sec-Fetch-Site", "Sec-Fetch-Mode", "Sec-Fetch-Dest"} {
				p.Out.Header.Del(h)
			}
		},
		// Video goes out as it comes: no buffering between engine and player.
		FlushInterval: -1,
		// The gate set its own CORS headers already; the engine's go.
		ModifyResponse: func(res *http.Response) error {
			for name := range res.Header {
				if strings.HasPrefix(name, "Access-Control-") {
					res.Header.Del(name)
				}
			}
			res.Header.Del("Vary")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":"engine unavailable"}`))
		},
	}
}

func cors(h http.Header, origin string) {
	h.Set("Access-Control-Allow-Origin", origin)
	h.Set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, Content-Type")
	h.Add("Vary", "Origin")
}

// preflight answers CORS preflights, and Chrome's Private Network Access one
// that asks whether a public site may reach the loopback. Local Network Access
// (Chrome 142+) asks the person instead; it still needs these CORS headers.
func preflight(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	// DELETE ends a remux session when playback closes (#1940).
	h.Set("Access-Control-Allow-Methods", "GET, HEAD, POST, DELETE, OPTIONS")
	if asked := r.Header.Get("Access-Control-Request-Headers"); asked != "" {
		h.Set("Access-Control-Allow-Headers", asked)
	}
	if r.Header.Get("Access-Control-Request-Private-Network") == "true" {
		h.Set("Access-Control-Allow-Private-Network", "true")
	}
	h.Set("Access-Control-Max-Age", "600")
	w.WriteHeader(http.StatusNoContent)
}

func refuse(w http.ResponseWriter, reason string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusForbidden)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": reason})
}

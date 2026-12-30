package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const episodePath = "/filmes/episodes"
const fragmentSeconds = 8

// Every read must match the same strong entity tag, including after seeks.
type Episodes struct {
	FFmpeg, Probe    string
	Engine           func() *url.URL
	mu               sync.Mutex
	sessions         map[string]*episodeSession
	opening, stopped bool
}
type episodeRequest struct{ URL, Episode, Language, Session string }
type episodeProof struct {
	Manifest  string    `json:"manifest"`
	Variants  [2]string `json:"variants"`
	Audio     string    `json:"audio"`
	Subtitles string    `json:"subtitles"`
	ID        string    `json:"id"`
	Session   string    `json:"session"`
	Episode   string    `json:"episode"`
	Language  string    `json:"language"`
	Timeline  string    `json:"timeline"`
	Edits     string    `json:"edits"`
	Duration  float64   `json:"duration"`
	Height    int       `json:"height"`
	Track     int       `json:"track"`
}
type episodeSession struct {
	episodeProof
	origin, dir string
	video       int
	ctx         context.Context
	cancel      context.CancelFunc
	timer       *time.Timer
	slot        chan struct{}
	input, tag  string
	size        int64
	cached      []int
	high, low   map[int]bool
}

var episodeKey = regexp.MustCompile("^[0-9a-f]{32}$")
var episodeLanguage = regexp.MustCompile("^[a-z]{2,3}$")
var episodePart = regexp.MustCompile(`^(low|high|audio)([0-9]{1,4})\.ts$`)

func (e *Episodes) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == "POST" && r.URL.Path == episodePath {
		e.open(w, r)
		return
	}
	id, name, ok := strings.Cut(strings.TrimPrefix(r.URL.Path, episodePath+"/"), "/")
	e.mu.Lock()
	s := e.sessions[id]
	if !ok || s == nil || s.origin != r.Header.Get("Origin") {
		e.mu.Unlock()
		http.NotFound(w, r)
		return
	}
	s.timer.Reset(10 * time.Minute)
	e.mu.Unlock()
	if r.Method == "DELETE" && name == "" {
		e.close(s)
		w.WriteHeader(204)
		return
	}
	if r.Method != "GET" {
		http.NotFound(w, r)
		return
	}
	if playlist := s.playlist(name); playlist != "" {
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		io.WriteString(w, playlist)
		return
	}
	m := episodePart.FindStringSubmatch(name)
	if m == nil {
		http.NotFound(w, r)
		return
	}
	n, _ := strconv.Atoi(m[2])
	if float64(n*fragmentSeconds) >= s.Duration {
		http.NotFound(w, r)
		return
	}
	data, ok := s.fragment(r.Context(), e.FFmpeg, n, m[1])
	if !ok {
		jsonError(w, 502, "episode encoding")
		return
	}
	w.Header().Set("Content-Type", "video/mp2t")
	http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
}

// A stalled browser must not hold the session lock or prevent deletion.
func (s *episodeSession) fragment(ctx context.Context, bin string, n int, kind string) ([]byte, bool) {
	// A queued audio read may be waiting for the picture that produces
	// it. Bound admission separately and let a disconnected reader leave.
	select {
	case s.slot <- struct{}{}:
		defer func() { <-s.slot }()
	case <-ctx.Done():
		return nil, false
	case <-s.ctx.Done():
		return nil, false
	case <-time.After(9 * time.Second):
		logf("episode: encoder queue timeout")
		return nil, false
	}
	ctx, cancel := context.WithTimeout(ctx, 9*time.Second)
	defer cancel()
	if ctx.Err() != nil || s.ctx.Err() != nil {
		return nil, false
	}
	cached := false
	for _, i := range s.cached {
		if i == n {
			cached = true
			break
		}
	}
	high := kind == "high"
	prefix := strconv.Itoa(n) + "-"
	if !cached || high && !s.high[n] || kind == "low" && !s.low[n] {
		key := prefix + kind
		if !s.encode(ctx, bin, n, kind, !cached, prefix) {
			removePart(s.dir, key)
			if !cached {
				removePart(s.dir, prefix+"audio")
			}
			return nil, false
		}
		if high {
			s.high[n] = true
		} else if kind == "low" {
			s.low[n] = true
		}
		if !cached {
			s.cached = append(s.cached, n)
			if len(s.cached) > 6 {
				old := s.cached[0]
				s.cached = s.cached[1:]
				delete(s.high, old)
				delete(s.low, old)
				for _, part := range []string{"low", "high", "audio"} {
					removePart(s.dir, strconv.Itoa(old)+"-"+part)
				}
			}
		}
	}
	data, err := os.ReadFile(filepath.Join(s.dir, prefix+kind+".ts"))
	return data, err == nil && len(data) > 0 && len(data) < 12000000
}

func removePart(dir, part string) {
	if err := os.Remove(filepath.Join(dir, part+".ts")); err != nil && !os.IsNotExist(err) {
		logf("episode: eviction failed")
	}
}

func (e *Episodes) shutdown() {
	e.mu.Lock()
	e.stopped = true
	var active []*episodeSession
	for _, s := range e.sessions {
		active = append(active, s)
	}
	e.mu.Unlock()
	for _, s := range active {
		e.close(s)
	}
}

func (e *Episodes) close(s *episodeSession) {
	e.mu.Lock()
	if e.sessions[s.ID] != s {
		e.mu.Unlock()
		return
	}
	delete(e.sessions, s.ID)
	s.timer.Stop()
	s.cancel()
	e.mu.Unlock()
	s.slot <- struct{}{}
	defer func() { <-s.slot }()
	removeEpisode(s.dir)
}

func removeEpisode(dir string) {
	if os.RemoveAll(dir) != nil {
		logf("episode: cleanup failed")
	}
}

func (e *Episodes) open(w http.ResponseWriter, r *http.Request) {
	var ask episodeRequest
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&ask) != nil || ask.Episode == "" || !episodeKey.MatchString(ask.Session) || !episodeLanguage.MatchString(ask.Language) || !strings.HasPrefix(ask.URL, "https://") {
		jsonError(w, 400, "episode request")
		return
	}
	base := e.Engine()
	if base == nil {
		jsonError(w, 503, "engine unavailable")
		return
	}
	input, _, err := playedFile(base, ask.URL)
	if err != nil {
		jsonError(w, 400, "episode source")
		return
	}
	e.mu.Lock()
	if e.stopped || e.opening || len(e.sessions) >= 2 {
		e.mu.Unlock()
		jsonError(w, 429, "episode busy")
		return
	}
	e.opening = true
	e.mu.Unlock()
	defer func() { e.mu.Lock(); e.opening = false; e.mu.Unlock() }()
	dir, err := os.MkdirTemp("", "finder-episode-")
	if err != nil {
		jsonError(w, 503, "episode storage")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	s := &episodeSession{dir: dir, origin: r.Header.Get("Origin"), input: input, high: make(map[int]bool), low: make(map[int]bool), slot: make(chan struct{}, 1)}
	if !s.identify(ctx) {
		removeEpisode(dir)
		jsonError(w, 422, "episode identity")
		return
	}
	s.ID = rand.Text()
	s.Variants = [2]string{"low", "high"}
	s.Audio = "audio"
	s.Subtitles = "external-or-off"
	s.Session, s.Episode, s.Language = ask.Session, ask.Episode, ask.Language
	if !s.inspect(ctx, e.Probe, s.tag) || ctx.Err() != nil {
		removeEpisode(dir)
		jsonError(w, 422, "episode tracks")
		return
	}
	s.Manifest = s.playlist("master.m3u8")
	s.ctx, s.cancel = context.WithCancel(context.Background())
	e.mu.Lock()
	if e.stopped || ctx.Err() != nil {
		e.mu.Unlock()
		s.cancel()
		removeEpisode(dir)
		jsonError(w, 503, "episode cancelled")
		return
	}
	if e.sessions == nil {
		e.sessions = make(map[string]*episodeSession)
	}
	e.sessions[s.ID] = s
	// The first authenticated read renews the lease. A lost reply
	// must not occupy one of the two slots for the idle timeout.
	s.timer = time.AfterFunc(5*time.Second, func() { e.close(s) })
	e.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(s.episodeProof); err != nil || r.Context().Err() != nil {
		logf("episode: grant delivery failed or cancelled")
		e.close(s)
	}
}

var episodeClient = http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
var strongTag = regexp.MustCompile(`^"[^"[:cntrl:]]+"$`)

func (s *episodeSession) identify(ctx context.Context) bool {
	req, err := http.NewRequestWithContext(ctx, "GET", s.input, nil)
	if err != nil {
		return false
	}
	req.Header.Set("Range", "bytes=0-0")
	res, err := episodeClient.Do(req)
	if err != nil {
		logf("episode: identity request failed")
		return false
	}
	defer res.Body.Close()
	if _, err := io.CopyN(io.Discard, res.Body, 1); err != nil {
		logf("episode: identity body truncated")
		return false
	}
	s.tag = res.Header.Get("ETag")
	total, ok := strings.CutPrefix(res.Header.Get("Content-Range"), "bytes 0-0/")
	s.size, err = strconv.ParseInt(total, 10, 64)
	if res.StatusCode != 206 || res.ContentLength != 1 || !ok || err != nil || s.size < 1 || !strongTag.MatchString(s.tag) {
		logf("episode: no stable range identity, status %d", res.StatusCode)
		return false
	}
	return true
}

var singleRange = regexp.MustCompile("^bytes=([0-9]+)-([0-9]*)$")

func (s *episodeSession) matchesRange(span string, res *http.Response) bool {
	m := singleRange.FindStringSubmatch(span)
	if m == nil {
		return false
	}
	start, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil || start >= s.size {
		return false
	}
	end := s.size - 1
	if m[2] != "" {
		last, err := strconv.ParseInt(m[2], 10, 64)
		if err != nil || last < start {
			return false
		}
		end = min(last, end)
	}
	return res.ContentLength == end-start+1 && res.Header.Get("Content-Range") == fmt.Sprintf("bytes %d-%d/%d", start, end, s.size)
}

// Expose only this command's pinned ranges to ffmpeg. No upstream URL,
// redirects or credentials on the command line or in the browser.
func (s *episodeSession) reader(ctx context.Context) (string, func(), error) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return "", nil, err
	}
	path := "/" + rand.Text()
	server := &http.Server{ReadHeaderTimeout: 2 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		span := r.Header.Get("Range")
		if r.Method != "GET" || r.URL.Path != path || r.Header.Get("Origin") != "" || !strings.HasPrefix(span, "bytes=") {
			http.NotFound(w, r)
			return
		}
		req, err := http.NewRequestWithContext(r.Context(), "GET", s.input, nil)
		if err != nil {
			w.WriteHeader(502)
			return
		}
		req.Header.Set("Range", span)
		req.Header.Set("If-Match", s.tag)
		res, err := episodeClient.Do(req)
		if err != nil {
			logf("episode: range request failed")
			w.WriteHeader(502)
			return
		}
		defer res.Body.Close()
		if res.StatusCode != 206 || res.Header.Get("ETag") != s.tag || !s.matchesRange(span, res) {
			logf("episode: inconsistent range, status %d", res.StatusCode)
			w.WriteHeader(412)
			return
		}
		for _, k := range []string{"Content-Length", "Content-Range", "Accept-Ranges"} {
			if v := res.Header.Get(k); v != "" {
				w.Header().Set(k, v)
			}
		}
		w.WriteHeader(206)
		if n, err := io.Copy(w, res.Body); (err != nil || n != res.ContentLength) && r.Context().Err() == nil {
			logf("episode: range interrupted")
			panic(http.ErrAbortHandler)
		}
	}), BaseContext: func(net.Listener) context.Context { return ctx }}
	go func() {
		if err := server.Serve(l); err != nil && err != http.ErrServerClosed {
			logf("episode: reader failed")
		}
	}()
	return "http://" + l.Addr().String() + path, func() { server.Close() }, nil
}

func (s *episodeSession) inspect(ctx context.Context, probe, digest string) bool {
	input, closeReader, err := s.reader(ctx)
	if err != nil {
		return false
	}
	defer closeReader()
	cmd := exec.CommandContext(ctx, probe, "-v", "error", "-protocol_whitelist", "http,tcp", "-f", "matroska", "-show_entries", "format=duration:stream=index,codec_type,width,height,time_base,start_pts,pix_fmt:stream_tags=language,DURATION:stream_disposition=dub,comment,visual_impaired,attached_pic", "-of", "json", input)
	cmd.Dir = s.dir
	hideChild(cmd)
	out, err := cmd.Output()
	var data struct {
		Format  struct{ Duration string }
		Streams []struct {
			Index, Width, Height int
			Kind                 string `json:"codec_type"`
			Pixels               string `json:"pix_fmt"`
			Clock                string `json:"time_base"`
			Start                *int64 `json:"start_pts"`
			Tags                 struct{ Language, Duration string }
			Disposition          map[string]int
		}
	}
	if err != nil || json.Unmarshal(out, &data) != nil {
		return false
	}
	s.Duration, err = strconv.ParseFloat(data.Format.Duration, 64)
	if err != nil || !(s.Duration > 20 && s.Duration <= 7200) {
		return false
	}
	s.Track = -1
	for _, v := range data.Streams {
		if v.Kind == "video" || v.Kind == "audio" && trackLanguage(v.Tags.Language) == s.Language {
			// Matroska reports the container's longest track. Reject a shorter
			// dialogue or picture rather than manufacturing the missing tail.
			h, m, ok := strings.Cut(v.Tags.Duration, ":")
			minutes, sec, more := strings.Cut(m, ":")
			duration, err := time.ParseDuration(h + "h" + minutes + "m" + sec + "s")
			if !ok || !more || err != nil || duration.Seconds() != s.Duration {
				return false
			}
		}
		switch v.Kind {
		case "video":
			if s.Timeline != "" || v.Start == nil || *v.Start != 0 || v.Clock == "" || v.Pixels != "yuv420p" || v.Disposition["attached_pic"] != 0 || !(v.Height == 720 || v.Height == 1080 || v.Height == 2160) || v.Width*9 != v.Height*16 {
				return false
			}
			s.video, s.Height = v.Index, v.Height
			// Scope the input fingerprint to this grant.
			identity := sha256.Sum256([]byte(s.ID + digest))
			s.Timeline = fmt.Sprintf("%x/%d/%s/%d", identity, v.Index, v.Clock, *v.Start)
		case "audio":
			if trackLanguage(v.Tags.Language) != s.Language {
				continue
			}
			if s.Track >= 0 || v.Disposition["comment"] != 0 || v.Disposition["dub"] != 0 || v.Disposition["visual_impaired"] != 0 || v.Start == nil || *v.Start != 0 {
				return false
			}
			s.Track = v.Index
		case "subtitle":
			return false // A page cue may stay, never discard an embedded selection.
		}
	}
	s.Edits = fmt.Sprintf("identity:0-%s/step:%d", data.Format.Duration, fragmentSeconds)
	return s.Track >= 0 && s.Timeline != ""
}

func (s *episodeSession) playlist(name string) string {
	if name == "master.m3u8" {
		codec, bandwidth := "avc1.42c028", 5500000
		if s.Height == 2160 {
			codec, bandwidth = "avc1.42c034", 10500000
		}
		return fmt.Sprintf(`#EXTM3U
#EXT-X-VERSION:3
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="original",LANGUAGE="%s",DEFAULT=YES,AUTOSELECT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=640x360,CODECS="%s,mp4a.40.2",AUDIO="a"
low.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=%d,RESOLUTION=%dx%d,CODECS="%s,mp4a.40.2",AUDIO="a"
high.m3u8
`, s.Language, codec, bandwidth, s.Height*16/9, s.Height, codec)
	}
	if name != "low.m3u8" && name != "high.m3u8" && name != "audio.m3u8" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-TARGETDURATION:%d\n", fragmentSeconds)
	for start := 0; float64(start) < s.Duration; start += fragmentSeconds {
		fmt.Fprintf(&b, "#EXTINF:%.6f,\n%s%d.ts\n", math.Min(fragmentSeconds, s.Duration-float64(start)), strings.TrimSuffix(name, ".m3u8"), start/fragmentSeconds)
	}
	return b.String() + "#EXT-X-ENDLIST\n"
}

func (s *episodeSession) encode(parent context.Context, bin string, n int, kind string, audio bool, prefix string) bool {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	input, closeReader, err := s.reader(ctx)
	if err != nil {
		return false
	}
	defer closeReader()
	stop := context.AfterFunc(s.ctx, cancel)
	defer stop()
	start := strconv.Itoa(n * fragmentSeconds)
	args := []string{"-nostdin", "-y", "-xerror", "-abort_on", "empty_output_stream", "-loglevel", "error", "-threads", "2", "-filter_complex_threads", "1", "-protocol_whitelist", "http,tcp", "-ss", start, "-t", strconv.Itoa(fragmentSeconds), "-f", "matroska", "-i", input}
	output := func(kind string) {
		args = append(args, "-output_ts_offset", start, "-muxdelay", "0", "-fs", "12000000", "-f", "mpegts", prefix+kind+".ts")
	}
	if kind != "audio" {
		args = append(args, "-map", "0:"+strconv.Itoa(s.video))
		rate, level := "4500k", "4.0"
		if s.Height == 2160 {
			rate, level = "9000k", "5.2"
		}
		if kind == "low" {
			rate = "1200k"
			args = append(args, "-vf", "scale=640:360")
		}
		args = append(args, "-c:v", "libx264", "-threads", "4", "-preset", "ultrafast", "-profile:v", "baseline", "-level", level, "-maxrate", rate, "-bufsize", rate, "-fps_mode", "passthrough")
		output(kind)
	}
	if audio {
		// Drop the priming packet. Eight seconds contain 375 AAC frames.
		args = append(args, "-map", "0:"+strconv.Itoa(s.Track), "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "128k", "-bsf:a", `noise=drop=eq(n\,0)`)
		output("audio")
	}
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Dir = s.dir
	hideChild(cmd)
	if err := cmd.Run(); err != nil {
		logf("episode: encoder failed or cancelled")
		return false
	}
	return true
}

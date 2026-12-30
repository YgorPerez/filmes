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
const episodeLimit = 128 << 20
const fragmentSeconds = 8

// A private snapshot, never a second read of a mutable media URL. The two
// video encoders consume the same decoded frames, including after a seek.
type Episodes struct {
	FFmpeg, Probe    string
	Engine           func() *url.URL
	mu               sync.Mutex
	sessions         map[string]*episodeSession
	opening, stopped bool
}
type episodeRequest struct{ URL, Episode, Language, Session string }
type episodeProof struct {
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
	mu          sync.Mutex
	cached      int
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
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil || s.ctx.Err() != nil || s.cached != n && !s.encode(ctx, bin, n) {
		return nil, false
	}
	data, err := os.ReadFile(filepath.Join(s.dir, kind+".ts"))
	return data, err == nil && len(data) > 0 && len(data) < 12000000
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
	s.mu.Lock()
	defer s.mu.Unlock()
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
	digest, ok := episodeSnapshot(ctx, input, dir)
	if !ok {
		removeEpisode(dir)
		jsonError(w, 422, "episode snapshot")
		return
	}
	s := &episodeSession{dir: dir, origin: r.Header.Get("Origin"), cached: -1}
	s.ID = rand.Text()
	s.Variants = [2]string{"low", "high"}
	s.Audio = "audio"
	s.Subtitles = "external-or-off"
	s.Session, s.Episode, s.Language = ask.Session, ask.Episode, ask.Language
	if !s.inspect(ctx, e.Probe, digest) || ctx.Err() != nil {
		removeEpisode(dir)
		jsonError(w, 422, "episode tracks")
		return
	}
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
	s.timer = time.AfterFunc(10*time.Minute, func() { e.close(s) })
	e.mu.Unlock()
	writeJSON(w, s.episodeProof)
}

func episodeSnapshot(ctx context.Context, input, dir string) (string, bool) {
	req, err := http.NewRequestWithContext(ctx, "GET", input, nil)
	if err != nil {
		return "", false
	}
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		logf("episode: relay unavailable or timed out")
		return "", false
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.ContentLength > episodeLimit {
		logf("episode: relay status %d or size limit", res.StatusCode)
		return "", false
	}
	f, err := os.Create(filepath.Join(dir, "input"))
	if err != nil {
		return "", false
	}
	hash := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, hash), io.LimitReader(res.Body, episodeLimit+1))
	closed := f.Close()
	return fmt.Sprintf("%x", hash.Sum(nil)), err == nil && closed == nil && n > 0 && n <= episodeLimit
}

func (s *episodeSession) inspect(ctx context.Context, probe, digest string) bool {
	cmd := exec.CommandContext(ctx, probe, "-v", "error", "-protocol_whitelist", "file", "-f", "matroska", "-show_entries", "format=duration:stream=index,codec_type,width,height,time_base,start_pts,pix_fmt:stream_tags=language,DURATION:stream_disposition=dub,comment,visual_impaired,attached_pic", "-of", "json", "input")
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
			if s.Timeline != "" || v.Start == nil || *v.Start != 0 || v.Clock == "" || v.Pixels != "yuv420p" || v.Disposition["attached_pic"] != 0 || !(v.Height == 720 || v.Height == 1080) || v.Width*9 != v.Height*16 {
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
		return fmt.Sprintf(`#EXTM3U
#EXT-X-VERSION:3
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="original",LANGUAGE="%s",DEFAULT=YES,AUTOSELECT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=640x360,CODECS="avc1.42c028,mp4a.40.2",AUDIO="a"
low.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5500000,RESOLUTION=%dx%d,CODECS="avc1.42c028,mp4a.40.2",AUDIO="a"
high.m3u8
`, s.Language, s.Height*16/9, s.Height)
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

func (s *episodeSession) encode(parent context.Context, bin string, n int) bool {
	s.cached = -1
	ctx, cancel := context.WithTimeout(parent, 20*time.Second)
	defer cancel()
	stop := context.AfterFunc(s.ctx, cancel)
	defer stop()
	start := strconv.Itoa(n * fragmentSeconds)
	args := []string{"-nostdin", "-y", "-xerror", "-abort_on", "empty_output_stream", "-loglevel", "error", "-threads", "2", "-filter_complex_threads", "1", "-protocol_whitelist", "file", "-ss", start, "-t", strconv.Itoa(fragmentSeconds), "-f", "matroska", "-i", "input", "-filter_complex", fmt.Sprintf("[0:%d]split[base][high];[base]scale=640:360[low]", s.video)}
	output := func(name string) {
		args = append(args, "-output_ts_offset", start, "-muxdelay", "0", "-fs", "12000000", "-f", "mpegts", name+".ts")
	}
	for _, v := range []struct{ name, rate string }{{"low", "1200k"}, {"high", "4500k"}} {
		args = append(args, "-map", "["+v.name+"]", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-profile:v", "baseline", "-level", "4.0", "-maxrate", v.rate, "-bufsize", v.rate, "-fps_mode", "passthrough")
		output(v.name)
	}
	// Eight seconds are exactly 375 AAC frames at 48 kHz. Drop the encoder
	// priming packet so adjacent segments never overlap by one frame.
	args = append(args, "-map", "0:"+strconv.Itoa(s.Track), "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "128k", "-bsf:a", `noise=drop=eq(n\,0)`)
	output("audio")
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Dir = s.dir
	hideChild(cmd)
	if err := cmd.Run(); err != nil {
		logf("episode: encoder failed or cancelled")
		return false
	}
	s.cached = n
	return true
}

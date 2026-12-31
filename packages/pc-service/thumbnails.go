package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Grab opens input for the frames of one job, which ends with ctx.
type Grab func(ctx context.Context, input string) Frame

// Frame writes the frame at the given time to out, as a JPEG.
type Frame func(at time.Duration, out string) error

// Thumbnails makes the seek-bar thumbnails of the file the browser plays
// (#1948), in the background and cached per file: a frame every few seconds,
// read on this computer, so nothing reaches the VPS.
//
//	GET /filmes/thumbnails?src=<the URL the player reads>&duration=<s>   the Sheet
//	GET /filmes/thumbnails/<key>/<i>.jpg                               frame i
//
// A torrent is read from the engine. An HTTPS link (Real-Debrid) is read
// through the engine's /proxy/stream, and directly while the engine is down.
// That is the one place the service opens a link; the shared seam of #1942
// replaces it.
type Thumbnails struct {
	Dir    string
	Engine func() *url.URL
	// Grab is nil without ffmpeg: then there are no thumbnails.
	Grab Grab
	// Keep bounds how many files keep their frames (40 by default).
	Keep int
	// Start runs a job in the background (a goroutine by default).
	Start func(func())

	mu      sync.Mutex
	running string
	cancel  context.CancelFunc
	done    map[string]bool
}

// Sheet tells the player which frames exist so far: frame i starts at
// i × Interval seconds.
type Sheet struct {
	Key      string  `json:"key"`
	Interval float64 `json:"interval"`
	Count    int     `json:"count"`
	Ready    []int   `json:"ready"`
	// Done: no more frames are coming.
	Done bool `json:"done"`
}

const (
	thumbnailWidth = 320
	// About 120 frames a film; never closer than 10 s.
	thumbnailFrames  = 120
	thumbnailMinStep = 10
	// A source that fails this many frames in a row is given up.
	thumbnailFailures = 3
	// How many seconds from its time a frame's keyframe may be.
	keyframeReach  = 30
	thumbnailsPath = "/filmes/thumbnails"
)

var (
	torrentFile = regexp.MustCompile(`^/([0-9a-f]{40})/([0-9]+)$`)
	frameFile   = regexp.MustCompile(`^/([0-9a-f]{32})/([0-9]+)\.jpg$`)
)

func (t *Thumbnails) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	if rest := strings.TrimPrefix(r.URL.Path, thumbnailsPath); rest != "" {
		t.frame(w, r, rest)
		return
	}
	if t.Grab == nil {
		jsonError(w, http.StatusNotImplemented, "no ffmpeg")
		return
	}
	duration, err := strconv.ParseFloat(r.URL.Query().Get("duration"), 64)
	if err != nil || !(duration > 0) || math.IsInf(duration, 0) {
		jsonError(w, http.StatusBadRequest, "duration")
		return
	}
	input, identity, err := t.source(r.URL.Query().Get("src"))
	if err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	sheet := t.plan(identity, duration)
	t.ensure(sheet, input)
	t.fill(&sheet)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(sheet)
}

// source is what ffmpeg reads for the URL the player reads, and the file's
// identity, the same each time that file is asked for.
func (t *Thumbnails) source(src string) (input, identity string, err error) {
	return lastFile(t.Engine(), src)
}

// playedFile is the one way the service reads the file a player plays, for
// the thumbnails and the audio fingerprint (#1947): what ffmpeg opens, and
// the file's identity.
func playedFile(engine *url.URL, src string) (input, identity string, err error) {
	u, err := url.Parse(src)
	if err != nil {
		return "", "", errors.New("src")
	}
	switch {
	case u.Scheme == "https" && u.Host != "":
		// Real-Debrid serves one file from many hosts and adds a token: the
		// path names the file.
		identity = "link:" + u.EscapedPath()
		if engine == nil {
			return u.String(), identity, nil
		}
		relay := engine.JoinPath("proxy", "stream")
		// As the player gives it to the engine, which tells by it that both
		// read the same file.
		relay.RawQuery = url.Values{"d": {src}}.Encode()
		return relay.String(), identity, nil
	case u.Scheme == "http" && isLoopback(u.Hostname()) && u.Port() == strconv.Itoa(DefaultPort) &&
		torrentFile.MatchString(u.Path):
		if engine == nil {
			return "", "", errors.New("engine starting")
		}
		return engine.JoinPath(u.Path).String(), "torrent:" + u.Path, nil
	}
	return "", "", errors.New("src")
}

// asideFile is playedFile for what reads the file beside its player. The
// player's segments come first: the engine holds this reader while they lack
// the film they need (priority.patch, #5977).
func asideFile(engine *url.URL, src string) (input, identity string, err error) {
	return markedFile(engine, src, "1")
}

// lastFile is asideFile for what comes after the film of any player:
// the thumbnails, the fingerprint and the embedded text. The engine holds it from
// when a player is short of film until it has enough (yielding.patch, #6123).
func lastFile(engine *url.URL, src string) (input, identity string, err error) {
	return markedFile(engine, src, "last")
}

func markedFile(engine *url.URL, src, mark string) (input, identity string, err error) {
	input, identity, err = playedFile(engine, src)
	if engine != nil && strings.HasPrefix(identity, "link:") {
		input += "&aside=" + mark
	}
	return input, identity, err
}

func isLoopback(host string) bool {
	ip := net.ParseIP(host)
	return host == "localhost" || (ip != nil && ip.IsLoopback())
}

func (t *Thumbnails) plan(identity string, duration float64) Sheet {
	step := max(thumbnailMinStep, math.Ceil(duration/thumbnailFrames))
	count := max(1, int(duration/step))
	sum := sha256.Sum256([]byte(identity + "|" + strconv.Itoa(int(duration))))
	return Sheet{Key: hex.EncodeToString(sum[:16]), Interval: step, Count: count}
}

// fill lists the frames on disk.
func (t *Thumbnails) fill(sheet *Sheet) {
	sheet.Ready = []int{}
	entries, _ := os.ReadDir(filepath.Join(t.Dir, sheet.Key))
	for _, entry := range entries {
		if i, err := strconv.Atoi(strings.TrimSuffix(entry.Name(), ".jpg")); err == nil &&
			strings.HasSuffix(entry.Name(), ".jpg") && i < sheet.Count {
			sheet.Ready = append(sheet.Ready, i)
		}
	}
	slices.Sort(sheet.Ready)
	t.mu.Lock()
	sheet.Done = len(sheet.Ready) == sheet.Count || t.done[sheet.Key]
	t.mu.Unlock()
}

// ensure starts the frames of this file unless they run or are done; it stops
// the frames of another file, which the player left.
func (t *Thumbnails) ensure(sheet Sheet, input string) {
	t.mu.Lock()
	if t.running == sheet.Key || t.done[sheet.Key] {
		t.mu.Unlock()
		return
	}
	if t.cancel != nil {
		t.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.running, t.cancel = sheet.Key, cancel
	t.mu.Unlock()
	dir := filepath.Join(t.Dir, sheet.Key)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		logf("thumbnails: %v", err)
		return
	}
	now := time.Now()
	_ = os.Chtimes(dir, now, now)
	t.evict(sheet.Key)
	start := t.Start
	if start == nil {
		start = func(job func()) { go job() }
	}
	start(func() {
		t.frames(ctx, sheet, input, dir)
		t.mu.Lock()
		defer t.mu.Unlock()
		if t.running == sheet.Key {
			t.running, t.cancel = "", nil
			if ctx.Err() == nil {
				if t.done == nil {
					t.done = map[string]bool{}
				}
				t.done[sheet.Key] = true
			}
		}
		cancel()
	})
}

// frames takes the missing frames, coarse first, so a scrub early on finds a
// frame not far before the point.
func (t *Thumbnails) frames(ctx context.Context, sheet Sheet, input, dir string) {
	failures := 0
	frame := t.Grab(ctx, input)
	for _, i := range coarseFirst(sheet.Count) {
		out := filepath.Join(dir, strconv.Itoa(i)+".jpg")
		if _, err := os.Stat(out); err == nil {
			continue
		}
		if ctx.Err() != nil {
			return
		}
		at := time.Duration((float64(i) + .5) * sheet.Interval * float64(time.Second))
		if err := grab(frame, at, out); err != nil {
			if ctx.Err() != nil {
				return
			}
			if failures++; failures >= thumbnailFailures {
				logf("thumbnails: giving up on %s: %v", sheet.Key, err)
				return
			}
			continue
		}
		failures = 0
	}
}

// grab writes the frame beside out first, so a frame on disk is whole.
func grab(frame Frame, at time.Duration, out string) error {
	part := out + ".part"
	defer os.Remove(part)
	if err := frame(at, part); err != nil {
		return err
	}
	if info, err := os.Stat(part); err != nil || info.Size() == 0 {
		return errors.New("no frame")
	}
	return os.Rename(part, out)
}

// coarseFirst orders 0..count-1 by halving steps: 0, the middle, the
// quarters, and so on.
func coarseFirst(count int) []int {
	step := 1
	for step < count {
		step *= 2
	}
	order := make([]int, 0, count)
	seen := make([]bool, count)
	for ; step >= 1; step /= 2 {
		for i := 0; i < count; i += step {
			if !seen[i] {
				seen[i] = true
				order = append(order, i)
			}
		}
	}
	return order
}

// evict keeps the newest Keep files' frames.
func (t *Thumbnails) evict(current string) {
	keep := t.Keep
	if keep <= 0 {
		keep = 40
	}
	entries, _ := os.ReadDir(t.Dir)
	type dir struct {
		name string
		used time.Time
	}
	dirs := []dir{}
	for _, entry := range entries {
		if info, err := entry.Info(); err == nil && entry.IsDir() && entry.Name() != current {
			dirs = append(dirs, dir{entry.Name(), info.ModTime()})
		}
	}
	slices.SortFunc(dirs, func(a, b dir) int { return b.used.Compare(a.used) })
	for _, old := range dirs[min(len(dirs), keep-1):] {
		_ = os.RemoveAll(filepath.Join(t.Dir, old.name))
		t.mu.Lock()
		delete(t.done, old.name)
		t.mu.Unlock()
	}
}

func (t *Thumbnails) frame(w http.ResponseWriter, r *http.Request, rest string) {
	match := frameFile.FindStringSubmatch(rest)
	if match == nil {
		http.NotFound(w, r)
		return
	}
	path := filepath.Join(t.Dir, match[1], match[2]+".jpg")
	if _, err := os.Stat(path); err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	// A frame never changes once written.
	w.Header().Set("Cache-Control", "private, max-age=86400, immutable")
	http.ServeFile(w, r, path)
}

func jsonError(w http.ResponseWriter, status int, reason string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": reason})
}

// FFmpegGrab grabs frames with the ffmpeg at bin: the keyframe at or before the
// time, the only one decoded, so one frame reads little more than itself.
func FFmpegGrab(bin string) Grab {
	return func(ctx context.Context, input string) Frame {
		file := newFrameReader(ctx, input)
		return func(at time.Duration, out string) error {
			address, closed, err := file.serve()
			if err != nil {
				return err
			}
			defer closed()
			return file.try(func() error {
				// Without an index FFmpeg goes on from the start of the file: that
				// picture is of another scene. And unless its time is reset, FFmpeg
				// drops a frame from before the time asked.
				filter := fmt.Sprintf("select='between(t,-%[1]d,%[1]d)',setpts=0,scale=%[2]d:-2", keyframeReach, thumbnailWidth)
				cmd := exec.CommandContext(ctx, bin, "-nostdin", "-loglevel", "error",
					"-protocol_whitelist", "http,tcp",
					"-skip_frame", "nokey", "-noaccurate_seek", "-ss", fmt.Sprintf("%.3f", at.Seconds()), "-i", address,
					"-map", "0:V:0", "-frames:v", "1", "-vf", filter,
					"-c:v", "mjpeg", "-q:v", "6", "-f", "image2", "-y", out)
				hideChild(cmd)
				output, err := cmd.CombinedOutput()
				if info, missing := os.Stat(out); missing == nil && info.Size() > 0 {
					return nil // its input may have ended by design
				}
				if err != nil {
					return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
				}
				return errors.New("no frame")
			})
		}
	}
}

// findFFmpeg is the ffmpeg beside the service, or else on the PATH.
func findFFmpeg(dir string) string {
	name := "ffmpeg"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	if info, err := os.Stat(filepath.Join(dir, name)); err == nil && !info.IsDir() {
		return filepath.Join(dir, name)
	}
	found, _ := exec.LookPath("ffmpeg")
	return found
}

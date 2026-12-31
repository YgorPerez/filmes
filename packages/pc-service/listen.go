package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

// What the site's subtitles need from the bytes of the file the browser
// plays (#1945, map #1932), read on this computer:
//
//		GET /filmes/listen?src=<the URL the player reads>   {"done", "speech", "track", "noTrack"}
//
//	  - the speech timings of its first 20 minutes (speech.go), to align a
//	    subtitle no text matches;
//	  - its embedded text track, English first, as WebVTT: the reference of a
//	    text sync and the source of a translation.
//
// The first ask starts reading in the background through the reader the
// thumbnails and the fingerprints use (a torrent from the engine, a
// Real-Debrid link through its relay); the answer comes whole once both are
// read, and stays on disk. The site uploads only these timings and this text.
type Listening struct {
	Dir    string
	Engine func() *url.URL
	// Speech decodes the first minutes of audio, mono 16-bit at SpeechRate;
	// nil without ffmpeg.
	Speech          Decode
	ffmpeg, ffprobe string
	// Tracks lists the text subtitle tracks; Extract reads one as WebVTT.
	Tracks  func(ctx context.Context, input string) ([]TextTrack, error)
	Extract func(ctx context.Context, input string, index int) (string, error)
	Start   func(func())

	mu      sync.Mutex
	running string
	cancel  context.CancelFunc
	failed  map[string]bool
	cuts    cuts
}

// TextTrack is a subtitle stream ffmpeg reads as text.
type TextTrack struct {
	Index    int
	Language string
	Forced   bool
}

// EmbeddedTrack is what the site gets of the chosen track.
type EmbeddedTrack struct {
	Language string `json:"language"`
	VTT      string `json:"vtt"`
}

// Listened is the answer: everything once done.
type Listened struct {
	Done    bool           `json:"done"`
	Speech  [][2]int       `json:"speech,omitempty"`
	Track   *EmbeddedTrack `json:"track,omitempty"`
	NoTrack bool           `json:"noTrack,omitempty"`
}

const (
	embeddedPath = "/filmes/embedded"
	listenPath   = "/filmes/listen"
	// SpeechRate is the rate the speech is read at, the fingerprint's.
	SpeechRate = FingerprintRate
	// speechSeconds is how much of the start is read: enough to find the
	// shift and the frame-rate change of a subtitle.
	speechSeconds = 20 * 60
	// trackReadRate reads the whole file for its track faster than it
	// plays, without fetching a torrent all at once.
	trackReadRate = "8"
	// largestTrack bounds what ffmpeg may write of one track.
	largestTrack = 4 << 20
)

func (l *Listening) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	textOnly := r.URL.Path == embeddedPath
	if r.Method != http.MethodGet || (!textOnly && r.URL.Path != listenPath) {
		http.NotFound(w, r)
		return
	}
	if l.Speech == nil {
		jsonError(w, http.StatusNotImplemented, "no ffmpeg")
		return
	}
	scene := !textOnly && r.URL.Query().Has("scene")
	file := lastFile
	if scene {
		file = asideFile // for the subtitle being put on
	}
	input, identity, err := file(l.Engine(), r.URL.Query().Get("src"))
	if err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	if scene {
		l.scene(w, r, input)
		return
	}
	sum := sha256.Sum256([]byte(filepath.Base(r.URL.Path) + "|" + identity))
	key := hex.EncodeToString(sum[:16])
	if listened, ok := l.kept(key); ok {
		writeJSON(w, listened)
		return
	}
	l.ensure(key, input, textOnly)
	if listened, ok := l.kept(key); ok {
		writeJSON(w, listened)
		return
	}
	l.mu.Lock()
	done := l.failed[key]
	l.mu.Unlock()
	writeJSON(w, Listened{Done: done})
}

func (l *Listening) path(key string) string { return filepath.Join(l.Dir, key+".json") }

func (l *Listening) kept(key string) (Listened, bool) {
	var listened Listened
	data, err := os.ReadFile(l.path(key))
	if err != nil || json.Unmarshal(data, &listened) != nil {
		return Listened{}, false
	}
	return listened, true
}

func (l *Listening) ensure(key, input string, textOnly bool) {
	l.mu.Lock()
	if l.running == key {
		l.mu.Unlock()
		return
	}
	if l.cancel != nil {
		l.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	l.running, l.cancel = key, cancel
	l.mu.Unlock()
	start := l.Start
	if start == nil {
		start = func(job func()) { go job() }
	}
	start(func() {
		defer cancel()
		err := l.read(ctx, key, input, textOnly)
		l.mu.Lock()
		defer l.mu.Unlock()
		if l.running == key {
			l.running, l.cancel = "", nil
		}
		if err == nil {
			delete(l.cuts, key)
		}
		if err != nil && ctx.Err() == nil {
			if l.cuts.again(key, err) {
				logf("listen: %s will be read again: %v", key, err)
				return
			}
			logf("listen: giving up on %s: %v", key, err)
			if l.failed == nil {
				l.failed = map[string]bool{}
			}
			l.failed[key] = true
		}
	})
}

func (l *Listening) read(ctx context.Context, key, input string, textOnly bool) error {
	listened := Listened{Done: true}
	if !textOnly {
		speech, err := l.speech(ctx, input)
		if err != nil {
			logf("listen: speech: %v", err)
		}
		if errors.Is(err, errInputCut) {
			return err
		}
		listened.Speech = speech
	}
	var err error
	listened.Track, listened.NoTrack, err = l.track(ctx, input)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	// The answer is kept for good, and the next one may have it whole.
	if errors.Is(err, errInputCut) {
		return err
	}
	if listened.Speech == nil && listened.Track == nil && !listened.NoTrack {
		return errors.New("no reading available")
	}
	data, err := json.Marshal(listened)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(l.Dir, 0o700); err != nil {
		return err
	}
	part := l.path(key) + ".part"
	if err := os.WriteFile(part, data, 0o600); err != nil {
		return err
	}
	return os.Rename(part, l.path(key))
}

func (l *Listening) speech(ctx context.Context, input string) ([][2]int, error) {
	audio, err := l.Speech(ctx, input)
	if err != nil {
		return nil, err
	}
	spans, err := speechOf(audio)
	if closed := audio.Close(); err == nil {
		err = closed
	}
	if err == nil && len(spans) == 0 {
		err = errors.New("no speech")
	}
	return spans, err
}

// track reads the chosen text track; nil and true when the file has none.
// The error is the reading's of the track.
func (l *Listening) track(ctx context.Context, input string) (*EmbeddedTrack, bool, error) {
	if l.Tracks == nil || l.Extract == nil {
		return nil, false, nil
	}
	tracks, err := l.Tracks(ctx, input)
	if err != nil {
		logf("listen: tracks: %v", err)
		return nil, false, nil
	}
	chosen, ok := chooseTrack(tracks)
	if !ok {
		return nil, true, nil
	}
	vtt, err := l.Extract(ctx, input, chosen.Index)
	if err != nil || !strings.Contains(vtt, "-->") {
		logf("listen: track %d: %v", chosen.Index, err)
		return nil, false, err
	}
	return &EmbeddedTrack{Language: chosen.Language, VTT: vtt}, false, nil
}

// chooseTrack takes the full English track, else the first full one with a
// language: a translation starts from English, a sync from any.
func chooseTrack(tracks []TextTrack) (TextTrack, bool) {
	var other *TextTrack
	for i, t := range tracks {
		if t.Forced || t.Language == "" {
			continue
		}
		if t.Language == "en" {
			return t, true
		}
		if other == nil {
			other = &tracks[i]
		}
	}
	if other == nil {
		return TextTrack{}, false
	}
	return *other, true
}

// speechOf reads 16-bit little-endian PCM at SpeechRate to its end.
func speechOf(audio io.Reader) ([][2]int, error) {
	d := SpeechDetector{Rate: SpeechRate}
	reader := bufio.NewReaderSize(audio, 1<<16)
	chunk := make([]byte, 1<<15)
	samples := make([]float64, 0, len(chunk)/2)
	odd := []byte{}
	for {
		n, err := reader.Read(chunk)
		data := append(odd, chunk[:n]...)
		samples = samples[:0]
		for i := 0; i+1 < len(data); i += 2 {
			samples = append(samples, float64(int16(binary.LittleEndian.Uint16(data[i:])))/32768)
		}
		odd = append([]byte{}, data[len(data)&^1:]...)
		d.Feed(samples)
		if errors.Is(err, io.EOF) {
			return d.Finish(), nil
		}
		if err != nil {
			return nil, err
		}
	}
}

// FFmpegSpeech decodes the first 20 minutes of the first audio track, mono
// at SpeechRate, as fast as ffmpeg reads them.
func FFmpegSpeech(bin string) Decode {
	return func(ctx context.Context, input string) (io.ReadCloser, error) {
		return decodeScene(ctx, bin, input, "0:a:0", 0, speechSeconds)
	}
}

func decodeScene(ctx context.Context, bin, input, stream string, start, duration int) (io.ReadCloser, error) {
	args := []string{"-nostdin", "-loglevel", "error", "-protocol_whitelist", "http,https,tcp,tls"}
	// Let ffmpeg decode across the seek and keep any gap before the
	// selected stream's first sample on the media clock.
	seek := max(0, start-10)
	if seek > 0 {
		args = append(args, "-ss", fmt.Sprint(seek))
	}
	args = append(args, "-i", input, "-ss", fmt.Sprint(start-seek), "-af", "aresample=async=1:first_pts=0",
		"-map", stream, "-vn", "-t", fmt.Sprint(duration),
		"-ac", "1", "-ar", fmt.Sprint(SpeechRate), "-f", "s16le", "-")
	cmd := exec.CommandContext(ctx, bin, args...)
	hideChild(cmd)
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	return decode(cmd, out)
}

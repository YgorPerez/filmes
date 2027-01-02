package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync"
	"sync/atomic"
	"time"
)

// WholeReader reads a file to its end once for the two that need all of it
// (#6122): the audio fingerprint, and the text track for the subtitles. Whoever
// asks first starts the read, and the other joins it or finds its result.
type WholeReader struct {
	Tracks func(ctx context.Context, input string) ([]TextTrack, error)
	// Alone reads one text track, for what the shared read cannot give.
	Alone func(ctx context.Context, input string, index int) (string, error)
	// Open decodes the first voice, as Decode does, and writes the text track
	// to the file at text. It writes no text if track is -1.
	Open func(ctx context.Context, input string, track int, text string) (io.ReadCloser, error)
	// Rate is how many seconds of the file are read in one, wholeRate and
	// hurryRate if nil. hurry is true once the text was asked for.
	Rate func(hurry bool) float64
	// Dir has the text while it is read, the system's own if empty.
	Dir string

	mu     sync.Mutex
	now    *wholeRead
	listed string // the input of tracks
	tracks []TextTrack
}

type wholeRead struct {
	input  string
	cancel context.CancelFunc
	users  int         // guarded by the reader's mu
	hurry  atomic.Bool // the text was asked for
	done   chan struct{}
	// Set before done closes.
	points []uint32
	track  int
	vtt    string
	err    error
}

// Ahead of the player, without fetching the whole file at once. For a sync or a
// translation, which wait for the text, it goes faster. Still the film of any
// player comes first: the engine holds this read for it (lastFile).
const (
	wholeRate = 2
	hurryRate = 8
)

// Points is the fingerprint of input's first voice.
func (w *WholeReader) Points(ctx context.Context, input string) ([]uint32, error) {
	r, err := w.join(ctx, input, false)
	if err != nil {
		return nil, err
	}
	return r.points, r.err
}

// Extract reads one text track of input as WebVTT.
func (w *WholeReader) Extract(ctx context.Context, input string, index int) (string, error) {
	r, err := w.join(ctx, input, true)
	switch {
	case err != nil:
		return "", err
	case r.err == nil && r.track == index && r.vtt != "":
		return r.vtt, nil
	case errors.Is(r.err, errInputCut):
		return "", r.err
	}
	return w.Alone(ctx, input, index)
}

// List is the text tracks of input, which both readers choose from.
func (w *WholeReader) List(ctx context.Context, input string) ([]TextTrack, error) {
	w.mu.Lock()
	known, tracks := w.listed == input, w.tracks
	w.mu.Unlock()
	if known {
		return tracks, nil
	}
	tracks, err := w.Tracks(ctx, input)
	if err == nil {
		w.mu.Lock()
		w.listed, w.tracks = input, tracks
		w.mu.Unlock()
	}
	return tracks, err
}

// join waits for the read of input, which goes on while someone does.
func (w *WholeReader) join(ctx context.Context, input string, hurry bool) (*wholeRead, error) {
	w.mu.Lock()
	r := w.now
	if r == nil || r.input != input {
		run, cancel := context.WithCancel(context.Background())
		r = &wholeRead{input: input, cancel: cancel, done: make(chan struct{}), track: -1}
		w.now = r
		go func() {
			defer cancel()
			r.err = w.read(run, r)
			w.mu.Lock()
			if r.err != nil && w.now == r {
				w.now = nil // the next one reads again
			}
			w.mu.Unlock()
			close(r.done)
		}()
	}
	r.users++
	w.mu.Unlock()
	if hurry {
		r.hurry.Store(true)
	}
	defer func() {
		w.mu.Lock()
		defer w.mu.Unlock()
		if r.users--; r.users > 0 {
			return
		}
		select {
		case <-r.done:
		default:
			r.cancel()
			if w.now == r {
				w.now = nil
			}
		}
	}()
	select {
	case <-r.done:
		return r, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (w *WholeReader) read(ctx context.Context, r *wholeRead) error {
	track := -1
	if w.Tracks != nil {
		tracks, err := w.List(ctx, r.input)
		if err != nil && ctx.Err() == nil {
			logf("whole read: tracks: %v", err)
		}
		if chosen, ok := chooseTrack(tracks); ok {
			track = chosen.Index
		}
	}
	err := w.pass(ctx, r, track)
	if err != nil && track >= 0 && len(r.points) == 0 && !errors.Is(err, errInputCut) && ctx.Err() == nil {
		// It may be the text it cannot write. The voice goes on without.
		logf("whole read: without its text: %v", err)
		err = w.pass(ctx, r, -1)
	}
	return err
}

const textPart = "filmes-text-"

// keepIn has the texts being read in dir, without those a Motor that stopped
// in the middle left there.
func (w *WholeReader) keepIn(dir string) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		logf("whole read: no directory for the text")
		return
	}
	w.Dir = dir
	left, _ := filepath.Glob(filepath.Join(dir, textPart+"*")) // only a bad pattern fails
	for _, file := range left {
		if os.Remove(file) != nil {
			logf("whole read: a text left behind stays")
		}
	}
}

func (w *WholeReader) pass(ctx context.Context, r *wholeRead, track int) error {
	text := ""
	if track >= 0 {
		file, err := os.CreateTemp(w.Dir, textPart)
		if err != nil {
			return errors.New("no place for the text")
		}
		text = file.Name()
		_ = file.Close()
		defer os.Remove(text)
	}
	audio, err := w.Open(ctx, r.input, track, text)
	if err != nil {
		return err
	}
	points, err := fingerprintOf(&paced{Reader: audio, ctx: ctx, rate: w.rateOf(r), last: time.Now()})
	if closed := audio.Close(); err == nil {
		err = closed
	}
	if err = errors.Join(err, ctx.Err()); err != nil {
		return err
	}
	r.points, r.track = points, track
	if track >= 0 {
		if info, err := os.Stat(text); err != nil || info.Size() > largestTrack {
			logf("whole read: the text is missing or too large")
			return nil
		}
		vtt, err := os.ReadFile(text)
		if err != nil {
			logf("whole read: the text cannot be read back")
			return nil
		}
		r.vtt = string(vtt)
	}
	return nil
}

func (w *WholeReader) rateOf(r *wholeRead) func() float64 {
	return func() float64 {
		switch hurry := r.hurry.Load(); {
		case w.Rate != nil:
			return w.Rate(hurry)
		case hurry:
			return hurryRate
		}
		return wholeRate
	}
}

// paced lets the voice through at the rate of the read. FFmpeg, whose output is
// not taken, stops reading the file.
type paced struct {
	io.Reader
	ctx    context.Context
	rate   func() float64
	last   time.Time
	credit float64 // seconds of the film that may pass now
}

func (p *paced) Read(b []byte) (int, error) {
	for {
		rate, now := p.rate(), time.Now()
		// A read that was held does not hurry afterwards.
		p.credit = min(p.credit+rate*now.Sub(p.last).Seconds(), rate)
		p.last = now
		if p.credit > 0 {
			break
		}
		select {
		case <-time.After(100 * time.Millisecond):
		case <-p.ctx.Done():
			return 0, p.ctx.Err()
		}
	}
	n, err := p.Reader.Read(b[:min(len(b), FingerprintRate)]) // half a second
	p.credit -= float64(n) / (2 * FingerprintRate)
	return n, err
}

// FFmpegWhole is a WholeReader with the ffmpeg at bin.
func FFmpegWhole(bin string) *WholeReader {
	return &WholeReader{Open: func(ctx context.Context, input string, track int, text string) (io.ReadCloser, error) {
		args := []string{"-nostdin", "-loglevel", "error", "-protocol_whitelist", "http,https,tcp,tls", "-i", input,
			"-map", "0:a:0", "-ac", "1", "-ar", fmt.Sprint(FingerprintRate), "-f", "s16le", "pipe:1"}
		if track >= 0 {
			args = append(args, "-map", "0:"+strconv.Itoa(track), "-c:s", "webvtt", "-f", "webvtt", "-y", "file:"+text)
		}
		cmd := exec.CommandContext(ctx, bin, args...)
		hideChild(cmd)
		out, err := cmd.StdoutPipe()
		if err != nil {
			return nil, err
		}
		return decode(cmd, out)
	}}
}

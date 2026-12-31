package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"math/cmplx"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// The Impressão do áudio (#1947, map #1932): the audio of the file the
// browser plays, read on this computer and reduced to one 32-bit point per
// hop (about 8 a second, ~80 KB for 45 minutes). The site uploads only the
// points; the VPS compares the season's and finds the intro, the recap and
// the credits when IntroDB has none. The Android app computes the same
// points from the audio it plays (AudioFingerprint.kt): keep the two alike.
//
// The points follow Haitsma and Kalker: mono 11025 Hz, a Hann window of
// 4096 samples every 1365, 33 bands spaced evenly in pitch from 300 to 2000
// Hz, and bit m set when the energy difference of bands m and m+1 grew since
// the frame before. A silent frame is 0: nothing is known there.
const (
	FingerprintRate  = 11025
	fingerprintFrame = 4096
	fingerprintHop   = 1365
	fingerprintBands = 33
	fingerprintLow   = 300.0
	fingerprintHigh  = 2000.0
	// Below this mean power a frame is silence.
	fingerprintSilence = 1e-9
	fingerprintPath    = "/filmes/fingerprint"
	// Twice the speed of playback: ahead of the player, without fetching the
	// whole torrent at once.
	fingerprintReadRate = "2"
)

var (
	fingerprintWindow = func() []float64 {
		w := make([]float64, fingerprintFrame)
		for i := range w {
			w[i] = 0.5 - 0.5*math.Cos(2*math.Pi*float64(i)/fingerprintFrame)
		}
		return w
	}()
	fingerprintEdges = func() []int {
		edges := make([]int, fingerprintBands+1)
		for k := range edges {
			f := fingerprintLow * math.Pow(fingerprintHigh/fingerprintLow, float64(k)/fingerprintBands)
			edges[k] = int(math.Round(f * fingerprintFrame / FingerprintRate))
		}
		return edges
	}()
)

// Fingerprinter turns mono 11025 Hz samples, fed in any pieces, into points.
type Fingerprinter struct {
	buffer   []float64
	previous []float64
	Points   []uint32
}

// Feed takes 16-bit samples.
func (f *Fingerprinter) Feed(samples []int16) {
	for _, s := range samples {
		f.buffer = append(f.buffer, float64(s)/32768)
	}
	for len(f.buffer) >= fingerprintFrame {
		energies := bandEnergies(f.buffer[:fingerprintFrame])
		if f.previous != nil {
			f.Points = append(f.Points, point(f.previous, energies))
		}
		f.previous = energies
		f.buffer = f.buffer[fingerprintHop:]
	}
}

func bandEnergies(frame []float64) []float64 {
	x := make([]complex128, fingerprintFrame)
	for i, s := range frame {
		x[i] = complex(s*fingerprintWindow[i], 0)
	}
	fft(x)
	energies := make([]float64, fingerprintBands+1)
	total := 0.0
	for m := 0; m < fingerprintBands; m++ {
		for b := fingerprintEdges[m]; b < fingerprintEdges[m+1]; b++ {
			p := real(x[b])*real(x[b]) + imag(x[b])*imag(x[b])
			energies[m] += p
		}
		total += energies[m]
	}
	// The last slot keeps the frame's mean power, for silence.
	energies[fingerprintBands] = total / fingerprintFrame
	return energies
}

func point(before, now []float64) uint32 {
	if now[fingerprintBands] < fingerprintSilence {
		return 0
	}
	var p uint32
	for m := 0; m < 32; m++ {
		if (now[m]-now[m+1])-(before[m]-before[m+1]) > 0 {
			p |= 1 << m
		}
	}
	return p
}

// fft is an in-place radix-2 Cooley-Tukey transform.
func fft(x []complex128) {
	n := len(x)
	for i, j := 1, 0; i < n; i++ {
		bit := n >> 1
		for ; j&bit != 0; bit >>= 1 {
			j ^= bit
		}
		j ^= bit
		if i < j {
			x[i], x[j] = x[j], x[i]
		}
	}
	for size := 2; size <= n; size <<= 1 {
		step := cmplx.Exp(complex(0, -2*math.Pi/float64(size)))
		for start := 0; start < n; start += size {
			w := complex(1, 0)
			for k := 0; k < size/2; k++ {
				a, b := x[start+k], w*x[start+k+size/2]
				x[start+k], x[start+k+size/2] = a+b, a-b
				w *= step
			}
		}
	}
}

// Decode gives the file's audio as mono 11025 Hz little-endian 16-bit PCM.
type Decode func(ctx context.Context, input string) (io.ReadCloser, error)

// Fingerprints answers the player which points of a file it has:
//
//	GET /filmes/fingerprint?src=<the URL the player reads>   {"done", "points"}
//
// The first ask starts reading the file's audio in the background, through
// the same reader the thumbnails use (a torrent from the engine, a
// Real-Debrid link through the engine's relay); the points come once the
// whole file was read, and stay on disk for the next ask.
type Fingerprints struct {
	Dir    string
	Engine func() *url.URL
	// Decode is nil without ffmpeg: then there is no fingerprint.
	Decode Decode
	Keep   int
	Start  func(func())

	mu      sync.Mutex
	running string
	cancel  context.CancelFunc
	failed  map[string]bool
	cuts    cuts
}

// Reading is what the player learns: points once done, base64 of
// little-endian 32-bit integers.
type Reading struct {
	Done   bool   `json:"done"`
	Points string `json:"points,omitempty"`
}

func (f *Fingerprints) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet || r.URL.Path != fingerprintPath {
		http.NotFound(w, r)
		return
	}
	if f.Decode == nil {
		jsonError(w, http.StatusNotImplemented, "no ffmpeg")
		return
	}
	input, identity, err := asideFile(f.Engine(), r.URL.Query().Get("src"))
	if err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	sum := sha256.Sum256([]byte("fingerprint|" + identity))
	key := hex.EncodeToString(sum[:16])
	reading := f.reading(key)
	if !reading.Done {
		f.ensure(key, input)
		reading = f.reading(key)
	}
	writeJSON(w, reading)
}

func (f *Fingerprints) reading(key string) Reading {
	if data, err := os.ReadFile(filepath.Join(f.Dir, key+".bin")); err == nil {
		return Reading{Done: true, Points: base64.StdEncoding.EncodeToString(data)}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	return Reading{Done: f.failed[key]}
}

func (f *Fingerprints) ensure(key, input string) {
	f.mu.Lock()
	if f.running == key {
		f.mu.Unlock()
		return
	}
	if f.cancel != nil {
		f.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	f.running, f.cancel = key, cancel
	f.mu.Unlock()
	start := f.Start
	if start == nil {
		start = func(job func()) { go job() }
	}
	start(func() {
		defer cancel()
		err := f.read(ctx, key, input)
		f.mu.Lock()
		defer f.mu.Unlock()
		if f.running == key {
			f.running, f.cancel = "", nil
		}
		if err == nil {
			delete(f.cuts, key)
		}
		if err != nil && ctx.Err() == nil {
			if f.cuts.again(key, err) {
				logf("fingerprint: %s will be read again: %v", key, err)
				return
			}
			logf("fingerprint: giving up on %s: %v", key, err)
			if f.failed == nil {
				f.failed = map[string]bool{}
			}
			f.failed[key] = true
		}
	})
}

func (f *Fingerprints) read(ctx context.Context, key, input string) error {
	audio, err := f.Decode(ctx, input)
	if err != nil {
		return err
	}
	points, err := fingerprintOf(audio)
	if closed := audio.Close(); err == nil {
		err = closed
	}
	if err != nil {
		return err
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if len(points) == 0 {
		return errors.New("no audio")
	}
	if err := os.MkdirAll(f.Dir, 0o700); err != nil {
		return err
	}
	data := make([]byte, 4*len(points))
	for i, p := range points {
		binary.LittleEndian.PutUint32(data[4*i:], p)
	}
	part := filepath.Join(f.Dir, key+".part")
	if err := os.WriteFile(part, data, 0o600); err != nil {
		return err
	}
	f.evict(key)
	return os.Rename(part, filepath.Join(f.Dir, key+".bin"))
}

// fingerprintOf reads 16-bit little-endian PCM to its end.
func fingerprintOf(audio io.Reader) ([]uint32, error) {
	var fp Fingerprinter
	reader := bufio.NewReaderSize(audio, 1<<16)
	chunk := make([]byte, 1<<15)
	samples := make([]int16, 0, len(chunk)/2)
	odd := []byte{}
	for {
		n, err := reader.Read(chunk)
		data := append(odd, chunk[:n]...)
		samples = samples[:0]
		for i := 0; i+1 < len(data); i += 2 {
			samples = append(samples, int16(binary.LittleEndian.Uint16(data[i:])))
		}
		odd = append([]byte{}, data[len(data)&^1:]...)
		fp.Feed(samples)
		if errors.Is(err, io.EOF) {
			return fp.Points, nil
		}
		if err != nil {
			return nil, err
		}
	}
}

// evict keeps the newest fingerprints (40 by default).
func (f *Fingerprints) evict(current string) {
	keep := f.Keep
	if keep <= 0 {
		keep = 40
	}
	entries, _ := os.ReadDir(f.Dir)
	type file struct {
		name string
		used time.Time
	}
	files := []file{}
	for _, entry := range entries {
		info, err := entry.Info()
		if err == nil && strings.HasSuffix(entry.Name(), ".bin") && entry.Name() != current+".bin" {
			files = append(files, file{entry.Name(), info.ModTime()})
		}
	}
	slices.SortFunc(files, func(a, b file) int { return b.used.Compare(a.used) })
	for _, old := range files[min(len(files), keep-1):] {
		_ = os.Remove(filepath.Join(f.Dir, old.name))
	}
}

func writeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(value)
}

// FFmpegDecode decodes the audio with the ffmpeg at bin: the first audio
// track, mixed to mono at 11025 Hz, read at twice the speed of playback.
func FFmpegDecode(bin string) Decode {
	return func(ctx context.Context, input string) (io.ReadCloser, error) {
		cmd := exec.CommandContext(ctx, bin, "-nostdin", "-loglevel", "error",
			"-protocol_whitelist", "http,https,tcp,tls",
			"-readrate", fingerprintReadRate, "-i", input,
			"-map", "0:a:0", "-vn", "-ac", "1", "-ar", fmt.Sprint(FingerprintRate),
			"-f", "s16le", "-")
		hideChild(cmd)
		out, err := cmd.StdoutPipe()
		if err != nil {
			return nil, err
		}
		return decode(cmd, out)
	}
}

type decoding struct {
	io.ReadCloser
	cmd   *exec.Cmd
	input inputWatch
}

func decode(cmd *exec.Cmd, out io.ReadCloser) (io.ReadCloser, error) {
	d := &decoding{ReadCloser: out, cmd: cmd}
	cmd.Stderr = &d.input
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return d, nil
}

// Close waits for ffmpeg: a file it could not read, or not to its end, is an
// error, not a short fingerprint.
func (d *decoding) Close() error {
	_ = d.ReadCloser.Close()
	if err := d.cmd.Wait(); err != nil {
		return err
	}
	if d.input.cut {
		return errInputCut
	}
	return nil
}

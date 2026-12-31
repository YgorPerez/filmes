package main

import (
	"context"
	"errors"
	"image/jpeg"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// source serves a film as a host does and counts what it is asked.
type source struct {
	*httptest.Server
	mu     sync.Mutex
	ranges map[string]int
	bytes  int64
	asks   int
	// before may answer in the film's place.
	before func(w http.ResponseWriter) bool
}

type countedWriter struct {
	http.ResponseWriter
	s *source
}

func (c countedWriter) Write(p []byte) (int, error) {
	n, err := c.ResponseWriter.Write(p)
	c.s.mu.Lock()
	c.s.bytes += int64(n)
	c.s.mu.Unlock()
	return n, err
}

// told is how much the source was asked so far.
func (s *source) told() (asks int, bytes int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.asks, s.bytes
}

func filmSource(t *testing.T, film string) *source {
	t.Helper()
	s := &source{ranges: map[string]int{}}
	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		s.asks++
		s.ranges[r.Header.Get("Range")]++
		before := s.before
		s.mu.Unlock()
		if before != nil && before(w) {
			return
		}
		http.ServeFile(countedWriter{w, s}, r, film)
	}))
	t.Cleanup(s.Close)
	return s
}

// clockFilm is 120 s of sound at about 1 MiB/s, a keyframe every 5 s, and a
// picture whose grey is twice its second. more goes before the output's name.
func clockFilm(t *testing.T, name string, more ...string) (bin, film string) {
	t.Helper()
	bin, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("no ffmpeg on this machine")
	}
	film = filepath.Join(t.TempDir(), name)
	args := []string{
		"-loglevel", "error", "-f", "lavfi", "-i", "color=black:size=64x36:rate=4,format=gray,geq=lum='2*floor(T)',format=yuv420p",
		"-f", "lavfi", "-i", "anoisesrc=sample_rate=48000,aformat=channel_layouts=5.1", "-t", "120",
		"-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-qp", "4", "-bf", "2", "-g", "20", "-keyint_min", "20", "-sc_threshold", "0",
		"-color_range", "pc", "-c:a", "pcm_s24le",
	}
	if out, err := exec.Command(bin, append(append(args, more...), film)...).CombinedOutput(); err != nil {
		t.Fatalf("no test film: %v %s", err, out)
	}
	return bin, film
}

// fontFile is what a film's subtitles carry, larger than a request.
func fontFile(t *testing.T) string {
	t.Helper()
	font := filepath.Join(t.TempDir(), "font.ttf")
	if err := os.WriteFile(font, make([]byte, 5<<20), 0o600); err != nil {
		t.Fatal(err)
	}
	return font
}

// second is the time of the picture in the frame at path.
func second(t *testing.T, path string) int {
	t.Helper()
	file, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	picture, err := jpeg.Decode(file)
	if err != nil {
		t.Fatal(err)
	}
	r, _, _, _ := picture.At(100, 50).RGBA()
	// The film's black is 16 and its white 235.
	return int(math.Round((float64(r>>8) - 16) * 255 / 219 / 2))
}

func TestTheFramesOfAFilmReadLittleMoreThanThemselves(t *testing.T) {
	for _, tt := range []struct {
		name string
		more []string
	}{
		{"fonts.mkv", []string{"-attach", fontFile(t), "-metadata:s:t", "mimetype=font/ttf"}},
		{"end.mov", nil},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			bin, film := clockFilm(t, tt.name, tt.more...)
			source := filmSource(t, film)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			frame := FFmpegGrab(bin)(ctx, source.URL)
			out := filepath.Join(t.TempDir(), "frame.jpg")
			for at := 5; at < 120; at += 10 {
				_ = os.Remove(out)
				if err := frame(time.Duration(at)*time.Second+2*time.Second, out); err != nil {
					t.Fatalf("%d s: %v", at, err)
				}
				if got := second(t, out); got != at {
					t.Errorf("the frame for %d s is of %d s", at+2, got)
				}
			}
			for asked, times := range source.ranges {
				if times > 1 || strings.HasSuffix(asked, "-") {
					t.Errorf("%q was asked %d times", asked, times)
				}
			}
			// The start of the film and its index, then one range for each frame.
			if asks, bytes := source.told(); asks > 24 || bytes > 24<<20 {
				t.Errorf("12 frames took %d requests and %d MiB", asks, bytes>>20)
			}
		})
	}
}

// With no index FFmpeg cannot find a time, and gives the picture it is at.
func TestAFilmWithoutAnIndexGetsNoFrameOfAnotherScene(t *testing.T) {
	t.Parallel()
	bin, film := clockFilm(t, "live.mkv", "-live", "1")
	source := filmSource(t, film)
	out := filepath.Join(t.TempDir(), "frame.jpg")
	if err := FFmpegGrab(bin)(t.Context(), source.URL)(100*time.Second, out); err == nil {
		if got := second(t, out); got < 70 {
			t.Fatalf("the frame for 100 s is of %d s", got)
		}
	}
}

// A keyframe that one request does not hold is read on.
func TestALargeKeyframeIsReadWhole(t *testing.T) {
	t.Parallel()
	bin, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("no ffmpeg on this machine")
	}
	film := filepath.Join(t.TempDir(), "large.mkv")
	if out, err := exec.Command(bin, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=1,noise=alls=100:allf=t",
		"-t", "24", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-qp", "1", "-g", "6", film).CombinedOutput(); err != nil {
		t.Fatalf("no test film: %v %s", err, out)
	}
	source := filmSource(t, film)
	frame := FFmpegGrab(bin)(t.Context(), source.URL)
	for _, at := range []int{2, 20, 14} {
		if err := frame(time.Duration(at)*time.Second, filepath.Join(t.TempDir(), "frame.jpg")); err != nil {
			t.Errorf("%d s: %v", at, err)
		}
	}
	for asked, times := range source.ranges {
		if times > 1 {
			t.Errorf("%q was asked %d times", asked, times)
		}
	}
}

// The pieces of a film come from one file. Another one ends the job.
func TestASourceThatIsNotTheSameFileIsRefused(t *testing.T) {
	t.Parallel()
	bin, film := clockFilm(t, "film.mkv")
	for name, answer := range map[string]func(w http.ResponseWriter){
		"no ranges": func(w http.ResponseWriter) { _, _ = w.Write(make([]byte, 100)) },
		"another length": func(w http.ResponseWriter) {
			w.Header().Set("Content-Range", "bytes 0-1048575/9999999")
			w.Header().Set("Content-Length", "1048576")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(make([]byte, 1<<20))
		},
	} {
		source := filmSource(t, film)
		frame := FFmpegGrab(bin)(t.Context(), source.URL)
		out := filepath.Join(t.TempDir(), "frame.jpg")
		if err := frame(5*time.Second, out); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		_ = os.Remove(out)
		source.mu.Lock()
		source.before = func(w http.ResponseWriter) bool { answer(w); return true }
		source.mu.Unlock()
		asks, _ := source.told()
		if err := frame(90*time.Second, out); !errors.Is(err, errOtherFile) {
			t.Errorf("%s: %v", name, err)
		}
		if err := frame(60*time.Second, out); err == nil {
			t.Errorf("%s: a frame after it", name)
		}
		if now, _ := source.told(); now != asks+1 {
			t.Errorf("%s: %d more requests", name, now-asks)
		}
	}
}

// A host fails now and then. That costs a frame at most, and the film the rest
// of them never.
func TestAPassingFailureDoesNotEndTheFrames(t *testing.T) {
	t.Parallel()
	bin, film := clockFilm(t, "film.mkv")
	refused := func(w http.ResponseWriter) { w.WriteHeader(http.StatusBadGateway) }
	cut := func(w http.ResponseWriter) {
		w.Header().Set("Content-Length", "1048576")
		w.Header().Set("Content-Range", "bytes 0-1048575/99999999")
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(make([]byte, 1000))
		panic(http.ErrAbortHandler)
	}
	gone := func(http.ResponseWriter) { panic(http.ErrAbortHandler) }
	for _, tt := range []struct {
		name  string
		fail  func(http.ResponseWriter)
		first int // the request that fails, and how many
		count int
		lost  int // at most: Go itself asks again on a connection that was closed
	}{
		{"one at the start", refused, 1, 1, 0},
		{"the start, twice", refused, 1, 2, 1},
		{"one cut in the middle", cut, 13, 1, 0},
		{"no answer in the middle", gone, 13, 2, 1},
		{"refused for a while", refused, 13, 4, 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			source, ask := filmSource(t, film), 0
			source.before = func(w http.ResponseWriter) bool {
				source.mu.Lock()
				ask++
				fails := ask >= tt.first && ask < tt.first+tt.count
				source.mu.Unlock()
				if fails {
					tt.fail(w)
				}
				return fails
			}
			thumbs := &Thumbnails{Dir: t.TempDir(), Grab: FFmpegGrab(bin)}
			sheet := Sheet{Key: "film", Interval: 10, Count: 12}
			dir := filepath.Join(thumbs.Dir, sheet.Key)
			if err := os.MkdirAll(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			thumbs.frames(t.Context(), sheet, source.URL, dir)
			if thumbs.fill(&sheet); len(sheet.Ready) < sheet.Count-tt.lost {
				t.Errorf("%d of %d frames: %v", len(sheet.Ready), sheet.Count, sheet.Ready)
			}
		})
	}
}

// Some hosts refuse the name of Go's own client (#6101).
func TestTheFramesAreAskedForByName(t *testing.T) {
	names := make(chan string, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		names <- r.UserAgent()
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	if err := newFrameReader(t.Context(), server.URL).begin(); !errors.Is(err, errOtherFile) {
		t.Error(err)
	}
	if name := <-names; name != "filmes-motor/"+Version {
		t.Errorf("asked as %q", name)
	}
}

func TestTheFontsAreShownAsPadding(t *testing.T) {
	f := &frameReader{hole: [2]int64{100, 100 + 3<<20}}
	b := []byte{}
	for at := f.hole[0]; at < f.hole[1]; {
		p := f.void(at)
		b, at = append(b, p...), at+int64(len(p))
	}
	if e, ok := element(b, 0, len(b)); !ok || e.id != 0xec || e.end != 3<<20 {
		t.Fatalf("got %+v", e)
	}
	if got := f.void(105); len(got) != framePiece || got[3] != b[8] {
		t.Fatal("the middle of the padding is not its middle")
	}
}

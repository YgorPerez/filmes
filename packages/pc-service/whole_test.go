package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// spokenFilm is 20 s of a tone, with an English and a Portuguese text.
func spokenFilm(t *testing.T, sound bool) (bin, probe, film string) {
	t.Helper()
	bin, err := exec.LookPath("ffmpeg")
	probe, perr := exec.LookPath("ffprobe")
	if err != nil || perr != nil {
		t.Skip("no ffmpeg and ffprobe on this machine")
	}
	dir := t.TempDir()
	args := []string{"-loglevel", "error", "-f", "lavfi", "-i", "color=black:size=64x36:rate=4:duration=20"}
	if sound {
		args = append(args, "-f", "lavfi", "-i", "aevalsrc='sin(2*PI*t*(300+200*floor(t)))':s=48000:d=20")
	}
	for _, language := range []string{"por", "eng"} {
		var cues strings.Builder
		for i := range 20 {
			fmt.Fprintf(&cues, "%d\n00:00:%02d,000 --> 00:00:%02d,500\n%s %d\n\n", i+1, i, i, language, i)
		}
		file := filepath.Join(dir, language+".srt")
		if err := os.WriteFile(file, []byte(cues.String()), 0o600); err != nil {
			t.Fatal(err)
		}
		args = append(args, "-i", file)
	}
	film = filepath.Join(dir, "film.mkv")
	args = append(args, "-map", "0", "-map", "1", "-map", "2")
	if sound {
		args = append(args, "-map", "3")
	}
	args = append(args, "-c:a", "pcm_s16le", "-metadata:s:s:0", "language=por", "-metadata:s:s:1", "language=eng", film)
	if out, err := exec.Command(bin, args...).CombinedOutput(); err != nil {
		t.Fatalf("no test film: %v %s", err, out)
	}
	return bin, probe, film
}

func atOnce(bool) float64 { return 1e6 }

// opens counts the reads of a real WholeReader.
func opens(bin, probe string) (*WholeReader, *atomic.Int32) {
	w, n := FFmpegWhole(bin), &atomic.Int32{}
	w.Rate = atOnce
	open := w.Open
	w.Open = func(ctx context.Context, input string, track int, text string) (io.ReadCloser, error) {
		n.Add(1)
		return open(ctx, input, track, text)
	}
	alone := FFmpegExtract(bin)
	w.Tracks, w.Alone = FFprobeTracks(probe), func(ctx context.Context, input string, index int) (string, error) {
		n.Add(1)
		return alone(ctx, input, index)
	}
	return w, n
}

func TestTheFingerprintAndTheTextOfAFileComeFromOneRead(t *testing.T) {
	bin, probe, film := spokenFilm(t, true)
	source := filmSource(t, film)
	want, err := FFmpegExtract(bin)(t.Context(), source.URL, 3)
	if err != nil || strings.Count(want, "-->") != 20 || !strings.Contains(want, "eng 19") {
		t.Fatalf("the text alone: %v %q", err, want)
	}
	voice, _ := opens(bin, probe)
	voice.Tracks = nil
	points, err := voice.Points(t.Context(), source.URL)
	if err != nil || len(points) < 100 {
		t.Fatalf("the voice alone: %v, %d points", err, len(points))
	}
	for _, textFirst := range []bool{false, true} {
		w, reads := opens(bin, probe)
		var got []uint32
		var text string
		var voiceErr, textErr error
		asks := []func(){
			func() { got, voiceErr = w.Points(t.Context(), source.URL) },
			func() { text, textErr = w.Extract(t.Context(), source.URL, 3) },
		}
		if textFirst {
			slices.Reverse(asks)
		}
		var both sync.WaitGroup
		both.Go(asks[0])
		for reads.Load() == 0 { // it may be over by the time the other asks
			time.Sleep(time.Millisecond)
		}
		both.Go(asks[1])
		both.Wait()
		if voiceErr != nil || textErr != nil || !slices.Equal(got, points) || text != want {
			t.Errorf("text first %v: %v %v, %d points, %d lines", textFirst, voiceErr, textErr, len(got), strings.Count(text, "-->"))
		}
		// One that asks when both are done finds them.
		if again, err := w.Extract(t.Context(), source.URL, 3); err != nil || again != want {
			t.Errorf("text first %v: asked again: %v", textFirst, err)
		}
		if n := reads.Load(); n != 1 {
			t.Errorf("text first %v: the file was read %d times", textFirst, n)
		}
	}
}

func TestATextTheSharedReadDoesNotGiveIsReadAlone(t *testing.T) {
	t.Run("another track", func(t *testing.T) {
		bin, probe, film := spokenFilm(t, true)
		source := filmSource(t, film)
		w, _ := opens(bin, probe)
		if text, err := w.Extract(t.Context(), source.URL, 2); err != nil || !strings.Contains(text, "por 19") {
			t.Fatalf("%v %q", err, text)
		}
	})
	t.Run("a film without sound", func(t *testing.T) {
		bin, probe, film := spokenFilm(t, false)
		source := filmSource(t, film)
		w, _ := opens(bin, probe)
		if text, err := w.Extract(t.Context(), source.URL, 2); err != nil || !strings.Contains(text, "eng 19") {
			t.Fatalf("%v %q", err, text)
		}
		if points, err := w.Points(t.Context(), source.URL); err == nil {
			t.Fatalf("%d points of no sound", len(points))
		}
	})
}

// slowVoice gives the voice until its context ends.
type slowVoice struct{ ctx context.Context }

func (s slowVoice) Read(p []byte) (int, error) { return len(p), s.ctx.Err() }
func (s slowVoice) Close() error               { return s.ctx.Err() }

func TestTheReadGoesOnWhileSomeoneWaitsForIt(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var run context.Context
		w := &WholeReader{Open: func(ctx context.Context, _ string, _ int, _ string) (io.ReadCloser, error) {
			run = ctx
			return slowVoice{ctx}, nil
		}}
		first, stopFirst := context.WithCancel(t.Context())
		second, stopSecond := context.WithCancel(t.Context())
		ends := make(chan error, 2)
		for _, ctx := range []context.Context{first, second} {
			go func() {
				_, err := w.Points(ctx, "film")
				ends <- err
			}()
			synctest.Wait()
		}
		stopFirst()
		if err := <-ends; !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		synctest.Wait()
		if run.Err() != nil {
			t.Fatal("the read ended with its first reader")
		}
		stopSecond()
		<-ends
		synctest.Wait()
		if run.Err() == nil {
			t.Fatal("the read goes on for nobody")
		}
	})
}

// Once the text is asked for, the file is read four times as fast.
func TestTheReadHurriesOnlyForTheText(t *testing.T) {
	const film = 8 * 60
	for _, tt := range []struct {
		name  string
		after time.Duration // the text is asked for; never if negative
		want  time.Duration
	}{
		{"the voice alone", -1, film / wholeRate * time.Second},
		{"the text 60 s later", time.Minute, time.Minute + (film-60*wholeRate)/hurryRate*time.Second},
		{"the text first", 0, film / hurryRate * time.Second},
	} {
		synctest.Test(t, func(t *testing.T) {
			w := &WholeReader{
				Tracks: func(context.Context, string) ([]TextTrack, error) {
					return []TextTrack{{Index: 2, Language: "en"}}, nil
				},
				Alone: func(context.Context, string, int) (string, error) { t.Error("read alone"); return "", nil },
				Open: func(_ context.Context, _ string, _ int, text string) (io.ReadCloser, error) {
					return ending{io.LimitReader(zeros{}, film*2*FingerprintRate), nil}, os.WriteFile(text, []byte("WEBVTT"), 0o600)
				},
				Dir: t.TempDir(),
			}
			start := time.Now()
			var both sync.WaitGroup
			if tt.after >= 0 {
				both.Go(func() {
					time.Sleep(tt.after)
					if text, err := w.Extract(t.Context(), "film", 2); err != nil || text != "WEBVTT" {
						t.Errorf("%s: %q %v", tt.name, text, err)
					}
				})
			}
			if tt.after != 0 {
				both.Go(func() {
					if _, err := w.Points(t.Context(), "film"); err != nil {
						t.Error(tt.name, err)
					}
				})
			}
			both.Wait()
			if took := time.Since(start); took < tt.want-5*time.Second || took > tt.want+5*time.Second {
				t.Errorf("%s: %v, want about %v", tt.name, took, tt.want)
			}
		})
	}
}

// A Motor that stops in the middle of a read leaves its text, which the next one
// removes, and nothing else.
func TestATextLeftBehindIsRemoved(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "reading")
	w := &WholeReader{}
	w.keepIn(dir)
	for _, name := range []string{textPart + "1", "other"} {
		if err := os.WriteFile(filepath.Join(dir, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	w.keepIn(dir)
	if files, err := os.ReadDir(dir); err != nil || len(files) != 1 || files[0].Name() != "other" {
		t.Fatal(files, err)
	}
	w.Tracks = func(context.Context, string) ([]TextTrack, error) {
		return []TextTrack{{Index: 2, Language: "en"}}, nil
	}
	at := ""
	w.Open = func(_ context.Context, _ string, _ int, text string) (io.ReadCloser, error) {
		at = text
		return nil, errInputCut
	}
	if _, err := w.Points(t.Context(), "film"); !errors.Is(err, errInputCut) || filepath.Dir(at) != dir {
		t.Fatalf("the text goes to %q, %v", at, err)
	}
}

// The text of a paused film, asked for while another tab plays short of film. The
// engine holds the read for that player. It then goes on at its rate, and does
// not fetch at once what it could have read meanwhile.
func TestATextAskedForWaitsForAnotherPlayer(t *testing.T) {
	const film, before, held = 8 * 60, 80, 10 * time.Minute
	synctest.Test(t, func(t *testing.T) {
		w := &WholeReader{
			Tracks: func(context.Context, string) ([]TextTrack, error) {
				return []TextTrack{{Index: 2, Language: "en"}}, nil
			},
			Open: func(_ context.Context, _ string, _ int, text string) (io.ReadCloser, error) {
				voice := io.MultiReader(
					io.LimitReader(zeros{}, before*2*FingerprintRate), pause(held),
					io.LimitReader(zeros{}, (film-before)*2*FingerprintRate))
				return ending{voice, nil}, os.WriteFile(text, []byte("WEBVTT"), 0o600)
			},
			Dir: t.TempDir(),
		}
		start := time.Now()
		text, err := w.Extract(t.Context(), "film", 2)
		want := held + film/hurryRate*time.Second
		if took := time.Since(start); err != nil || text != "WEBVTT" || took < want-5*time.Second || took > want+5*time.Second {
			t.Errorf("%q %v after %v, want about %v", text, err, took, want)
		}
	})
}

// pause is a reader that has nothing for as long, and then ends.
type pause time.Duration

func (p pause) Read([]byte) (int, error) { time.Sleep(time.Duration(p)); return 0, io.EOF }

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

// A read cut short is nobody's answer, and the next one reads again.
func TestACutReadIsGivenToNobody(t *testing.T) {
	reads := 0
	w := &WholeReader{
		Rate: atOnce,
		Tracks: func(context.Context, string) ([]TextTrack, error) {
			return []TextTrack{{Index: 2, Language: "en"}}, nil
		},
		Alone: func(context.Context, string, int) (string, error) { t.Error("read alone"); return "", nil },
		Open: func(_ context.Context, _ string, _ int, text string) (io.ReadCloser, error) {
			reads++
			var cut error
			if reads < 3 {
				cut = errInputCut
			}
			return ending{bytes.NewReader(pcm(goldenSignal())), cut}, os.WriteFile(text, []byte("WEBVTT\n\nHello"), 0o600)
		},
	}
	if points, err := w.Points(t.Context(), "film"); !errors.Is(err, errInputCut) || points != nil {
		t.Errorf("%d points, %v", len(points), err)
	}
	if text, err := w.Extract(t.Context(), "film", 2); !errors.Is(err, errInputCut) || text != "" {
		t.Errorf("text %q, %v", text, err)
	}
	if text, err := w.Extract(t.Context(), "film", 2); err != nil || !strings.HasSuffix(text, "Hello") {
		t.Errorf("text %q, %v", text, err)
	}
	if points, err := w.Points(t.Context(), "film"); err != nil || len(points) == 0 || reads != 3 {
		t.Errorf("%d points, %v, %d reads", len(points), err, reads)
	}
}

// A text FFmpeg cannot write does not cost the voice.
func TestTheVoiceIsReadWithoutATextThatFails(t *testing.T) {
	w := &WholeReader{
		Rate: atOnce,
		Tracks: func(context.Context, string) ([]TextTrack, error) {
			return []TextTrack{{Index: 2, Language: "en"}}, nil
		},
		Open: func(_ context.Context, _ string, track int, _ string) (io.ReadCloser, error) {
			if track >= 0 {
				return ending{bytes.NewReader(nil), errors.New("exit status 1")}, nil
			}
			return ending{bytes.NewReader(pcm(goldenSignal())), nil}, nil
		},
	}
	if points, err := w.Points(t.Context(), "film"); err != nil || len(points) == 0 {
		t.Fatalf("%d points, %v", len(points), err)
	}
}

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// speechTalks is when the synthetic speech of speechSignal talks, in ms:
// two lines 100 ms apart make one span, and a 100 ms click is no speech.
var speechTalks = [][2]int{{1000, 2500}, {4000, 4300}, {4400, 6000}, {8000, 8100}, {9000, 11200}}

// speechSignal is the signal of packages/finder/speech-golden.json: 12 s of
// faint hiss with loud bursts (a buzz under noise) where speechTalks talks.
func speechSignal() []int16 {
	n := 12 * SpeechRate
	s := make([]int16, n)
	state := uint32(7)
	for i := range s {
		state = state*1664525 + 1013904223
		noise := float64(int32(state)) / math.MaxInt32
		v := 20 * noise
		ms := i * 1000 / SpeechRate
		for _, talk := range speechTalks {
			if ms >= talk[0] && ms < talk[1] {
				v = 6000*noise + 4000*math.Sin(2*math.Pi*220*float64(i)/SpeechRate)
			}
		}
		s[i] = int16(math.Round(v))
	}
	return s
}

func speechGolden(t *testing.T) [][2]int {
	t.Helper()
	data, err := os.ReadFile("../finder/speech-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct{ Spans [][2]int }
	if err := json.Unmarshal(data, &g); err != nil {
		t.Fatal(err)
	}
	return g.Spans
}

func TestSpeechIsWhereTheSignalTalks(t *testing.T) {
	spans, err := speechOf(bytes.NewReader(pcm(speechSignal())))
	if err != nil {
		t.Fatal(err)
	}
	want := [][2]int{{1000, 2500}, {4000, 6000}, {9000, 11200}}
	if len(spans) != len(want) {
		t.Fatalf("spans %v", spans)
	}
	for i, span := range spans {
		for j := range 2 {
			if math.Abs(float64(span[j]-want[i][j])) > 40 {
				t.Fatalf("span %d is %v, want about %v", i, span, want[i])
			}
		}
	}
	if !slices.Equal(spans, speechGolden(t)) {
		t.Fatalf("spans %v differ from the app's golden %v", spans, speechGolden(t))
	}
}

type listens struct {
	inputs    []string
	tracks    []TextTrack
	extracted []int
	fail      bool
}

func (l *listens) speech(_ context.Context, input string) (io.ReadCloser, error) {
	l.inputs = append(l.inputs, input)
	if l.fail {
		return nil, errors.New("no audio track")
	}
	return io.NopCloser(bytes.NewReader(pcm(speechSignal()))), nil
}

func (l *listens) list(context.Context, string) ([]TextTrack, error) { return l.tracks, nil }

func (l *listens) extract(_ context.Context, _ string, index int) (string, error) {
	l.extracted = append(l.extracted, index)
	return "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n", nil
}

func listenGate(t *testing.T, engine *url.URL, l *listens) *Gate {
	t.Helper()
	g := gate(engine)
	g.Listening = &Listening{
		Dir: t.TempDir(), Engine: func() *url.URL { return engine },
		Speech: l.speech, Tracks: l.list, Extract: l.extract,
		Start: func(job func()) { job() },
	}
	return g
}

func listenedOf(t *testing.T, g *Gate, src string) (int, Listened) {
	t.Helper()
	w := request(g, "GET", listenPath+"?"+url.Values{"src": {src}}.Encode(), map[string]string{"Origin": site})
	var listened Listened
	if w.Code == http.StatusOK {
		if err := json.Unmarshal(w.Body.Bytes(), &listened); err != nil {
			t.Fatal(err)
		}
	}
	return w.Code, listened
}

func TestATorrentGivesItsSpeechAndItsEnglishTrackOnce(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:40000/")
	l := &listens{tracks: []TextTrack{
		{Index: 2, Language: "pt"}, {Index: 3, Language: "en", Forced: true}, {Index: 4, Language: "en"},
	}}
	g := listenGate(t, engine, l)
	code, listened := listenedOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	if code != http.StatusOK || !listened.Done || len(listened.Speech) != 3 {
		t.Fatalf("got %d %+v", code, listened)
	}
	if listened.Track == nil || listened.Track.Language != "en" || !slices.Equal(l.extracted, []int{4}) {
		t.Fatalf("track %+v from %v", listened.Track, l.extracted)
	}
	if l.inputs[0] != "http://127.0.0.1:40000"+torrentPath {
		t.Fatalf("read %q", l.inputs[0])
	}
	_, again := listenedOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	if !again.Done || len(l.inputs) != 1 {
		t.Fatalf("read the file %d times", len(l.inputs))
	}
}

func TestARealDebridLinkIsListenedToThroughTheEngine(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:40000/")
	l := &listens{}
	g := listenGate(t, engine, l)
	link := "https://28.download.real-debrid.com/d/ABCDEF/Film.mkv"
	code, listened := listenedOf(t, g, link)
	if code != http.StatusOK || !listened.Done || !listened.NoTrack {
		t.Fatalf("got %d %+v", code, listened)
	}
	if want := "http://127.0.0.1:40000/proxy/stream?d=" + url.QueryEscape(link) + "&aside=last"; l.inputs[0] != want {
		t.Fatalf("read %q, want %q", l.inputs[0], want)
	}
}

func TestAFileWithoutAudioIsDoneWithNothing(t *testing.T) {
	l := &listens{fail: true}
	g := listenGate(t, engineStub(t), l)
	_, listened := listenedOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	_, again := listenedOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	if !listened.Done || listened.Speech != nil || !again.Done || len(l.inputs) != 1 {
		t.Fatalf("%+v %+v after %d reads", listened, again, len(l.inputs))
	}
	if code, _ := listenedOf(t, g, "http://example.com/film.mkv"); code != http.StatusBadRequest {
		t.Fatalf("another source got %d", code)
	}
	g.Listening.(*Listening).Speech = nil
	if code, _ := listenedOf(t, g, "http://127.0.0.1:11471"+torrentPath); code != http.StatusNotImplemented {
		t.Fatalf("without ffmpeg got %d", code)
	}
}

func TestFfprobesTextTracksKeepTheirLanguage(t *testing.T) {
	tracks, err := textTracks([]byte(`{"streams":[
		{"index":2,"codec_name":"hdmv_pgs_subtitle","tags":{"language":"eng"}},
		{"index":3,"codec_name":"subrip","tags":{"language":"eng","title":"English (Forced)"}},
		{"index":4,"codec_name":"ass","tags":{"language":"eng"},"disposition":{"forced":0}},
		{"index":5,"codec_name":"subrip","tags":{"language":"und"}}]}`))
	want := []TextTrack{{3, "en", true}, {4, "en", false}, {5, "", false}}
	if err != nil || !slices.Equal(tracks, want) {
		t.Fatalf("got %+v %v", tracks, err)
	}
	if _, ok := chooseTrack([]TextTrack{{5, "", false}, {3, "en", true}}); ok {
		t.Fatal("chose a track with no language or only forced lines")
	}
}

// A real ffmpeg and ffprobe read the speech and the English track of a film
// served over HTTPS, as a Real-Debrid link is, with no network.
func TestFfmpegListensToALink(t *testing.T) {
	bin, err := exec.LookPath("ffmpeg")
	_, perr := exec.LookPath("ffprobe")
	if err != nil || perr != nil {
		t.Skip("no ffmpeg and ffprobe on this machine")
	}
	dir := t.TempDir()
	srt := filepath.Join(dir, "en.srt")
	_ = os.WriteFile(srt, []byte("1\n00:00:01,000 --> 00:00:03,000\nHello there\n"), 0o600)
	film := filepath.Join(dir, "film.mkv")
	dub := filepath.Join(dir, "dub.pcm")
	if err := os.WriteFile(dub, pcm(speechSignal()), 0o600); err != nil {
		t.Fatal(err)
	}
	encode := exec.Command(bin, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=5:size=160x90:rate=24000/1001",
		"-f", "lavfi", "-i", "sine=frequency=440:duration=5", "-i", srt,
		"-f", "s16le", "-ar", fmt.Sprint(SpeechRate), "-ac", "1", "-i", dub,
		"-map", "0", "-map", "1", "-map", "2", "-map", "3", "-map", "1", "-c:a:1", "pcm_s16le",
		"-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=por", "-metadata:s:a:2", "language=eng",
		"-metadata:s:s:0", "language=eng", film)
	if out, err := encode.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg cannot encode a test film: %v %s", err, out)
	}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, film)
	}))
	defer server.Close()
	g := gate(nil)
	l := listening(dir, dir, wholeReader(dir, dir), func() *url.URL { return nil })
	l.Start = func(job func()) { job() }
	g.Listening = l
	for _, tc := range []struct {
		lang, scene string
		start       int
	}{
		{"pt", "0", 1000}, {"pt", "3", 4000}, {"en", "0", 0}, {"", "0", 0}, {"fr", "0", 0},
	} {
		query := url.Values{"src": {server.URL + "/d/X/film.mkv"}, "scene": {tc.scene}, "language": {tc.lang}}
		w := request(g, "GET", listenPath+"?"+query.Encode(), map[string]string{"Origin": site})
		var result struct {
			Audio    *string
			VideoFPS float64
			Streams  int
			Speech   [][2]int
		}
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &result) != nil {
			t.Fatalf("scene %+v: %s", tc, w.Body.String())
		}
		if tc.start == 0 {
			if result.Audio != nil || len(result.Speech) > 0 {
				t.Fatalf("ambiguous audio %+v: %s", tc, w.Body.String())
			}
			continue
		}
		if result.Streams != 3 || result.VideoFPS != 24000.0/1001 || result.Audio == nil || *result.Audio != tc.lang || len(result.Speech) == 0 || math.Abs(float64(result.Speech[0][0]-tc.start)) > speechFrameMs {
			t.Fatalf("scene %+v: %s", tc, w.Body.String())
		}
	}
	code, listened := listenedOf(t, g, server.URL+"/d/X/film.mkv")
	if code != http.StatusOK || !listened.Done || listened.Track == nil {
		t.Fatalf("got %d %+v", code, listened)
	}
	if listened.Track.Language != "en" || !strings.Contains(listened.Track.VTT, "Hello there") {
		t.Fatalf("track %+v", listened.Track)
	}
}

func TestEmbeddedLookupNeverReadsSpeech(t *testing.T) {
	l := &listens{tracks: []TextTrack{{Index: 4, Language: "en"}}}
	g := listenGate(t, engineStub(t), l)
	src := "http://127.0.0.1:11471" + torrentPath
	path := "/filmes/embedded?" + url.Values{"src": {src}}.Encode()
	check := func() {
		w := request(g, "GET", path, map[string]string{"Origin": site})
		var result Listened
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &result) != nil || !result.Done || result.Track == nil || result.Speech != nil {
			t.Fatalf("unexpected text reading %d %s", w.Code, w.Body)
		}
	}
	check()
	if len(l.inputs) != 0 {
		t.Fatal("decoded speech for embedded text")
	}
	_, combined := listenedOf(t, g, src)
	if len(combined.Speech) == 0 {
		t.Fatal("shared cache with text-only lookup")
	}
	check()
}

func TestSpeechKeepsMediaTimeLateInAScene(t *testing.T) {
	d := SpeechDetector{Rate: SpeechRate}
	quiet := make([]float64, SpeechRate)
	for range 267 {
		d.Feed(quiet)
	}
	for i := range quiet {
		quiet[i] = 0.5 * math.Sin(float64(i))
	}
	d.Feed(quiet)
	if spans := d.Finish(); len(spans) != 1 || spans[0][0] != 267000 {
		t.Fatalf("speech at 04:27 measured as %v", spans)
	}
}

// A connection the origin drops part-way gives nothing: no text, speech or
// points read so far pass for the file's, and none are kept.
func TestACutInputIsNeverKept(t *testing.T) {
	bin, err := exec.LookPath("ffmpeg")
	probe, perr := exec.LookPath("ffprobe")
	if err != nil || perr != nil {
		t.Skip("no ffmpeg and ffprobe on this machine")
	}
	dir := t.TempDir()
	var cues strings.Builder
	for i := range 8 {
		fmt.Fprintf(&cues, "%d\n00:00:%02d,000 --> 00:00:%02d,500\nline %d\n\n", i+1, i, i, i)
	}
	srt, dub, film := filepath.Join(dir, "en.srt"), filepath.Join(dir, "dub.pcm"), filepath.Join(dir, "film.mkv")
	_ = os.WriteFile(srt, []byte(cues.String()), 0o600)
	_ = os.WriteFile(dub, pcm(speechSignal()), 0o600)
	encode := exec.Command(bin, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=8:size=320x180:rate=24",
		"-f", "s16le", "-ar", fmt.Sprint(SpeechRate), "-ac", "1", "-i", dub, "-i", srt,
		"-map", "0", "-map", "1", "-map", "2", "-t", "8", "-c:a", "pcm_s16le", "-metadata:s:s:0", "language=eng", film)
	if out, err := encode.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg cannot encode a test film: %v %s", err, out)
	}
	data, err := os.ReadFile(film)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", fmt.Sprint(len(data)))
		_, _ = w.Write(data[:len(data)*4/10])
		panic(http.ErrAbortHandler)
	}))
	defer server.Close()
	if text, err := FFmpegExtract(bin)(t.Context(), server.URL, 2); !errors.Is(err, errInputCut) {
		t.Errorf("text: %d cues, %v", strings.Count(text, "-->"), err)
	}
	voice := func(ctx context.Context, input string) (io.ReadCloser, error) {
		return FFmpegWhole(bin).Open(ctx, input, -1, "")
	}
	for name, decode := range map[string]Decode{"speech": FFmpegSpeech(bin), "fingerprint": voice} {
		audio, err := decode(t.Context(), server.URL)
		if err != nil {
			t.Fatal(name, err)
		}
		n, _ := io.Copy(io.Discard, audio)
		if err := audio.Close(); n == 0 || !errors.Is(err, errInputCut) {
			t.Errorf("%s: %d bytes, %v", name, n, err)
		}
	}
	l := &Listening{Dir: filepath.Join(dir, "kept"), Speech: FFmpegSpeech(bin), Tracks: FFprobeTracks(probe), Extract: FFmpegExtract(bin)}
	for _, textOnly := range []bool{true, false} {
		if err := l.read(t.Context(), "key", server.URL, textOnly); !errors.Is(err, errInputCut) {
			t.Errorf("text only %v: %v", textOnly, err)
		}
	}
	// Good speech beside a text cut short is no answer either.
	l.Speech = func(context.Context, string) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(pcm(speechSignal()))), nil
	}
	if err := l.read(t.Context(), "key", server.URL, false); !errors.Is(err, errInputCut) {
		t.Error(err)
	}
	if _, kept := l.kept("key"); kept {
		t.Error("a partial reading was kept")
	}
}

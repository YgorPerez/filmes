package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"math"
	"math/bits"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
)

// goldenSignal is the synthetic signal of packages/finder/fingerprint-golden.json.
func goldenSignal() []int16 {
	n := 20 * FingerprintRate
	s := make([]int16, n)
	for i := FingerprintRate; i < n; i++ {
		k := i / 2756
		f1 := float64(300 + (k*137)%1500)
		f2 := float64(400 + (k*311)%1400)
		f3 := float64(500 + (k*97)%1300)
		x := float64(i)
		v := 6000*math.Sin(2*math.Pi*f1*x/FingerprintRate) + 4000*math.Sin(2*math.Pi*f2*x/FingerprintRate) +
			3000*math.Sin(2*math.Pi*f3*x/FingerprintRate)
		s[i] = int16(max(-32768, min(32767, math.Round(v))))
	}
	return s
}

func golden(t *testing.T) []uint32 {
	t.Helper()
	data, err := os.ReadFile("../finder/fingerprint-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct{ Points []uint32 }
	if err := json.Unmarshal(data, &g); err != nil {
		t.Fatal(err)
	}
	return g.Points
}

func pcm(samples []int16) []byte {
	var b bytes.Buffer
	_ = binary.Write(&b, binary.LittleEndian, samples)
	return b.Bytes()
}

func TestThePointsAreTheOnesTheAppAndTheReferenceGive(t *testing.T) {
	want := golden(t)
	var fp Fingerprinter
	signal := goldenSignal()
	// Fed in uneven pieces, as a pipe gives them.
	for len(signal) > 0 {
		n := min(len(signal), 1000+len(signal)%777)
		fp.Feed(signal[:n])
		signal = signal[n:]
	}
	if len(fp.Points) != len(want) {
		t.Fatalf("%d points, want %d", len(fp.Points), len(want))
	}
	differ := 0
	for i, p := range fp.Points {
		differ += bits.OnesCount32(p ^ want[i])
		if (want[i] == 0) != (p == 0) {
			t.Fatalf("point %d: silence differs (%d, want %d)", i, p, want[i])
		}
	}
	// Floating point may flip a bit where two energies are nearly equal.
	if differ > len(want)*32/100 {
		t.Fatalf("%d bits differ from the reference", differ)
	}
}

type decodes struct {
	mu     sync.Mutex
	inputs []string
	fail   bool
}

func (d *decodes) decode(_ context.Context, input string) (io.ReadCloser, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.inputs = append(d.inputs, input)
	if d.fail {
		return nil, errors.New("no audio track")
	}
	return io.NopCloser(bytes.NewReader(pcm(goldenSignal()))), nil
}

func fingerprintGate(t *testing.T, engine *url.URL, decode Decode) *Gate {
	t.Helper()
	g := gate(engine)
	f := &Fingerprints{
		Dir:    t.TempDir(),
		Engine: func() *url.URL { return engine },
		Start:  func(job func()) { job() },
	}
	if decode != nil {
		f.Points = voiceOnly(decode).Points
	}
	g.Fingerprints = f
	return g
}

// voiceOnly reads files with no text through decode.
func voiceOnly(decode Decode) *WholeReader {
	return &WholeReader{Rate: atOnce, Open: func(ctx context.Context, input string, _ int, _ string) (io.ReadCloser, error) {
		return decode(ctx, input)
	}}
}

func readingOf(t *testing.T, g *Gate, src string) (int, Reading) {
	t.Helper()
	w := request(g, "GET", "/filmes/fingerprint?"+url.Values{"src": {src}}.Encode(), map[string]string{"Origin": site})
	var reading Reading
	if w.Code == http.StatusOK {
		if err := json.Unmarshal(w.Body.Bytes(), &reading); err != nil {
			t.Fatal(err)
		}
	}
	return w.Code, reading
}

func TestATorrentsAudioBecomesItsPointsOnce(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:40000/")
	recorded := &decodes{}
	g := fingerprintGate(t, engine, recorded.decode)
	code, reading := readingOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	if code != http.StatusOK || !reading.Done {
		t.Fatalf("got %d %+v", code, reading)
	}
	data, _ := base64.StdEncoding.DecodeString(reading.Points)
	if len(data) != 4*len(golden(t)) {
		t.Fatalf("%d bytes of points", len(data))
	}
	if recorded.inputs[0] != "http://127.0.0.1:40000"+torrentPath {
		t.Fatalf("read %q", recorded.inputs[0])
	}
	_, again := readingOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	if again.Points != reading.Points || len(recorded.inputs) != 1 {
		t.Fatalf("read the file %d times", len(recorded.inputs))
	}
}

func TestARealDebridLinksAudioIsReadThroughTheEngine(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:40000/")
	recorded := &decodes{}
	g := fingerprintGate(t, engine, recorded.decode)
	link := "https://28.download.real-debrid.com/d/ABCDEF/Show.S01E02.mkv"
	if code, reading := readingOf(t, g, link); code != http.StatusOK || !reading.Done {
		t.Fatalf("got %d %+v", code, reading)
	}
	want := "http://127.0.0.1:40000/proxy/stream?d=" + url.QueryEscape(link) + "&aside=last"
	if recorded.inputs[0] != want {
		t.Fatalf("read %q, want %q", recorded.inputs[0], want)
	}
}

func TestAFileWithoutAudioIsDoneWithoutPoints(t *testing.T) {
	recorded := &decodes{fail: true}
	g := fingerprintGate(t, engineStub(t), recorded.decode)
	_, reading := readingOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	_, again := readingOf(t, g, "http://127.0.0.1:11471"+torrentPath)
	if !reading.Done || reading.Points != "" || !again.Done || len(recorded.inputs) != 1 {
		t.Fatalf("%+v %+v after %d reads", reading, again, len(recorded.inputs))
	}
}

func TestWithoutFFmpegThereIsNoFingerprint(t *testing.T) {
	g := fingerprintGate(t, engineStub(t), nil)
	if code, _ := readingOf(t, g, "http://127.0.0.1:11471"+torrentPath); code != http.StatusNotImplemented {
		t.Fatalf("got %d", code)
	}
}

func TestAnyOtherSourceIsRefused(t *testing.T) {
	g := fingerprintGate(t, engineStub(t), (&decodes{}).decode)
	if code, _ := readingOf(t, g, "http://example.com/file.mkv"); code != http.StatusBadRequest {
		t.Fatalf("got %d", code)
	}
}

// A real ffmpeg reads an episode's audio served over HTTPS, as a Real-Debrid
// link is, with no network: the bytes come from a local server.
func TestFfmpegReadsTheAudioOfALink(t *testing.T) {
	bin, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("no ffmpeg on this machine")
	}
	episode := filepath.Join(t.TempDir(), "episode.mkv")
	encode := exec.Command(bin, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=5:size=160x90:rate=5",
		"-f", "lavfi", "-i", "sine=frequency=440:duration=5", "-shortest", episode)
	if out, err := encode.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg cannot encode a test episode: %v %s", err, out)
	}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, episode)
	}))
	defer server.Close()
	g := fingerprintGate(t, nil, func(ctx context.Context, input string) (io.ReadCloser, error) {
		return FFmpegWhole(bin).Open(ctx, input, -1, "")
	})
	code, reading := readingOf(t, g, server.URL+"/d/X/episode.mkv")
	data, _ := base64.StdEncoding.DecodeString(reading.Points)
	// Five seconds: (5 × 11025 − 4096) / 1365 frames after the first.
	if code != http.StatusOK || !reading.Done || len(data)/4 < 30 {
		t.Fatalf("got %d, done %v, %d points", code, reading.Done, len(data)/4)
	}
}

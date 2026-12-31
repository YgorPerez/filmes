package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

const torrentPath = "/0123456789abcdef0123456789abcdef01234567/2"

// grabs records what ffmpeg was asked and writes a stand-in frame.
type grabs struct {
	mu     sync.Mutex
	inputs []string
	times  []time.Duration
	fail   bool
}

func (g *grabs) grab(_ context.Context, input string) Frame {
	return func(at time.Duration, out string) error { return g.write(input, at, out) }
}

func (g *grabs) write(input string, at time.Duration, out string) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.inputs = append(g.inputs, input)
	g.times = append(g.times, at)
	if g.fail {
		return os.ErrNotExist
	}
	return os.WriteFile(out, []byte("jpeg "+at.String()), 0o600)
}

func thumbnailGate(t *testing.T, engine *url.URL, grab Grab) (*Gate, *Thumbnails) {
	t.Helper()
	thumbs := &Thumbnails{
		Dir:    t.TempDir(),
		Engine: func() *url.URL { return engine },
		Grab:   grab,
		// The frames come at once, so a test reads them without waiting.
		Start: func(job func()) { job() },
	}
	g := gate(engine)
	g.Thumbnails = thumbs
	return g, thumbs
}

func sheetOf(t *testing.T, g *Gate, src string, duration string) (int, Sheet) {
	t.Helper()
	query := url.Values{"src": {src}, "duration": {duration}}
	w := request(g, "GET", "/filmes/thumbnails?"+query.Encode(), map[string]string{"Origin": site})
	var sheet Sheet
	if w.Code == http.StatusOK {
		if err := json.Unmarshal(w.Body.Bytes(), &sheet); err != nil {
			t.Fatal(err)
		}
	}
	return w.Code, sheet
}

func TestATorrentFromTheEngineGetsAFrameEveryTenSeconds(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:40000/")
	recorded := &grabs{}
	g, _ := thumbnailGate(t, engine, recorded.grab)
	code, sheet := sheetOf(t, g, "http://127.0.0.1:11471"+torrentPath, "95.4")
	if code != http.StatusOK || sheet.Interval != 10 || sheet.Count != 9 || !sheet.Done || len(sheet.Ready) != 9 {
		t.Fatalf("got %d %+v", code, sheet)
	}
	if recorded.inputs[0] != "http://127.0.0.1:40000"+torrentPath {
		t.Fatalf("read %q", recorded.inputs[0])
	}
	// Each frame is taken in the middle of the span it stands for.
	if recorded.times[0] != 5*time.Second {
		t.Fatalf("first frame at %v", recorded.times[0])
	}
	w := request(g, "GET", "/filmes/thumbnails/"+sheet.Key+"/3.jpg", map[string]string{"Origin": site})
	if w.Code != http.StatusOK || w.Body.String() != "jpeg 35s" || w.Header().Get("Access-Control-Allow-Origin") != site {
		t.Fatalf("frame %d %q %v", w.Code, w.Body.String(), w.Header())
	}
}

func TestFramesComeCoarseFirstSoEarlyScrubbingFindsOneNearby(t *testing.T) {
	recorded := &grabs{}
	g, _ := thumbnailGate(t, engineStub(t), recorded.grab)
	sheetOf(t, g, "http://127.0.0.1:11471"+torrentPath, "160")
	first := []time.Duration{}
	for _, at := range recorded.times[:4] {
		first = append(first, at/time.Second)
	}
	if got := first; got[0] != 5 || got[1] != 85 || got[2] != 45 || got[3] != 125 {
		t.Fatalf("first frames at %v s", got)
	}
}

func TestARealDebridLinkIsReadThroughTheEngine(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:40000/")
	recorded := &grabs{}
	g, _ := thumbnailGate(t, engine, recorded.grab)
	link := "https://28.download.real-debrid.com/d/ABCDEF/Film.2026.mkv"
	if code, _ := sheetOf(t, g, link, "30"); code != http.StatusOK {
		t.Fatalf("got %d", code)
	}
	want := "http://127.0.0.1:40000/proxy/stream?d=" + url.QueryEscape(link) + "&aside=last"
	if recorded.inputs[0] != want {
		t.Fatalf("read %q, want %q", recorded.inputs[0], want)
	}
}

func TestWithoutTheEngineARealDebridLinkIsReadDirectly(t *testing.T) {
	recorded := &grabs{}
	g, _ := thumbnailGate(t, nil, recorded.grab)
	link := "https://28.download.real-debrid.com/d/ABCDEF/Film.2026.mkv"
	if code, _ := sheetOf(t, g, link, "30"); code != http.StatusOK || recorded.inputs[0] != link {
		t.Fatalf("got %d, read %v", code, recorded.inputs)
	}
}

func TestTheSameFileIsNotReadTwice(t *testing.T) {
	recorded := &grabs{}
	g, _ := thumbnailGate(t, engineStub(t), recorded.grab)
	_, first := sheetOf(t, g, "https://28.download.real-debrid.com/d/ABCDEF/Film.mkv?t=1", "60")
	grabbed := len(recorded.inputs)
	// Real-Debrid hands the same file out from another host the next time.
	_, again := sheetOf(t, g, "https://41.download.real-debrid.com/d/ABCDEF/Film.mkv?t=2", "60")
	if first.Key != again.Key || len(recorded.inputs) != grabbed || !again.Done {
		t.Fatalf("keys %s %s, grabs %d then %d", first.Key, again.Key, grabbed, len(recorded.inputs))
	}
}

func TestASourceThatFailsStopsAfterAFewFrames(t *testing.T) {
	recorded := &grabs{fail: true}
	g, _ := thumbnailGate(t, engineStub(t), recorded.grab)
	_, sheet := sheetOf(t, g, "http://127.0.0.1:11471"+torrentPath, "600")
	if len(recorded.inputs) != 3 || !sheet.Done || len(sheet.Ready) != 0 {
		t.Fatalf("grabbed %d, %+v", len(recorded.inputs), sheet)
	}
}

func TestOnlyTheEnginesTorrentsAndHttpsLinksAreRead(t *testing.T) {
	recorded := &grabs{}
	g, _ := thumbnailGate(t, engineStub(t), recorded.grab)
	for _, src := range []string{
		"file:///etc/passwd",
		"http://192.168.0.10/film.mkv",
		"http://127.0.0.1:11471/settings",
		"http://127.0.0.1:9999" + torrentPath,
	} {
		if code, _ := sheetOf(t, g, src, "60"); code != http.StatusBadRequest {
			t.Errorf("%s: %d", src, code)
		}
	}
	if code, _ := sheetOf(t, g, "http://127.0.0.1:11471"+torrentPath, "abc"); code != http.StatusBadRequest {
		t.Errorf("duration abc: %d", code)
	}
	w := request(g, "GET", "/filmes/thumbnails/../engine.log", map[string]string{"Origin": site})
	if w.Code != http.StatusNotFound {
		t.Errorf("escape: %d", w.Code)
	}
	if len(recorded.inputs) != 0 {
		t.Errorf("read %v", recorded.inputs)
	}
}

func TestWithoutFfmpegThereAreNoThumbnails(t *testing.T) {
	g, _ := thumbnailGate(t, engineStub(t), nil)
	if code, _ := sheetOf(t, g, "http://127.0.0.1:11471"+torrentPath, "60"); code != http.StatusNotImplemented {
		t.Fatalf("got %d", code)
	}
}

func TestAnotherSiteCannotAskForThumbnails(t *testing.T) {
	g, _ := thumbnailGate(t, engineStub(t), (&grabs{}).grab)
	w := request(g, "GET", "/filmes/thumbnails?src=x", map[string]string{"Origin": "https://evil.example"})
	if w.Code != http.StatusForbidden {
		t.Fatalf("got %d", w.Code)
	}
}

func TestOnlyTheNewestFilesStayCached(t *testing.T) {
	recorded := &grabs{}
	g, thumbs := thumbnailGate(t, engineStub(t), recorded.grab)
	thumbs.Keep = 2
	for _, name := range []string{"a", "b", "c"} {
		sheetOf(t, g, "https://host/d/"+name+".mkv", "20")
	}
	entries, _ := os.ReadDir(thumbs.Dir)
	if len(entries) != 2 {
		t.Fatalf("kept %d", len(entries))
	}
}

// A real ffmpeg reads a film behind a link, with no network: a local server
// gives its bytes in the engine's place.
func TestFfmpegTakesFramesFromALink(t *testing.T) {
	bin, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("no ffmpeg on this machine")
	}
	film := filepath.Join(t.TempDir(), "film.mp4")
	encode := exec.Command(bin, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=25:size=320x180:rate=10",
		"-g", "10", "-pix_fmt", "yuv420p", film)
	if out, err := encode.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg cannot encode a test film: %v %s", err, out)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, film)
	}))
	defer server.Close()
	engine, _ := url.Parse(server.URL)
	g, _ := thumbnailGate(t, engine, FFmpegGrab(bin))
	code, sheet := sheetOf(t, g, "https://host.example/d/X/film.mp4", "25")
	if code != http.StatusOK || len(sheet.Ready) != 2 {
		t.Fatalf("got %d %+v", code, sheet)
	}
	w := request(g, "GET", "/filmes/thumbnails/"+sheet.Key+"/1.jpg", map[string]string{"Origin": site})
	if !strings.HasPrefix(w.Body.String(), "\xff\xd8") || w.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("frame %d %q", w.Code, w.Header().Get("Content-Type"))
	}
}

// The engine holds the readers of the very address the player gave it (#5977).
func TestTheAddressReachesTheEngineAsThePlayerGaveIt(t *testing.T) {
	engine, _ := url.Parse("http://127.0.0.1:1234")
	for _, src := range []string{"https://host.example/d/um filme é.mkv", "https://host.example/d/um%20filme.mkv?t=a+b", "HTTPS://Host.example/d/x.mkv"} {
		input, _, err := asideFile(engine, src)
		if err != nil {
			t.Fatal(err)
		}
		u, err := url.Parse(input)
		if err != nil {
			t.Fatal(err)
		}
		if got := u.Query().Get("d"); got != src || !u.Query().Has("aside") {
			t.Errorf("%q reached the engine as %q", src, input)
		}
	}
}

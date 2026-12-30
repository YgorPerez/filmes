package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
)

type lostGrant struct {
	*httptest.ResponseRecorder
	cancel context.CancelFunc
}

func (w lostGrant) Write(b []byte) (int, error) {
	w.cancel()
	return w.ResponseRecorder.Write(b)
}

func TestEpisodeRanges(t *testing.T) {
	for _, tc := range []struct {
		span, content, body string
		ok                  bool
	}{
		{"bytes=2-4", "bytes 2-4/6", "234", true},
		{"bytes=3-", "bytes 3-5/6", "345", true},
		{"bytes=3-8", "bytes 3-5/6", "345", true},
		{"bytes=2-4", "bytes 1-3/6", "123", false},
		{"bytes=2-4", "bytes 2-5/6", "2345", false},
		{"bytes=2-4", "bytes 2-4/6", "23", false},
		{"bytes=1-3", "bytes 1-3/6", "12", false},
		{"bytes=2-4", "bytes 2-4/6", "2345", false},
		{"bytes=6-", "bytes 6-6/6", "6", false},
	} {
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if tc.body == "12" {
				w.Header().Set("Content-Length", "3")
			}
			w.Header().Set("Content-Range", tc.content)
			w.Header().Set("ETag", `"v1"`)
			w.WriteHeader(206)
			io.WriteString(w, tc.body)
		}))
		defer upstream.Close()
		s := episodeSession{input: upstream.URL, tag: `"v1"`, size: 6}
		url, closeReader, err := s.reader(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer closeReader()
		r, _ := http.NewRequest("GET", url, nil)
		r.Header.Set("Range", tc.span)
		res, err := http.DefaultClient.Do(r)
		if err != nil && tc.body == "12" {
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(res.Body)
		res.Body.Close()
		if (res.StatusCode == 206 && err == nil) != tc.ok || tc.ok && string(b) != tc.body {
			t.Errorf("range %v status %d", tc, res.StatusCode)
		}
	}
}

func TestEpisodeHLS(t *testing.T) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("requires ffmpeg")
	}
	probe, err := exec.LookPath("ffprobe")
	if err != nil {
		t.Skip("requires ffprobe")
	}
	dir := t.TempDir()
	file := filepath.Join(dir, "source.mkv")
	cmd := exec.Command(ff, "-loglevel", "error", "-f", "lavfi", "-i", "color=c=blue:s=1280x720:r=24:d=64,drawbox=color=red:t=fill:enable='gte(t,16)'[bg];testsrc2=s=160x90:r=24:d=64[patch];[bg][patch]overlay=x='mod(t*120,1120)':y=300", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=64", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=64", "-map", "0:v", "-map", "2:a", "-map", "1:a", "-metadata:s:a:0", "language=por", "-disposition:a:0", "dub", "-metadata:s:a:1", "language=eng", "-c:a", "pcm_s16le", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", file)
	hideChild(cmd)
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
	recut := filepath.Join(dir, "recut.mkv")
	change := exec.Command(ff, "-loglevel", "error", "-i", file, "-ss", "16", "-i", file, "-filter_complex", "[0:v]trim=end=16,setpts=PTS-STARTPTS[a];[1:v]setpts=PTS-STARTPTS[b];[b][a]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "0:a:1", "-threads", "2", "-preset", "ultrafast", "-c:v", "libx264", "-c:a", "copy", recut)
	hideChild(change)
	if err := change.Run(); err != nil {
		t.Fatal(err)
	}
	if os.Getenv("EPISODE_UHD") != "" {
		large := filepath.Join(dir, "large.mkv")
		resize := exec.Command(ff, "-loglevel", "error", "-i", file, "-map", "0", "-vf", "scale=3840:2160", "-c:v", "libx264", "-threads", "4", "-preset", "ultrafast", "-ac", "6", "-c:a", "pcm_s32le", large)
		hideChild(resize)
		if err := resize.Run(); err != nil {
			t.Fatal(err)
		}
		info, err := os.Stat(large)
		if err != nil || info.Size() <= 128<<20 {
			t.Fatal("expected large input")
		}
		t.Log("source bytes", info.Size())
		file = large
	}
	var changed atomic.Bool
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("ETag", `"v1"`)
		if changed.Load() {
			w.Header().Set("ETag", `"recut"`)
		}
		if r.Header.Get("Range") == "" {
			http.Error(w, "range required", 400)
			return
		}
		if r.URL.Path == "/proxy/stream" && r.URL.Query().Get("d") == "https://example.invalid/recut.mkv" {
			http.ServeFile(w, r, recut)
			return
		}
		if r.URL.Path != "/proxy/stream" || r.URL.Query().Get("d") != "https://example.invalid/show.mkv" {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, file)
	}))
	defer relay.Close()
	base, _ := url.Parse(relay.URL)
	g := gate(base)
	g.Remux = true
	episodes := &Episodes{FFmpeg: ff, Probe: probe, Engine: g.Engine}
	defer episodes.shutdown()
	g.Episodes = episodes
	origin := map[string]string{"Origin": site}
	open := func(language string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://127.0.0.1:11471/filmes/episodes", strings.NewReader(`{"url":"https://example.invalid/show.mkv","episode":"ep1","language":"`+language+`","session":"0123456789abcdef0123456789abcdef"}`))
		r.Header.Set("Origin", site)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		return w
	}
	if w := open("pt"); w.Code != 422 {
		t.Fatal(w.Code)
	}
	for range 2 {
		ctx, cancel := context.WithCancel(t.Context())
		r := httptest.NewRequestWithContext(ctx, "POST", "http://127.0.0.1:11471/filmes/episodes", strings.NewReader(`{"url":"https://example.invalid/show.mkv","episode":"ep1","language":"en","session":"0123456789abcdef0123456789abcdef"}`))
		r.Header.Set("Origin", site)
		w := lostGrant{httptest.NewRecorder(), cancel}
		g.ServeHTTP(w, r)
		cancel()
		if w.Code != 200 {
			t.Fatal(w.Code)
		}
	}
	w := open("en")
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var result struct {
		ID, Timeline, Edits string
		Track               int
		Variants            []string
		Duration            float64
	}
	if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Track != 2 || strings.Join(result.Variants, ",") != "low,high" || result.Duration != 64 || result.Timeline == "" || result.Edits == "" || result.ID == "" {
		t.Fatal("missing proof")
	}
	path := "/filmes/episodes/" + result.ID + "/"
	read := func(name string) []byte {
		w := request(g, "GET", path+name, origin)
		if w.Code != 200 {
			t.Fatalf("%s status %d", name, w.Code)
		}
		return w.Body.Bytes()
	}
	if request(g, "GET", path+"master.m3u8", nil).Code != 403 {
		t.Fatal("session accepted a missing origin")
	}
	if request(g, "GET", path+"master.m3u8", map[string]string{"Origin": "https://other.invalid"}).Code != 403 {
		t.Fatal("session accepted another origin")
	}
	master := read("master.m3u8")
	if bytes.Count(master, []byte("#EXT-X-STREAM-INF")) != 2 || !bytes.Contains(master, []byte(`LANGUAGE="en"`)) {
		t.Fatal("missing variants or dialogue")
	}
	audio := read("audio2.ts")
	decode := exec.Command(ff, "-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1")
	hideChild(decode)
	decode.Stdin = bytes.NewReader(audio)
	pcm, err := decode.Output()
	if err != nil || len(pcm) < 96000 {
		t.Fatal("missing original audio")
	}
	crossings := 0
	for i := 2; i < 96000; i += 2 {
		if int16(binary.LittleEndian.Uint16(pcm[i-2:])) < 0 && int16(binary.LittleEndian.Uint16(pcm[i:])) >= 0 {
			crossings++
		}
	}
	if crossings < 430 || crossings > 450 {
		t.Fatal("expected 440 Hz original", crossings)
	}
	episodes.FFmpeg = "unavailable"
	if request(g, "GET", path+"low2.ts", origin).Code == 200 {
		t.Fatal("audio encoded an unsolicited picture")
	}
	episodes.FFmpeg = ff
	read("high2.ts")
	read("low0.ts")
	read("low1.ts")
	episodes.FFmpeg = "unavailable"
	read("audio0.ts")
	read("audio1.ts")
	episodes.FFmpeg = ff
	var clock []byte
	for _, name := range []string{"low", "high", "audio"} {
		playlist := read(name + ".m3u8")
		if bytes.Count(playlist, []byte("#EXTINF:")) != 8 {
			t.Fatal("wrong cut")
		}
		part := read(name + "1.ts")
		cmd := exec.Command(probe, "-v", "error", "-show_entries", "packet=pts", "-of", "csv=p=0", "-i", "pipe:0")
		hideChild(cmd)
		cmd.Stdin = bytes.NewReader(part)
		pts, err := cmd.Output()
		if err != nil || !bytes.HasPrefix(pts, []byte("720000")) {
			t.Fatalf("%s: wrong start %q", name, pts[:min(len(pts), 50)])
		}
		if name == "audio" {
			if !bytes.Contains(pts, []byte("1438080")) {
				t.Fatalf("wrong audio end %q", pts[max(0, len(pts)-50):])
			}
			continue
		}
		if clock != nil && !bytes.Equal(clock, pts) {
			t.Fatal("different picture clocks")
		}
		clock = pts
	}
	changed.Store(true)
	if request(g, "GET", path+"low5.ts", origin).Code != 502 {
		t.Fatal("accepted a changed source")
	}
	changed.Store(false)
	if request(g, "DELETE", path, origin).Code != 204 || request(g, "GET", path+"master.m3u8", origin).Code != 404 {
		t.Fatal("session survived close")
	}
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("reader integration requires Node 24")
	}
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/ordinary.m3u8" {
			g.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", "http://127.0.0.1:9876")
		// Model a cold ordinary remux. Produce the initial playable segment.
		first := exec.Command(ff, "-v", "error", "-i", file, "-t", "8", "-map", "0:v", "-map", "0:a:1", "-c:v", "copy", "-c:a", "aac", "-ac", "2", "-f", "mpegts", "pipe:1")
		hideChild(first)
		if err := first.Run(); err != nil {
			t.Error(err)
			w.WriteHeader(500)
			return
		}
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		w.Write([]byte("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nregular.m3u8\n"))
	}))
	g.Port = server.Listener.Addr().(*net.TCPAddr).Port
	g.Origins["http://127.0.0.1:9876"] = true
	server.Start()
	defer server.Close()
	reader := exec.Command(node, "episode-reader.mjs", "http://127.0.0.1:"+strconv.Itoa(g.Port)+"/")
	hideChild(reader)
	if out, err := reader.CombinedOutput(); err != nil {
		t.Fatalf("reader: %v %s", err, out)
	} else {
		t.Log(string(out))
	}
}

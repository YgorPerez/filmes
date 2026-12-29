package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestCastMedia(t *testing.T) {
	for _, codec := range []string{"libx264", "mpeg4"} {
		t.Run(codec, func(t *testing.T) { playCastMovie(t, codec) })
	}
}

func playCastMovie(t *testing.T, codec string) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("no ffmpeg")
	}
	probe, err := exec.LookPath("ffprobe")
	if err != nil {
		t.Skip("no ffprobe")
	}
	movie := filepath.Join(t.TempDir(), "test.mkv")
	makeMovie := exec.Command(ffmpeg, "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=24", "-f", "lavfi", "-i", "sine=frequency=440", "-f", "lavfi", "-i", "sine=frequency=880", "-map", "0", "-map", "1", "-map", "2", "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=por", "-c:v", codec, "-g", "48", "-c:a:0", "aac", "-c:a:1", "ac3", "-t", "8", movie)
	if out, err := makeMovie.CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	}
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, movie) }))
	defer relay.Close()
	base, _ := url.Parse(relay.URL)
	g := gate(base)
	const link = `"url":"https://28.download.real-debrid.com/d/ABC/movie.mkv"`
	const infoTicket = `{"ticket":"info"}`
	const playTicket = `{"ticket":"play"}`
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Finder-Motor") != "cast" || r.Method != "POST" {
			w.WriteHeader(400)
			return
		}
		var job struct{ Ticket string }
		if json.NewDecoder(r.Body).Decode(&job) != nil {
			w.WriteHeader(400)
			return
		}
		switch job.Ticket {
		case "info":
			w.Write([]byte("{" + link + "}"))
		case "play":
			if codec == "mpeg4" {
				w.Write([]byte("{" + link + `,"track":"1","at":3}`))
				return
			}
			w.Write([]byte("{" + link + `,"track":"2","at":3}`))
		case "other":
			w.Write([]byte(`{"url":"https://example.com/d/ABC/movie.mkv"}`))
		case "video":
			w.Write([]byte("{" + link + `,"track":"0","at":3}`))
		default:
			w.WriteHeader(403)
		}
	}))
	defer api.Close()
	g.Cast = &Cast{FFmpeg: ffmpeg, Probe: probe, Engine: g.Engine, Site: api.URL}
	ask := func(body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://127.0.0.1:11471/filmes/cast", strings.NewReader(body))
		r.Header.Set("Origin", site)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		return w
	}
	for _, body := range []string{"{" + link + "}", `{"ticket":"other"}`, `{"ticket":"video"}`, `{"ticket":"expired"}`} {
		if denied := ask(body); denied.Code < 400 {
			t.Fatalf("unexpected access %d", denied.Code)
		}
	}
	info := ask(infoTicket)
	if info.Code != 200 || !strings.Contains(info.Body.String(), `"language":"pt"`) {
		t.Fatal(info.Code, info.Body.String())
	}
	out := ask(playTicket)
	if out.Code != 200 {
		t.Fatal(out.Code)
	}
	check := exec.Command(probe, "-v", "error", "-show_streams", "-of", "json", "pipe:0")
	check.Stdin = bytes.NewReader(out.Body.Bytes())
	data, err := check.Output()
	var got struct {
		Streams []struct {
			Codec string `json:"codec_name"`
			Start string `json:"start_time"`
			Tags  map[string]string
		}
	}
	if err != nil || json.Unmarshal(data, &got) != nil || len(got.Streams) != 2 || got.Streams[0].Codec != "h264" || got.Streams[1].Codec != "aac" {
		t.Fatal(err, string(data))
	}
	video, audio := got.Streams[0], got.Streams[1]
	if codec == "libx264" {
		// A seek between keyframes preserves video preroll, while the new
		// audio starts at the chosen second (less the AAC encoder delay).
		if audio.Tags["language"] != "por" || !strings.HasPrefix(video.Start, "2.") || !strings.HasPrefix(audio.Start, "2.9") {
			t.Fatalf("%+v", got)
		}
	} else if audio.Tags["language"] != "eng" || !strings.HasPrefix(video.Start, "3.") || !strings.HasPrefix(audio.Start, "2.") {
		t.Fatalf("%+v", got)
	}
	decode := exec.Command(ffmpeg, "-v", "error", "-xerror", "-i", "pipe:0", "-f", "null", "-")
	decode.Stdin = bytes.NewReader(out.Body.Bytes())
	if data, err := decode.CombinedOutput(); err != nil {
		t.Fatal(err, string(data))
	}
}

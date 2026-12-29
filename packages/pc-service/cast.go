package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"net/url"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// Only the local Finder sender reaches this handler. The Cast receiver
// receives fragmented MP4 over its session, never a route to the engine.
type Cast struct {
	FFmpeg, Probe, Site string
	Engine              func() *url.URL
}
type castRequest struct {
	URL   string
	Track string
	At    int
}
type castStream struct {
	Index, Channels, Level, Width, Height int
	Codec                                 string `json:"codec_name"`
	Kind                                  string `json:"codec_type"`
	Pixels                                string `json:"pix_fmt"`
	Profile                               string
	Tags                                  struct{ Language string }
	Disposition                           struct {
		Attached  int `json:"attached_pic"`
		Comment   int
		Described int `json:"visual_impaired"`
	}
}
type castAudio struct {
	Track    string `json:"track"`
	Language string `json:"language"`
	stream   castStream
}
type castInfo struct {
	Duration float64     `json:"duration"`
	Audio    []castAudio `json:"audio"`
	video    castStream
}

// The loopback accepts only an opaque, single-use ticket. Finder chooses
// the URL, stream and seek point. A caller cannot override any of them.
func (c *Cast) redeem(ctx context.Context, ticket string) (castRequest, bool) {
	var job castRequest
	body, err := json.Marshal(map[string]string{"ticket": ticket})
	if err != nil {
		logf("cast: authorization request encoding")
		return job, false
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Site+"/api/tv/transmissao", bytes.NewReader(body))
	if err != nil {
		logf("cast: authorization request creation")
		return job, false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Finder-Motor", "cast")
	client := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	answer, err := client.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			logf("cast: authorization timeout")
		} else {
			logf("cast: no authorization answer")
		}
		return job, false
	}
	defer answer.Body.Close()
	if answer.StatusCode != 200 {
		logf("cast: authorization status %d", answer.StatusCode)
		return job, false
	}
	err = json.NewDecoder(io.LimitReader(answer.Body, 8192)).Decode(&job)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			logf("cast: authorization timeout")
		} else {
			logf("cast: authorization invalid JSON")
		}
		return job, false
	}
	return job, true
}

func (c *Cast) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var ticket struct{ Ticket string }
	if r.Method != "POST" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 256)).Decode(&ticket) != nil || ticket.Ticket == "" {
		jsonError(w, 400, "cast request")
		return
	}
	ask, ok := c.redeem(r.Context(), ticket.Ticket)
	if !ok {
		jsonError(w, 403, "cast authorization")
		return
	}
	u, err := url.Parse(ask.URL)
	if err != nil || u.Scheme != "https" || u.User != nil || !strings.HasSuffix(u.Host, ".download.real-debrid.com") || !strings.HasPrefix(u.Path, "/d/") {
		jsonError(w, 403, "cast source")
		return
	}
	engine := c.Engine()
	if engine == nil {
		jsonError(w, 503, "engine unavailable")
		return
	}
	input, _, err := playedFile(engine, ask.URL)
	if err != nil {
		jsonError(w, 400, "cast link")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	info, ok := c.probe(r.Context(), input)
	if !ok {
		jsonError(w, 422, "cast probe")
		return
	}
	if ask.Track == "" {
		writeJSON(w, info)
		return
	}
	for _, audio := range info.Audio {
		if ask.Track == audio.Track && ask.At >= 0 && float64(ask.At) < info.Duration {
			c.stream(w, r, input, ask.At, info.video, audio.stream)
			return
		}
	}
	jsonError(w, 400, "cast selection")
}

func castInput() []string {
	return []string{"-loglevel", "error", "-protocol_whitelist", "http,tcp", "-format_whitelist", "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2"}
}

func castProcessFailure(ctx context.Context, process string, err error) {
	var exit *exec.ExitError
	switch {
	case ctx.Err() == context.DeadlineExceeded:
		logf("cast: %s timeout", process)
	case ctx.Err() == context.Canceled:
		// A seek, replacement or disconnect stops the current stream.
		return
	case errors.As(err, &exit):
		logf("cast: %s exit %d", process, exit.ExitCode())
	default:
		logf("cast: %s process error", process)
	}
}

func (c *Cast) probe(parent context.Context, input string) (castInfo, bool) {
	ctx, cancel := context.WithTimeout(parent, 6*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, c.Probe, append(castInput(), "-show_streams", "-show_entries", "format=duration", "-of", "json", input)...)
	hideChild(cmd)
	out, err := cmd.Output()
	var data struct {
		Streams []castStream
		Format  struct{ Duration string }
	}
	var info castInfo
	if err != nil {
		castProcessFailure(ctx, "probe", err)
		return info, false
	}
	if json.Unmarshal(out, &data) != nil {
		logf("cast: probe invalid JSON")
		return info, false
	}
	info.Duration, err = strconv.ParseFloat(data.Format.Duration, 64)
	for _, s := range data.Streams {
		if s.Kind == "video" && s.Disposition.Attached == 0 && info.video.Kind == "" {
			info.video = s
		}
		if s.Kind == "audio" && s.Disposition.Comment == 0 && s.Disposition.Described == 0 {
			info.Audio = append(info.Audio, castAudio{strconv.Itoa(s.Index), trackLanguage(s.Tags.Language), s})
		}
	}
	supported := err == nil && info.Duration > 0 && !math.IsInf(info.Duration, 0) && info.video.Kind != "" && len(info.Audio) > 0
	if !supported {
		logf("cast: probe unsupported")
	}
	return info, supported
}

func (c *Cast) stream(w http.ResponseWriter, r *http.Request, input string, at int, v, a castStream) {
	// Preserve the original clock, including the key frame before a seek.
	args := append(castInput(), "-nostdin", "-ss", strconv.Itoa(at), "-copyts", "-start_at_zero", "-i", input, "-map", "0:"+strconv.Itoa(v.Index), "-map", "0:"+strconv.Itoa(a.Index))
	if v.Codec == "h264" && v.Level > 0 && v.Level <= 41 && v.Pixels == "yuv420p" && v.Height <= 1080 && v.Width <= 1920 {
		args = append(args, "-c:v", "copy")
	} else {
		args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-vf", "scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2", "-fpsmax", "30", "-g", "60", "-maxrate", "4M", "-bufsize", "8M")
	}
	if a.Codec == "aac" && a.Profile == "LC" && a.Channels <= 2 {
		args = append(args, "-c:a", "copy")
	} else {
		args = append(args, "-c:a", "aac", "-ac", "2")
	}
	args = append(args, "-movflags", "+delay_moov+frag_keyframe+default_base_moof", "-frag_duration", "1000000", "-f", "mp4", "pipe:1")
	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Hour)
	defer cancel()
	cmd := exec.CommandContext(ctx, c.FFmpeg, args...)
	hideChild(cmd)
	w.Header().Set("Content-Type", "video/mp4")
	cmd.Stdout = w
	if err := cmd.Run(); err != nil && ctx.Err() != context.Canceled {
		castProcessFailure(ctx, "ffmpeg", err)
		panic(http.ErrAbortHandler)
	}
}

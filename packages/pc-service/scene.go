package main

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// Scene reads are scoped to the playing track and never use the file-wide
// cache. A browser without AudioTrackList is safe only for single audio.
func (l *Listening) scene(w http.ResponseWriter, r *http.Request, input string) {
	q := r.URL.Query()
	start, err := strconv.Atoi(q.Get("scene"))
	if err != nil || start < 0 || start > 86400 || l.ffprobe == "" {
		jsonError(w, 400, "scene")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, l.ffprobe, "-v", "error", "-protocol_whitelist", "http,https,tcp,tls", "-show_entries", "stream=index,codec_type,avg_frame_rate,r_frame_rate:stream_disposition=attached_pic:stream_tags=language", "-of", "json", input)
	hideChild(cmd)
	data, err := cmd.Output()
	var p struct{ Streams []sceneStream }
	if err != nil || json.Unmarshal(data, &p) != nil {
		jsonError(w, 502, "probe")
		return
	}
	var videos, tracks []sceneStream
	for _, stream := range p.Streams {
		switch stream.Type {
		case "audio":
			tracks = append(tracks, stream)
		case "video":
			if stream.Disposition["attached_pic"] == 0 {
				videos = append(videos, stream)
			}
		}
	}
	wanted := q.Get("language")
	index := -1
	language := ""
	for _, s := range tracks {
		tag := trackLanguage(s.Tags["language"])
		if len(tracks) > 1 && (wanted == "" || wanted != tag) {
			continue
		}
		if index >= 0 || (wanted != "" && tag != "" && tag != wanted) {
			index = -1
			break
		}
		index, language = s.Index, tag
	}
	if index < 0 {
		writeJSON(w, Listened{Done: true})
		return
	}
	audio, err := decodeScene(ctx, l.ffmpeg, input, "0:"+strconv.Itoa(index), start, 300)
	if err != nil {
		jsonError(w, 502, "decode")
		return
	}
	spans, err := speechOf(audio)
	if closed := audio.Close(); err != nil || closed != nil {
		jsonError(w, 502, "speech")
		return
	}
	for i := range spans {
		spans[i][0] += 1000 * start
		spans[i][1] += 1000 * start
	}
	answer := map[string]any{"audio": language, "streams": len(tracks), "speech": spans}
	if len(videos) == 1 {
		v := videos[0]
		avg, nominal := rate(v.Average), rate(v.Nominal)
		if avg > 0 && math.Abs(avg-nominal) < 0.0001 {
			answer["videoFps"] = avg
		}
	}
	writeJSON(w, answer)
}

type sceneStream struct {
	Index       int
	Type        string `json:"codec_type"`
	Average     string `json:"avg_frame_rate"`
	Nominal     string `json:"r_frame_rate"`
	Tags        map[string]string
	Disposition map[string]int
}

func rate(fraction string) float64 {
	a, b, _ := strings.Cut(fraction, "/")
	n, errN := strconv.Atoi(a)
	d, errD := strconv.Atoi(b)
	if errN != nil || errD != nil || n <= 0 || d <= 0 {
		return 0
	}
	return float64(n) / float64(d)
}

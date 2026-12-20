package main

import (
	"context"
	"encoding/json"
	"net/http"
	"os/exec"
	"strconv"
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
	cmd := exec.CommandContext(ctx, l.ffprobe, "-v", "error", "-protocol_whitelist", "http,https,tcp,tls", "-select_streams", "a", "-show_entries", "stream=index:stream_tags=language", "-of", "json", input)
	hideChild(cmd)
	data, err := cmd.Output()
	var p probed
	if err != nil || json.Unmarshal(data, &p) != nil {
		jsonError(w, 502, "probe")
		return
	}
	wanted := q.Get("language")
	index := -1
	language := ""
	for _, s := range p.Streams {
		tag := trackLanguage(s.Tags["language"])
		if len(p.Streams) > 1 && (wanted == "" || wanted != tag) {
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
	writeJSON(w, map[string]any{"audio": language, "streams": len(p.Streams), "speech": spans})
}

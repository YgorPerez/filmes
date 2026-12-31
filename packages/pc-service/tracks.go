package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

// textCodecs are the subtitle codecs ffmpeg turns into WebVTT; a picture
// subtitle (PGS, VobSub) has no text to send.
var textCodecs = map[string]bool{
	"subrip": true, "ass": true, "ssa": true, "webvtt": true, "mov_text": true, "text": true,
}

// shortLanguage is the two-letter tag of the ISO 639-2 codes a release
// names its tracks with; others stay as they are.
var shortLanguage = map[string]string{
	"eng": "en", "por": "pt", "spa": "es", "fre": "fr", "fra": "fr", "ger": "de", "deu": "de",
	"ita": "it", "jpn": "ja", "kor": "ko", "chi": "zh", "zho": "zh", "rus": "ru", "dut": "nl", "nld": "nl",
}

func trackLanguage(tag string) string {
	tag = strings.ToLower(strings.TrimSpace(tag))
	if short, ok := shortLanguage[tag]; ok {
		return short
	}
	if tag == "und" || len(tag) < 2 || len(tag) > 3 {
		return ""
	}
	return tag
}

// probed is the part of ffprobe's JSON the tracks need.
type probed struct {
	Streams []struct {
		Index       int               `json:"index"`
		Codec       string            `json:"codec_name"`
		Tags        map[string]string `json:"tags"`
		Disposition map[string]int    `json:"disposition"`
	} `json:"streams"`
}

// textTracks reads ffprobe's subtitle streams.
func textTracks(data []byte) ([]TextTrack, error) {
	var p probed
	if err := json.Unmarshal(data, &p); err != nil {
		return nil, err
	}
	tracks := []TextTrack{}
	for _, s := range p.Streams {
		if !textCodecs[s.Codec] {
			continue
		}
		title := strings.ToLower(s.Tags["title"])
		tracks = append(tracks, TextTrack{
			Index:    s.Index,
			Language: trackLanguage(s.Tags["language"]),
			Forced:   s.Disposition["forced"] == 1 || strings.Contains(title, "forced"),
		})
	}
	return tracks, nil
}

// FFprobeTracks lists the file's text subtitle tracks with the ffprobe at
// bin.
func FFprobeTracks(bin string) func(context.Context, string) ([]TextTrack, error) {
	return func(ctx context.Context, input string) ([]TextTrack, error) {
		cmd := exec.CommandContext(ctx, bin, "-v", "error",
			"-protocol_whitelist", "http,https,tcp,tls", "-select_streams", "s",
			"-show_entries", "stream=index,codec_name:stream_tags=language,title:stream_disposition=forced",
			"-of", "json", input)
		hideChild(cmd)
		out, err := cmd.Output()
		if err != nil {
			return nil, err
		}
		return textTracks(out)
	}
}

// errInputCut is an input that stopped short of its end, as when the origin
// drops the connection. What was read of it is never the answer.
var errInputCut = errors.New("the input ended early")

// cutTries is how many cut readings of a file are allowed before it fails like
// any other. The page that asks for it goes on asking, and each ask reads the
// file again.
const cutTries = 3

// cuts counts the cut readings of each file since the last whole one.
type cuts map[string]int

// again reports whether err leaves key to be read again.
func (c *cuts) again(key string, err error) bool {
	if !errors.Is(err, errInputCut) {
		return false
	}
	if *c == nil {
		*c = cuts{}
	}
	(*c)[key]++
	return (*c)[key] < cutTries
}

// inputWatch is ffmpeg's stderr, for the lines that say its input stopped
// short: it exits 0 after them. Read cut once the command ended.
type inputWatch struct {
	tail []byte
	cut  bool
}

func (w *inputWatch) Write(p []byte) (int, error) {
	seen := append(w.tail, p...)
	for _, line := range []string{"Stream ends prematurely", "File ended prematurely", "Error during demuxing"} {
		w.cut = w.cut || bytes.Contains(seen, []byte(line))
	}
	w.tail = bytes.Clone(seen[max(0, len(seen)-32):])
	return len(p), nil
}

// FFmpegExtract reads one subtitle stream as WebVTT with the ffmpeg at bin:
// the whole file, faster than it plays.
func FFmpegExtract(bin string) func(context.Context, string, int) (string, error) {
	return func(ctx context.Context, input string, index int) (string, error) {
		cmd := exec.CommandContext(ctx, bin, "-nostdin", "-loglevel", "error",
			"-protocol_whitelist", "http,https,tcp,tls", "-readrate", trackReadRate,
			"-i", input, "-map", "0:"+strconv.Itoa(index), "-c:s", "webvtt", "-f", "webvtt", "-")
		hideChild(cmd)
		out, err := cmd.StdoutPipe()
		if err != nil {
			return "", err
		}
		var watch inputWatch
		cmd.Stderr = &watch
		if err := cmd.Start(); err != nil {
			return "", err
		}
		var vtt bytes.Buffer
		_, copyErr := io.Copy(&vtt, io.LimitReader(out, largestTrack+1))
		if vtt.Len() > largestTrack {
			_ = interrupt(cmd)
			_ = cmd.Wait()
			return "", errors.New("track too large")
		}
		if err := cmd.Wait(); err != nil {
			return "", err
		}
		if watch.cut {
			return "", errInputCut
		}
		return vtt.String(), copyErr
	}
}

// findFFprobe is ffprobe beside the service in dir, or on the PATH.
func findFFprobe(dir string) string {
	name := "ffprobe" + exeSuffix()
	if info, err := os.Stat(filepath.Join(dir, name)); err == nil && !info.IsDir() {
		return filepath.Join(dir, name)
	}
	found, _ := exec.LookPath("ffprobe")
	return found
}

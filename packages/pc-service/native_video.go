package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const nativePath = "/filmes/matroska"

type nativeVideos struct {
	mu      sync.Mutex
	files   map[string]*nativeVideo
	opening int
}

type nativeVideo struct {
	origin, input, tag string
	size, resume       int
	prefix             []byte
	engine             string
}

func (v *nativeVideos) serve(w http.ResponseWriter, r *http.Request, engine *url.URL) {
	w.Header().Set("Cache-Control", "private, no-store")
	origin := r.Header.Get("Origin")
	if origin == "" || engine == nil {
		refuse(w, "native unavailable")
		return
	}
	if r.Method == "POST" && r.URL.Path == nativePath {
		v.open(w, r, engine)
		return
	}
	id := strings.TrimPrefix(r.URL.Path, nativePath+"/")
	v.mu.Lock()
	file := v.files[id]
	v.mu.Unlock()
	if file == nil || file.origin != origin || file.engine != engine.String() || r.Method != "GET" {
		http.NotFound(w, r)
		return
	}
	file.serve(w, r, id)
}

// The playback URL is independent of the signed link. Each grant is
// origin-bound, expires even if nobody reads it, and pins one engine.
func (v *nativeVideos) open(w http.ResponseWriter, r *http.Request, engine *url.URL) {
	v.mu.Lock()
	if len(v.files)+v.opening >= 64 {
		v.mu.Unlock()
		jsonError(w, 429, "native busy")
		return
	}
	v.opening++
	v.mu.Unlock()
	file := inspectNative(r, engine)
	v.mu.Lock()
	v.opening--
	if file == nil || r.Context().Err() != nil {
		v.mu.Unlock()
		jsonError(w, 422, "native unsupported")
		return
	}
	if v.files == nil {
		v.files = make(map[string]*nativeVideo)
	}
	id := rand.Text()
	file.engine = engine.String()
	v.files[id] = file
	v.mu.Unlock()
	forget := func() {
		v.mu.Lock()
		delete(v.files, id)
		v.mu.Unlock()
	}
	timer := time.AfterFunc(6*time.Hour, forget)
	w.Header().Set("Content-Type", "text/plain")
	if _, err := io.WriteString(w, id); err != nil {
		timer.Stop()
		forget()
		logf("native: grant interrupted")
	}
}

func inspectNative(r *http.Request, engine *url.URL) *nativeVideo {
	var ask struct{ URL string }
	if json.NewDecoder(io.LimitReader(r.Body, 16384)).Decode(&ask) != nil {
		return nil
	}
	link, err := url.Parse(ask.URL)
	if err != nil || link.Scheme != "https" || link.User != nil || link.Hostname() == "" {
		return nil
	}
	input, _, err := playedFile(engine, ask.URL)
	if err != nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(r.Context(), 1500*time.Millisecond)
	defer cancel()
	span := fmt.Sprintf("bytes=0-%d", matroskaPrefix-1)
	res, err := nativeRange(ctx, input, span, "")
	if err != nil {
		logf("native: prefix unavailable")
		return nil
	}
	defer res.Body.Close()
	_, total, _ := strings.Cut(res.Header.Get("Content-Range"), "/")
	size, err := strconv.Atoi(total)
	tag := res.Header.Get("ETag")
	if err != nil || size <= matroskaPrefix || !strongTag.MatchString(tag) || !validNativeRange(res, span, size, tag) {
		logf("native: no stable prefix, status %d", res.StatusCode)
		return nil
	}
	b := make([]byte, matroskaPrefix)
	if _, err := io.ReadFull(res.Body, b); err != nil {
		logf("native: short prefix")
		return nil
	}
	prefix, resume := playbackHeader(b, size)
	if prefix == nil {
		return nil
	}
	return &nativeVideo{origin: r.Header.Get("Origin"), input: input, tag: tag, size: size, prefix: prefix, resume: resume}
}

func nativeRange(ctx context.Context, input, span, tag string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", input, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Range", span)
	req.Header.Set("Accept-Encoding", "identity")
	if tag != "" {
		req.Header.Set("If-Match", tag)
	}
	return episodeClient.Do(req)
}

func validNativeRange(res *http.Response, span string, size int, tag string) bool {
	return res.StatusCode == 206 && res.Header.Get("ETag") == tag && res.Header.Get("Content-Encoding") == "" && matchesRange(span, res, int64(size))
}

var padding [32768]byte

func (v *nativeVideo) serve(w http.ResponseWriter, r *http.Request, id string) {
	span := r.Header.Get("Range")
	start, end := 0, v.size-1
	status := 200
	if span != "" {
		m := singleRange.FindStringSubmatch(span)
		var err error
		if m != nil {
			start, err = strconv.Atoi(m[1])
			if err == nil && m[2] != "" {
				end, err = strconv.Atoi(m[2])
				end = min(end, v.size-1)
			}
		}
		if m == nil || err != nil || start > end {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", v.size))
			w.WriteHeader(416)
			return
		}
		status = 206
	}
	h := w.Header()
	h.Set("ETag", strconv.Quote(id))
	if !preconditionsMatch(r, h.Get("ETag")) {
		w.WriteHeader(412)
		return
	}
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "sandbox")
	h.Set("Accept-Ranges", "bytes")
	h.Set("Content-Type", "video/x-matroska")
	h.Set("Content-Length", strconv.Itoa(end-start+1))
	if status == 206 {
		h.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, v.size))
	}
	// Flush the header first. Chrome can seek past the Void without waiting
	// for the first cluster, and cancelling this read stops the upstream too.
	sent := start < v.resume
	if sent {
		w.WriteHeader(status)
		if start < len(v.prefix) {
			until := min(end+1, len(v.prefix))
			if _, err := w.Write(v.prefix[start:until]); err != nil {
				logf("native: prefix interrupted")
				return
			}
			start = until
			if err := http.NewResponseController(w).Flush(); err != nil {
				logf("native: flush interrupted")
				return
			}
		}
		for start <= end && start < v.resume {
			n := min(len(padding), end-start+1, v.resume-start)
			if _, err := w.Write(padding[:n]); err != nil {
				logf("native: padding interrupted")
				return
			}
			start += n
		}
		if start > end {
			return
		}
	}
	requested := fmt.Sprintf("bytes=%d-%d", start, end)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	deadline := time.AfterFunc(15*time.Second, cancel)
	res, err := nativeRange(ctx, v.input, requested, v.tag)
	deadline.Stop()
	if err != nil {
		logf("native: range unavailable")
		if !sent {
			h.Del("Content-Length")
			h.Del("Content-Range")
			w.WriteHeader(502)
			return
		}
		panic(http.ErrAbortHandler)
	}
	defer res.Body.Close()
	if !validNativeRange(res, requested, v.size, v.tag) {
		logf("native: inconsistent range, status %d", res.StatusCode)
		if !sent {
			h.Del("Content-Length")
			h.Del("Content-Range")
			w.WriteHeader(412)
			return
		}
		panic(http.ErrAbortHandler)
	}
	if !sent {
		w.WriteHeader(status)
	}
	if n, err := io.Copy(w, res.Body); err != nil || n != res.ContentLength {
		logf("native: range interrupted")
		panic(http.ErrAbortHandler)
	}
}

func preconditionsMatch(r *http.Request, tag string) bool {
	for _, key := range []string{"If-Match", "If-Range"} {
		if value := r.Header.Get(key); value != "" && value != tag {
			return false
		}
	}
	return true
}

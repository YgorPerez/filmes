package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// Minimal EBML layout with a checksummed SeekHead and an attachment whose
// payload must never appear in playback. The original stays addressable.
func nativeFixture(t *testing.T) []byte {
	t.Helper()
	decode := func(s string) []byte {
		b, err := hex.DecodeString(s)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	head := decode("1a45dfa38b4282886d6174726f736b611853806710000000")
	seek := decode("114d9b7494bf84000000004dbb8b53ab841941a46953ac8123")
	binary.LittleEndian.PutUint32(seek[7:], crc32.ChecksumIEEE(seek[11:]))
	body := append(seek, decode("1549a966801654ae6b801941a46910200000")...)
	body = append(body, bytes.Repeat([]byte{0x41}, 2<<20)...)
	body = append(body, decode("1254c367801f43b675801c53bb6b80")...)
	binary.BigEndian.PutUint32(head[20:], uint32(len(body))|0x10000000)
	return append(head, body...)
}

func TestNativeMatroska(t *testing.T) {
	original := nativeFixture(t)
	end := len(original) - 15
	engine := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/proxy/stream" {
			t.Errorf("unexpected engine path")
		}
		if r.Header.Get("Range") != "bytes=0-16383" && r.Header.Get("Range") != fmt.Sprintf("bytes=%d-%d", end, len(original)-1) {
			t.Error("unexpected attachment read")
		}
		tag := "\"source\""
		switch r.URL.Query().Get("d") {
		case "https://example.invalid/missing.mkv":
			tag = ""
		case "https://example.invalid/weak.mkv":
			tag = "W/" + tag
		case "https://example.invalid/change.mkv":
			if r.Header.Get("If-Match") != "" {
				tag = "\"new\""
			}
		}
		if tag != "" {
			w.Header().Set("ETag", tag)
		}
		http.ServeContent(w, r, "clip.mkv", fixedTime, bytes.NewReader(original))
	}))
	defer engine.Close()
	base, _ := url.Parse(engine.URL)
	g := gate(base)
	open := func(name, origin string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://127.0.0.1:11471"+nativePath, strings.NewReader(fmt.Sprintf("{\"url\":\"https://example.invalid/%s.mkv\"}", name)))
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		return w
	}
	if open("missing", site).Code != 422 {
		t.Fatal("granted a view without an entity tag")
	}
	if open("weak", site).Code != 422 || open("video", "").Code != 403 || open("video", "https://other.invalid").Code != 403 {
		t.Fatal("unsafe grant")
	}
	grant := open("video", site)
	if grant.Code != 200 {
		t.Fatal(grant.Code)
	}
	path := nativePath + "/" + grant.Body.String()
	get := func(path, span string) *httptest.ResponseRecorder {
		return request(g, "GET", path, map[string]string{"Origin": site, "Range": span})
	}
	if get(path, "bytes=0-1,4-5").Code != 416 || request(g, "GET", path, nil).Code != 403 {
		t.Fatal("invalid read")
	}
	head := get(path, "bytes=0-99")
	b := head.Body.Bytes()
	if head.Code != 206 || len(b) != 100 || b[35] != 0xec || b[59] != 0xec || b[90] != 0 || original[90] != 0x41 || binary.LittleEndian.Uint32(b[31:]) != crc32.ChecksumIEEE(b[35:49]) {
		t.Fatalf("invalid view %x", b)
	}
	tail := get(path, fmt.Sprintf("bytes=%d-", end-3))
	if tail.Code != 206 || !bytes.Equal(tail.Body.Bytes(), append([]byte{0, 0, 0}, original[end:]...)) {
		t.Fatal("offset changed")
	}
	tag := tail.Header().Get("ETag")
	if tag == "" || tag == "\"source\"" || tag != head.Header().Get("ETag") {
		t.Fatal("view identity")
	}
	seek := fmt.Sprintf("bytes=%d-", end)
	if !bytes.Equal(get(path, seek).Body.Bytes(), original[end:]) {
		t.Fatal("seek")
	}
	changed := open("change", site)
	if get(nativePath+"/"+changed.Body.String(), seek).Code != 412 {
		t.Fatal("changed source")
	}
}

func TestNativeRejectsAmbiguousHeaders(t *testing.T) {
	original := nativeFixture(t)
	for _, offset := range []int{0, 20, 24, 31, 48, 59, 63} {
		b := bytes.Clone(original[:matroskaPrefix])
		b[offset] ^= 0xff
		if prefix, _ := playbackHeader(b, len(original)); prefix != nil {
			t.Errorf("accepted damaged byte %d", offset)
		}
	}
	for i := 0; i < 67; i++ {
		if prefix, _ := playbackHeader(bytes.Clone(original[:i]), len(original)); prefix != nil {
			t.Error("truncated header")
		}
	}
}

func TestNativeCancel(t *testing.T) {
	started := make(chan struct{})
	cancelled := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-r.Context().Done()
		close(cancelled)
	}))
	defer upstream.Close()
	file := nativeVideo{input: upstream.URL, tag: "stable", size: 100, resume: 20}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan struct{})
	go func() {
		defer close(done)
		r := httptest.NewRequestWithContext(ctx, "GET", "/", nil)
		r.Header.Set("Range", "bytes=30-")
		file.serve(httptest.NewRecorder(), r, "view")
	}()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("no upstream read")
	}
	cancel()
	select {
	case <-cancelled:
	case <-time.After(3 * time.Second):
		t.Fatal("upstream remained open")
	}
	<-done
}

func TestNativeSegmentCRC(t *testing.T) {
	b := nativeFixture(t)
	// A Segment checksum covers the entire film. Reading ahead to recompute
	// it would defeat the optimization.
	b = append(b[:24:24], append([]byte{0xbf, 0x84, 0, 0, 0, 0}, b[24:]...)...)
	binary.BigEndian.PutUint32(b[20:], uint32(len(b)-24)|0x10000000)
	if prefix, _ := playbackHeader(b[:matroskaPrefix], len(b)); prefix != nil {
		t.Fatal("accepted Segment checksum")
	}
}

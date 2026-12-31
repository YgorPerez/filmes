package main

import (
	"cmp"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	framePiece = 256 << 10
	// frameAsk is one request to the source: a keyframe at 1080p and the sound
	// beside it.
	frameAsk = 4 * framePiece
	// What one try may ask of the source before its FFmpeg is told that the
	// file ends there, so that it writes the frame it has. The first frame also
	// reads the start of the file and its index.
	frameOpening = 8 << 20
	frameLargest = 32 << 20
	// frameKept is enough for the start of a file and its index.
	frameKept = 32 << 20
	// FFmpeg closes a connection to seek. More is asked of the source only if
	// it still reads this long after it has everything.
	frameLinger = 200 * time.Millisecond
)

// frameReader is what the FFmpeg of every frame of a file reads (#6121): the
// file from its source, in short ranges, with the pieces the next frames need
// again kept in memory.
type frameReader struct {
	ctx    context.Context
	input  string
	client http.Client

	mu     sync.Mutex // one request to the source at a time
	pieces map[int64][]byte
	used   []int64 // the pieces, the one read last at the end
	size   int64
	tag    string
	begun  bool
	hole   [2]int64 // the fonts, which no frame needs
	limit  int64    // of a frame's first try
	opened bool     // by the first frame
	left   int64    // of this try
	ended  bool     // by the limit
	failed error    // the source's, in this try or for good (errOtherFile)
}

func newFrameReader(ctx context.Context, input string) *frameReader {
	return &frameReader{ctx: ctx, input: input, pieces: map[int64][]byte{}, limit: frameOpening}
}

var errFrameLimit = errors.New("no frame within the limit")

// errOtherFile is a source whose next answers would not help either. After any
// other failure the next frame asks it again.
var errOtherFile = errors.New("another file, or one without ranges")

// frameAgain is how long after a request failed it is sent once more. The
// connection of one the engine held may have been closed meanwhile.
const frameAgain = time.Second

// serve gives FFmpeg an address to read the file at.
func (f *frameReader) serve() (string, func(), error) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return "", nil, err
	}
	server := &http.Server{Handler: f, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = server.Serve(l) }()
	return "http://" + l.Addr().String() + "/", func() { _ = server.Close() }, nil
}

// try calls grab with more and more of the file, until it has its frame.
func (f *frameReader) try(grab func() error) error {
	f.mu.Lock()
	limit := f.limit
	f.mu.Unlock()
	for {
		f.mu.Lock()
		f.left, f.ended = limit, false
		if !errors.Is(f.failed, errOtherFile) {
			f.failed = nil
		}
		f.mu.Unlock()
		err := grab()
		f.mu.Lock()
		ended, failed := f.ended, f.failed
		f.mu.Unlock()
		switch {
		case f.ctx.Err() != nil:
			return f.ctx.Err()
		case err == nil:
			// The start of the file is here now. A frame as large as this one is
			// found in two tries, and a smaller one costs no more than itself.
			f.mu.Lock()
			if f.opened {
				f.limit = max(frameAsk, limit/2)
			} else {
				f.limit, f.opened = frameAsk, true
			}
			f.mu.Unlock()
			return nil
		case failed != nil:
			return failed
		case !ended:
			return err
		case limit >= frameLargest:
			return errFrameLimit
		}
		limit *= 2
	}
}

func (f *frameReader) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if err := f.begin(); err != nil {
		http.Error(w, "source", http.StatusBadGateway)
		return
	}
	at := int64(0)
	if span := r.Header.Get("Range"); span != "" {
		m := singleRange.FindStringSubmatch(span)
		var err error
		if m != nil {
			at, err = strconv.ParseInt(m[1], 10, 64)
		}
		if m == nil || err != nil || at >= f.size {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", f.size))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}
	}
	w.Header().Set("Accept-Ranges", "bytes")
	w.Header().Set("Content-Length", strconv.FormatInt(f.size-at, 10))
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", at, f.size-1, f.size))
	w.WriteHeader(http.StatusPartialContent)
	for asked := false; at < f.size; {
		piece, err := f.at(r.Context(), at, false)
		if piece == nil && err == nil {
			if asked {
				_ = http.NewResponseController(w).Flush()
				select {
				case <-r.Context().Done():
				case <-time.After(frameLinger):
				}
			}
			asked = true
			piece, err = f.at(r.Context(), at, true)
		}
		if err != nil {
			panic(http.ErrAbortHandler) // FFmpeg sees its input end
		}
		n, err := w.Write(piece)
		if err != nil {
			return
		}
		at += int64(n)
	}
}

// at is what follows byte at in its piece; nil if ask is false and it is not
// here.
func (f *frameReader) at(ctx context.Context, at int64, ask bool) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if at >= f.hole[0] && at < f.hole[1] {
		return f.void(at), nil
	}
	i := at / framePiece
	if f.pieces[i] == nil {
		if !ask {
			return nil, nil
		}
		if err := cmp.Or(ctx.Err(), f.failed); err != nil {
			return nil, err
		}
		if f.left <= 0 {
			f.ended = true
			return nil, errFrameLimit
		}
		if err := f.askLocked(i); err != nil {
			return nil, err
		}
	}
	f.touchLocked(i)
	piece := f.pieces[i][at-i*framePiece:]
	if at < f.hole[0] {
		piece = piece[:min(int64(len(piece)), f.hole[0]-at)]
	}
	return piece, nil
}

func (f *frameReader) touchLocked(i int64) {
	if n := slices.Index(f.used, i); n >= 0 {
		f.used = slices.Delete(f.used, n, n+1)
	}
	f.used = append(f.used, i)
}

// askLocked is readLocked, once more if it fails in passing.
func (f *frameReader) askLocked(i int64) error {
	err := f.readLocked(i)
	if err != nil && !errors.Is(err, errOtherFile) {
		select {
		case <-time.After(frameAgain):
			err = f.readLocked(i)
		case <-f.ctx.Done():
		}
	}
	f.failed = err
	return err
}

// readLocked reads piece i, and those after it that are not here, from the
// source. The answer is read to its end, so that the connection serves the next.
func (f *frameReader) readLocked(i int64) error {
	from, to := i*framePiece, i*framePiece+frameAsk
	for j := i + 1; j*framePiece < to; j++ {
		if f.pieces[j] != nil {
			to = j * framePiece
		}
	}
	if from < f.hole[0] {
		to = min(to, (f.hole[0]+framePiece-1)/framePiece*framePiece)
	}
	if f.begun {
		to = min(to, f.size)
	}
	span := fmt.Sprintf("bytes=%d-%d", from, to-1)
	req, err := http.NewRequestWithContext(f.ctx, http.MethodGet, f.input, nil)
	if err != nil {
		return errors.New("the source's address")
	}
	req.Header.Set("Range", span)
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("User-Agent", "filmes-motor/"+Version)
	res, err := f.client.Do(req)
	if err != nil {
		return errors.New("the source did not answer")
	}
	defer res.Body.Close()
	_, total, _ := strings.Cut(res.Header.Get("Content-Range"), "/")
	size, err := strconv.ParseInt(total, 10, 64)
	switch {
	case res.StatusCode == http.StatusOK || res.StatusCode == http.StatusRequestedRangeNotSatisfiable,
		res.StatusCode == http.StatusPartialContent && err == nil && f.begun && size != f.size:
		return errOtherFile
	case err != nil || res.StatusCode != http.StatusPartialContent || !matchesRange(span, res, size):
		return fmt.Errorf("status %d for a range", res.StatusCode)
	}
	tag := res.Header.Get("ETag") + res.Header.Get("Last-Modified")
	if f.begun && tag != f.tag {
		return errOtherFile
	}
	data := make([]byte, res.ContentLength)
	if _, err := io.ReadFull(res.Body, data); err != nil {
		return errInputCut
	}
	if !f.begun {
		f.size, f.tag, f.begun = size, tag, true
	}
	f.left -= int64(len(data))
	for ; len(data) > 0; i++ {
		n := min(framePiece, len(data))
		f.pieces[i] = data[:n:n]
		data = data[n:]
		f.touchLocked(i)
	}
	for len(f.used) > frameKept/framePiece {
		delete(f.pieces, f.used[0])
		f.used = f.used[1:]
	}
	return nil
}

// begin reads the start of the file and finds its fonts there.
func (f *frameReader) begin() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.begun {
		return nil
	}
	if f.failed != nil {
		return f.failed
	}
	if err := f.askLocked(0); err != nil {
		return err
	}
	start := []byte{}
	for i := int64(0); f.pieces[i] != nil; i++ {
		start = append(start, f.pieces[i]...)
	}
	f.hole = fontsIn(start, f.size)
	return nil
}

// fontsIn is where the fonts of a Matroska file are, if b, its start, holds the
// head of that element.
func fontsIn(b []byte, size int64) [2]int64 {
	header, ok := element(b, 0, len(b))
	if !ok || header.id != 0x1a45dfa3 {
		return [2]int64{}
	}
	segment, ok := element(b, header.end, int(size))
	if !ok || segment.id != 0x18538067 {
		return [2]int64{}
	}
	for at := segment.body; at < len(b); {
		e, ok := element(b, at, int(size))
		if !ok || e.id == 0x1f43b675 {
			break
		}
		if e.id == attachmentID && e.end-e.body >= 1<<20 {
			return [2]int64{int64(e.body), int64(e.end)}
		}
		at = e.end
	}
	return [2]int64{}
}

// void is the hole from byte at on: one Void as long as it, so that every place
// in the file stays right.
func (f *frameReader) void(at int64) []byte {
	p := make([]byte, min(framePiece, f.hole[1]-at))
	head := binary.BigEndian.AppendUint64([]byte{0xec}, uint64(f.hole[1]-f.hole[0]-9)|1<<56)
	if i := at - f.hole[0]; i < int64(len(head)) {
		copy(p, head[i:])
	}
	return p
}

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

// ending is a reading that ends with err.
type ending struct {
	io.Reader
	err error
}

func (e ending) Close() error { return e.err }

const retrySrc = "https://host.example/d/X/film.mkv"

// A page asks again while the answer is not done. How often the file is read,
// and what the page has at the end, when the readings end like this in turn.
var retries = []struct {
	name  string
	ends  []error
	reads int // the first time a page gives up or gets its answer
	whole bool
}{
	{"one cut", []error{errInputCut, nil}, 2, true},
	{"two cuts", []error{errInputCut, errInputCut, nil}, 3, true},
	{"always cut", []error{errInputCut, errInputCut, errInputCut, nil}, 3, false},
	{"another failure", []error{errors.New("exit status 1"), nil}, 1, false},
	{"a cut, then another failure", []error{errInputCut, errors.New("exit status 1"), nil}, 2, false},
}

func TestACutFingerprintIsReadAgain(t *testing.T) {
	for _, tt := range retries {
		reads := 0
		g := fingerprintGate(t, &url.URL{Scheme: "http", Host: "127.0.0.1:1"}, func(_ context.Context, input string) (io.ReadCloser, error) {
			if !strings.Contains(input, "aside=last") {
				t.Error(tt.name, "not held for the player:", input)
			}
			reads++
			return ending{bytes.NewReader(pcm(goldenSignal())), tt.ends[reads-1]}, nil
		})
		var got Reading
		for ask := 0; ask < 6 && !got.Done; ask++ {
			if _, got = readingOf(t, g, retrySrc); got.Points != "" && tt.ends[reads-1] != nil {
				t.Error(tt.name, "gave a partial reading")
			}
		}
		if !got.Done || (got.Points != "") != tt.whole || reads != tt.reads {
			t.Errorf("%s: done %v, points %v, %d reads", tt.name, got.Done, got.Points != "", reads)
		}
	}
}

func embeddedOf(t *testing.T, g *Gate, src string) Listened {
	t.Helper()
	w := request(g, "GET", embeddedPath+"?"+url.Values{"src": {src}}.Encode(), map[string]string{"Origin": site})
	var listened Listened
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &listened) != nil {
		t.Fatal(w.Code, w.Body)
	}
	return listened
}

func TestACutTextIsReadAgain(t *testing.T) {
	for _, tt := range retries {
		reads := 0
		g := listenGate(t, &url.URL{Scheme: "http", Host: "127.0.0.1:1"}, &listens{})
		l := g.Listening.(*Listening)
		l.Tracks = func(context.Context, string) ([]TextTrack, error) {
			return []TextTrack{{Index: 2, Language: "en"}}, nil
		}
		l.Extract = func(_ context.Context, input string, _ int) (string, error) {
			if !strings.Contains(input, "aside=last") {
				t.Error(tt.name, "not held for the player:", input)
			}
			reads++
			return "WEBVTT\n\n00:01.000 --> 00:02.000\nline\n", tt.ends[reads-1]
		}
		var got Listened
		for ask := 0; ask < 6 && !got.Done; ask++ {
			got = embeddedOf(t, g, retrySrc)
		}
		if !got.Done || (got.Track != nil) != tt.whole || reads != tt.reads {
			t.Errorf("%s: done %v, track %v, %d reads", tt.name, got.Done, got.Track != nil, reads)
		}
	}
}

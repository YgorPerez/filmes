//go:build mpvpilot

package main

import "testing"

func TestOnlyPairedOrderedControls(t *testing.T) {
	s := session{key: "paired"}
	for _, input := range []string{"play", "wrong 1 play", "paired 1 file:///tmp/movie", "paired 1 play https://example.org", "paired 1 seek", "paired 2 play"} {
		if _, ok := s.accept(input); ok {
			t.Fatalf("accepted %q", input)
		}
	}
	for _, input := range []string{"paired 1 play", "paired 2 pause", "paired 3 seek", "paired 4 resume", "paired 5 stop"} {
		if _, ok := s.accept(input); !ok {
			t.Fatalf("refused %q", input)
		}
		if _, ok := s.accept(input); ok {
			t.Fatal("replay")
		}
	}
	if _, ok := s.accept("paired 6 play"); ok {
		t.Fatal("revived stopped session")
	}
}

func TestOnlyAuthorizedFixture(t *testing.T) {
	if !authorized([]byte("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") || authorized([]byte("abcd"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") || authorized(nil, "") {
		t.Fatal("wrong fixture decision")
	}
}

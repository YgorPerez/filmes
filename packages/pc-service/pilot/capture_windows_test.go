//go:build mpvpilot && windows

package main

import "testing"

func TestOnlyContiguousSamplesShareATimestamp(t *testing.T) {
	var stream packets
	stream.add(10, 100, false, []byte{1, 2, 3, 4})
	stream.add(10.023, 101, false, []byte{5, 6, 7, 8})
	stream.add(20, 541, false, []byte{9, 10, 11, 12})
	stream.add(21, 542, true, []byte{13, 14, 15, 16})
	if len(stream) != 3 || stream[0].at != 10 || len(stream[0].pcm) != 8 || stream[1].at != 20 || stream[2].at != 21 {
		t.Fatal("a device gap or a discontinuity was lost")
	}
}

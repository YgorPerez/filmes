//go:build mpvpilot

package main

import (
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
)

// One private pipe per attempt. Only the harness holds its random capability.
// The sender cannot supply a filename, a timestamp or an mpv command.
type session struct {
	key      string
	sequence int
	stopped  bool
}

func (s *session) accept(line string) (string, bool) {
	if s.stopped || s.key == "" {
		return "", false
	}
	command, ok := strings.CutPrefix(line, s.key+" "+strconv.Itoa(s.sequence+1)+" ")
	if !ok {
		return "", false
	}
	switch command {
	case "play":
		if s.sequence != 0 {
			return "", false
		}
	case "pause", "seek", "resume", "position":
		if s.sequence == 0 {
			return "", false
		}
	case "stop":
		s.stopped = true
	default:
		return "", false
	}
	s.sequence++
	return command, true
}

func authorized(data []byte, digest string) bool {
	sum := sha256.Sum256(data)
	return len(data) > 0 && hex.EncodeToString(sum[:]) == digest
}

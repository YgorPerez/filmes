package main

import "math"

// The speech timings of a file (#1945, map #1932): when someone seems to be
// talking, as [start, end] in ms. The site aligns a subtitle with no text
// reference to them; only these timings leave the computer, never the audio.
// The Android app finds the same spans in the audio it plays
// (SpeechSpans.kt): keep the two alike.
//
// Each 20 ms frame is pre-emphasised (x[n] - 0.95 x[n-1], which keeps the
// voice's band over the rumble of music and effects) and its level in dB is
// compared with a floor that follows the quietest frames and rises slowly: a
// frame 9 dB over it, and over -50 dB, is voiced. Voiced frames less than
// 300 ms apart make one span; a span under 200 ms is dropped.
const (
	speechFrameMs = 20
	speechOver    = 9.0
	speechLowest  = -50.0
	// How fast the floor rises, in dB a frame: 1 dB a second.
	speechRise = 0.02
	speechGap  = 15
	speechMin  = 10
)

// SpeechDetector turns mono samples at Rate, fed in any pieces, into spans.
type SpeechDetector struct {
	Rate  int
	Spans [][2]int

	frame    int
	sum      float64
	count    int
	previous float64
	floor    float64
	index    int
	start    int
	last     int
	started  bool
	inside   bool
}

// Feed takes samples in [-1, 1].
func (d *SpeechDetector) Feed(samples []float64) {
	if d.frame == 0 {
		d.frame = max(1, d.Rate*speechFrameMs/1000)
	}
	for _, x := range samples {
		y := x - 0.95*d.previous
		d.previous = x
		d.sum += y * y
		d.count++
		if d.count == d.frame {
			d.close(10 * math.Log10(d.sum/float64(d.frame)+1e-12))
			d.sum, d.count = 0, 0
		}
	}
}

func (d *SpeechDetector) close(level float64) {
	if !d.started || level < d.floor {
		d.floor, d.started = level, true
	} else {
		d.floor += speechRise
	}
	voiced := level > d.floor+speechOver && level > speechLowest
	if voiced {
		if !d.inside {
			d.start, d.inside = d.index, true
		}
		d.last = d.index
	} else if d.inside && d.index-d.last >= speechGap {
		d.end()
	}
	d.index++
	// Use absolute boundaries so fractional samples never accumulate (220.5 at 11025 Hz).
	boundary := func(n int) int { return int(int64(n) * int64(d.Rate) * speechFrameMs / 1000) }
	d.frame = max(1, boundary(d.index+1)-boundary(d.index))
}

func (d *SpeechDetector) end() {
	if d.last-d.start+1 >= speechMin {
		d.Spans = append(d.Spans, [2]int{d.start * speechFrameMs, (d.last + 1) * speechFrameMs})
	}
	d.inside = false
}

// Finish closes the span still open at the end of the audio.
func (d *SpeechDetector) Finish() [][2]int {
	if d.inside {
		d.end()
	}
	return d.Spans
}

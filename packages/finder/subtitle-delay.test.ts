import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  applyDelay,
  betweenLines,
  delayLabel,
  NUDGE_STEP,
  steppedDelay,
} from './subtitle-delay.ts'

void test('the delay moves in tenths of a second, up to ten seconds either way', () => {
  assert.equal(steppedDelay(0, 1), 100)
  assert.equal(steppedDelay(-100, 1), 0)
  assert.equal(steppedDelay(10_000, 1), 10_000)
  assert.equal(steppedDelay(-10_000, -1), -10_000)
})

void test('the nudge in the controls moves half a second, within the same cap', () => {
  assert.equal(steppedDelay(300, 1, NUDGE_STEP), 800)
  assert.equal(steppedDelay(-200, -1, NUDGE_STEP), -700)
  assert.equal(steppedDelay(9_800, 1, NUDGE_STEP), 10_000)
})

void test('the label reads as the Android panel does', () => {
  assert.equal(delayLabel(0), '0,0 s')
  assert.equal(delayLabel(300), '+0,3 s')
  assert.equal(delayLabel(-1200), '−1,2 s')
})

const cue = (startTime: number, endTime: number) => ({ startTime, endTime })
const list = (...tracks: { kind: string; cues: unknown[] | null }[]) =>
  tracks as unknown as TextTrackList

void test('every loaded subtitle cue moves once to the delay, never twice, and not before the film starts', () => {
  const lines = [cue(1, 2), cue(10, 12)]
  const chapters = [cue(1, 2)]
  const tracks = list(
    { kind: 'subtitles', cues: lines },
    { kind: 'chapters', cues: chapters },
    { kind: 'captions', cues: null },
  )
  applyDelay(tracks, 500)
  applyDelay(tracks, 500)
  assert.deepEqual(lines, [cue(1.5, 2.5), cue(10.5, 12.5)])
  assert.deepEqual(chapters, [cue(1, 2)])
  applyDelay(tracks, -2000)
  assert.deepEqual(lines, [cue(0, 0), cue(8, 10)])
  applyDelay(tracks, 0)
  assert.deepEqual(lines, [cue(1, 2), cue(10, 12)])
})

void test('drift and manual delay compose once and undo independently', () => {
  const lines = [cue(4, 5), cue(104, 105)]
  const tracks = list({ kind: 'subtitles', cues: lines })
  applyDelay(tracks, 100)
  applyDelay(tracks, 100, { track: tracks[0]!, ratio: 1.04, offset: -3160 })
  assert.equal(lines[0]!.startTime, 1.1)
  assert.equal(lines[1]!.startTime, 105.1)
  applyDelay(tracks, 100)
  assert.deepEqual(lines, [cue(4.1, 5.1), cue(104.1, 105.1)])
})

void test('another cut moves by pieces, whole lines at a time, and a line of a scene the film lacks never shows', () => {
  // From 100 s on the film lacks 30 s: the lines there come 30 s earlier.
  const lines = [cue(10, 12), cue(98, 103), cue(110, 112), cue(140, 142)]
  const tracks = list({ kind: 'subtitles', cues: lines })
  const pieces = [
    { from: 0, offset: 1000 },
    { from: 130_000, offset: -29_000 },
  ]
  const fit = { track: tracks[0]!, ratio: 1, offset: 1000, pieces }
  applyDelay(tracks, 0, fit)
  assert.deepEqual(lines[0], cue(11, 13))
  assert.deepEqual(lines[1], cue(99, 104))
  assert.equal(lines[2]!.startTime, lines[2]!.endTime)
  assert.deepEqual(lines[3], cue(111, 113))
  applyDelay(tracks, 500, fit)
  assert.deepEqual(lines[3], cue(111.5, 113.5))
  applyDelay(tracks, 0)
  assert.deepEqual(lines[2], cue(110, 112))
})

void test('a change waits for the line on the screen to go', () => {
  const video = Object.assign(new EventTarget(), { currentTime: 5 })
  const track = Object.assign(new EventTarget(), {
    cues: [cue(4, 6), cue(6, 8), cue(20, 22)],
  })
  let changes = 0
  const change = () => void changes++
  const wait = (signal?: AbortSignal) =>
    betweenLines(
      video as unknown as HTMLVideoElement,
      track as unknown as TextTrack,
      change,
      signal,
    )
  wait()
  video.dispatchEvent(new Event('timeupdate'))
  assert.equal(changes, 0)
  // The next line may come right after: the first one was read to its end.
  video.currentTime = 6
  track.dispatchEvent(new Event('cuechange'))
  assert.equal(changes, 1)
  video.currentTime = 7
  const left = new AbortController()
  wait(left.signal)
  left.abort()
  video.currentTime = 10
  video.dispatchEvent(new Event('timeupdate'))
  assert.equal(changes, 1)
  wait()
  assert.equal(changes, 2)
})

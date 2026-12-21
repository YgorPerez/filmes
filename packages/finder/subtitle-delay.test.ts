import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  applyDelay,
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

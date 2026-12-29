import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { together, withReading, type HeardSpeech } from './heard-speech.ts'

/** Somebody speaks for 1 s every 4 s from `from` to `to`, in s. */
const reading = (from: number, to: number, says = true): HeardSpeech => {
  const speech: number[][] = []
  for (let at = from; at + 1 <= to; at += 4)
    speech.push([at * 1000, at * 1000 + 1000])
  return { speech, ...(says && { heard: [[from * 1000, to * 1000]] }) }
}
const all = (...readings: HeardSpeech[]) =>
  together(readings.reduce<HeardSpeech[]>(withReading, []))

void test('one reading is asked about as it is', () => {
  assert.deepEqual(all(reading(0, 120, false)), reading(0, 120, false))
})

void test('readings go together in the order of the film, whatever was read first', () => {
  const both = all(reading(900, 1020), reading(0, 120))
  assert.deepEqual(both.heard, [
    [0, 120_000],
    [900_000, 1_020_000],
  ])
  assert.equal(both.speech.length, 60)
  assert.deepEqual(both.speech[30], [900_000, 901_000])
})

void test('a part read twice counts once, by the newer reading', () => {
  // The Motor's next scene begins a minute before the last one ends.
  const both = all(reading(0, 301, false), reading(240, 541, false))
  assert.deepEqual(both.heard, [
    [0, 240_000],
    [240_000, 541_000],
  ])
  const starts = both.speech.map(([start]) => start)
  assert.equal(new Set(starts).size, starts.length)
  assert.deepEqual(all(reading(0, 120), reading(0, 120)), reading(0, 120))
  assert.deepEqual(all(reading(60, 180), reading(0, 120)).heard, [
    [0, 120_000],
    [120_000, 180_000],
  ])
})

void test('the oldest reading goes when it is more than the server takes', () => {
  const many = all(
    ...[0, 600, 1200, 1800].map((from) => reading(from, from + 400)),
  )
  assert.equal(many.speech.length, 300)
  assert.equal(many.heard![0]![0], 600_000)
})

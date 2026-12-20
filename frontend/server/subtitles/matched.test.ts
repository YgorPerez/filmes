import { expect, test } from 'vite-plus/test'
import { liveAlignment } from './local'

const speech = Array.from({ length: 40 }, (_, i) => {
  const start = 1000 + i * 5000 + ((i * i) % 11) * 200
  return [start, start + 1000 + (i % 5) * 300]
})

test('observed dialogue can contradict file timing without uploading any text', () => {
  for (const ratio of [1, 25 / 24]) {
    const cues = speech.map((pair) =>
      pair.map((ms) => Math.round(ms * ratio + 3200)),
    )
    const fit = liveAlignment({ cues, speech }, true)?.alignment
    expect(fit).toBeTruthy()
    for (const [i, cue] of cues.entries())
      expect(
        Math.abs(cue[0]! * fit!.ratio + fit!.offset - speech[i]![0]!),
      ).toBeLessThan(150)
  }
})

test('preserves accurate, sparse and opted-out dialogue and rejects conflicting inputs', () => {
  const late = speech.map((pair) => pair.map((ms) => ms + 3200))
  expect(liveAlignment({ speech, cues: speech }, true)).toEqual({
    alignment: null,
  })
  expect(liveAlignment({ speech, cues: late.slice(0, 4) }, true)).toEqual({
    alignment: null,
  })
  expect(liveAlignment({ speech, cues: late }, false)).toEqual({
    alignment: null,
  })
  expect(liveAlignment({ speech, cues: [[3, 1]] }, true)).toBeNull()
  expect(
    liveAlignment({ speech, cues: late, subtitle: 'a'.repeat(32) }, true),
  ).toBeNull()
})

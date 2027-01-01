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
        // 3 min cannot tell 24 over 25 from 23.976 over 25: the usual one stays.
      ).toBeLessThan(250)
  }
})

test('preserves accurate, sparse and opted-out dialogue and rejects conflicting inputs', () => {
  const late = speech.map((pair) => pair.map((ms) => ms + 3200))
  expect(liveAlignment({ speech, cues: speech }, true)).toMatchObject({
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

test('rechecks a plausible early frame rate against longer dialogue and retains a good fit', () => {
  let seed = 1
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let time = 0
  const dialogue = Array.from({ length: 80 }, () => {
    const start = time + 300 + 2000 * random()
    time = start + 600 + random() * 2100
    return [Math.round(start), Math.round(time)]
  })
  const scale = 25 / 24
  const cues = dialogue.map((pair) =>
    pair.map((ms) => Math.round(ms * scale + 1700 + random() * 400 - 200)),
  )
  const fit = (n: number, previous?: object) =>
    liveAlignment(
      {
        speech: dialogue.slice(0, n),
        cues: cues.slice(0, n),
        previous,
      },
      true,
    )?.alignment
  const early = fit(40)!
  const error = (result: typeof early) =>
    Math.abs((3600000 * scale + 1700) * result.ratio + result.offset - 3600000)
  expect(error(early)).toBeGreaterThan(3000)
  const refined = fit(80, early)!
  expect(error(refined)).toBeLessThan(150)
  expect(fit(80, refined)).toBeNull()
})

test('a release rate breaks an opening near tie but later dialogue can disprove it', () => {
  const cues = speech.map((pair) => pair.map((ms) => ms + 3200))
  const opening = { speech: speech.slice(0, 20), cues: cues.slice(0, 20) }
  const rates = { subtitleFps: 24, videoFps: 23.976 }
  const initial = liveAlignment({ ...opening, ...rates }, true)!.alignment!
  expect(initial.ratio).toBeCloseTo(1.001, 10)
  for (const videoFps of [undefined, 0, 23.99, Infinity, 'bad']) {
    expect(
      liveAlignment({ ...opening, subtitleFps: 24, videoFps }, true)?.alignment,
    ).toEqual({ ratio: 1, offset: -3200 })
  }
  const later = {
    speech: speech.map((pair) => pair.map((ms) => ms + 3600000)),
    cues: cues.map((pair) => pair.map((ms) => ms + 3600000)),
  }
  expect(
    liveAlignment({ ...later, ...rates, previous: initial }, true)?.alignment,
  ).toEqual({ ratio: 1, offset: -3200 })
})

test('both directions of film and PAL conversion follow the exact media clock', () => {
  const film = 24000 / 1001
  for (const [subtitleFps, videoFps] of [
    [25, film],
    [film, 25],
    [24, 25],
    [25, 24],
    [film, 24],
    [24, film],
  ] as const) {
    const cues = speech.map((pair) =>
      pair.map((ms) =>
        Math.round(((ms + 5400000 + 3000) * videoFps) / subtitleFps),
      ),
    )
    const late = speech.map((pair) => pair.map((ms) => ms + 5400000))
    const fit = liveAlignment(
      { speech: late, cues, subtitleFps, videoFps },
      true,
    )?.alignment
    expect(fit?.ratio).toBeCloseTo(subtitleFps / videoFps, 10)
    expect(fit?.offset).toBe(-3000)
  }
})

test('a later scene can restore the original clock when an opening correction was misleading', () => {
  const later = speech.map((pair) => pair.map((ms) => ms + 3600000))
  const rates = { subtitleFps: 24, videoFps: 23.976 }
  expect(
    liveAlignment(
      {
        speech: later,
        cues: later,
        ...rates,
        previous: { ratio: 1.001, offset: -3200 },
      },
      true,
    )?.alignment,
  ).toEqual({ ratio: 1, offset: 0 })
})

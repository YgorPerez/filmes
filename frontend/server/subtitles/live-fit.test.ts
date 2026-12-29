import { expect, test } from 'vite-plus/test'
import type { Span } from './align'
import { film, MINUTE, random } from './fit-films'
import { FILM } from './frame-rate'
import { liveAlignment } from './local'

/** A subtitle made for 25 fps runs this fast over a film of 23.976. */
const PAL = 25 / FILM
const EARLY = 15_000
type Fit = { ratio: number; offset: number }

/** What a device hears of the lines: some are lost, others break in two, they
 * end early, and music and noise pass for speech. */
function heard(lines: Span[], noise = 0.3) {
  const next = random(5)
  const out: Span[] = []
  for (const line of lines) {
    if (next() < noise * 0.6) continue
    const start = line.start + (next() - 0.3) * 400
    const end = start + (line.end - line.start) * (0.55 + 0.4 * next())
    const pause = start + 500 + next() * 1800
    out.push({ start, end: Math.min(end, pause) })
    if (end > pause + 500) out.push({ start: pause + 350, end })
  }
  for (let at = 0; at < 110 * MINUTE; at += 4000 + next() * 16_000)
    if (next() < noise * 1.6)
      out.push({ start: at, end: at + 300 + next() * 3000 })
  const apart: number[][] = []
  for (const { start, end } of out.sort((a, b) => a.start - b.start))
    if (start > (apart.at(-1)?.[1] ?? -1))
      apart.push([Math.max(0, Math.round(start)), Math.round(end)])
  return apart
}

/** The film's lines in a subtitle of 25 fps that begins early. */
const fast = (lines: Span[]) =>
  lines.map((l) => ({
    start: (l.start - EARLY) / PAL,
    end: (l.end - EARLY) / PAL,
  }))

const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23)
const vtt = (lines: Span[]) =>
  'WEBVTT\n\n' +
  lines
    .filter((l) => l.start >= 0)
    .map((l) => `${stamp(l.start)} --> ${stamp(l.end)}\nx`)
    .join('\n\n')

/** What the server says to a player that listened to these minutes. */
function ask(
  speech: number[][],
  minutes: number[][],
  cues: Span[],
  more: object = {},
) {
  const stretches = minutes.map(([from, to]) => [from! * MINUTE, to! * MINUTE])
  return liveAlignment(
    {
      speech: speech.filter(([start, end]) =>
        stretches.some(([from, to]) => start! >= from! && end! <= to!),
      ),
      heard: stretches,
      subtitle: 'a'.repeat(32),
      ...more,
    },
    true,
    () => vtt(cues),
  )
}

/** The share of the film's lines that show within 0.5 s of their time. */
function inTime(lines: Span[], fit: Fit) {
  const near = lines.filter(({ start }) => {
    const at = ((start - EARLY) / PAL) * fit.ratio + fit.offset
    return Math.abs(at - start) < 500
  })
  return near.length / lines.length
}

const SHORT = [
  [1, 3],
  [18, 19],
  [54, 55],
  [90, 91],
  [72, 73],
].sort((a, b) => a[0]! - b[0]!)

test.each([1, 4, 7])(
  'two minutes and short stretches of other parts put film %i right to its end',
  (seed) => {
    const lines = film(seed)
    const speech = heard(lines)
    const said = ask(speech, SHORT, fast(lines))
    expect(said).toMatchObject({ confirmed: true })
    expect(inTime(lines, said!.alignment!)).toBeGreaterThan(0.95)
  },
)

test('what plays alone moves the subtitle before the rate is sure', () => {
  const lines = film(1)
  const said = ask(heard(lines, 0.1), [[30, 36]], fast(lines))
  const at = 33 * MINUTE
  const { ratio, offset } = said!.alignment!
  const shows = ((at - EARLY) / PAL) * ratio + offset
  expect(Math.abs(shows - at)).toBeLessThan(500)
  expect(said).not.toHaveProperty('confirmed')
})

test('silence is only where it listened', () => {
  const lines = film(1)
  const speech = heard(lines).filter(([start, end]) =>
    SHORT.some(([a, b]) => start! >= a! * MINUTE && end! <= b! * MINUTE),
  )
  const said = (heard?: number[][]) =>
    liveAlignment({ speech, subtitle: 'a'.repeat(32), heard }, true, () =>
      vtt(fast(lines)),
    )
  const told = SHORT.map((pair) => pair.map((at) => at * MINUTE))
  expect(said(told)).toMatchObject({ confirmed: true })
  // Speech outside what was heard, stretches out of order, too many of them.
  expect(said(told.slice(1))).toBeNull()
  expect(said([...told].reverse())).toBeNull()
  expect(said([[0, 1.5]])).toBeNull()
  expect(
    said(Array.from({ length: 33 }, (_, i) => [i * 1000, i * 1000 + 500])),
  ).toBeNull()
})

test('a time already applied is confirmed, or corrected when it is wrong', () => {
  const lines = film(4)
  const speech = heard(lines)
  // As it came, and as a guess from the release's name left it (#5461).
  expect(ask(speech, SHORT, lines)).toEqual({
    alignment: null,
    confirmed: true,
  })
  const right = { ratio: PAL, offset: EARLY }
  expect(ask(speech, SHORT, fast(lines), { previous: right })).toEqual({
    alignment: null,
    confirmed: true,
  })
  for (const previous of [
    { ratio: PAL, offset: EARLY + 4000 },
    { ratio: 1, offset: EARLY },
  ]) {
    const said = ask(speech, SHORT, fast(lines), { previous })
    expect(said).toMatchObject({ confirmed: true })
    expect(inTime(lines, said!.alignment!)).toBeGreaterThan(0.95)
  }
})

test("another film's subtitle is never moved nor confirmed", () => {
  for (const seed of [1, 4, 7]) {
    const speech = heard(film(seed))
    for (const other of [12, 13, 14])
      for (const minutes of [[[1, 3]], [[30, 40]], SHORT.slice(0, 3), SHORT])
        expect(ask(speech, minutes, film(other))).toEqual({ alignment: null })
  }
})

test('a few minutes in one place never say the time is right for the whole film', () => {
  // 24 and 23.976 over 25 differ by 0.1 s there, and by 7 s over the film.
  let fitted = 0
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const lines = film(seed)
    const speech = heard(lines, 0.1)
    for (const from of [10, 40, 70]) {
      const answer = ask(speech, [[from, from + 4]], fast(lines))
      if (answer?.alignment) fitted++
      expect(answer?.confirmed).toBeUndefined()
    }
  }
  expect(fitted).toBeGreaterThan(9)
})

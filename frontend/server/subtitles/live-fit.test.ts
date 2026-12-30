import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'
import type { Span } from './align'
import { FILM } from './frame-rate'
import { type Fit, liveFit } from './live-fit'
import { liveAlignment } from './local'

const MINUTE = 60_000
/** A subtitle made for 25 fps runs this fast over a film of 23.976. */
const PAL = 25 / FILM

function random(seed: number) {
  let last = seed
  return () => (last = (last * 48271) % 2147483647) / 2147483647
}

/** Two hours of lines as films have them: talks of a few lines, close
 * together, and scenes where nobody speaks. The first comes after `opening`. */
function film(seed: number, opening = MINUTE) {
  const next = random(seed)
  const lines: Span[] = []
  let at = opening
  while (at < 120 * MINUTE) {
    for (let left = 3 + next() * 14; left > 0; left--) {
      const end = at + 900 + next() ** 2 * 4000
      lines.push({ start: Math.round(at), end: Math.round(end) })
      at = end + 80 + next() ** 3 * 5000
    }
    at += 4000 + next() ** 2 * 60_000
  }
  return lines
}

/** What a device hears of the lines: some are lost, others break in two, they
 * end early, and music and noise pass for speech. */
function heard(lines: Span[], noise: number, seed = 5) {
  const next = random(seed)
  const out: Span[] = []
  for (const line of lines) {
    if (next() < noise * 0.6) continue
    const start = line.start + (next() - 0.3) * 400
    const end = start + (line.end - line.start) * (0.55 + 0.4 * next())
    const pause = start + 500 + next() * 1800
    out.push({ start, end: Math.min(end, pause) })
    if (end > pause + 500) out.push({ start: pause + 350, end })
  }
  for (let at = 0; at < 120 * MINUTE; at += 4000 + next() * 16_000)
    if (next() < noise * 1.6)
      out.push({ start: at, end: at + 300 + next() * 3000 })
  return out.sort((a, b) => a.start - b.start)
}

/** The film's lines in a subtitle of another rate that begins `early`. */
const served = (lines: Span[], ratio: number, early: number) =>
  lines.map((l) => ({
    start: (l.start - early) / ratio,
    end: (l.end - early) / ratio,
  }))

const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23)
const vtt = (lines: Span[]) =>
  'WEBVTT\n\n' +
  lines
    .filter((l) => l.start >= 0)
    .map((l) => `${stamp(l.start)} --> ${stamp(l.end)}\nx`)
    .join('\n\n')

/** Watches from `from` on as the app does: it asks from 20 spans on, then
 * once a minute, and moves the subtitle by each answer. Once it has a fit it
 * asks less here than the app, which leaves an error longer to grow. */
function watch(
  speech: Span[],
  cues: Span[],
  from = 0,
  previous?: Fit,
  to = 120 * MINUTE,
) {
  const spans = speech.filter((s) => s.start >= from && s.end <= to)
  const fits: { at: number; fit: Fit }[] = []
  let ask = 0
  for (let n = 20; n <= spans.length; n += 10) {
    const at = spans[n - 1]!.end
    if (at < ask) continue
    if (n > 20) ask = at + MINUTE
    const { fit } = liveFit(
      spans.slice(Math.max(0, n - 300), n),
      cues,
      fits.at(-1)?.fit ?? previous,
    )
    if (fit) fits.push({ at, fit })
    if (fits.length > 0) ask = at + 10 * MINUTE
  }
  return fits
}

/** How far a line said at `at` shows from its place. */
const error = (fit: Fit, ratio: number, early: number, at: number) =>
  Math.abs(((at - early) / ratio) * fit.ratio + fit.offset - at)

test.each([1, 2])(
  'a subtitle 4% fast follows from early in film %i to its end',
  (seed) => {
    const lines = film(seed)
    const cues = served(lines, PAL, 15_000)
    // From the opening and the middle, and by the file's own lines as well.
    for (const [speech, soon] of [
      [lines, 6],
      [heard(lines, 0.3), 12],
    ] as const)
      for (const from of [0, 60 * MINUTE]) {
        const fits = watch(speech, cues, from)
        expect(fits[0]!.at - from).toBeLessThan(soon * MINUTE)
        for (const [i, { at, fit }] of fits.entries()) {
          const until = fits[i + 1]?.at ?? 120 * MINUTE
          expect(error(fit, PAL, 15_000, at)).toBeLessThan(500)
          expect(error(fit, PAL, 15_000, until)).toBeLessThan(700)
        }
      }
  },
)

test('a jump keeps the fit, and only a better one moves it', () => {
  const lines = film(4)
  const cues = served(lines, PAL, 15_000)
  const right = { ratio: PAL, offset: 15_000 }
  const speech = heard(lines, 0.3)
  for (const { at, fit } of watch(speech, cues, 80 * MINUTE, right))
    expect(error(fit, PAL, 15_000, at)).toBeLessThan(500)
  // A fit that only took the shift is replaced by the one with the rate.
  const shiftOnly = { ratio: 1, offset: 15_000 }
  const [first] = watch(speech, cues, 80 * MINUTE, shiftOnly)
  expect(error(first!.fit, PAL, 15_000, 120 * MINUTE)).toBeLessThan(700)
})

test("another film's subtitle and one in sync are left as they are", () => {
  for (const seed of [1, 2]) {
    const lines = film(seed)
    const other = film(seed + 10)
    const speech = heard(lines, 0.3)
    for (const from of [0, 50 * MINUTE]) {
      const to = from + 30 * MINUTE
      expect(watch(speech, other, from, undefined, to)).toEqual([])
      expect(watch(lines, other, from, undefined, to)).toEqual([])
      expect(watch(speech, lines, from, undefined, to)).toEqual([])
    }
  }
})

test('the speech the app heard in a 5.1 mix finds a rate 4% fast', () => {
  // Tears of Steel, as in local.test.ts.
  const { cues, downmix } = JSON.parse(
    readFileSync(new URL('./surround-speech.json', import.meta.url), 'utf8'),
  ) as Record<'cues' | 'downmix', [number, number][]>
  const span = ([start, end]: [number, number]) => ({ start, end })
  const early = served(cues.map(span), PAL, 3000)
  const { fit } = liveFit(downmix.map(span), early)
  expect(fit?.ratio).toBeCloseTo(PAL, 6)
  expect(error(fit!, PAL, 3000, cues.at(-1)![0])).toBeLessThan(400)
})

test('says when the timing it has is right, and not when it cannot tell', () => {
  const lines = film(1)
  const speech: Span[] = []
  for (const span of heard(lines, 0.3)) {
    if (span.start > 20 * MINUTE) break
    if (span.start > (speech.at(-1)?.end ?? 0)) speech.push(span)
  }
  const ask = (heard: Span[], cues: Span[], previous?: Fit) =>
    liveAlignment(
      {
        speech: heard.map((s) => [Math.round(s.start), Math.round(s.end)]),
        subtitle: 'a'.repeat(32),
        previous,
      },
      true,
      () => vtt(cues),
    )
  // In time from the start, and after a fit.
  expect(ask(speech, lines)).toEqual({ alignment: null, confirmed: true })
  const fast = served(lines, PAL, 15_000)
  const right = { ratio: PAL, offset: 15_000 }
  expect(ask(speech, fast, right)).toEqual({ alignment: null, confirmed: true })
  expect(ask(speech, fast)).toMatchObject({
    alignment: { ratio: PAL },
    confirmed: true,
  })
  // Another film's, and a stretch too short to tell.
  expect(ask(speech, film(11))).toEqual({ alignment: null })
  expect(ask(speech.slice(0, 20), lines.slice(200))).toEqual({
    alignment: null,
  })
})

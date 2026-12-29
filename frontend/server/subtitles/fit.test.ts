import { readFileSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'
import type { Span } from './align'
import { type Fit, fitTimes, isSane, placed } from './fit'
import {
  film,
  type Known,
  MINUTE,
  otherEnd,
  random,
  release,
  scenes,
  translated,
} from './fit-films'
import { FILM } from './frame-rate'

// The numbers in fit.ts were chosen on films 1 to 30; these are others.
const FILMS = [5001, 5002]

/** When a line that starts at `at` shows by `fit`. */
function shows(fit: Fit, at: number) {
  if (fit.answer === 'unsure') throw new Error(`unsure: ${fit.why}`)
  return fit.answer === 'right' ? at : placed(fit, at)
}

/** The part of the lines shown within half a second of when they are said. */
function inTime(fit: Fit, lines: Known[]) {
  const said = lines.filter((l) => l.said !== null)
  const right = said.filter((l) => {
    const at = shows(fit, l.start)
    return at !== null && Math.abs(at - l.said!) <= 500
  })
  return right.length / said.length
}

const starts = (lines: Span[]) => lines.map(({ start }) => ({ start }))

test.each([
  ['a shift', () => ({ early: -47_300 })],
  ['25 fps', () => ({ ratio: 25 / FILM, early: 12_000 })],
  ['24 fps', () => ({ ratio: 24 / FILM, early: 3000 })],
  ['a cut with one piece', (s: number) => ({ scenes: scenes(1, s) })],
  [
    'a cut with three pieces',
    (s: number) => ({ early: -4000, scenes: scenes(3, s) }),
  ],
])('%s: 95%% of the lines end within half a second', async (_, differs) => {
  for (const seed of FILMS) {
    const { film: plays, subtitle } = release(film(seed), differs(seed))
    const other = translated(plays, seed)
    // Each start alone, and an image track's blocks that clear the screen.
    const cleared = other.flatMap((l) => [{ start: l.start }, { start: l.end }])
    for (const reference of [starts(other), cleared]) {
      const fit = await fitTimes(reference, subtitle)
      expect(fit.answer).toBe('fitted')
      expect(inTime(fit, subtitle)).toBeGreaterThan(0.95)
    }
  }
})

test('a subtitle that is right is told as right', async () => {
  for (const seed of FILMS) {
    const lines = film(seed)
    for (const reference of [lines, translated(lines, seed)])
      expect(await fitTimes(reference, lines)).toMatchObject({
        answer: 'right',
        drift: 0,
      })
  }
})

test("another film's subtitle is refused, and so is another episode's", async () => {
  for (let seed = 5001; seed < 5007; seed++) {
    const lines = film(seed)
    const other = film(seed + 500)
    const recap = lines.slice(0, 18)
    const episode = [
      ...recap,
      ...other.filter((l) => l.start > recap.at(-1)!.end),
    ]
    const opening = lines.filter((l) => l.start < 10 * MINUTE)
    for (const [reference, subtitle] of [
      [lines, other],
      [opening, other],
      [lines, episode],
    ] as const)
      expect((await fitTimes(reference, subtitle)).answer).toBe('unsure')
  }
})

test('a reference of a part of the film says what it covers and cuts nothing outside', async () => {
  const from = 30 * MINUTE
  const to = 50 * MINUTE
  for (const seed of FILMS) {
    const early = 9000
    const { film: plays, subtitle } = release(film(seed), {
      early,
      // One scene before the part and one after it.
      scenes: [
        { at: 12 * MINUTE, length: 40_000, missing: 'film' },
        { at: 80 * MINUTE, length: 60_000, missing: 'subtitle' },
      ],
    })
    const part = translated(plays, seed).filter(
      (l) => l.start > from && l.start < to,
    )
    const fit = await fitTimes(starts(part), subtitle)
    if (fit.answer !== 'fitted') throw new Error(fit.answer)
    expect(fit.pieces).toHaveLength(1)
    const [first, last] = fit.covers
    expect(shows(fit, first)).toBeGreaterThan(from - 1000)
    expect(shows(fit, last)).toBeLessThan(to + 1000)
    const inside = subtitle.filter((l) => l.start >= first && l.start <= last)
    expect(inTime(fit, inside)).toBeGreaterThan(0.95)
  }
})

test('the lines of a scene the film lacks are not shown over the next one', async () => {
  const lines = film(5001)
  const at = 50 * MINUTE
  const { film: plays, subtitle } = release(lines, {
    scenes: [{ at, length: 3 * MINUTE, missing: 'film' }],
  })
  const fit = await fitTimes(plays, subtitle)
  const extra = subtitle.filter((l) => l.said === null)
  expect(extra.length).toBeGreaterThan(20)
  const shown = extra.filter((l) => shows(fit, l.start) !== null)
  expect(shown.length).toBeLessThan(extra.length / 5)
  expect(inTime(fit, subtitle)).toBeGreaterThan(0.99)
})

// A line or two may go with the wrong side of a cut, and a piece needs some ten
// of them.
const DIFFERS: [string, number, (lines: Span[], seed: number) => Cut][] = [
  [
    'opening',
    1,
    (lines, s) => otherEnd(lines, 'opening', minutes(s, 0.5, 4), s),
  ],
  ['ending', 1, (lines, s) => otherEnd(lines, 'ending', minutes(s, 0.5, 5), s)],
  [
    'short scene more',
    0.98,
    (lines, s) =>
      release(lines, {
        early: 4000,
        scenes: [
          {
            at: minutes(s + 1, 8, 34),
            length: minutes(s, 0.3, 1.5),
            missing: s % 2 ? 'film' : 'subtitle',
          },
        ],
      }),
  ],
]
type Cut = ReturnType<typeof release>
const minutes = (seed: number, least: number, most: number) =>
  Math.round((least + random(seed)() * (most - least)) * MINUTE)

test.each(DIFFERS)(
  'another %s: every piece has a place in the film, and no line is lost',
  async (_, right, differs) => {
    for (let seed = 9000; seed < 9040; seed++) {
      const { film: plays, subtitle } = differs(film(seed, 40), seed)
      const fit = await fitTimes(translated(plays, seed), subtitle)
      if (fit.answer === 'unsure') throw new Error(`${seed}: ${fit.why}`)
      const pieces = fit.answer === 'fitted' ? fit.pieces : []
      const froms = pieces.map((p) => p.from)
      expect(froms.every(Number.isFinite), `${seed}`).toBe(true)
      expect(froms).toEqual([...new Set(froms)].sort((a, b) => a - b))
      // The two cuts are never further apart than what differs.
      const furthest = Math.max(0, ...pieces.map((p) => Math.abs(p.offset)))
      expect(furthest, `${seed}`).toBeLessThan(6 * MINUTE)
      expect(inTime(fit, subtitle), `${seed}`).toBeGreaterThanOrEqual(right)
    }
  },
)

test('pieces no player can lay are known before they leave the server', () => {
  const piece = (from: number | undefined, offset: number) =>
    ({ from, offset }) as { from: number; offset: number }
  expect(isSane([piece(0, 0)])).toBe(true)
  expect(isSane([piece(9, 40), piece(80, -70_000)])).toBe(true)
  expect(isSane([])).toBe(false)
  expect(isSane([piece(undefined, 4000), piece(80, 0)])).toBe(false)
  expect(isSane([piece(80, 0), piece(80, 4000)])).toBe(false)
  expect(isSane([piece(0, -25 * MINUTE)])).toBe(false)
})

test('a short stretch says how far another rate would take the lines', async () => {
  const ratio = 24 / FILM
  for (const seed of FILMS) {
    const { film: plays, subtitle } = release(film(seed), { ratio })
    const reference = translated(plays, seed)
    const short = await fitTimes(reference.slice(100, 130), subtitle)
    const whole = await fitTimes(reference, subtitle)
    if (short.answer !== 'fitted' || whole.answer !== 'fitted')
      throw new Error('not fitted')
    // 24 against 23.976 fps: 3.6 s an hour, whichever of them it took.
    expect(short.drift).toBeGreaterThan(3500)
    expect(whole).toMatchObject({ ratio, drift: 0 })
  }
})

test('too few lines say nothing, and neither do more than a film has', async () => {
  const lines = film(5001)
  expect(await fitTimes(lines.slice(0, 19), lines)).toEqual({
    answer: 'unsure',
    why: 'few lines',
  })
  const next = random(1)
  const many = Array.from({ length: 20_000 }, () => ({
    start: next() * 240 * MINUTE,
  }))
  expect(await fitTimes(many, lines)).toEqual({
    answer: 'unsure',
    why: 'too many lines',
  })
})

test('speech heard in a 5.1 mix is not sure, and never a wrong place', async () => {
  // Tears of Steel, as in local.test.ts: it starts too far from the lines.
  const { cues, downmix } = JSON.parse(
    readFileSync(new URL('./surround-speech.json', import.meta.url), 'utf8'),
  ) as Record<'cues' | 'downmix', [number, number][]>
  const span = ([start, end]: [number, number]) => ({ start, end })
  for (const early of [0, -5000]) {
    const { subtitle } = release(cues.map(span), { early })
    const fit = await fitTimes(downmix.map(span), subtitle)
    expect(fit.answer).toBe('unsure')
  }
})

test('other requests go on while a long film is fitted', async () => {
  const lines = film(5002)
  let turns = 0
  let fitting = true
  const turn = () => {
    turns++
    if (fitting) setImmediate(turn)
  }
  setImmediate(turn)
  await fitTimes(translated(lines, 1), lines)
  fitting = false
  expect(turns).toBeGreaterThan(3)
})

test('a broken time no film reaches is left out', async () => {
  const lines = film(5001)
  const broken = [...lines, { start: 99_999 * 60 * MINUTE }]
  expect((await fitTimes(broken, lines)).answer).toBe('right')
})

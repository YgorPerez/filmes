import { expect, test } from 'vite-plus/test'
import type { Span } from './align'
import { referenceAlignment } from './file-reference'
import {
  film,
  type Known,
  MINUTE,
  release,
  scenes,
  translated,
} from './fit-films'
import { FILM } from './frame-rate'

const SEED = 5003
const ID = 'a'.repeat(32)

const stamp = (ms: number) =>
  new Date(Math.round(ms)).toISOString().slice(11, 23)
const vtt = (lines: Span[]) =>
  'WEBVTT\n\n' +
  lines.map((l) => `${stamp(l.start)} --> ${stamp(l.end)}\nOi`).join('\n\n') +
  '\n'

/** What a device asks: when the file's own lines start, and which subtitle. */
function ask(own: Span[], served: Span[], more: object = {}) {
  const starts = own.map((l) => Math.round(l.start)).toSorted((a, b) => a - b)
  return referenceAlignment(
    { subtitle: ID, reference: { starts, whole: true }, ...more },
    true,
    (id) => (id === ID ? vtt(served) : null),
  )
}

/** The rule a client follows (fit-interface), written apart from the server. */
function shown(
  a: {
    ratio: number
    offset: number
    pieces?: { from: number; offset: number }[]
  },
  start: number,
) {
  const pieces = a.pieces ?? [{ from: 0, offset: a.offset }]
  const own = Math.max(
    0,
    pieces.findLastIndex((p) => p.from <= start),
  )
  const next = pieces[own + 1]
  const at = start * a.ratio + pieces[own]!.offset
  return next && at >= next.from * a.ratio + next.offset ? null : at
}

const inTime = (lines: Known[], at: (start: number) => number | null) => {
  const said = lines.filter((l) => l.said !== null)
  const right = said.filter((l) => {
    const to = at(l.start)
    return to !== null && Math.abs(to - l.said!) <= 500
  })
  return right.length / said.length
}

test("a 25 fps subtitle follows the file's own times, in the form older clients know", async () => {
  const { film: plays, subtitle } = release(film(SEED), {
    ratio: 25 / FILM,
    early: 12_000,
  })
  const answer = await ask(translated(plays, SEED), subtitle)
  expect(answer).toMatchObject({ answer: 'fitted', drift: 0, lasts: true })
  expect(Object.keys(answer!.alignment!)).toEqual(['ratio', 'offset'])
  expect(
    inTime(subtitle, (at) => shown(answer!.alignment!, at)),
  ).toBeGreaterThan(0.95)
})

test('asked again from a moment, the lines around it say the time (#2048)', async () => {
  // Only half an hour of the subtitle is of this film.
  const lines = film(SEED)
  const [from, to] = [40 * MINUTE, 70 * MINUTE]
  const inside = (l: Span) => l.start > from && l.start < to
  const mixed = [
    ...film(SEED + 1).filter((l) => !inside(l)),
    ...lines.filter(inside).map(({ start, end }) => ({
      start: start + 4200,
      end: end + 4200,
    })),
  ].sort((a, b) => a.start - b.start)
  const own = translated(lines, SEED)
  // The rest of the subtitle says that it is of another film.
  expect(await ask(own, mixed)).toMatchObject({ answer: 'unsure' })
  const again = await ask(own, mixed, { from: 55 * MINUTE })
  expect(again).toMatchObject({ answer: 'fitted', alignment: { ratio: 1 } })
  expect(Math.abs(again!.alignment!.offset + 4200)).toBeLessThan(200)
  for (const wrong of ['1', -1, 0.5, 9 * 60 * MINUTE])
    expect(await ask(own, mixed, { from: wrong })).toBeNull()
})

test('another cut comes in pieces', async () => {
  const { film: plays, subtitle } = release(film(SEED), {
    early: -4000,
    scenes: scenes(3, SEED),
  })
  const answer = await ask(translated(plays, SEED), subtitle)
  const { offset, pieces } = answer!.alignment!
  expect(pieces!.length).toBeGreaterThan(1)
  expect(offset).toBe(pieces![0]!.offset)
  expect(
    inTime(subtitle, (at) => shown(answer!.alignment!, at)),
  ).toBeGreaterThan(0.95)
})

test('a subtitle that is right keeps its own time, and another film moves nothing', async () => {
  const lines = film(SEED)
  expect(await ask(translated(lines, SEED), lines)).toMatchObject({
    answer: 'right',
    alignment: { ratio: 1, offset: 0 },
  })
  expect(await ask(film(SEED + 1), lines)).toMatchObject({
    answer: 'unsure',
    alignment: null,
    why: 'no clear fit',
  })
})

test('it says why it cannot tell, and refuses what is no list of times', async () => {
  const lines = film(SEED)
  const starts = lines.map((l) => l.start)
  const fit = (value: unknown, autosync = true) =>
    referenceAlignment(value, autosync, () => vtt(lines))
  const reference = { starts, whole: true }
  expect(await fit({ subtitle: ID, reference }, false)).toEqual({
    answer: 'unsure',
    alignment: null,
    why: 'off',
  })
  expect(
    await referenceAlignment({ subtitle: ID, reference }, true, () => null),
  ).toEqual({ answer: 'unsure', alignment: null, why: 'no lines' })
  for (const wrong of [
    null,
    { reference },
    { subtitle: 'x', reference },
    { subtitle: ID, reference: starts },
    { subtitle: ID, reference: { starts } },
    { subtitle: ID, reference: { starts: [], whole: true } },
    { subtitle: ID, reference: { starts: ['Oi'], whole: true } },
    { subtitle: ID, reference: { starts: [1.5], whole: true } },
    { subtitle: ID, reference: { starts: [-1], whole: true } },
    { subtitle: ID, reference: { starts: [5, 4], whole: true } },
    { subtitle: ID, reference: { starts: [9 * 60 * MINUTE], whole: true } },
    { subtitle: ID, reference: { starts: Array(20_001).fill(1), whole: true } },
  ])
    expect(await fit(wrong)).toBeNull()
})

// The Nota after an undo (#4198): the score AniList has again is the last one she gave there, and no read takes it for a new
// Nota of hers, here or on another service. Over `AniListSite`, a day apart and with a sync after each step.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import type { ServiceId } from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import { aniError } from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  aniListScene,
  SPIRITED as film,
  SPIRITED_THERE,
} from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const FORMATS = [
  'POINT_100',
  'POINT_10_DECIMAL',
  'POINT_10',
  'POINT_5',
  'POINT_3',
] as const
type Format = (typeof FORMATS)[number]
/** A Nota she gives here, or a score she gives there. */
type Step = { readonly here: number } | { readonly there: number }
const here = (nota: number): Step => ({ here: nota })
const there = (score: number): Step => ({ there: score })

const played = async (
  anime: ReturnType<typeof useAnime>,
  format: Format,
  steps: readonly Step[],
  {
    others = ['simkl'],
    hers = true,
  }: { others?: readonly ServiceId[]; hers?: boolean } = {},
) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-01T10:00:00Z'))
  const fakes = others.map((id) =>
    new FakeService({ id, numbers: ['mal'], sinceCursor: false }).connect(
      person,
    ),
  )
  const scene = await aniListScene(anime, { others: fakes.map(liveOf) })
  const { site, today, rate, sync, nota } = scene
  site.scoreFormat = format
  const nextDay = () => {
    vi.setSystemTime(Date.now() + 86_400_000)
    today(new Date().toISOString().slice(0, 10))
    site.runUntil(Date.now())
  }
  nextDay()
  if (hers) site.put(SPIRITED_THERE, { status: 'PLANNING' })
  await sync()
  /** The last one she gave there. The same as the Finder's is no news. */
  let given = 0
  for (const step of steps) {
    nextDay()
    if ('here' in step) await rate(film, step.here)
    else if (site.of(SPIRITED_THERE)?.score !== step.there) {
      site.put(SPIRITED_THERE, { score: step.there })
      given = step.there
    }
    await sync()
  }
  nextDay()
  /** The Nota here and on each of the others. */
  const notas = async () => [
    await nota(film),
    ...fakes.map((fake) =>
      fake
        .list(person)
        .flatMap((one) => (one.change === 'rated' ? [one.rating] : [])),
    ),
  ]
  const settles = async () => {
    const before = JSON.stringify(await notas())
    for (let i = 0; i < 3; i++) {
      nextDay()
      await sync()
    }
    expect(JSON.stringify(await notas())).toBe(before)
  }
  return { ...scene, nextDay, settles, given: () => given }
}

test.each<[Format, readonly Step[], hers: boolean, back: number]>([
  ['POINT_100', [here(6), there(63), here(9)], true, 63],
  ['POINT_100', [here(6), there(63), here(9)], false, 63],
  ['POINT_10_DECIMAL', [here(6), there(63), here(9)], true, 63],
  ['POINT_10', [here(8), here(9), there(80), here(5)], true, 80],
  ['POINT_10', [here(8), here(9), there(80), here(5)], false, 80],
  ['POINT_5', [here(8), here(4), there(70), here(2)], true, 70],
  ['POINT_5', [here(8), here(4), there(70), here(2)], false, 70],
  ['POINT_3', [here(10), here(3), there(85), here(7)], true, 85],
  // Her first one is not the last one.
  ['POINT_100', [there(87), here(6), there(63), here(9)], true, 63],
  // The one here says the same as hers, which goes back at once.
  ['POINT_100', [there(87), here(5), here(9)], true, 87],
  ['POINT_100', [there(87), here(5)], true, 87],
])('on %s, %j (hers before: %s) goes back to %i', async (format, ...of) => {
  const [steps, hers, back] = of
  const { site, undo, nota, settles, summary } = await played(
    useAnime(),
    format,
    steps,
    {
      hers,
    },
  )
  const last = await nota(film)
  await undo()
  expect(site.of(SPIRITED_THERE)?.score).toBe(back)
  await settles()
  expect(await nota(film)).toBe(last)
  expect(site.of(SPIRITED_THERE)?.score).toBe(back)
  expect((await summary()).undo?.running ?? false).toBe(false)
})

test('an undo whose answer is lost brings no old Nota in either', async () => {
  for (const [format, steps, back] of [
    ['POINT_100', [here(6), there(63), here(9)], 63],
    ['POINT_10', [here(8), here(9), there(80), here(5)], 80],
  ] as const) {
    const { site, undo, nota, settles } = await played(
      useAnime(),
      format,
      steps,
    )
    const last = await nota(film)
    site.failsWrite(aniError(400, 'no'), true)
    expect(await undo()).toMatchObject({ status: 'running' })
    await settles()
    expect(await nota(film)).toBe(last)
    expect(site.of(SPIRITED_THERE)?.score).toBe(back)
  }
})

test('with three more services, her Nota here stays on all of them', async () => {
  const { site, undo, nota, settles } = await played(
    useAnime(),
    'POINT_100',
    [here(6), there(63), here(9), here(4), there(43), here(9)],
    { others: ['simkl', 'trakt', 'kitsu'] },
  )
  await undo()
  expect(site.of(SPIRITED_THERE)?.score).toBe(43)
  await settles()
  expect(await nota(film)).toBe(9)
})

test('a new score she gives there after the undo is an edit of hers', async () => {
  const { site, undo, nota, sync, nextDay } = await played(
    useAnime(),
    'POINT_100',
    [here(6), there(63), here(9)],
  )
  await undo()
  nextDay()
  await sync()
  nextDay()
  site.put(SPIRITED_THERE, { score: 41 })
  await sync()
  expect(await nota(film)).toBe(4)
})

const SCORES: Readonly<Record<Format, readonly number[]>> = {
  POINT_100: [37, 43, 63, 64, 87, 90],
  POINT_10_DECIMAL: [37, 43, 63, 64, 87, 90],
  POINT_10: [40, 60, 80, 90],
  POINT_5: [10, 30, 50, 70, 90],
  POINT_3: [35, 60, 85],
}

/** Six steps by a seed, and at the end one there and one here. */
const stepsOf = (seed: number, format: Format): readonly Step[] => {
  let state = seed * 7919
  const one = <A>(all: readonly A[]) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0
    return all[(state >>> 8) % all.length]!
  }
  const some = () =>
    one([true, false]) ? here(one([4, 6, 9])) : there(one(SCORES[format]))
  return [
    ...Array.from({ length: 6 }, some),
    there(one(SCORES[format])),
    here(5),
  ]
}

test.each(Array.from({ length: 12 }, (_, i) => i + 1))(
  'any Notas here and scores there end in her last one of each (seed %i)',
  async (seed) => {
    const format = FORMATS[seed % FORMATS.length]!
    const { site, undo, nota, settles, given } = await played(
      useAnime(),
      format,
      stepsOf(seed, format),
      { hers: seed % 3 > 0 },
    )
    // Of some, nobody hears that the undo got there.
    if (seed % 4 === 0) site.failsWrite(aniError(400, 'no'), true)
    await undo()
    expect(site.of(SPIRITED_THERE)?.score).toBe(given())
    await settles()
    expect(site.of(SPIRITED_THERE)?.score).toBe(given())
    expect(await nota(film)).toBe(5)
  },
)

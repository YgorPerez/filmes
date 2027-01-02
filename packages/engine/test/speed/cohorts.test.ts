import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  closePlaybackStarts,
  keepPlaybackStart,
  playbackCohort,
  type ClosedStart,
  type CohortFilters,
  type PlaybackCohort,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The protected totals of playback starts (#6270). Every play here is made up.

const DIMENSIONS = ['mode', 'version', 'route', 'opening'] as const
type Play = Required<CohortFilters> & { day: string; sample: string }

const PLAY: Play = {
  day: '2026-11-03',
  sample: 'real',
  mode: 'phone',
  version: 1150,
  route: 'debrid',
  opening: 'start',
}
/** Two whole weeks are final on it, those of 26 October and 2 November. */
const TODAY = '2026-11-20'
const T = 1_000_000

const judge = ([report]: readonly string[]): ClosedStart => ({
  verdict: 'passed',
  reason: null,
  startMs: null,
  startByMs: null,
  cancelled: false,
  retries: 0,
  stages: {},
  ...(JSON.parse(report!) as Play),
})

let made = 0
const kept = (play: Play) =>
  keepPlaybackStart(
    {
      id: `made-up-${++made}`,
      part: 'whole',
      events: 1,
      last: 0,
      report: JSON.stringify(play),
    },
    T,
    1e6,
    judge,
  )
const tell = (f: Fixture, play: Partial<Play>) => {
  const report = { ...PLAY, ...play }
  return f.ok(kept(report), { FILMES_HOJE: report.day })
}
const close = (f: Fixture, today: string) =>
  f.ok(closePlaybackStarts(judge, T, 1e6), { FILMES_HOJE: today })

/** `groups` of equal plays, each closed on its day, the first day first. */
async function plays(f: Fixture, groups: [number, Partial<Play>?][]) {
  const all = groups.flatMap(([count, play]) =>
    Array.from({ length: count }, () => ({ ...PLAY, ...play })),
  )
  const days = Map.groupBy(all, ({ day }) => day)
  for (const day of [...days.keys()].sort()) {
    await f.ok(Effect.forEach(days.get(day)!, kept), { FILMES_HOJE: day })
    await close(f, day)
  }
}
const ask = (
  f: Fixture,
  filters: CohortFilters = {},
  { today = TODAY, controls = false } = {},
) => f.ok(playbackCohort(filters, controls), { FILMES_HOJE: today })

test('a cohort large enough is answered as asked, by each of the four filters', async () => {
  const f = useFixture()
  await plays(f, [
    [20, { mode: 'phone', version: 1149, route: 'debrid', opening: 'start' }],
    [25, { mode: 'phone', version: 1150, route: 'torrent', opening: 'resume' }],
    [30, { mode: 'cast', version: 1150, route: 'link', opening: 'reopen' }],
  ])
  const asked: [CohortFilters, number][] = [
    [{}, 75],
    [{ mode: 'phone' }, 45],
    [{ version: 1150 }, 55],
    [{ route: 'link' }, 30],
    [{ opening: 'resume' }, 25],
    [{ mode: 'phone', version: 1150, route: 'torrent', opening: 'resume' }, 25],
  ]
  for (const [filters, count] of asked)
    expect(await ask(f, filters)).toEqual({
      asked: filters,
      applied: filters,
      dropped: [],
      weeks: [{ from: '2026-11-02', to: '2026-11-08' }],
      withheld: [{ from: '2026-10-26', to: '2026-11-01' }],
      totals: { plays: count, passed: count, missed: 0, inconclusive: 0 },
      minimum: 20,
      step: 5,
    })
})

test('a small cohort gives way to a larger one, which names the filters it dropped', async () => {
  const f = useFixture()
  await plays(f, [
    [30, { version: 1149 }],
    [30, { version: 1150, route: 'debrid' }],
    [3, { version: 1150, route: 'torrent' }],
  ])
  expect(
    await ask(f, { mode: 'phone', version: 1150, route: 'torrent' }),
  ).toMatchObject({
    applied: { mode: 'phone', version: 1150 },
    dropped: ['route'],
    totals: { plays: 30 },
  })
})

test('a cohort whose complement is small is not answered either, and neither says which it is', async () => {
  const f = useFixture()
  await plays(f, [
    [40, { mode: 'phone' }],
    [3, { mode: 'cast' }],
  ])
  const answers = []
  for (const mode of ['phone', 'cast', 'fire-tv'])
    answers.push({ ...(await ask(f, { mode })), asked: {} })
  expect(answers[0]).toMatchObject({
    applied: {},
    dropped: ['mode'],
    totals: { plays: 40 },
  })
  // A mode nobody used answers as a small one: silence is not a zero.
  expect(answers[1]).toEqual(answers[0])
  expect(answers[2]).toEqual(answers[0])
})

test('with too few plays in all nothing is told, as with none', async () => {
  const few = useFixture()
  await plays(few, [[19]])
  const said = await ask(few, { mode: 'phone' })
  expect(said).toMatchObject({
    applied: {},
    dropped: [],
    weeks: [],
    totals: null,
  })
  expect(said.withheld).toHaveLength(2)
  expect(await ask(useFixture(), { mode: 'phone' })).toEqual(said)
})

test('a verdict is told in fives, rounded down, so no single failure stands out', async () => {
  const f = useFixture()
  const failed = { verdict: 'missed' } as Partial<Play>
  await plays(f, [[21], [1, failed]])
  expect((await ask(f)).totals).toEqual({
    plays: 20,
    passed: 20,
    missed: 0,
    inconclusive: 0,
  })
})

test('controls are counted apart, and never lift a small real cohort', async () => {
  const f = useFixture()
  await plays(f, [
    [10],
    [12, { sample: 'cold' }],
    [13, { sample: 'controlled' }],
    [40, { sample: 'own-copy' }],
  ])
  expect((await ask(f)).totals).toBeNull()
  expect((await ask(f, {}, { controls: true })).totals?.plays).toBe(25)
  await plays(f, [[20, { day: '2026-11-04' }]])
  expect((await ask(f)).totals?.plays).toBe(30)
  expect((await ask(f, {}, { controls: true })).totals?.plays).toBe(25)
})

test('a week enters once nothing can reach it, and leaves whole when its first day expires', async () => {
  const f = useFixture()
  await plays(f, [
    [20, { day: '2026-11-02' }],
    [20, { day: '2026-11-08' }],
  ])
  const on = async (today: string) =>
    (await ask(f, {}, { today })).totals?.plays ?? null
  // The last day still takes what a device kept offline.
  expect(await on('2026-11-14')).toBeNull()
  expect(await on('2026-11-15')).toBe(40)
  expect(await on('2026-12-01')).toBe(40)
  // Never the half that is left: 40 less 20 would be one day alone.
  expect(await on('2026-12-02')).toBeNull()
})

test('a start nobody closed is counted as its detail expires', async () => {
  const f = useFixture()
  await plays(f, [[20]])
  for (let i = 0; i < 5; i++) await tell(f, { day: '2026-11-08' })
  expect((await ask(f, {}, { today: '2026-11-15' })).totals?.plays).toBe(25)
})

test('the same question repeated while new plays arrive has one answer', async () => {
  const f = useFixture()
  await plays(f, [[22], [21, { mode: 'cast' }]])
  const first = await ask(f, { mode: 'phone' })
  for (let i = 0; i < 3; i++) {
    await tell(f, { day: TODAY })
    await close(f, TODAY)
    expect(await ask(f, { mode: 'phone' })).toEqual(first)
  }
})

// --- An operator who tries to single out a small group.

/** A small generator with a seed: a failure repeats. */
function dice(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}
const VALUES = {
  mode: ['phone', 'cast'],
  version: [1149, 1150],
  route: ['debrid', 'torrent'],
  opening: ['start', 'resume'],
} as const
const questions = DIMENSIONS.reduce<CohortFilters[]>(
  (all, name) =>
    all.flatMap((filters) => [
      filters,
      ...VALUES[name].map((value) => ({ ...filters, [name]: value })),
    ]),
  [{}],
)
const has = (play: Play, filters: CohortFilters) =>
  DIMENSIONS.every(
    (name) => filters[name] === undefined || filters[name] === play[name],
  )

/** Reduces `vector` by the rows of `basis`, each with its pivot. */
function reduced(vector: number[], basis: Map<number, number[]>) {
  const left = [...vector]
  for (const [pivot, row] of basis) {
    const times = left[pivot]!
    if (Math.abs(times) > 1e-9)
      for (let i = 0; i < left.length; i++) left[i]! -= times * row[i]!
  }
  return left
}
const pivotOf = (vector: number[]) =>
  vector.findIndex((n) => Math.abs(n) > 1e-6)

test.each([1, 2, 3])(
  'no sum or difference of every answer, on every day, singles out a small group (%i)',
  { timeout: 20_000 },
  async (seed) => {
    const f = useFixture()
    const roll = dice(seed)
    const groups: [number, Play][] = []
    for (const day of ['2026-10-27', '2026-11-04', '2026-11-10'])
      for (const mode of VALUES.mode)
        for (const version of VALUES.version)
          for (const route of VALUES.route)
            for (const opening of VALUES.opening)
              // Some empty, many small, some large.
              groups.push([
                [0, 1 + roll(4), 5 + roll(15), 20 + roll(20)][roll(4)]!,
                { ...PLAY, day, mode, version, route, opening },
              ])
    await plays(f, groups)
    const inWeek = (day: string, { from, to }: { from: string; to: string }) =>
      from <= day && day <= to

    // Every question on each day the set of whole weeks is another.
    const answers: PlaybackCohort[] = []
    for (const today of [
      '2026-11-19',
      '2026-11-22',
      '2026-11-26',
      '2026-12-03',
    ])
      for (const filters of questions)
        answers.push(await ask(f, filters, { today }))
    const told = answers.filter(({ totals }) => totals)
    expect(told.some(({ dropped }) => dropped.length > 0)).toBe(true)
    expect(told.some(({ applied }) => Object.keys(applied).length > 1)).toBe(
      true,
    )

    // What each answer adds up, by the groups the operator cannot see.
    const sums = [
      ...new Set(
        told.map(({ applied, weeks }) =>
          groups
            .map(([, play]) =>
              Number(
                has(play, applied) && weeks.some((w) => inWeek(play.day, w)),
              ),
            )
            .join(),
        ),
      ),
    ].map((sum) => sum.split(',').map(Number))
    const sizeOf = (sum: number[]) =>
      sum.reduce((size, times, i) => size + times * groups[i]![0], 0)

    // One less another that holds it: nobody, or a crowd.
    for (const whole of sums) {
      expect(sizeOf(whole)).toBeGreaterThanOrEqual(20)
      for (const part of sums) {
        if (part.some((times, i) => times > whole[i]!)) continue
        const rest = sizeOf(whole) - sizeOf(part)
        expect(rest === 0 || rest >= 20).toBe(true)
      }
    }

    // And any number of them, each taken any number of times. Groups nobody is
    // in weigh nothing, so they are left out of the sums.
    const seen = (sum: number[]) => sum.filter((_, i) => groups[i]![0] > 0)
    const basis = new Map<number, number[]>()
    for (const sum of sums) {
      const left = reduced(seen(sum), basis)
      const pivot = pivotOf(left)
      if (pivot < 0) continue
      const row = left.map((n) => n / left[pivot]!)
      for (const [other, known] of basis) {
        const times = known[pivot]!
        basis.set(
          other,
          known.map((n, i) => n - times * row[i]!),
        )
      }
      basis.set(pivot, row)
    }
    let small = 0
    for (const day of ['2026-10-27', '2026-11-04', '2026-11-10'])
      for (const filters of questions) {
        const target = groups.map(([, play]) =>
          Number(play.day === day && has(play, filters)),
        )
        const size = sizeOf(target)
        if (size === 0 || size >= 20) continue
        small++
        expect(pivotOf(reduced(seen(target), basis))).toBeGreaterThanOrEqual(0)
      }
    expect(small).toBeGreaterThan(10)
  },
)

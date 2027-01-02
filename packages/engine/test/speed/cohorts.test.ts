import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { expect, onTestFinished, test } from 'vite-plus/test'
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
      mayOmit: true,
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
    mayOmit: true,
  })
})

test('a small group answers as one nobody is in, and its complement as if it were not there', async () => {
  const f = useFixture()
  await plays(f, [
    [40, { mode: 'phone' }],
    [3, { mode: 'cast' }],
  ])
  const answer = async (mode: string) => ({
    ...(await ask(f, { mode })),
    asked: {},
  })
  expect(await answer('phone')).toMatchObject({
    applied: { mode: 'phone' },
    dropped: [],
    totals: { plays: 40 },
  })
  const small = await answer('cast')
  expect(small).toMatchObject({ dropped: ['mode'], totals: { plays: 40 } })
  expect(await answer('fire-tv')).toEqual(small)
})

test('small groups that are many together count where they are alike, and never spoil a large one', async () => {
  const f = useFixture()
  await plays(f, [
    [40],
    [15, { version: 1151 }],
    [15, { version: 1152 }],
    [25, { mode: 'cast', version: 1151 }],
  ])
  const counted = async (filters: CohortFilters) =>
    (await ask(f, filters)).totals?.plays
  expect(await counted({ mode: 'phone' })).toBe(70)
  expect(await counted({ mode: 'phone', version: 1150 })).toBe(40)
  expect(await counted({ version: 1151 })).toBe(25)
  expect(await ask(f, { mode: 'phone', version: 1151 })).toMatchObject({
    dropped: ['version'],
    totals: { plays: 70 },
  })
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

test('the plays are those the verdicts tell, so their sum hides nothing', async () => {
  const f = useFixture()
  await plays(f, [
    [24],
    [3, { verdict: 'missed' } as Partial<Play>],
    [3, { verdict: 'inconclusive' } as Partial<Play>],
  ])
  expect((await ask(f)).totals).toEqual({
    plays: 20,
    passed: 20,
    missed: 0,
    inconclusive: 0,
  })
})

test('controls are counted apart, and never lift a small real cohort', async () => {
  const some: [number, Partial<Play>?][] = [
    [10],
    [12, { sample: 'cold' }],
    [13, { sample: 'controlled' }],
    [40, { sample: 'own-copy' }],
  ]
  const few = useFixture()
  await plays(few, some)
  expect((await ask(few)).totals).toBeNull()
  expect((await ask(few, {}, { controls: true })).totals?.plays).toBe(25)
  const many = useFixture()
  await plays(many, [...some, [20]])
  expect((await ask(many)).totals?.plays).toBe(30)
  expect((await ask(many, {}, { controls: true })).totals?.plays).toBe(25)
})

test('a week enters once nothing can reach it, and leaves whole when its first day expires', async () => {
  const f = useFixture()
  await plays(f, [
    [20, { day: '2026-11-02' }],
    [20, { day: '2026-11-08' }],
  ])
  const on = async (today: string) =>
    (await ask(f, {}, { today })).totals?.plays ?? null
  // What a device kept offline, and then the other half of a Cast, may still come.
  expect(await on('2026-11-15')).toBeNull()
  expect(await on('2026-11-16')).toBe(40)
  expect(await on('2026-12-01')).toBe(40)
  // Never the half that is left: 40 less 20 would be one day alone.
  expect(await on('2026-12-02')).toBeNull()
})

test('a start nobody closed is counted as its detail expires', async () => {
  const f = useFixture()
  await plays(f, [[20]])
  for (let i = 0; i < 5; i++) await tell(f, { day: '2026-11-08' })
  expect((await ask(f, {}, { today: '2026-11-16' })).totals?.plays).toBe(25)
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

test('a week is split once: what is kept after that is only what may be told', async () => {
  const f = useFixture()
  await plays(f, [[22], [3, { version: 1151 }]])
  const first = await ask(f, { version: 1150 })
  const db = speeds(f)
  expect(db.prepare('SELECT * FROM playback_cohorts').all()).toEqual([])
  const parts = db.prepare('SELECT * FROM cohort_parts').all()
  expect(parts).toHaveLength(1)
  expect(parts[0]).toMatchObject({ version: '1150', passed: 20 })
  // Whatever would split it another way comes too late.
  count(db, [[30, { version: 1151 }]])
  expect(await ask(f, { version: 1150 })).toEqual(first)
  await ask(f, {}, { today: '2026-12-02' })
  expect(db.prepare('SELECT * FROM cohort_parts').all()).toEqual([])
})

// --- An operator who tries to single out a small group, with every question on every day, and whatever they know of the
// others. Two worlds that differ only in the small group must answer alike, to the last word.

function speeds(f: Fixture) {
  const db = new DatabaseSync(join(f.root, 'filmes-speed.sqlite'))
  onTestFinished(() => db.close())
  return db
}
type Group = [number, Partial<Play>?]
function count(db: DatabaseSync, groups: readonly Group[]) {
  const add = db.prepare(
    `INSERT INTO playback_cohorts VALUES (?, 0, ?, ?, ?, ?, 'passed', ?)
     ON CONFLICT DO UPDATE SET count = count + excluded.count`,
  )
  for (const [count, more] of groups) {
    const { day, mode, version, route, opening } = { ...PLAY, ...more }
    if (count > 0) add.run(day, mode, String(version), route, opening, count)
  }
}

/** A small generator with a seed: a failure repeats. */
function dice(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}
const VALUES = {
  mode: ['phone', 'cast', 'fire-tv'],
  version: [1150, 1151, 1152],
  route: ['debrid', 'torrent', 'link'],
  opening: ['start', 'resume', 'reopen'],
} as const
const questions = DIMENSIONS.reduce<CohortFilters[]>(
  (all, name) =>
    all.flatMap((filters) => [
      filters,
      ...VALUES[name].map((value) => ({ ...filters, [name]: value })),
    ]),
  [{}],
)
const every = DIMENSIONS.reduce<Partial<Play>[]>(
  (all, name) =>
    all.flatMap((play) =>
      VALUES[name].map((value) => ({ ...play, [name]: value })),
    ),
  [{}],
)

/** Every answer there is while these plays are told of. */
async function worlds(f: Fixture) {
  await ask(f)
  const db = speeds(f)
  return async (
    groups: readonly Group[],
    days = ['2026-11-16', '2026-12-01'],
  ) => {
    for (const table of ['playback_cohorts', 'cohort_weeks', 'cohort_parts'])
      db.exec(`DELETE FROM ${table}`)
    count(db, groups)
    const answers: PlaybackCohort[][] = []
    for (const today of days)
      answers.push(
        await f.ok(
          Effect.forEach(questions, (filters) => playbackCohort(filters)),
          { FILMES_HOJE: today },
        ),
      )
    return answers
  }
}
/** The answers without their counts. */
const wordsOf = (answers: PlaybackCohort[][]) =>
  answers.flat().map(({ totals, ...words }) => ({ ...words, told: !!totals }))

test('one rare play is in no answer, whatever it was, even for who has its timeline', async () => {
  const world = await worlds(useFixture())
  const crowd: Group[] = [
    [40],
    ...([1151, 1152] as const).flatMap((version): Group[] => [
      [25, { mode: 'cast', version }],
      [25, { mode: 'cast', version, route: 'torrent', opening: 'resume' }],
    ]),
  ]
  const days = ['2026-11-16', '2026-11-23', '2026-12-01', '2026-12-02']
  const without = await world(crowd, days)
  const rare = every.filter(
    ({ mode, version, route, opening }) =>
      !crowd.some(([, more]) => {
        const play = { ...PLAY, ...more }
        return (
          play.mode === mode &&
          play.version === version &&
          play.route === route &&
          play.opening === opening
        )
      }),
  )
  expect(rare).toHaveLength(76)
  // A timeline tells the mode, the route and the opening; these leave only the
  // version to find, and then everything else.
  const known = rare.filter(
    ({ mode, route, opening }) =>
      mode === 'phone' && route === 'torrent' && opening === 'reopen',
  )
  expect(known).toHaveLength(3)
  for (const play of [...known, ...rare.filter((_, i) => i % 19 === 0)])
    expect(await world([...crowd, [1, play]], days)).toEqual(without)
})

test('a play among many small groups moves one count, and what sets it apart moves nothing', async () => {
  const world = await worlds(useFixture())
  const crowd: Group[] = [
    [40],
    [12, { version: 1151 }],
    [12, { version: 1152 }],
  ]
  const without = await world(crowd)
  const one = await world([...crowd, [1, { version: 1151 }]])
  expect(await world([...crowd, [1, { version: 1152 }]])).toEqual(one)
  expect(await world([...crowd, [1, { version: 1153 }]])).toEqual(one)
  expect(one).not.toEqual(without)
  expect(wordsOf(one)).toEqual(wordsOf(without))
  // It is not in the large group either.
  const large = questions.findIndex(
    (asked) => asked.version === 1150 && Object.keys(asked).length === 1,
  )
  expect(one[0]![large]).toEqual(without[0]![large])
})

const ORDER = ['mode', 'opening', 'route', 'version'] as const
/** How many of `groups` are as `play` in the first `depth` of `ORDER`. */
const alike = (groups: readonly Group[], play: Partial<Play>, depth: number) =>
  groups.reduce(
    (sum, [count, more]) =>
      ORDER.slice(0, depth).every(
        (name) => ({ ...PLAY, ...more })[name] === { ...PLAY, ...play }[name],
      )
        ? sum + count
        : sum,
    0,
  )

test.each([1, 2])(
  'no combination of answers tells two plays of small groups apart (%i)',
  async (seed) => {
    const world = await worlds(useFixture())
    const roll = dice(seed)
    const crowd = every.map((play): Group => [
      // Many empty, many small, some large.
      [0, 0, 1 + roll(4), 5 + roll(15), 20 + roll(20)][roll(5)]!,
      play,
    ])
    let pairs = 0
    for (let tries = 0; pairs < 3 && tries < 2000; tries++) {
      const one = every[roll(every.length)]!
      const other = every[roll(every.length)]!
      const apart = ORDER.findIndex((name) => one[name] !== other[name])
      // Alike up to there, and small from there on.
      if (apart < 0) continue
      const small = [one, other].every(
        (play) => alike(crowd, play, apart + 1) + 1 < 20,
      )
      if (!small) continue
      pairs++
      const answers = await world([...crowd, [1, one]])
      expect(await world([...crowd, [1, other]])).toEqual(answers)
      // And there is something to combine.
      expect(answers.flat().some(({ applied }) => applied.version)).toBe(true)
    }
    expect(pairs).toBe(3)
  },
)

import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vite-plus/test'
import {
  closePlaybackStarts,
  keepPageSpeed,
  keepPlaybackStart,
  makeEngine,
  playbackStarts,
  playbackTimelineByCode,
  type ClosedStart,
  type ToldStart,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The engine pool checks file identity. Redirect only the migration fixture's
// placeholder to shared SQLite memory while preserving the real open path.
vi.mock(import('node:sqlite'), async (original) => {
  const sqlite = await original()
  return {
    ...sqlite,
    DatabaseSync: new Proxy(sqlite.DatabaseSync, {
      construct(target, args) {
        if (String(args[0]).endsWith('cast-upgrade.sqlite'))
          args[0] = 'file:cast-upgrade?mode=memory&cache=shared'
        return Reflect.construct(target, args)
      },
    }),
  }
})

// The playback starts of real people (#4329): what waits for the rest of a
// start, the row it becomes, and what of it is gone when.

const T = 1_000_000
const QUIET = 300_000

const told = (more: Partial<ToldStart> = {}): ToldStart => ({
  id: 'one-start-of-somebody',
  part: 'whole',
  events: 1,
  last: 0,
  report: 'first',
  ...more,
})

/** Keeps in the row's reason what it was given to judge. */
const judge = (reports: readonly string[]): ClosedStart => ({
  mode: 'phone',
  sample: 'real',
  verdict: 'missed',
  reason: [...reports].sort().join('+'),
  startMs: null,
  startByMs: null,
  cancelled: false,
  retries: 0,
  stages: {},
})

const keep = (
  f: Fixture,
  more: Partial<ToldStart>,
  now = T,
  today = '2026-11-20',
) =>
  f.ok(keepPlaybackStart(told(more), now + QUIET, 4, judge), {
    FILMES_HOJE: today,
  })
const close = (f: Fixture, now: number, today = '2026-11-20') =>
  f.ok(closePlaybackStarts(judge, now), { FILMES_HOJE: today })
const reasons = async (f: Fixture, today = '2026-11-20') =>
  (await f.ok(playbackStarts, { FILMES_HOJE: today })).map((row) => row.reason)

const onDisk = (f: Fixture) =>
  readdirSync(f.root)
    .filter((name) => name.includes('-speed.sqlite'))
    .map((name) => readFileSync(join(f.root, name), 'latin1'))
    .join('')

test('a start is a row once nobody said anything more of it, from the report that says the most', async () => {
  const f = useFixture()
  await keep(f, { events: 3, last: 900, report: 'whole' })
  // Told before and arriving after.
  await keep(f, { events: 2, last: 1200, report: 'older' }, T + 1000)
  await close(f, T + QUIET - 1)
  expect(await reasons(f)).toEqual([])
  await close(f, T + QUIET)
  expect(await reasons(f)).toEqual(['whole'])
})

test('of two reports that say as much, the one that goes further counts', async () => {
  const f = useFixture()
  await keep(f, { events: 3, last: 12_000, report: 'further' })
  await keep(f, { events: 3, last: 9000, report: 'nearer' })
  await close(f, T + QUIET)
  expect(await reasons(f)).toEqual(['further'])
})

test('the two halves are judged together, and wait for the later of them', async () => {
  const f = useFixture()
  await keep(f, { part: 'sender', report: 'sender' })
  await keep(f, { part: 'receiver', report: 'receiver' }, T + 60_000)
  await close(f, T + QUIET)
  expect(await reasons(f)).toEqual([])
  await close(f, T + QUIET + 60_000)
  expect(await reasons(f)).toEqual(['receiver+sender'])
})

// Closed at the end of the 20th, and told by a phone that kept it for 47 hours.
test('a start told again after it was closed is not a second one, for as long as a phone may keep it', async () => {
  const f = useFixture()
  await keep(f, {})
  await close(f, T + QUIET)
  await keep(f, { events: 9 }, T + QUIET)
  await close(f, T + 9 * QUIET)
  expect(await reasons(f)).toEqual(['first'])
  expect(onDisk(f)).toContain('one-start-of-somebody')
  await keep(f, { events: 9 }, T + 9 * QUIET, '2026-11-22')
  await close(f, T + 99 * QUIET, '2026-11-22')
  expect(await reasons(f, '2026-11-22')).toEqual(['first'])
  await close(f, T + 99 * QUIET, '2026-11-24')
  expect(onDisk(f)).not.toContain('one-start-of-somebody')
})

test('only so many wait at once: one more is refused, and what is told of them is not', async () => {
  const f = useFixture()
  for (const id of ['a', 'b', 'c', 'd'])
    expect(await keep(f, { id, report: id })).toBe(true)
  expect(await keep(f, { id: 'e', report: 'e' })).toBe(false)
  expect(await keep(f, { id: 'a', events: 2, report: 'more' })).toBe(true)
  await close(f, T + QUIET)
  expect(new Set(await reasons(f))).toEqual(new Set(['b', 'c', 'd', 'more']))
  expect(await keep(f, { id: 'e', report: 'e' })).toBe(true)
})

test('they are closed a few at a time, the first to go quiet first', async () => {
  const f = useFixture()
  for (const [at, id] of ['c', 'a', 'd', 'b'].entries())
    await keep(f, { id, report: id }, T + at)
  const some = () => f.ok(closePlaybackStarts(judge, T + 2 * QUIET, 3))
  expect(await some()).toBe(3)
  expect(await reasons(f)).toEqual(['c', 'a', 'd'])
  expect(await some()).toBe(1)
  expect(await some()).toBe(0)
  expect(await reasons(f)).toEqual(['c', 'a', 'd', 'b'])
})

test('one time closes less of the starts that told a lot', async () => {
  const f = useFixture()
  for (const id of ['a', 'b', 'c'])
    await keep(f, { id, report: 'x'.repeat(300 * 1024) })
  const some = () => f.ok(closePlaybackStarts(judge, T + QUIET))
  expect(await some()).toBe(2)
  expect(await some()).toBe(1)
  expect(await some()).toBe(0)
})

test('the rows keep the order the starts ended in, and are gone after 30 days', async () => {
  const f = useFixture()
  await keep(f, { id: 'z', report: 'old' }, T, '2026-10-22')
  await close(f, T + QUIET, '2026-10-22')
  await keep(f, { id: 'y', report: 'second' }, T + 10)
  await keep(f, { id: 'x', report: 'third' }, T + 20)
  await keep(f, { id: 'w', report: 'first' }, T)
  await close(f, T + 2 * QUIET)
  expect(await reasons(f)).toEqual(['old', 'first', 'second', 'third'])
  expect(await reasons(f, '2026-11-21')).toEqual(['first', 'second', 'third'])
  expect(onDisk(f)).not.toContain('old')
})

test('a row has no id and no time of day', async () => {
  const f = useFixture()
  await keep(f, {})
  await close(f, T + QUIET)
  const db = new DatabaseSync(join(f.root, 'filmes-speed.sqlite'))
  const rows = db.prepare('SELECT * FROM playback_starts').all()
  const closed = db.prepare('SELECT * FROM closed_starts').all()
  const open = db.prepare('SELECT * FROM open_starts').all()
  db.close()
  expect(rows).toEqual([
    {
      place: 1,
      day: '2026-11-20',
      mode: 'phone',
      sample: 'real',
      verdict: 'missed',
      reason: 'first',
      start_ms: null,
      start_by_ms: null,
      cancelled: 0,
      retries: 0,
      stages: '{}',
    },
  ])
  // Which start was closed, and never when.
  expect(closed).toEqual([{ id: 'one-start-of-somebody', day: '2026-11-20' }])
  expect(open).toEqual([])
})

test('offline snapshots count once by occurrence and never renew their seven days', async () => {
  const f = useFixture()
  const id = 'a'.repeat(32)
  const timeline = {
    day: '2026-11-15',
    mode: 'phone',
    sample: 'real',
    control: false,
    ordinal: 5,
    entries: JSON.stringify([
      { type: 'gap', at: 10, order: 4 },
      { type: 'ended', at: 11, order: 5 },
    ]),
  }
  const replay = async (day: string) => {
    await keep(f, { id, timeline }, T, day)
    await close(f, T + QUIET, day)
  }
  await replay('2026-11-16')
  await replay('2026-11-21')
  const read = (day: string) =>
    f.ok(playbackTimelineByCode(id), { FILMES_HOJE: day })
  expect(await read('2026-11-21')).toMatchObject([
    { gaps: [{ from: 1, to: 4 }] },
  ])
  await replay('2026-11-22')
  expect(await read('2026-11-22')).toEqual([])
  expect(
    await f.ok(playbackStarts, { FILMES_HOJE: '2026-11-22' }),
  ).toMatchObject([{ day: '2026-11-15' }])
  expect(await reasons(f, '2026-12-15')).toEqual([])
})

test('UTC midnight purges playback bytes without advancing the local page calendar', async () => {
  const f = useFixture()
  const clock = { FILMES_HOJE: undefined }
  const id = 'b'.repeat(32)
  const timeline = {
    day: '2026-11-14',
    mode: 'phone',
    sample: 'real',
    control: false,
    ordinal: 1,
    entries: JSON.stringify([{ type: 'ended', at: 1, order: 1 }]),
  }
  const write = () =>
    f.ok(keepPlaybackStart(told({ id, timeline }), T, 4, judge), clock)
  try {
    vi.setSystemTime('2026-11-14T01:00:00Z')
    expect(await write()).toBe(true)
    await f.ok(closePlaybackStarts(judge, T), clock)
    vi.setSystemTime('2026-11-20T23:59:59Z')
    expect(await f.ok(playbackTimelineByCode(id), clock)).toHaveLength(1)
    await f.ok(keepPageSpeed({ page: 'film', device: 'phone', content: 200 }), {
      FILMES_HOJE: '2026-10-22',
    })
    vi.setSystemTime('2026-11-21T00:00:00Z')
    await f.ok(playbackStarts, clock)
    expect(onDisk(f).includes(id)).toBe(false)
    expect(await write()).toBe('expired')
    expect(onDisk(f).includes(id)).toBe(false)
    expect(onDisk(f).includes('2026-10-22')).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

const snapshot = (day: string, mode = 'cast') => ({
  day,
  mode,
  sample: 'real',
  control: false,
  ordinal: 1,
  entries: '[]',
})

test('midnight counts a last-minute delivery before erasing its pending detail', async () => {
  const f = useFixture()
  const id = 'c'.repeat(32)
  const timeline = snapshot('2026-11-14', 'phone')
  await keep(f, { id, timeline })
  await keep(f, { id, timeline, events: 2, report: 'latest' })
  expect(await reasons(f)).toEqual([])
  expect(await reasons(f, '2026-11-21')).toEqual(['latest'])
  expect(onDisk(f)).not.toContain(id)
  await close(f, T + QUIET, '2026-11-21')
  expect(
    await f.ok(playbackStarts, { FILMES_HOJE: '2026-11-21' }),
  ).toMatchObject([{ day: '2026-11-14' }])
})

test('Cast across UTC midnight counts once even after sender detail expired', async () => {
  const f = useFixture()
  const id = 'd'.repeat(32)
  await keep(
    f,
    { id, part: 'sender', timeline: snapshot('2026-11-14') },
    T,
    '2026-11-14',
  )
  await close(f, T + QUIET, '2026-11-14')
  const day = '2026-11-21'
  await keep(
    f,
    { id, part: 'receiver', timeline: snapshot('2026-11-15'), report: 'later' },
    T,
    day,
  )
  await close(f, T + QUIET, day)
  expect(await reasons(f, day)).toEqual(['first'])
  expect(
    await f.ok(playbackTimelineByCode(id), { FILMES_HOJE: day }),
  ).toMatchObject([{ part: 'receiver' }])
  await reasons(f, '2026-11-22')
  expect(onDisk(f)).not.toContain(id)
})

test('a controlled Cast stays separate after only the sender expires', async () => {
  const f = useFixture()
  const id = 'e'.repeat(32)
  const timeline = {
    ...snapshot('2026-11-14'),
    sample: 'controlled',
    control: true,
  }
  await keep(f, { id, part: 'sender', timeline }, T, timeline.day)
  await close(f, T + QUIET, timeline.day)
  const day = '2026-11-21'
  await keep(
    f,
    { id, part: 'receiver', timeline: snapshot('2026-11-15') },
    T,
    day,
  )
  expect(await f.ok(playbackTimelineByCode(id), { FILMES_HOJE: day })).toEqual(
    [],
  )
  expect(
    await f.ok(playbackTimelineByCode(id, true), { FILMES_HOJE: day }),
  ).toMatchObject([{ part: 'receiver' }])
  await close(f, T + QUIET, day)
  expect(await reasons(f, day)).toEqual(['first'])
})

test('a legacy sender without a timeline counts once with a delayed receiver', async () => {
  const f = useFixture()
  const id = 'f'.repeat(32)
  await keep(f, { id, part: 'sender' }, T, '2026-11-14')
  await close(f, T + QUIET, '2026-11-14')
  const day = '2026-11-18'
  await keep(
    f,
    { id, part: 'receiver', timeline: snapshot('2026-11-14'), report: 'later' },
    T,
    day,
  )
  await close(f, T + QUIET, day)
  expect(await reasons(f, day)).toEqual(['first'])
  expect(
    await f.ok(playbackTimelineByCode(id), { FILMES_HOJE: day }),
  ).toMatchObject([{ part: 'receiver' }])
})

const quietAt = Date.parse('2026-11-15T00:04:00Z')

async function upgradeCast(f: Fixture, sample: string, state: string) {
  const id = 'b'.repeat(32)
  const file = join(f.root, 'cast-upgrade.sqlite')
  writeFileSync(file, '')
  const db = new DatabaseSync(file)
  const vars = { FILMES_SPEED_DB: file, FILMES_HOJE: '2026-11-14' }
  try {
    // Keep the shared in-memory database alive across separate engine opens.
    await f.ok(playbackStarts, vars)
    expect(db.prepare('PRAGMA database_list').get()?.['file']).toBe('')
    // Restore the spec's schema and migration checksums before seeding it.
    db.exec(`
      DROP TRIGGER count_expiring_start;
      DROP TRIGGER count_expiring_cohort;
      DROP TABLE cut_plays;
      DROP TABLE live_plays;
      DROP TABLE cast_links;
      DROP TABLE playback_cohorts;
      DROP TABLE cohort_weeks;
      DROP TABLE cohort_parts;
      DROP TABLE cast_markers;
      ALTER TABLE open_starts DROP COLUMN provisional;
      ALTER TABLE open_starts DROP COLUMN day;
      DELETE FROM schema_migrations WHERE version > 3;
      PRAGMA user_version = 3;
    `)
    if (state === 'closed') {
      db.prepare(`INSERT INTO playback_starts (day,mode,sample,verdict,cancelled,retries,stages)
      VALUES ('2026-11-14','cast',?,'missed',0,0,'{}')`).run(sample)
      db.prepare("INSERT INTO closed_starts VALUES (?, '2026-11-14')").run(id)
    } else {
      db.prepare(
        "INSERT INTO open_starts VALUES (?, 'sender', 1, 0, ?, ?)",
      ).run(
        id,
        quietAt,
        JSON.stringify({
          id,
          mode: 'cast',
          from: 'sender',
          sample,
          half: { events: [{ type: 'started', at: 0, trigger: 'play' }] },
        }),
      )
    }

    return { f, db, id, vars }
  } catch (error) {
    db.close()
    throw error
  }
}

test.each([
  ['real', 'pending'],
  ['controlled', 'pending'],
  ['real', 'closed'],
])(
  'a v3 %s %s Cast without a timeline counts once after the short tombstone expires',
  async (sample, state) => {
    const { f, db, id, vars } = await upgradeCast(useFixture(), sample, state)
    try {
      if (state === 'closed') vars.FILMES_HOJE = '2026-11-18'
      const castJudge = () => ({ ...judge([]), mode: 'cast', sample })
      expect(await f.ok(closePlaybackStarts(castJudge, quietAt), vars)).toBe(
        state === 'pending' ? 1 : 0,
      )
      const late = { ...vars, FILMES_HOJE: '2026-11-18' }
      const total = [
        { day: '2026-11-14', mode: 'cast', sample, verdict: 'missed' },
      ]
      expect(await f.ok(playbackStarts, late)).toMatchObject(total)
      expect(db.prepare('SELECT * FROM closed_starts').all()).toEqual([])
      const markers = db.prepare('SELECT day FROM cast_markers').all()
      const receiver = told({
        id,
        part: 'receiver',
        timeline: snapshot('2026-11-14'),
      })
      expect(
        await f.ok(keepPlaybackStart(receiver, quietAt, 4, castJudge), late),
      ).toBe(true)
      expect(await f.ok(closePlaybackStarts(castJudge, quietAt), late)).toBe(0)
      expect(await f.ok(playbackStarts, late)).toMatchObject(total)
      expect(markers).toEqual([{ day: '2026-11-14' }])
      const control = state === 'closed' || sample === 'controlled'
      expect(
        await f.ok(playbackTimelineByCode(id, control), late),
      ).toMatchObject([{ part: 'receiver' }])
      await f.ok(playbackStarts, { ...vars, FILMES_HOJE: '2026-11-22' })
      expect(db.prepare('SELECT * FROM cast_markers').all()).toEqual([])
      expect(db.prepare('SELECT * FROM playback_timelines').all()).toEqual([])
    } finally {
      db.close()
    }
  },
)

test.each([
  ['controlled', 'closed'],
  ['real', 'closed'],
  ['controlled', 'pending'],
  ['real', 'pending'],
])(
  'upgrading a v3 %s %s Cast counts it once across the first UTC sweep',
  async (sample, state) => {
    const control = sample === 'controlled'
    const { f, db, id, vars } = await upgradeCast(useFixture(), sample, state)
    vars.FILMES_HOJE = '2026-11-21'
    try {
      db.prepare(`INSERT INTO playback_timelines VALUES
      (?, 'sender','cast',?,?,'2026-11-14',1,'[]')`).run(
        id,
        sample,
        Number(control),
      )
      const result =
        state === 'pending'
          ? { verdict: 'inconclusive', reason: 'unmeasured' }
          : { verdict: 'missed', reason: null }
      expect(await f.ok(playbackStarts, vars)).toMatchObject([
        {
          day: '2026-11-14',
          mode: 'cast',
          sample,
          ...result,
          stages: {},
        },
      ])
      expect(db.prepare('SELECT * FROM open_starts').all()).toEqual([])
      expect(db.prepare('SELECT * FROM playback_timelines').all()).toEqual([])
      const receiver = told({
        id,
        part: 'receiver',
        timeline: snapshot('2026-11-15'),
      })
      expect(await f.ok(keepPlaybackStart(receiver, T, 4, judge), vars)).toBe(
        true,
      )
      expect(await f.ok(closePlaybackStarts(judge, T), vars)).toBe(0)
      expect(await f.ok(playbackStarts, vars)).toMatchObject([{ sample }])
      expect(await f.ok(playbackTimelineByCode(id, !control), vars)).toEqual([])
      expect(
        await f.ok(playbackTimelineByCode(id, control), vars),
      ).toMatchObject([{ part: 'receiver' }])
      expect(db.prepare('SELECT day,control FROM cast_markers').all()).toEqual([
        { day: '2026-11-14', control: Number(control) },
      ])
      await f.ok(playbackStarts, { ...vars, FILMES_HOJE: '2026-11-22' })
      expect(db.prepare('SELECT * FROM cast_markers').all()).toEqual([])
      expect(db.prepare('SELECT * FROM playback_timelines').all()).toEqual([])
      expect(
        await f.ok(playbackStarts, { ...vars, FILMES_HOJE: '2026-12-14' }),
      ).toEqual([])
    } finally {
      db.close()
    }
  },
)

// Received at 23:59 UTC on the 14th, so quiet on the 15th.
test.each([
  ['real', 'the first sweep', '2026-11-21'],
  ['controlled', 'the first sweep', '2026-11-21'],
  ['real', 'normal judgment', '2026-11-15'],
  ['controlled', 'normal judgment', '2026-11-15'],
])(
  'a pending v3 %s Cast without a timeline keeps its receipt day through %s',
  async (sample, by, day) => {
    const { f, db, id, vars } = await upgradeCast(
      useFixture(),
      sample,
      'pending',
    )
    vars.FILMES_HOJE = day
    const castJudge = () => ({ ...judge([]), mode: 'cast', sample })
    const swept = by === 'the first sweep'
    try {
      const total = [
        {
          day: '2026-11-14',
          mode: 'cast',
          sample,
          verdict: swept ? 'inconclusive' : 'missed',
        },
      ]
      // Any access sweeps first, so there is nothing left to close then.
      expect(await f.ok(closePlaybackStarts(castJudge, quietAt), vars)).toBe(
        swept ? 0 : 1,
      )
      expect(await f.ok(playbackStarts, vars)).toMatchObject(total)
      expect(db.prepare('SELECT * FROM open_starts').all()).toEqual([])
      const late = { ...vars, FILMES_HOJE: '2026-11-21' }
      const receiver = told({
        id,
        part: 'receiver',
        timeline: snapshot('2026-11-15'),
      })
      expect(
        await f.ok(keepPlaybackStart(receiver, quietAt, 4, castJudge), late),
      ).toBe(true)
      expect(await f.ok(closePlaybackStarts(castJudge, quietAt), late)).toBe(0)
      const control = sample === 'controlled'
      expect(await f.ok(playbackTimelineByCode(id, !control), late)).toEqual([])
      expect(
        await f.ok(playbackTimelineByCode(id, control), late),
      ).toMatchObject([{ part: 'receiver' }])
      const on = (date: string) =>
        f.ok(playbackStarts, { ...vars, FILMES_HOJE: date })
      const kept = await on('2026-12-13')
      expect(kept).toHaveLength(1)
      expect(kept).toMatchObject(total)
      expect(await on('2026-12-14')).toEqual([])
    } finally {
      db.close()
    }
  },
)

test('a start told without a timeline expires and is counted by its receipt day', async () => {
  const f = useFixture()
  const days = async (today: string) =>
    (await f.ok(playbackStarts, { FILMES_HOJE: today })).map(({ day }) => day)
  await keep(f, { id: 'a' }, T, '2026-11-14')
  await close(f, T + QUIET, '2026-11-15')
  expect(await days('2026-11-15')).toEqual(['2026-11-14'])
  await keep(f, { id: 'never-judged' }, T, '2026-11-14')
  // Told again later, which does not renew it.
  await keep(f, { id: 'never-judged', events: 2 }, T, '2026-11-16')
  expect(await days('2026-11-21')).toEqual(['2026-11-14', '2026-11-14'])
  expect(onDisk(f)).not.toContain('never-judged')
  expect(await days('2026-12-14')).toEqual([])
})

/** The sample each half says, as the site judges them together. */
const sampled = ([first, ...others]: readonly string[]): ClosedStart => ({
  ...judge([]),
  mode: 'cast',
  version: 1150,
  opening: 'resume',
  sample: others.find((sample) => sample !== 'real') ?? first!,
})
const halfOf = (
  part: 'sender' | 'receiver',
  sample: string,
  day = '2026-11-08',
) => ({
  id: 'f'.repeat(32),
  part,
  report: sample,
  timeline: {
    ...snapshot(day),
    sample,
    control: sample !== 'real' && sample !== 'own-copy',
  },
})

/** A Cast told half by half, and what the database has of it. */
function halves(f: Fixture) {
  const on = (today: string) => ({ FILMES_HOJE: today })
  const all = (sql: string) => {
    const db = new DatabaseSync(join(f.root, 'filmes-speed.sqlite'))
    const rows = db.prepare(sql).all()
    db.close()
    return rows
  }
  return {
    all,
    say: (half: ReturnType<typeof halfOf>, today: string) =>
      f.ok(keepPlaybackStart(told(half), T, 4, sampled), on(today)),
    shut: (today: string) => f.ok(closePlaybackStarts(sampled, T), on(today)),
    samples: async (today: string) =>
      (await f.ok(playbackStarts, on(today))).map((row) => row.sample),
    counted: () =>
      all(
        'SELECT day, control, version, opening, count FROM playback_cohorts',
      ).map((row) => Object.values(row).join(' ')),
  }
}

test.each([
  ['sender', 'receiver', 'real'],
  ['receiver', 'sender', 'real'],
  ['sender', 'receiver', 'own-copy'],
] as const)(
  'a %s counted alone moves once to the controls when the %s says it was a test (%s)',
  async (first, second, sample) => {
    const { say, shut, samples, counted } = halves(useFixture())
    await say(halfOf(first, sample), '2026-11-08')
    await shut('2026-11-08')
    // The last day its detail is there.
    const late = '2026-11-14'
    expect(await samples(late)).toEqual([sample])
    expect(counted()).toEqual(
      sample === 'real' ? ['2026-11-08 0 1150 resume 1'] : [],
    )
    const test = halfOf(second, 'cold', '2026-11-09')
    for (let i = 0; i < 3; i++) {
      expect(await say(test, late)).toBe(true)
      await shut(late)
    }
    expect(await samples(late)).toEqual(['cold'])
    expect(counted()).toEqual(['2026-11-08 1 1150 resume 1'])
  },
)

test.each(['closed', 'expired'])(
  'nothing joins the code of a Cast to its row once its detail is gone (%s)',
  async (state) => {
    const { all, say, shut, samples, counted } = halves(useFixture())
    await say(halfOf('sender', 'real'), '2026-11-08')
    if (state === 'closed') await shut('2026-11-08')
    await samples('2026-11-14')
    expect(all('SELECT day, place FROM cast_links')).toEqual(
      state === 'closed' ? [{ day: '2026-11-08', place: 1 }] : [],
    )

    const late = '2026-11-15'
    expect(await samples(late)).toEqual(['real'])
    expect(all('SELECT * FROM playback_timelines')).toEqual([])
    expect(all('SELECT * FROM cast_links')).toEqual([])
    // What is left tells a late half that the play was counted, and no more.
    const markers = all('SELECT * FROM cast_markers')
    expect(markers.map((marker) => Object.keys(marker))).toEqual([
      ['digest', 'day', 'control'],
    ])

    // So a TV whose midnight had passed comes too late to move it.
    await say(halfOf('receiver', 'cold', '2026-11-09'), late)
    await shut(late)
    expect(await samples(late)).toEqual(['real'])
    expect(counted()).toEqual(['2026-11-08 0 1150 resume 1'])
    expect(all('SELECT * FROM cast_links')).toEqual([])
    await samples('2026-11-16')
    expect(all('SELECT * FROM cast_markers')).toEqual([])
  },
)

test('a Cast both devices call real stays real', async () => {
  const f = useFixture()
  const on = { FILMES_HOJE: '2026-11-08' }
  for (const part of ['sender', 'receiver'] as const) {
    await f.ok(keepPlaybackStart(told(halfOf(part, 'real')), T, 4, sampled), on)
    await f.ok(closePlaybackStarts(sampled, T), on)
  }
  expect(await f.ok(playbackStarts, on)).toMatchObject([{ sample: 'real' }])
})

// First told at the end of the 20th, and last kept by the phone at 2h of the
// 21st: 47 hours later it is 1h of the 23rd.
test('a start that crossed midnight is not counted again by a phone that kept it for 47 hours', async () => {
  const f = useFixture()
  await keep(f, {})
  await keep(f, { events: 2, report: 'whole' }, T + QUIET, '2026-11-21')
  await close(f, T + 2 * QUIET, '2026-11-21')
  await keep(f, { events: 2, report: 'again' }, T, '2026-11-23')
  await close(f, T + 99 * QUIET, '2026-11-23')
  expect(await reasons(f, '2026-11-23')).toEqual(['whole'])
  await close(f, T + 99 * QUIET, '2026-11-24')
  expect(onDisk(f)).not.toContain('one-start-of-somebody')
})

test('the sweep leaves nothing of what expired in the write-ahead log, whoever deleted it', async () => {
  const f = useFixture()
  const id = 'f'.repeat(32)
  await keep(f, { id, timeline: snapshot('2026-11-14', 'phone') })
  // The connections the site keeps open: the last one to close takes the log.
  const site = new DatabaseSync(join(f.root, 'filmes-speed.sqlite'))
  try {
    site.prepare('SELECT count(*) FROM open_starts').get()
    await keep(f, { id, events: 2, timeline: snapshot('2026-11-14', 'phone') })
    expect(onDisk(f)).toContain(id)
    await f.ok(playbackStarts, { FILMES_HOJE: '2026-11-21' })
    const engine = makeEngine({ ...f.vars, FILMES_HOJE: '2026-11-21' })
    try {
      await engine.run(playbackStarts)
      await vi.waitFor(() => expect(onDisk(f)).not.toContain(id))
    } finally {
      await engine.dispose()
    }
  } finally {
    site.close()
  }
})

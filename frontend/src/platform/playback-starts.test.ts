import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  playbackStarts,
  playbackTimelineByCode,
  type Engine,
} from '@filmes/engine'
import type { StartEvent, StartTrigger } from '@filmes/finder/playback-start'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import native from '../../../packages/finder/playback-start-native.json'
import {
  closeStarts,
  isPlaybackCode,
  keepStart,
  MOST_BYTES,
  MOST_OPEN_EACH,
  MOST_TOLD_A_MINUTE,
  QUIET_MS,
} from '../../server/playback-starts'
import { startsAccess } from './owners'
import { tokenHash } from './server-env'
import {
  casaBrowser,
  pairedDevice,
  personalPlayback,
  tvOwner,
} from '../../test/finder'

// The playback starts a player tells (#4329): who may, what a report may say,
// and the one row each start becomes.

const ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
/** A day in 2026, as a browser's clock may say it. */
const T0 = 1_797_000_000_000

const STARTED: StartEvent = { type: 'started', at: T0, trigger: 'play' }
/** The film begins `ms` after `from`, on a device whose clock says `from`. */
const film = (ms: number, from = T0): StartEvent[] => [
  { type: 'picture', at: from + ms, moving: true },
  { type: 'sound', at: from + ms, state: 'playing' },
]
const seen = (ms: number, from = T0): StartEvent => ({
  type: 'seen',
  at: from + ms,
})
const PASSED = [
  STARTED,
  { type: 'stage', stage: 'list', from: T0, at: T0 + 1234 } as const,
  ...film(3010),
  seen(13_010),
]
const start = (events: readonly StartEvent[], more: object = {}) => ({
  start: { id: ID, mode: 'phone', sample: 'real', events, ...more },
})
const half = (
  from: 'sender' | 'receiver',
  half: object,
  more: object = {},
) => ({
  start: { id: ID, mode: 'cast', sample: 'real', from, half, ...more },
})

/** The rows, once everything told so far has been quiet for long enough. */
async function rows(engine: Engine) {
  const closed = await closeStarts(engine, Date.now() + QUIET_MS)
  expect(closed.exitCode).toBe(0)
  const kept = await engine.run(playbackStarts)
  if (kept.exitCode !== 0) throw new Error('starts')
  return kept.output
}

function telling(fixture: Fixture) {
  const { post, engine } = personalPlayback(fixture)
  const tell = async (body: object) => (await post('desfecho', body)).status
  return { tell, post, engine, rows: () => rows(engine) }
}

const ROW = {
  mode: 'phone',
  sample: 'real',
  verdict: 'passed',
  reason: null,
  startMs: 3100,
  startByMs: null,
  cancelled: false,
  retries: 0,
  stages: { list: 1300, motion: 3100, audio: 3100, wait: 3100, stable: 13_100 },
}

test('the report accepts the same playback codes as timeline ingestion', () => {
  expect(isPlaybackCode(ID)).toBe(true)
  expect(isPlaybackCode(native.start.id)).toBe(true)
  expect(isPlaybackCode('a'.repeat(31))).toBe(false)
  expect(isPlaybackCode([ID])).toBe(false)
})

test('a start told as it goes is one row, with nothing of who, what or when', async () => {
  const it = telling(useFixture())
  expect(await it.tell(start([STARTED]))).toBe(204)
  expect(await it.tell(start(PASSED))).toBe(204)
  // Sent twice, and one of before that arrives last.
  expect(await it.tell(start(PASSED))).toBe(204)
  expect(await it.tell(start(PASSED.slice(0, 3)))).toBe(204)
  const [row, ...others] = await it.rows()
  expect(others).toEqual([])
  const { day, ...rest } = row!
  expect(day).toMatch(/^\d{4}-\d\d-\d\d$/)
  expect(rest).toEqual(ROW)
  // And told once more after it was closed.
  expect(await it.tell(start(PASSED))).toBe(204)
  expect(await it.rows()).toHaveLength(1)
})

// StartOutboxTest.kt holds the app to the same file.
test('what the Android player writes is taken whole', async () => {
  const it = telling(useFixture())
  expect(await it.tell(native)).toBe(204)
  expect(await it.rows()).toMatchObject([
    {
      mode: 'fire-tv',
      sample: 'real',
      verdict: 'passed',
      startMs: 2100,
      stages: {
        firstByte: 1100,
        decoderReady: 1500,
        motion: 2000,
        audio: 2100,
        stable: 12_100,
      },
      retries: 1,
    },
  ])
})

test('a start nobody finished is inconclusive, and one already late is a miss', async () => {
  const it = telling(useFixture())
  await it.tell(start([STARTED, seen(5000)]))
  await it.tell(start([STARTED, seen(8001)], { id: 'b'.repeat(32) }))
  await it.tell(start([STARTED, ...film(2000)], { id: 'c'.repeat(32) }))
  const kept = await it.rows()
  expect(
    kept.map(({ verdict, reason, startMs }) => [verdict, reason, startMs]),
  ).toEqual([
    ['inconclusive', 'unmeasured', null],
    ['missed', 'slow', null],
    ['inconclusive', 'unmeasured', 2000],
  ])
})

test('8,001 ms is never kept as 8,000', async () => {
  const it = telling(useFixture())
  await it.tell(start([STARTED, ...film(8001), seen(18_001)]))
  expect(await it.rows()).toMatchObject([
    { verdict: 'missed', reason: 'slow', startMs: 8100 },
  ])
})

/** The TV's clock is far from the sender's. */
const TV0 = 500_000
const SENDER = {
  events: [{ ...STARTED, trigger: 'tv-selected' }],
  got: [{ sent: TV0 + 5100, received: T0 + 6200 }],
}
const RECEIVER = {
  events: [...film(5000, TV0), seen(15_000, TV0)],
  got: [{ sent: T0 + 1000, received: TV0 + 100 }],
}

test.each([
  ['the sender', [half('sender', SENDER), half('receiver', RECEIVER)]],
  ['the TV', [half('receiver', RECEIVER), half('sender', SENDER)]],
])(
  'the two halves of a Cast are one start when %s tells first',
  async (_, halves) => {
    const it = telling(useFixture())
    for (const each of halves) expect(await it.tell(each)).toBe(204)
    expect(await it.rows()).toMatchObject([
      {
        mode: 'cast',
        verdict: 'passed',
        startMs: 5900,
        startByMs: 6100,
        stages: { audio: 5900, motion: 5900, stable: 15_900 },
      },
    ])
  },
)

test('a Cast with a half that never came proves nothing it does not say', async () => {
  const it = telling(useFixture())
  await it.tell(half('receiver', RECEIVER))
  const [only] = await it.rows()
  expect(only).toMatchObject({ mode: 'cast', reason: 'unmeasured' })

  const other = telling(useFixture())
  const failed = { type: 'failed', at: T0 + 4000, why: 'connection' }
  await other.tell(half('sender', { events: [...SENDER.events, failed] }))
  expect(await other.rows()).toMatchObject([
    { mode: 'cast', verdict: 'missed', reason: 'connection' },
  ])
})

test('a test run on one device of a Cast is a test run', async () => {
  const it = telling(useFixture())
  await it.tell(half('sender', SENDER))
  await it.tell(half('receiver', RECEIVER, { sample: 'controlled' }))
  expect(await it.rows()).toMatchObject([{ sample: 'controlled' }])
})

test.each<[string, object]>([
  [
    'a file in a byte observation',
    start([{ type: 'firstByte', at: 1, file: 'private' } as StartEvent]),
  ],
  ['a title beside the report', { ...start(PASSED), film: 'tt9000102' }],
  ['a person in it', start(PASSED, { person: 'bruno' })],
  ['a title in an event', start([{ ...STARTED, film: 'x' } as StartEvent])],
  ['a mode that is none', start(PASSED, { mode: 'Pixel 8' })],
  ['a sample that is none', start(PASSED, { sample: 'mine' })],
  ['an id that says something', start(PASSED, { id: 'bruno@example.com' })],
  ['an event that is none', start([{ type: 'toString', at: 1 } as never])],
  ['an event with no time', start([{ type: 'seen' } as never])],
  ['a time that is a text', start([{ type: 'seen', at: '1' } as never])],
  ['a time past any clock', start([seen(1e300)])],
  [
    'a reason that is none',
    start([{ type: 'failed', at: 1, why: 'https://x' } as never]),
  ],
  ['too many events', start(Array.from({ length: 401 }, () => STARTED))],
  ['a whole Cast', start(PASSED, { mode: 'cast' })],
  ['a half of no side', half('sender', SENDER, { from: 'both' })],
  ['a doubt of the TV', half('receiver', { ...RECEIVER, doubtMs: 1 })],
  ['no report', { start: null }],
])('refuses %s, and keeps nothing', async (_, body) => {
  const it = telling(useFixture())
  expect(await it.tell(body)).toBe(400)
  expect(await it.rows()).toEqual([])
})

const ids = (count: number) =>
  Array.from({ length: count }, (_, i) => String(i).padStart(32, '0'))

test('one account has only so many starts open, and the others go on', async () => {
  const it = telling(useFixture())
  const said: number[] = []
  for (const id of ids(MOST_OPEN_EACH + 1))
    said.push(await it.tell(start([STARTED], { id })))
  expect(said.filter((status) => status === 204)).toHaveLength(MOST_OPEN_EACH)
  expect(said.at(-1)).toBe(429)
  // What it already told goes on, and so does whoever else plays.
  expect(await it.tell(start(PASSED, { id: ids(1)[0] }))).toBe(204)
  const vera = { ...tvOwner, person: 'vera', name: 'Vera' }
  const other = await it.post('desfecho', start(PASSED), {}, vera)
  expect(other.status).toBe(204)
  expect(await it.rows()).toHaveLength(MOST_OPEN_EACH + 1)
})

test('one account that tells without end is asked to wait', async () => {
  const it = telling(useFixture())
  const said = new Set<number>()
  for (let i = 0; i <= MOST_TOLD_A_MINUTE; i++)
    said.add(await it.tell(start([STARTED])))
  expect([...said]).toEqual([204, 429])
})

test('a report longer than any player writes is refused, and one that says so is not even read', async () => {
  const it = telling(useFixture())
  const events = Array.from({ length: 400 }, (_, i) => ({
    type: 'stage' as const,
    stage: 'preparation' as const,
    from: (i + 1) * -1.2345678901234567e-100,
    at: (i + 1) * -1.2345678901234567e-100,
  }))
  const got = events.map(({ at }) => ({ sent: at, received: at }))
  expect(await it.tell(half('receiver', { events, got }))).toBe(400)
  expect(await it.tell(half('receiver', { events, got: [] }))).toBe(204)
  const long = { 'content-length': String(MOST_BYTES + 1) }
  const said = await it.post('desfecho', start(PASSED), long)
  expect(said.status).toBe(400)
})

test('many starts are closed without holding every request until the last of them', async () => {
  const it = telling(useFixture())
  const many = ids(5 * MOST_OPEN_EACH)
  for (const [i, id] of many.entries())
    await keepStart(it.engine, start(PASSED, { id }), String(i % 5))
  const seen: number[] = []
  const closing = closeStarts(it.engine, Date.now() + QUIET_MS)
  let over = false
  void closing.then(() => (over = true))
  while (!over) {
    const kept = await it.engine.run(playbackStarts)
    if (kept.exitCode === 0) seen.push(kept.output.length)
    await new Promise((done) => setImmediate(done))
  }
  // Another request was answered between two parts of the work.
  expect(seen.some((n) => n > 0 && n < many.length)).toBe(true)
  expect(await rows(it.engine)).toHaveLength(many.length)
})

test('a start whose halves never agree on when it was is unmeasured, never undecided', async () => {
  const it = telling(useFixture())
  // All the TV told is from before she asked.
  const back = [{ sent: TV0 + 1000, received: T0 - 1000 }]
  await it.tell(half('sender', { events: SENDER.events, got: back }))
  const there = [{ sent: T0 - 3000, received: TV0 }]
  await it.tell(half('receiver', { events: [seen(0, TV0)], got: there }))
  expect(await it.rows()).toMatchObject([
    { verdict: 'inconclusive', reason: 'unmeasured' },
  ])
})

test('only who may play tells it: a paired device and a browser of the Casa', async () => {
  const { api, deviceToken, engine } = await pairedDevice(useFixture())
  const unknown = 'casa.' + 'x'.repeat(43)
  expect((await api('desfecho', unknown, start(PASSED))).status).toBe(401)
  expect(await rows(engine)).toEqual([])
  expect((await api('desfecho', deviceToken, start(PASSED))).status).toBe(204)
  // Even a code already on file cannot authorize a read or another report.
  expect((await api('perfis', ID)).status).toBe(401)
  expect((await api('desfecho', ID, { id: ID })).status).toBe(401)
  expect(await rows(engine)).toHaveLength(1)

  const shared = personalPlayback(useFixture()).engine
  const { casa } = await casaBrowser(shared)
  expect((await casa('desfecho', start(PASSED))).status).toBe(204)
  expect(await rows(shared)).toHaveLength(1)
})

test('a start that waited on the device is not of another stay in a Casa, nor of none', async () => {
  const { engine } = personalPlayback(useFixture())
  const said: number[] = []
  const markOf = (cookie: string) =>
    startsAccess(new Request('https://x.test', { headers: { cookie } }))!
  const first = await casaBrowser(engine)
  const second = await casaBrowser(engine)
  const [was, now] = [markOf(first.cookie), markOf(second.cookie)]
  expect(was).not.toBe(now)
  for (const access of [was, '', now])
    said.push(
      (
        await second.casa('desfecho', start(PASSED), {
          'x-finder-access': access,
        })
      ).status,
    )
  expect(said).toEqual([409, 409, 204])
  expect(await rows(engine)).toHaveLength(1)
  // It opens nothing: no part of the cookie nor of its hash.
  const token = second.cookie.split('=')[1]!
  expect(token + tokenHash(token)).not.toContain(now.slice(0, 8))
})

test('nothing of a start reaches the log', async () => {
  const said = (['log', 'warn', 'error'] as const).map((name) =>
    vi.spyOn(console, name).mockReturnValue(undefined),
  )
  onTestFinished(() => said.forEach((spy) => spy.mockRestore()))
  const it = telling(useFixture())
  await it.tell(start(PASSED))
  await it.tell(start(PASSED, { person: 'bruno' }))
  await it.rows()
  expect(said.flatMap((spy) => spy.mock.calls)).toEqual([])
})

test('only anonymous elapsed times survive retries, duplicate reports and closure', async () => {
  const it = telling(useFixture())
  const events: StartEvent[] = [
    STARTED,
    { type: 'firstByte', at: T0 },
    { type: 'retry', at: T0 + 100 },
    { type: 'decoderReady', at: T0 + 245 },
    { type: 'picture', moving: true, at: T0 + 360 },
    { type: 'left', at: T0 + 701 },
  ]
  const body = start(events, { sample: 'warm' })
  expect(await it.tell(body)).toBe(204)
  expect(await it.tell(body)).toBe(204)
  expect(await it.rows()).toMatchObject([
    {
      sample: 'warm',
      retries: 1,
      cancelled: true,
      stages: { firstByte: 0, decoderReady: 300, motion: 400, wait: 800 },
    },
  ])
  expect((await it.rows())[0]?.stages).not.toHaveProperty('audio')
})

test('only a controlled resume leaves the unclassified test group', async () => {
  const it = telling(useFixture())
  const events: StartEvent[] = [
    { ...STARTED, trigger: 'resume' },
    { type: 'failed', at: T0 + 231, why: 'network' },
  ]
  await it.tell(start(events, { sample: 'controlled' }))
  await it.tell(start(events, { id: 'b'.repeat(32) }))
  expect(await it.rows()).toMatchObject([
    { sample: 'resumed', stages: { wait: 300 } },
    { sample: 'real', stages: { wait: 300 } },
  ])
})

test('a 204 on the last UTC day survives a sweep before quiet time', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const timeline = {
    day: '2026-11-14',
    entries: [{ type: 'started', trigger: 'play', at: 0, order: 1 }],
  }
  expect(await it.tell(start(PASSED, { timeline }))).toBe(204)
  const next = { FILMES_HOJE: '2026-11-21' }
  expect(await fixture.ok(playbackTimelineByCode(ID), next)).toEqual([])
  expect(await fixture.ok(playbackStarts, next)).toEqual([
    { ...ROW, day: timeline.day },
  ])
})

test('anonymous detail outlives judgment, with overlapping spans and an explicit gap', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const entries = [
    { type: 'started', trigger: 'play', at: 0, order: 1 },
    { type: 'stage', stage: 'list', from: 10, at: 200, order: 2 },
    { type: 'stage', stage: 'preparation', from: 50, at: 300, order: 3 },
    { type: 'gap', at: 500, order: 6 },
    {
      type: 'conditions',
      at: 550,
      order: 7,
      bytesPerSecond: null,
      reserveMs: 0,
      audioAdvancing: false,
      videoAdvancing: null,
      subtitles: true,
    },
    { type: 'failed', why: 'media', at: 600, order: 8 },
  ]
  const tell = (events: object[], sample = 'real') =>
    it.tell(
      start(PASSED, {
        sample,
        timeline: { day: '2026-11-19', entries: events },
      }),
    )
  expect(await tell(entries.slice(0, 2))).toBe(204)
  expect(await it.rows()).toHaveLength(1)
  for (const extra of [
    { track: 'private' },
    { reserveMs: -1 },
    { audioAdvancing: 0 },
    { bytesPerSecond: '0' },
  ])
    expect(
      await tell([...entries.slice(0, 4), { ...entries[4], ...extra }]),
    ).toBe(400)
  expect(await tell(entries)).toBe(204)
  expect(await tell(entries.slice(0, 2))).toBe(204)
  const read = (day: string) =>
    fixture.ok(playbackTimelineByCode(ID), { FILMES_HOJE: day })
  expect(await read('2026-11-25')).toEqual([
    {
      part: 'whole',
      mode: 'phone',
      sample: 'real',
      entries,
      gaps: [{ from: 4, to: 6 }],
      missing: ['firstByte', 'decoderReady', 'motion', 'sound', 'effective'],
      cutOff: false,
      silent: false,
    },
  ])
  expect(await read('2026-11-26')).toEqual([])
})

test('timeline rejects private and unordered fields and keeps controlled plays separate', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const event = {
    type: 'requested',
    at: 0,
    order: 1,
    file: 1,
    route: 'torrent',
  }
  const tell = (entries: object[], sample = 'real') =>
    it.tell(start(PASSED, { sample, timeline: { day: '2026-11-20', entries } }))
  for (const extra of [
    { url: 'private' },
    { route: 'private' },
    { file: 'private' },
    { order: 3 },
    { at: -1 },
    { type: 'private' },
  ])
    expect(await tell([{ ...event, ...extra }])).toBe(400)
  expect(await tell([event], 'cold')).toBe(204)
  expect(await fixture.ok(playbackTimelineByCode(ID))).toEqual([])
  expect(await fixture.ok(playbackTimelineByCode(ID, true))).toMatchObject([
    { sample: 'cold', entries: [event] },
  ])
})

test('both clocks of a Cast stay separate and a test sender excludes the receiver from real plays', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const timeline = {
    day: '2026-11-20',
    entries: [{ type: 'started', trigger: 'play', at: 0, order: 1 }],
  }
  expect(
    await it.tell(
      half('sender', { events: [STARTED] }, { sample: 'controlled', timeline }),
    ),
  ).toBe(204)
  expect(
    await it.tell(half('receiver', { events: film(1000, 20) }, { timeline })),
  ).toBe(204)
  expect(await fixture.ok(playbackTimelineByCode(ID))).toEqual([])
  const parts = await fixture.ok(playbackTimelineByCode(ID, true))
  expect(parts.map((p) => p.part)).toEqual(['sender', 'receiver'])
  expect(parts[1]!.missing).toEqual([
    'firstByte',
    'decoderReady',
    'motion',
    'sound',
    'effective',
    'termination',
  ])
})

test('an older controlled Cast sender cannot put a newer TV in production', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  expect(
    await it.tell(
      half('sender', { events: [STARTED] }, { sample: 'controlled' }),
    ),
  ).toBe(204)
  await it.rows()
  const timeline = {
    day: '2026-11-20',
    entries: [{ type: 'playing', at: 15, order: 1 }],
  }
  expect(
    await it.tell(half('receiver', { events: film(1000, 20) }, { timeline })),
  ).toBe(204)
  expect(await fixture.ok(playbackTimelineByCode(ID))).toEqual([])
  expect(await fixture.ok(playbackTimelineByCode(ID, true))).toMatchObject([
    { part: 'receiver', missing: expect.arrayContaining(['sender']) },
  ])
})

test.each([
  ['real', 'own-copy'],
  ['own-copy', 'real'],
])('a play switching from %s to %s keeps its exit', async (before, after) => {
  const fixture = useFixture()
  const it = telling(fixture)
  const entries = [{ type: 'pause', at: 1, order: 1 }]
  const tell = (sample: string) =>
    it.tell(start(PASSED, { sample, timeline: { day: '2026-11-20', entries } }))
  expect(await tell(before)).toBe(204)
  entries.push({ type: 'left', at: 2, order: 2 })
  expect(await tell(after)).toBe(204)
  expect(await fixture.ok(playbackTimelineByCode(ID))).toMatchObject([
    { sample: after, entries },
  ])
})

test('a pending question leaves termination missing', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const entries = [{ type: 'question', order: 1, at: 0 }]
  expect(
    await it.tell(
      start([STARTED], { timeline: { day: '2026-11-20', entries } }),
    ),
  ).toBe(204)
  expect((await fixture.ok(playbackTimelineByCode(ID)))[0]?.missing).toContain(
    'termination',
  )
})

const OPEN = { type: 'playing', order: 1, at: 900 }
const played = (entries: readonly object[], more: object = {}) =>
  start([STARTED], { timeline: { day: '2026-11-20', entries }, ...more })
const CUT = { cut: { id: ID } }

test('a play the app says was cut off is told apart from one still open', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const read = async () => (await fixture.ok(playbackTimelineByCode(ID)))[0]
  expect(await it.tell(played([OPEN]))).toBe(204)
  expect(await read()).toMatchObject({ cutOff: false })
  // A lost answer brings it twice.
  for (let i = 0; i < 2; i++) expect(await it.tell(CUT)).toBe(204)
  const part = await read()
  // Nobody knows when it was, so no observation is made up.
  expect(part).toMatchObject({ cutOff: true, entries: [OPEN] })
  expect(part?.missing).toContain('termination')
  // A late copy of the same report says nothing new.
  await it.tell(played([OPEN]))
  expect(await read()).toMatchObject({ cutOff: true })
  // The same play went on: its own word counts.
  await it.tell(played([OPEN, { type: 'pause', order: 2, at: 1000 }]))
  expect(await read()).toMatchObject({ cutOff: false })
})

test('a play whose end is known is never cut off', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  for (const [id, end] of [
    ['b'.repeat(32), { type: 'left', order: 2, at: 5000 }],
    ['c'.repeat(32), { type: 'ended', order: 2, at: 5000 }],
    ['d'.repeat(32), { type: 'failed', why: 'media', order: 2, at: 5000 }],
  ] as const) {
    expect(await it.tell(played([OPEN, end], { id }))).toBe(204)
    expect(await it.tell({ cut: { id } })).toBe(204)
    expect(await fixture.ok(playbackTimelineByCode(id))).toMatchObject([
      { cutOff: false },
    ])
  }
})

test('a play that went quiet is told apart from one that still reports, and goes on again', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const read = async () => (await fixture.ok(playbackTimelineByCode(ID)))[0]
  await it.tell(played([OPEN]))
  expect(await read()).toMatchObject({ silent: false, cutOff: false })
  await closeStarts(it.engine, Date.now() + QUIET_MS - 1000)
  expect(await read()).toMatchObject({ silent: false })
  await closeStarts(it.engine, Date.now() + QUIET_MS)
  const quiet = await read()
  // It proves no cut, and makes up no moment.
  expect(quiet).toMatchObject({ silent: true, cutOff: false, entries: [OPEN] })
  // A laptop that woke up, or a network that came back, after its start was judged.
  await it.tell(played([OPEN, { type: 'pause', order: 2, at: 1000 }]))
  expect(await read()).toMatchObject({ silent: false })
  // What the browser's next opening proves says more.
  await closeStarts(it.engine, Date.now() + QUIET_MS)
  await it.tell(CUT)
  expect(await read()).toMatchObject({ silent: false, cutOff: true })
})

test('the same report again is news of the play, and judges nothing twice', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const read = async () => (await fixture.ok(playbackTimelineByCode(ID)))[0]
  await it.tell(played([OPEN]))
  await closeStarts(it.engine, Date.now() + QUIET_MS)
  expect(await read()).toMatchObject({ silent: true })
  const judged = await fixture.ok(playbackStarts)
  await it.tell(played([OPEN]))
  expect(await read()).toMatchObject({ silent: false, entries: [OPEN] })
  await closeStarts(it.engine, Date.now() + QUIET_MS)
  expect(await fixture.ok(playbackStarts)).toEqual(judged)
})

test('a play that ended is not silent, however long ago', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  await it.tell(played([OPEN, { type: 'left', order: 2, at: 5000 }]))
  await closeStarts(it.engine, Date.now() + QUIET_MS)
  expect(await fixture.ok(playbackTimelineByCode(ID))).toMatchObject([
    { silent: false, cutOff: false },
  ])
})

test('of a Cast only the TV is expected to go on reporting', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const read = () => fixture.ok(playbackTimelineByCode(ID))
  const timeline = { day: '2026-11-20', entries: [OPEN] }
  await it.tell(half('receiver', { events: [] }, { timeline }))
  await closeStarts(it.engine, Date.now() + QUIET_MS)
  // The phone still tells its half, which says nothing of the TV.
  await it.tell(half('sender', { events: [STARTED] }, { timeline }))
  expect(await read()).toMatchObject([
    { part: 'sender', silent: false, cutOff: false },
    { part: 'receiver', silent: true, cutOff: false },
  ])
})

test('a browser in a Casa says that its play was cut off, with no title', async () => {
  const fixture = useFixture()
  const { engine } = personalPlayback(fixture)
  const { casa } = await casaBrowser(engine)
  await casa('desfecho', played([OPEN]))
  expect((await casa('desfecho', CUT)).status).toBe(204)
  expect(await fixture.ok(playbackTimelineByCode(ID))).toMatchObject([
    { cutOff: true },
  ])
})

test('a cut off play changes no row and goes with its timeline', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  await it.tell(
    start(PASSED, { timeline: { day: '2026-11-20', entries: [OPEN] } }),
  )
  await it.tell(CUT)
  expect(await it.rows()).toEqual([expect.objectContaining(ROW)])
  await fixture.ok(playbackStarts, { FILMES_HOJE: '2026-11-27' })
  const db = new DatabaseSync(join(fixture.root, 'filmes-speed.sqlite'), {
    readOnly: true,
  })
  onTestFinished(() => db.close())
  for (const table of ['cut_plays', 'live_plays'])
    expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
})

test('a cut off play the server does not have is acknowledged and not kept', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  expect(await it.tell(CUT)).toBe(204)
  await it.tell(played([OPEN]))
  expect(await fixture.ok(playbackTimelineByCode(ID))).toMatchObject([
    { cutOff: false },
  ])
})

test.each([
  { cut: {} },
  { cut: { id: 'x' } },
  { cut: { id: ID, at: 5 } },
  { cut: { id: ID }, title: 'private' },
  { ...CUT, ...start(PASSED) },
])('nothing else goes with a cut off play: %j', async (body) => {
  const it = telling(useFixture())
  expect(await it.tell(body)).toBe(400)
  expect(await it.rows()).toEqual([])
})

test('cut off plays told without end are asked to wait too', async () => {
  const it = telling(useFixture())
  const said = new Set<number>()
  for (let i = 0; i <= MOST_TOLD_A_MINUTE; i++) said.add(await it.tell(CUT))
  expect([...said]).toEqual([204, 429])
})

test('a stale prompt cannot replace the answer or charge time spent deciding', async () => {
  const it = telling(useFixture())
  const prefix: StartEvent[] = [
    { type: 'started', trigger: 'play', at: T0 - 30000 },
    { type: 'lost', at: T0 - 29000 },
  ]
  expect(await it.tell(start([...prefix, ...PASSED]))).toBe(204)
  expect(await it.tell(start(prefix))).toBe(204)
  expect(await it.rows()).toMatchObject([ROW])
})

test('expired and future snapshots get no acknowledgement and cannot create a start', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  for (const day of ['2026-11-13', '2026-11-21']) {
    const entries = [{ type: 'started', trigger: 'play', at: 0, order: 1 }]
    expect(await it.tell(start(PASSED, { timeline: { day, entries } }))).toBe(
      400,
    )
  }
  expect(await it.rows()).toEqual([])
  expect(await fixture.ok(playbackTimelineByCode(ID))).toEqual([])
})

test('late delivery and replay cannot keep a timeline past midnight UTC on the seventh local day', async () => {
  const fixture = useFixture()
  const it = telling(fixture)
  const tell = (entries: object[], id = ID, day = '2026-11-14') =>
    it.tell(start(PASSED, { id, timeline: { day, entries } }))
  const entries = [{ type: 'started', trigger: 'play', at: 0, order: 1 }]
  const newer = 'b'.repeat(32)
  expect(await tell(entries)).toBe(204)
  expect(await tell(entries, newer, '2026-11-15')).toBe(204)
  vi.useFakeTimers({
    toFake: ['Date'],
    now: Date.parse('2026-11-20T23:59:59Z'),
  })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const read = (id = ID) =>
    fixture.ok(playbackTimelineByCode(id), { FILMES_HOJE: undefined })
  expect(await read()).toHaveLength(1)
  vi.setSystemTime(Date.parse('2026-11-21T00:00:00Z'))
  expect(await read()).toEqual([])
  expect(await read(newer)).toHaveLength(1)
  expect(await tell([...entries, { type: 'ended', at: 50, order: 2 }])).toBe(
    204,
  )
  expect(await read()).toEqual([])
})

/** What the protected totals keep of the starts told. */
async function dimensions(fixture: Fixture, told: readonly object[]) {
  const it = telling(fixture)
  for (const report of told) expect(await it.tell(report)).toBe(204)
  const rows = await it.rows()
  expect(rows).toHaveLength(new Set(told.map((r) => idOf(r))).size)
  expect(JSON.stringify(rows)).not.toMatch(/version|route|opening/)
  const db = new DatabaseSync(join(fixture.root, 'filmes-speed.sqlite'), {
    readOnly: true,
  })
  onTestFinished(() => db.close())
  return db
    .prepare(
      'SELECT mode, version, route, opening, count FROM playback_cohorts ORDER BY version, opening',
    )
    .all()
    .map((row) => Object.values(row).join(' '))
}
const idOf = (told: object) => (told as { start: { id: string } }).start.id
const routed = (...entries: [string, string][]) => ({
  timeline: {
    day: '2026-11-20',
    entries: entries.map(([type, route], i) => ({
      type,
      route,
      file: 1,
      at: i,
      order: i + 1,
    })),
  },
})
const opened = (trigger: StartTrigger): StartEvent => ({
  type: 'started',
  at: T0,
  trigger,
})

test('a start is counted by version, by the route that first played and by how it was opened', async () => {
  const one = (id: string, events: StartEvent[], more: object = {}) =>
    start(events, { id: id.repeat(32), ...more })
  expect(
    await dimensions(useFixture(), [
      one('a', [opened('countdown-ended')]),
      one('b', [opened('resume')], {
        version: 7,
        ...routed(
          ['requested', 'debrid'],
          ['effective', 'relay'],
          ['effective', 'link'],
        ),
      }),
      one('c', [opened('reopen')], {
        version: 8,
        ...routed(['requested', 'debrid'], ['requested', 'torrent']),
      }),
      // What she answers to a question is not how she opened it.
      one('d', [opened('play'), { type: 'lost', at: T0 }, opened('reopen')], {
        version: 9,
      }),
    ]),
  ).toEqual([
    'phone 7 relay resume 1',
    'phone 8 torrent reopen 1',
    'phone 9 unknown start 1',
    'phone unknown unknown start 1',
  ])
})

test('a Cast is counted by the version and route of the TV and by what the sender asked', async () => {
  expect(
    await dimensions(useFixture(), [
      half(
        'sender',
        { events: [opened('resume')] },
        { version: 7, ...routed(['requested', 'debrid']) },
      ),
      half(
        'receiver',
        { events: film(900) },
        { version: 8, ...routed(['effective', 'conversion']) },
      ),
    ]),
  ).toEqual(['cast 8 conversion resume 1'])
})

test('a version is a whole number and nothing else', async () => {
  const it = telling(useFixture())
  for (const version of [0, -1, 1.5, '7', null, 'private'])
    expect(await it.tell(start([STARTED], { version }))).toBe(400)
})

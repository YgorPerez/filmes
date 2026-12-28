import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { playbackStarts, type Engine } from '@filmes/engine'
import type { StartEvent } from '@filmes/finder/playback-start'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import native from '../../../packages/finder/playback-start-native.json'
import { closeStarts, QUIET_MS } from '../../server/playback-starts'
import { casaBrowser, pairedDevice, personalPlayback } from '../../test/finder'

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
  stages: { list: 1300 },
}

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
      { mode: 'cast', verdict: 'passed', startMs: 5900, startByMs: 6100 },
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

test('only who may play tells it: a paired device and a browser of the Casa', async () => {
  const { api, deviceToken, engine } = await pairedDevice(useFixture())
  const unknown = 'casa.' + 'x'.repeat(43)
  expect((await api('desfecho', unknown, start(PASSED))).status).toBe(401)
  expect(await rows(engine)).toEqual([])
  expect((await api('desfecho', deviceToken, start(PASSED))).status).toBe(204)
  expect(await rows(engine)).toHaveLength(1)

  const shared = personalPlayback(useFixture()).engine
  const { casa } = await casaBrowser(shared)
  expect((await casa('desfecho', start(PASSED))).status).toBe(204)
  expect(await rows(shared)).toHaveLength(1)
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

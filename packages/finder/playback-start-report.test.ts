import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import type { StartReport } from './playback-start.ts'
import {
  MOST_TOLD,
  sendWebStart,
  startId,
  tellStart,
} from './playback-start-report.ts'

const phone = (): StartReport => ({
  id: startId(),
  sample: 'real',
  mode: 'phone',
  events: [],
})
const eventsOf = (report?: StartReport) =>
  report && ('half' in report ? report.half.events : report.events)

/** What a player tells, and every report of it that left. */
function telling(report: StartReport = phone()) {
  const sent: StartReport[] = []
  const start = tellStart(report, (said) => void sent.push(said))
  return { start, sent }
}

void test('a start leaves at the intent, as the film begins and once it is judged, always whole', () => {
  const { start, sent } = telling()
  start.tell({ type: 'started', at: 100, trigger: 'play' })
  assert.equal(sent.length, 1)
  start.tell({ type: 'stage', stage: 'list', from: 100, at: 900 })
  start.tell({ type: 'picture', at: 2000, moving: true })
  assert.equal(sent.length, 1)
  start.tell({ type: 'sound', at: 2100, state: 'playing' })
  assert.equal(sent.length, 2)
  start.tell({ type: 'seen', at: 5000 })
  assert.equal(sent.length, 2)
  start.tell({ type: 'seen', at: 12_100 })
  assert.equal(sent.length, 3)
  assert.equal(start.outcome().verdict, 'passed')
  assert.deepEqual(
    eventsOf(sent[2])?.map(({ type }) => type),
    ['started', 'stage', 'picture', 'sound', 'seen'],
  )
  assert.equal(new Set(sent.map(({ id }) => id)).size, 1)
  // Nothing of the film after it is of the start.
  start.tell({ type: 'pause', at: 60_000 })
  start.flush()
  assert.equal(sent.length, 3)
})

void test('eight seconds with no film leave as they pass, and the film that comes later too', () => {
  const { start, sent } = telling()
  start.tell({ type: 'started', at: 0, trigger: 'play' })
  start.tell({ type: 'seen', at: 8001 })
  assert.equal(sent.length, 2)
  start.tell({ type: 'picture', at: 20_000, moving: true })
  start.tell({ type: 'sound', at: 20_000, state: 'playing' })
  assert.equal(sent.length, 3)
  assert.equal(start.outcome().startMs, 20_000)
  start.tell({ type: 'seen', at: 30_000 })
  assert.equal(sent.length, 4)
  assert.equal(start.outcome().verdict, 'missed')
})

void test('what was not sent yet leaves as the page closes, once', () => {
  const { start, sent } = telling()
  start.tell({ type: 'started', at: 0, trigger: 'play' })
  start.tell({ type: 'stage', stage: 'list', from: 0, at: 700 })
  start.flush()
  start.flush()
  assert.equal(sent.length, 2)
  assert.equal(eventsOf(sent[1])?.length, 2)
})

void test('a start goes on from the report another page kept', () => {
  const first = telling()
  first.start.tell({ type: 'started', at: 0, trigger: 'resume' })
  const { start, sent } = telling(first.start.report())
  start.tell({ type: 'left', at: 3000 })
  assert.equal(sent[0]?.id, first.sent[0]?.id)
  assert.equal(start.outcome().reason, 'cancelled')
})

void test('the half of the TV has no intent, and leaves as it begins and as it is judged', () => {
  const { start, sent } = telling({
    id: startId(),
    sample: 'real',
    mode: 'cast',
    from: 'receiver',
    half: { events: [] },
  })
  start.got({ sent: 5, received: 1000 })
  start.tell({ type: 'picture', at: 3000, moving: true })
  start.tell({ type: 'sound', at: 3000, state: 'playing' })
  start.tell({ type: 'seen', at: 13_000 })
  assert.equal(sent.length, 3)
  const last = sent[2]
  assert.ok(last && 'half' in last)
  assert.deepEqual(last.half.got, [{ sent: 5, received: 1000 }])
})

void test('the sender tells what it got as it is left', () => {
  const { start, sent } = telling({
    id: startId(),
    sample: 'real',
    mode: 'cast',
    from: 'sender',
    half: { events: [], doubtMs: null },
  })
  start.tell({ type: 'started', at: 0, trigger: 'tv-selected' })
  start.got({ sent: 9, received: 4000 })
  assert.equal(sent.length, 1)
  start.flush()
  assert.deepEqual(sent[1], {
    ...sent[0],
    half: {
      events: [{ type: 'started', at: 0, trigger: 'tv-selected' }],
      got: [{ sent: 9, received: 4000 }],
      doubtMs: null,
    },
  })
})

void test('a wait with no end never grows past what the server takes', () => {
  const { start } = telling()
  start.tell({ type: 'started', at: 0, trigger: 'play' })
  for (let at = 1; at < 5000; at++) {
    start.tell({ type: 'retry', at })
    start.tell({ type: 'seen', at })
  }
  start.tell({ type: 'left', at: 5000 })
  assert.ok(eventsOf(start.report())!.length <= MOST_TOLD)
  assert.equal(start.outcome().cancelled, true)
})

/** Lets what a timer set off go on. */
const settle = () => new Promise<void>((done) => setImmediate(done))

/** A start told by a network that is there or not. */
function dropping(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const net = { there: true, tries: 0 }
  const got: StartReport[] = []
  const start = tellStart(phone(), (report) => {
    net.tries++
    if (net.there) got.push(report)
    return Promise.resolve(net.there)
  })
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      t.mock.timers.tick(1000)
      await settle()
    }
  }
  return { net, got, start, pass }
}

void test('a stall that the network took with it still gets there, once it is back', async (t) => {
  const { net, got, start, pass } = dropping(t)
  start.tell({ type: 'started', at: 0, trigger: 'play' })
  start.tell({ type: 'picture', at: 3000, moving: true })
  start.tell({ type: 'sound', at: 3000, state: 'playing' })
  net.there = false
  start.tell({ type: 'picture', at: 9000, moving: false })
  await pass(30)
  assert.equal(got.length, 2)
  net.there = true
  await pass(60)
  assert.equal(got.length, 3)
  assert.deepEqual(eventsOf(got[2])?.at(-1), {
    type: 'picture',
    at: 9000,
    moving: false,
  })
  // It got there: nothing more is sent.
  const { tries } = net
  await pass(600)
  assert.equal(net.tries, tries)
})

void test('with no network at all it gives up before the server does', async (t) => {
  const { net, start, pass } = dropping(t)
  net.there = false
  start.tell({ type: 'started', at: 0, trigger: 'play' })
  await pass(300)
  // One nobody can judge yet is told whole by the next.
  assert.equal(net.tries, 1)
  start.tell({ type: 'failed', at: 7000, why: 'network' })
  await pass(300)
  const { tries } = net
  assert.ok(tries > 3 && tries < 12, String(tries))
  await pass(3600)
  assert.equal(net.tries, tries)
})

/** The page `siteFetch` asks from. */
const onSite = (t: TestContext) => {
  Object.assign(globalThis, { document: { documentElement: { dataset: {} } } })
  t.after(() => void Reflect.deleteProperty(globalThis, 'document'))
}

void test('the site sends it alone, also from a page being closed', async (t) => {
  onSite(t)
  const asked: { url: string; init?: RequestInit }[] = []
  t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) => {
    asked.push({ url, init })
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  const report = phone()
  assert.equal(await sendWebStart()(report), true)
  assert.equal(await sendWebStart({ shared: true })(report), true)
  assert.deepEqual(
    asked.map(({ url }) => url),
    ['/api/tv/desfecho', '/api/casa/desfecho'],
  )
  assert.equal(asked[0]?.init?.keepalive, true)
  assert.equal(asked[0]?.init?.body, JSON.stringify({ start: report }))
})

void test('a report that does not get there is said by its kind, and fails nothing', async (t) => {
  onSite(t)
  const warned = t.mock.method(console, 'warn', () => undefined)
  const answer = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(new Response(null, { status: 503 })),
  )
  assert.equal(await sendWebStart()(phone()), false)
  answer.mock.mockImplementation(() =>
    Promise.reject(new TypeError('https://secret.test')),
  )
  assert.equal(await sendWebStart()(phone()), false)
  assert.deepEqual(
    warned.mock.calls.map((call) => call.arguments),
    [
      ['playback start: not told:', 503],
      ['playback start: not told:', 'TypeError'],
    ],
  )
})

void test('one the server refuses is not sent again, and one it is too busy for is', async (t) => {
  onSite(t)
  t.mock.method(console, 'warn', () => undefined)
  const answer = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(new Response(null, { status: 400 })),
  )
  assert.equal(await sendWebStart()(phone()), true)
  answer.mock.mockImplementation(() =>
    Promise.resolve(new Response(null, { status: 429 })),
  )
  assert.equal(await sendWebStart()(phone()), false)
})

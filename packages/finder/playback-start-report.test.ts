import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import app from './app-version.json' with { type: 'json' }
import type { StartReport } from './playback-start.ts'
import {
  isStartBody,
  MOST_TOLD,
  startOutbox,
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

void test('the server draws the player, with no page to send from', () => {
  assert.equal(typeof sendWebStart(), 'function')
  assert.equal(typeof sendWebStart({ shared: true }), 'function')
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

void test('only 2xx acknowledges a report', async (t) => {
  onSite(t)
  t.mock.method(console, 'warn', () => undefined)
  const answer = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(new Response(null, { status: 400 })),
  )
  assert.equal(await sendWebStart()(phone()), false)
  answer.mock.mockImplementation(() =>
    Promise.resolve(new Response(null, { status: 429 })),
  )
  assert.equal(await sendWebStart()(phone()), false)
})

function memoryStorage() {
  const stored = new Map<string, string>()
  const storage = {
    get length() {
      return stored.size
    },
    key: (i: number) => [...stored.keys()][i] ?? null,
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  }
  return { stored, storage }
}

/** What waits for the server, without the key of the login. */
const waitingIn = (stored: Map<string, string>) =>
  [...stored.keys()].filter((key) => key.startsWith('finder.pending-start'))

void test('a crash before ACK preserves only the latest snapshot and drops expired or foreign data', async () => {
  const { stored, storage } = memoryStorage()
  const received: StartReport[] = []
  const restart = (day = '2026-11-20') =>
    startOutbox(
      'tv',
      async (report) => {
        received.push(report)
        return true
      },
      storage,
      () => day,
    )
  const report = (id: string, day = '2026-11-20'): StartReport => ({
    ...phone(),
    id,
    timeline: { day, entries: [{ type: 'ended', at: 3, order: 1 }] },
  })
  const first = restart()
  const old = report(startId())
  const ack = first(old)
  first.keep({
    ...old,
    timeline: {
      day: '2026-11-20',
      entries: [{ type: 'gap', at: 5, order: 2 }],
    },
  })
  await ack
  assert.equal(waitingIn(stored).length, 1)
  await restart().resumed
  assert.equal(received.at(-1)?.timeline?.entries[0]?.order, 2)
  assert.equal(waitingIn(stored).length, 0)
  for (let i = 0; i < 20; i++) first.keep(report(startId()))
  assert.equal(waitingIn(stored).length, 16)
  const foreign = { ...report(startId()), media: 'excluded' }
  first.keep(foreign)
  assert.ok(![...stored.values()].join('').includes('excluded'))
  await restart('2026-11-27').resumed
  assert.equal(waitingIn(stored).length, 0)
  assert.equal(received.length, 2)
})

void test('an ongoing play sends a bounded snapshot before the page disappears', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { start, sent } = telling()
  start.tell({ type: 'started', at: 0, trigger: 'play' })
  for (let at = 1; at <= 220; at++) start.record({ type: 'stall', at })
  t.mock.timers.tick(10000)
  await settle()
  assert.equal(sent.length, 2)
  const entries = sent[1]?.timeline?.entries
  assert.equal(entries?.length, 180)
  assert.deepEqual(entries?.[1], { type: 'gap', at: 42, order: 43 })
  assert.equal(entries?.at(-1)?.order, 221)
})

void test('offline Cast halves retry separately until acknowledged', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { stored: entries, storage } = memoryStorage()
  const id = startId()
  const attempts: string[] = []
  let online = false
  const send = startOutbox(
    'receiver',
    async (report) => {
      if (report.mode === 'cast') attempts.push(report.from)
      return online
    },
    storage,
    () => '2026-11-20',
  )
  for (const from of ['sender', 'receiver'] as const) {
    await send({
      id,
      from,
      mode: 'cast',
      sample: 'controlled',
      half: { events: [] },
      timeline: {
        day: '2026-11-14',
        entries: [{ type: 'gap', at: 0, order: 1 }],
      },
    })
  }
  assert.equal(waitingIn(entries).length, 2)
  online = true
  t.mock.timers.tick(60000)
  await settle()
  assert.equal(waitingIn(entries).length, 0)
  t.mock.timers.tick(60000)
  await settle()
  assert.deepEqual(attempts, ['sender', 'receiver', 'sender', 'receiver'])
})

void test('every report says the version that told it, whoever began the start', () => {
  const before = { ...phone(), version: 1 }
  const { start, sent } = telling(before)
  start.tell({ type: 'started', at: 0, trigger: 'reopen' })
  assert.equal(sent[0]?.version, app.code)
  assert.equal(isStartBody({ start: sent[0] }), true)
  const old: StartReport = { ...sent[0]! }
  delete (old as { version?: number }).version
  assert.equal(isStartBody({ start: old }), true)
  for (const version of [0, 1.5, '7', null])
    assert.equal(isStartBody({ start: { ...old, version } }), false)
})

void test('a tab from before this version deletes nothing of this one, and what it left is still sent', async () => {
  const { stored, storage } = memoryStorage()
  const sent: string[] = []
  const report = (id: string): StartReport => ({
    ...phone(),
    id,
    timeline: {
      day: '2026-11-20',
      entries: [{ type: 'ended', at: 3, order: 1 }],
    },
  })
  const open = () =>
    startOutbox(
      'tv',
      async ({ id }) => {
        sent.push(id)
        return true
      },
      storage,
      () => '2026-11-20',
    )
  const [mine, theirs] = [startId(), startId()]
  open().keep({ ...report(mine), version: 7 })
  // What the older tab looks for, to delete what it does not know.
  const prefix = 'finder.pending-start.'
  assert.ok(![...stored.keys()].some((key) => key.startsWith(prefix)))
  const left = JSON.stringify(report(theirs))
  storage.setItem(`${prefix}tv.${theirs}.whole`, left)
  await open().resumed
  assert.deepEqual(new Set(sent), new Set([mine, theirs]))
  assert.equal(waitingIn(stored).length, 0)
})

void test('a full outbox lets go of the oldest play, whatever the order of the browser keys', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T10:00Z') })
  const { stored, storage } = memoryStorage()
  // This browser lists its keys by the alphabet, so the newest play comes first.
  const sorted = {
    ...storage,
    get length() {
      return stored.size
    },
    key: (index: number) => [...stored.keys()].sort()[index] ?? null,
  }
  const outbox = startOutbox(
    'tv',
    async () => false,
    sorted,
    () => '2026-11-20',
  )
  const ids = Array.from({ length: 18 }, (_, i) =>
    (99 - i).toString(16).padStart(32, '0'),
  )
  for (const id of ids) {
    t.mock.timers.tick(1)
    outbox.keep({
      ...phone(),
      id,
      timeline: {
        day: '2026-11-20',
        entries: [{ type: 'ended', at: 3, order: 1 }],
      },
    })
  }
  const left = ids.filter((id) => [...stored.keys()].join().includes(id))
  assert.deepEqual(left, ids.slice(2))
})

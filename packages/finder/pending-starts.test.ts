import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { runInNewContext } from 'node:vm'
import {
  expireStarts,
  forgetSiteStarts,
  forgetStarts,
  FORGET_SITE_STARTS,
  startsOf,
} from './pending-starts.ts'
import type { StartReport } from './playback-start.ts'
import { startId, startOutbox } from './playback-start-report.ts'

/** Lists its keys as a browser does: also by `Object.keys`. */
function browser(t: TestContext) {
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
  const dataset = { access: 'conta-1' }
  Object.assign(globalThis, { document: { documentElement: { dataset } } })
  t.after(() => void Reflect.deleteProperty(globalThis, 'document'))
  startsOf('vera', storage, false)
  const waiting = () =>
    [...stored.keys()].filter((key) => key.startsWith('finder.pending-start'))
  const warned = t.mock.method(console, 'warn', () => undefined)
  return { stored, storage, waiting, warned }
}

const today = () => new Date().toISOString().slice(0, 10)
const played = (day = today()): StartReport => ({
  id: startId(),
  sample: 'real',
  mode: 'computer',
  events: [],
  timeline: { day, entries: [{ type: 'ended', at: 3, order: 1 }] },
})
const offline = () => Promise.reject(new TypeError('offline'))

void test('signing out tries each start once and keeps none, whatever the answer', async (t) => {
  for (const answer of [
    () => Promise.resolve(new Response(null, { status: 204 })),
    () => Promise.resolve(new Response(null, { status: 401 })),
    offline,
  ]) {
    const { storage, waiting } = browser(t)
    const mine = startOutbox('site', offline, storage)
    const casa = startOutbox('shared', offline, storage)
    const tv = startOutbox('tv', offline, storage)
    for (const outbox of [mine, mine, casa, tv]) outbox.keep(played())
    const asked: string[] = []
    const fetching = t.mock.method(globalThis, 'fetch', (url: string) => {
      asked.push(url)
      return answer()
    })
    await forgetSiteStarts(storage)
    assert.deepEqual(asked.sort(), [
      '/api/casa/desfecho',
      '/api/tv/desfecho',
      '/api/tv/desfecho',
    ])
    assert.deepEqual(
      waiting().map((key) => key.split('.')[2]),
      ['tv'],
    )
    fetching.mock.restore()
  }
})

void test('a server that never answers holds the sign-out for a second, and nothing stays meanwhile', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { storage, waiting, warned } = browser(t)
  startOutbox('site', offline, storage).keep(played())
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}))
  let left = false
  const leaving = forgetSiteStarts(storage).then(() => (left = true))
  assert.deepEqual(waiting(), [])
  t.mock.timers.tick(999)
  await new Promise((done) => setImmediate(done))
  assert.equal(left, false)
  t.mock.timers.tick(1)
  await leaving
  assert.deepEqual(warned.mock.calls.at(-1)?.arguments, [
    'playback start: timeout',
  ])
})

void test('with nothing waiting, signing out asks nothing', async (t) => {
  const { storage } = browser(t)
  startOutbox('site', offline, storage)
  const asked = t.mock.method(globalThis, 'fetch', offline)
  await forgetSiteStarts(storage)
  assert.equal(asked.mock.callCount(), 0)
})

void test('a tab left open keeps and sends nothing of the login that ended, nor of the next one', async (t) => {
  const { storage, waiting } = browser(t)
  const told: string[] = []
  const post = (who: string) => async (report: StartReport) => {
    told.push(who + report.id)
    return false
  }
  const old = startOutbox('site', post('old'), storage)
  forgetStarts(['site'], storage)
  // The server would only refuse it: `true`, so that no retry comes back.
  assert.equal(await old(played()), true)
  old.keep(played())
  assert.deepEqual(waiting(), [])
  const next = startOutbox('site', offline, storage)
  const hers = played()
  next.keep(hers)
  await old.drain()
  old.keep(played())
  assert.deepEqual(told, [])
  assert.equal(waiting().length, 1)
  assert.ok(waiting()[0]?.includes(hers.id))
})

void test('opening a page drops what passed its seven days, of every login', (t) => {
  const { stored, storage, waiting } = browser(t)
  const week = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)
  const body = (day: string) => Date.now() + JSON.stringify(played(day))
  stored.set('finder.pending-starts.site.a.whole', body(week))
  stored.set('finder.pending-starts.tv.b.whole', body(week))
  stored.set('finder.pending-start.shared.c.whole', '{')
  stored.set('finder.pending-starts.site.d.whole', body(today()))
  stored.set('finder.other', 'hers')
  expireStarts(storage)
  assert.deepEqual(waiting(), ['finder.pending-starts.site.d.whole'])
  assert.equal(stored.get('finder.other'), 'hers')
})

void test('a browser with no room for the login sends its plays and keeps none', async (t) => {
  const { storage, waiting } = browser(t)
  const full = {
    ...storage,
    setItem: () => {
      throw new DOMException('', 'QuotaExceededError')
    },
  }
  let told = 0
  const outbox = startOutbox('site', async () => !!++told, full)
  assert.equal(await outbox(played()), true)
  assert.equal(told, 1)
  assert.deepEqual(waiting(), [])
})

void test('the login page clears the Conta’s starts, and leaves the Casa’s and the TV’s', () => {
  const kept = {
    'finder.pending-starts.site.a.whole': '1',
    'finder.pending-start.site.b.whole': '1',
    'finder.starts-login.site': '1',
    'finder.starts-of': '1',
    'finder.pending-starts.shared.c.whole': '1',
    'finder.pending-starts.tv.d.whole': '1',
    'finder.siteless': '1',
  }
  const localStorage: Record<string, unknown> = { ...kept }
  Object.defineProperty(localStorage, 'removeItem', {
    value: (key: string) => Reflect.deleteProperty(localStorage, key),
  })
  runInNewContext(FORGET_SITE_STARTS, { localStorage })
  assert.deepEqual(Object.keys(localStorage), Object.keys(kept).slice(4))
})

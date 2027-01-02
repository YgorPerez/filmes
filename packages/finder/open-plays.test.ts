// A play whose page died with no end to tell (#6328): told at the next opening,
// and never of a page that is still there.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { noLocks, pageLocks, realLocks } from './page-locks.fixture.ts'
import {
  expireStarts,
  forgetSiteStarts,
  forgetStarts,
  startsOf,
  tellStartsBefore,
} from './pending-starts.ts'
import type { StartReport } from './playback-start.ts'
import { sendWebStart, startId, startOutbox } from './playback-start-report.ts'

type Told = { url: string; body: string; headers: Headers }
const settled = () => new Promise((done) => setImmediate(done))

/** One browser, with Vera's profile open. */
function browser(t: TestContext) {
  // A refused report waits a minute for its next try, which no test is for.
  t.mock.timers.reset()
  t.mock.timers.enable({ apis: ['setTimeout'] })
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
  const dataset = { access: 'conta-1', profile: 'vera' }
  Object.assign(globalThis, { document: { documentElement: { dataset } } })
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document')
    if (real) Object.defineProperty(globalThis, 'localStorage', real)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    realLocks()
  })
  const told: Told[] = []
  const server = { status: 204 }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    told.push({
      url,
      body: init.body as string,
      headers: new Headers(init.headers),
    })
    return new Response(null, { status: server.status })
  })
  t.mock.method(console, 'warn', () => undefined)
  const page = pageLocks()
  /** Another page of this browser, in `person`'s profile. */
  function opens(person = 'vera', casa = false) {
    const it = page()
    it.open()
    dataset.profile = person
    startsOf(person, storage, casa)
    return it
  }
  const marks = () => [...stored.keys()].filter((key) => key.endsWith('.open'))
  const cuts = () =>
    told.flatMap(({ body }) => {
      const { cut } = JSON.parse(body) as { cut?: { id: string } }
      return cut ? [cut.id] : []
    })
  return { stored, storage, dataset, told, server, opens, marks, cuts }
}

async function plays(send = sendWebStart()) {
  const id = startId()
  const closes = send.open(id)
  await settled()
  return { id, closes }
}
const report = (id: string): StartReport => ({
  id,
  sample: 'real',
  mode: 'computer',
  events: [],
  timeline: {
    day: new Date().toISOString().slice(0, 10),
    entries: [{ type: 'playing', at: 3, order: 1 }],
  },
})

void test('the next opening tells once that a page died in the middle of a play', async (t) => {
  const { opens, told, marks, cuts } = browser(t)
  const died = opens()
  const { id } = await plays()
  assert.equal(marks().length, 1)
  assert.equal(told.length, 0)
  died.dies()
  opens()
  await settled()
  assert.deepEqual(cuts(), [id])
  assert.deepEqual(marks(), [])
  const [{ url, body, headers }] = told as [Told]
  // The code and nothing else: nobody knows when.
  assert.equal(body, JSON.stringify({ cut: { id } }))
  assert.equal(url, '/api/tv/desfecho')
  assert.equal(headers.get('x-finder-profile'), 'vera')
  assert.equal(headers.get('x-finder-access'), 'conta-1')
  opens()
  sendWebStart()
  await settled()
  assert.equal(told.length, 1)
})

void test('of several tabs only the one that died is told', async (t) => {
  const { opens, marks, cuts } = browser(t)
  opens()
  const alive = await plays()
  const died = opens()
  const dead = await plays()
  opens()
  const other = await plays()
  died.dies()
  // Two openings at once, and a player beside each.
  for (let i = 0; i < 2; i++) {
    opens()
    sendWebStart()
  }
  await settled()
  assert.deepEqual([...new Set(cuts())], [dead.id])
  assert.equal(marks().length, 2)
  alive.closes()
  other.closes()
  await settled()
  opens()
  await settled()
  assert.deepEqual([...new Set(cuts())], [dead.id])
  assert.deepEqual(marks(), [])
})

void test('a play that ended, or went to another device, leaves nothing', async (t) => {
  const { opens, marks, told } = browser(t)
  const page = opens()
  const { closes } = await plays()
  closes()
  assert.deepEqual(marks(), [])
  // One over before the browser gave the lock.
  sendWebStart().open(startId())()
  await settled()
  assert.deepEqual(marks(), [])
  page.dies()
  opens()
  await settled()
  assert.deepEqual(told, [])
})

void test('the last report goes before the cut, which waits while it cannot', async (t) => {
  const { opens, server, storage, told, cuts, marks } = browser(t)
  const died = opens()
  const { id } = await plays()
  startOutbox('site', async () => false, storage).keep(report(id))
  died.dies()
  server.status = 503
  opens()
  await sendWebStart().resumed
  await settled()
  assert.deepEqual(cuts(), [])
  assert.equal(marks().length, 1)
  server.status = 204
  told.length = 0
  opens()
  sendWebStart()
  await settled()
  assert.equal(told.length, 2)
  assert.ok(told[0]?.body.startsWith('{"start"'))
  assert.deepEqual(cuts(), [id])
})

void test('a browser with no Web Locks keeps nothing and tells nothing', async (t) => {
  const { opens, marks, told } = browser(t)
  opens()
  noLocks()
  const { closes } = await plays()
  assert.deepEqual(marks(), [])
  closes()
  // Nor does it tell of what it cannot check.
  realLocks()
  const died = opens()
  await plays()
  died.dies()
  noLocks()
  startsOf('vera', localStorage, false)
  await settled()
  assert.deepEqual(told, [])
})

void test('a server that does not know it leaves the mark for later, for seven days', async (t) => {
  const { opens, server, storage, stored, marks, cuts } = browser(t)
  const died = opens()
  await plays()
  died.dies()
  server.status = 400
  opens()
  await settled()
  assert.equal(cuts().length, 1)
  const [key] = marks()
  const week = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)
  expireStarts(storage)
  assert.equal(marks().length, 1)
  stored.set(key!, stored.get(key!)!.replace(today, week))
  expireStarts(storage)
  assert.deepEqual(marks(), [])
})

void test('another profile, or another login, deletes it unsent', async (t) => {
  for (const next of [
    { access: 'conta-1', person: 'iara' },
    { access: 'conta-2', person: 'vera' },
  ]) {
    const { opens, dataset, marks, told } = browser(t)
    const died = opens()
    await plays()
    died.dies()
    dataset.access = next.access
    opens(next.person)
    sendWebStart()
    await settled()
    assert.deepEqual(marks(), [])
    assert.deepEqual(told, [])
    dataset.access = 'conta-1'
    t.mock.restoreAll()
  }
})

void test('signing out, and a change of profile, try it once by the access that ends', async (t) => {
  for (const ends of [
    forgetSiteStarts,
    (storage: Storage) => tellStartsBefore('iara', storage),
  ]) {
    const { opens, server, storage, told, marks, cuts } = browser(t)
    const died = opens()
    const dead = await plays()
    died.dies()
    // The opening could not tell it.
    server.status = 503
    opens()
    await settled()
    assert.equal(marks().length, 1)
    server.status = 204
    told.length = 0
    await ends(storage as unknown as Storage)
    assert.deepEqual(cuts(), [dead.id])
    assert.deepEqual(marks(), [])
    t.mock.restoreAll()
  }
})

void test('signing out with a film on in another tab does not call it cut off', async (t) => {
  const { opens, storage, marks, cuts } = browser(t)
  opens()
  await plays()
  opens()
  await forgetSiteStarts(storage)
  assert.deepEqual(cuts(), [])
  assert.deepEqual(marks(), [])
})

void test('a player left open by a login that ended marks nothing more', async (t) => {
  const { opens, storage, marks } = browser(t)
  opens()
  const old = sendWebStart()
  forgetStarts(['site'], storage)
  await plays(old)
  assert.deepEqual(marks(), [])
})

void test('on a Casa’s browser the next profile’s page tells it by the Casa', async (t) => {
  const { opens, told, cuts } = browser(t)
  const died = opens('ana', true)
  const { id } = await plays(sendWebStart({ shared: true }))
  died.dies()
  opens('bia', true)
  await settled()
  assert.deepEqual(cuts(), [id])
  assert.equal(told[0]?.url, '/api/casa/desfecho')
  assert.equal(told[0]?.headers.get('x-finder-profile'), null)
})

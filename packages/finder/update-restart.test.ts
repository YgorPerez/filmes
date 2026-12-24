import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  goesOut,
  losesNothing,
  staysOpen,
  updateRestarts,
  type Kept,
  type UpdateState,
} from './update-restart.ts'

/** The app of an APK, over what the device keeps from one start to the next. */
function app(
  kept: Kept,
  start: Partial<UpdateState> = {},
  { apk = 1109, online = true, broken = false } = {},
) {
  let state: UpdateState = { looking: true, ...start }
  let link = false
  const listeners = new Set<() => void>()
  const restarted: (string | undefined)[] = []
  const restarts = updateRestarts({
    updates: {
      state: () => state,
      listen(listener) {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
      restart: async () => {
        if (broken) throw new Error('No launchable update')
        restarted.push(state.waiting)
      },
    },
    kept: {
      read: async () => ({ ...kept }),
      write: async (next) => void Object.assign(kept, next),
    },
    apk: async () => apk,
    online: () => online,
    linked: () => link,
  })
  return {
    restarted,
    restarts,
    linkComes: () => (link = true),
    now(next: UpdateState) {
      state = next
      for (const listener of listeners) listener()
    },
  }
}

const settled = () => new Promise((resolve) => setImmediate(resolve))

/** Whether `opening` let her pages open yet. */
async function opened(opening: Promise<unknown>) {
  let open = false
  void opening.then(() => (open = true))
  await settled()
  return () => open
}

const SAFE = { safe: async () => true }

void test('A new APK starts on the newer JavaScript before her pages, once', async () => {
  const kept: Kept = { apk: '1108' }
  const first = app(kept)
  const open = await opened(first.restarts.opening(60_000))
  assert.equal(open(), false)
  first.now({ looking: true, waiting: 'b' })
  await settled()
  assert.deepEqual(first.restarted, ['b'])
  assert.equal(open(), false, 'the old pages never show')
  // The same start, on the new JavaScript: nothing to look for again.
  const second = app(kept, { looking: false })
  await second.restarts.opening(60_000)
  assert.deepEqual(second.restarted, [])
})

void test('A new APK with the newest JavaScript opens when the site says so', async () => {
  const first = app({})
  const open = await opened(first.restarts.opening(60_000))
  assert.equal(open(), false)
  first.now({ looking: false })
  await settled()
  assert.equal(open(), true)
  assert.deepEqual(first.restarted, [])
})

void test('A new APK opens at once with no connection', async () => {
  const kept: Kept = {}
  const first = app(kept, {}, { online: false })
  await first.restarts.opening(60_000)
  assert.deepEqual(first.restarted, [])
  assert.equal(kept.apk, '1109')
})

void test('A slow site holds the first start up to the limit; what comes later waits', async () => {
  const first = app({})
  await first.restarts.opening(5)
  first.now({ looking: false, waiting: 'b' })
  await settled()
  assert.deepEqual(first.restarted, [], 'never in the middle of a use')
  assert.equal(await first.restarts.cameBack(SAFE), true)
  assert.deepEqual(first.restarted, ['b'])
})

void test('An APK that ran before opens without waiting for the site', async () => {
  const later = app({ apk: '1109' })
  await later.restarts.opening(60_000)
  assert.deepEqual(later.restarted, [])
})

void test('An update that did not start is not tried again by itself', async () => {
  const kept: Kept = { apk: '1109', tried: 'b' }
  const fallen = app(kept, { looking: false, waiting: 'b' })
  assert.equal(await fallen.restarts.cameBack(SAFE), false)
  const newApk = app({ tried: 'b' }, { looking: false, waiting: 'b' })
  await newApk.restarts.opening(60_000)
  assert.deepEqual([...fallen.restarted, ...newApk.restarted], [])
  // The one that fixes it is.
  fallen.now({ looking: false, waiting: 'c' })
  assert.equal(await fallen.restarts.cameBack(SAFE), true)
  assert.deepEqual(fallen.restarted, ['c'])
})

void test('A restart that Android refuses opens her pages', async () => {
  const first = app({}, { looking: false, waiting: 'b' }, { broken: true })
  await first.restarts.opening(60_000)
  assert.equal(await first.restarts.cameBack(SAFE), false)
})

void test('Coming back while something would be lost keeps the update for later', async () => {
  const back = app({ apk: '1109' }, { looking: false, waiting: 'b' })
  assert.equal(await back.restarts.cameBack({ safe: async () => false }), false)
  assert.deepEqual(back.restarted, [])
  assert.equal(await back.restarts.cameBack(SAFE), true)
})

void test('Coming back from the player, the scanner or the browser is not having been away', async () => {
  const back = app({ apk: '1109' }, { looking: false, waiting: 'b' })
  goesOut()
  assert.equal(await back.restarts.cameBack(SAFE), false)
  assert.equal(await back.restarts.cameBack(SAFE), true)
})

void test('A link that opened the app, or arrives meanwhile, is never lost to a restart', async () => {
  const back = app({ apk: '1109' }, { looking: false, waiting: 'b' })
  const coming = back.restarts.cameBack({
    safe: async () => {
      back.linkComes()
      return true
    },
  })
  assert.equal(await coming, false)
  // One that came while the new APK was opening is not in the restarted app.
  const first = app({}, { looking: true })
  const open = await opened(first.restarts.opening(60_000))
  first.linkComes()
  first.now({ looking: false, waiting: 'b' })
  await settled()
  assert.equal(open(), true)
  assert.deepEqual(first.restarted, [])
})

void test('Coming back with no update does not ask the device', async () => {
  const back = app({ apk: '1109' }, { looking: false })
  const safe = () => assert.fail()
  assert.equal(await back.restarts.cameBack({ safe }), false)
})

void test('Only a page she loses nothing by leaving lets the app restart', () => {
  for (const page of [
    { kind: 'shelf' },
    { kind: 'profiles' },
    { kind: 'menu' },
    { kind: 'about' },
  ])
    assert.equal(losesNothing(page), true, page.kind)
  for (const page of [
    { kind: 'shelf', film: { id: 'tt9000102' } },
    { kind: 'shelf', search: { query: 'a' } },
    { kind: 'shelf', pending: () => undefined },
    { kind: 'start' },
    { kind: 'ask' },
    { kind: 'pair' },
    { kind: 'you' },
    { kind: 'session' },
  ])
    assert.equal(losesNothing(page), false, page.kind)
})

// The last one: the sheet stays open for the rest of the process.
void test('A report she may be writing holds the update until the next start', async () => {
  const back = app({ apk: '1109' }, { looking: false, waiting: 'b' })
  staysOpen()
  goesOut()
  assert.equal(await back.restarts.cameBack(SAFE), false)
  assert.equal(await back.restarts.cameBack(SAFE), false)
})

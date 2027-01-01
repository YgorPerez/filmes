// @vitest-environment happy-dom
import { IDBFactory, IDBObjectStore as FakeStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { forgetFiles } from '@filmes/finder/forget-links'
import { latestCode, playbackCodes } from '@filmes/finder/playback-code'

const first = 'a'.repeat(32)
const next = 'b'.repeat(32)
const fresh = 'c'.repeat(32)
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('a restart recovers only this profile’s latest play until logout or seven days', async () => {
  const { rememberCode } = playbackCodes()
  rememberCode(first, 'one')
  expect((await latestCode('one'))?.code).toBe(first)
  expect(await latestCode('two')).toBeUndefined()
  rememberCode(next, 'one')
  await latestCode('one')
  vi.setSystemTime(Date.now() + 7 * 86400000 - 1)
  rememberCode(first, 'two')
  expect((await latestCode('one'))?.code).toBe(next)
  vi.setSystemTime(Date.now() + 1)
  expect(await latestCode('one')).toBeUndefined()
  expect((await latestCode('two'))?.code).toBe(first)
  await forgetFiles(localStorage)
  expect(await latestCode('two')).toBeUndefined()
  playbackCodes().rememberCode('https://invalid.example/title', 'one')
  expect(await latestCode('one')).toBeUndefined()
})

test('a read for another profile cannot prune a play committed a millisecond later', async () => {
  vi.resetModules()
  const other = await import('@filmes/finder/playback-code')
  const player = playbackCodes()
  player.rememberCode(first, 'one')
  const reading = latestCode('missing')
  vi.setSystemTime(Date.now() + 1)
  other.playbackCodes().rememberCode(next, 'two')
  await other.latestCode('two')
  expect(await reading).toBeUndefined()
  expect((await latestCode('two'))?.code).toBe(next)
  expect((await latestCode('one'))?.code).toBe(first)
})

test.each(['picker', 'Cast update', 'logout'] as const)(
  'a delayed %s cannot replace the next play',
  async (action) => {
    const player = playbackCodes()
    player.rememberCode(first, 'one')
    const confirm = player.pendingChoice('one')
    if (action === 'logout') await forgetFiles(localStorage)
    playbackCodes().rememberCode(fresh, 'one')
    if (action === 'picker') confirm(next)
    else if (action === 'Cast update') player.advanceCode('one', first, next)
    else player.rememberCode(next, 'one')
    expect((await latestCode('one'))?.code).toBe(fresh)
  },
)

// Inspect committed data without triggering a diagnostic read or cleanup.
async function disk() {
  return new Promise<string>((resolve, reject) => {
    const opening = indexedDB.open('finder:playback-code')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const read = db.transaction('codes').objectStore('codes').getAll()
      read.onsuccess = () =>
        resolve(JSON.stringify(read.result) + JSON.stringify(localStorage))
      read.onerror = () => reject(read.error)
      db.close()
    }
  })
}
test('replacing a play leaves no previous code at commit, even if the tab closes immediately', async () => {
  const player = playbackCodes()
  player.rememberCode(first, 'one')
  await latestCode('one')
  const committed = Promise.withResolvers<void>()
  const spy = vi.spyOn(FakeStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    ...args
  ) {
    this.transaction.addEventListener('complete', () => committed.resolve())
    spy.mockRestore()
    return this.put(...args)
  })
  player.rememberCode(next, 'one')
  await committed.promise
  const stored = await disk()
  expect(stored).toContain(next)
  expect(stored).not.toContain(first)
})

test('logout during a write removes the code even without a subsequent read', async () => {
  vi.resetModules()
  const other = await import('@filmes/finder/forget-links')
  const player = playbackCodes()
  const signedOut = Promise.withResolvers<void>()
  const spy = vi
    .spyOn(FakeStore.prototype, 'put')
    .mockImplementationOnce(function (this: IDBObjectStore, ...args) {
      signedOut.resolve(other.forgetFiles(localStorage))
      spy.mockRestore()
      return this.put(...args)
    })
  player.rememberCode(first, 'one')
  await signedOut.promise
  expect(await disk()).not.toContain(first)
})

test('a full localStorage cannot preserve a code or let a delayed write restore it after logout', async () => {
  const old = playbackCodes()
  old.rememberCode(first, 'one')
  expect((await latestCode('one'))?.code).toBe(first)
  const real = localStorage
  const quota = vi.fn<Storage['setItem']>(() => {
    throw new DOMException('', 'QuotaExceededError')
  })
  vi.stubGlobal('localStorage', {
    getItem: real.getItem.bind(real),
    removeItem: real.removeItem.bind(real),
    setItem: quota,
  })
  await forgetFiles(localStorage)
  expect(await disk()).not.toContain(first)
  old.rememberCode(next, 'one')
  expect(await latestCode('one')).toBeUndefined()
  vi.stubGlobal('localStorage', real)
  playbackCodes().rememberCode(fresh, 'one')
  old.rememberCode(next, 'one')
  expect((await latestCode('one'))?.code).toBe(fresh)
})

test('reopening after seven days removes the expired entry from disk', async () => {
  playbackCodes().rememberCode(first, 'one')
  expect((await latestCode('one'))?.code).toBe(first)
  vi.setSystemTime(Date.now() + 7 * 86400000)
  vi.resetModules()
  const reopened = await import('@filmes/finder/playback-code')
  expect(await reopened.latestCode('one')).toBeUndefined()
  expect(await disk()).not.toContain(first)
})

test.each([0, 1])(
  'the newer start wins when the older tab writes last (%i ms apart)',
  async (gap) => {
    vi.resetModules()
    const other = await import('@filmes/finder/playback-code')
    const slow = playbackCodes()
    const fast = other.playbackCodes()
    // Keep the first tab busy while the second opens its own transaction.
    const queued = Promise.all(
      Array.from({ length: 5 }, () => latestCode('missing')),
    )
    slow.rememberCode(first, 'one')
    vi.setSystemTime(Date.now() + gap)
    fast.rememberCode(next, 'one')
    expect((await other.latestCode('one'))?.code).toBe(next)
    await queued
    expect((await latestCode('one'))?.code).toBe(next)
    expect(await disk()).not.toContain(first)
  },
)

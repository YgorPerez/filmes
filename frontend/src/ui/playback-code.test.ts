// @vitest-environment happy-dom
import { IDBFactory, IDBObjectStore as FakeStore } from 'fake-indexeddb'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { forgetFiles } from '@filmes/finder/forget-links'
import {
  CODE_CHANGED,
  latestCode,
  playbackCodes,
} from '@filmes/finder/playback-code'
import { PlaybackDiagnostic } from './finder-settings'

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

test.each(['play', 'Cast at quota'] as const)(
  'logout during a %s write removes the code even without a subsequent read',
  async (mode) => {
    vi.resetModules()
    const other = await import('@filmes/finder/forget-links')
    const player = playbackCodes()
    const confirm =
      mode === 'Cast at quota' ? player.pendingChoice('one') : undefined
    if (confirm) {
      await latestCode('one')
      fullStorage()
    }
    const signedOut = Promise.withResolvers<void>()
    const spy = vi
      .spyOn(FakeStore.prototype, 'put')
      .mockImplementationOnce(function (this: IDBObjectStore, ...args) {
        signedOut.resolve(other.forgetFiles(localStorage))
        spy.mockRestore()
        return this.put(...args)
      })
    if (confirm) confirm(first)
    else player.rememberCode(first, 'one')
    await signedOut.promise
    expect(await disk()).not.toContain(first)
  },
)

function fullStorage() {
  const real = localStorage
  const quota = vi.fn<Storage['setItem']>(() => {
    throw new DOMException('', 'QuotaExceededError')
  })
  vi.stubGlobal('localStorage', {
    getItem: real.getItem.bind(real),
    removeItem: real.removeItem.bind(real),
    setItem: quota,
  })
  return real
}

test('a full localStorage cannot preserve a code or let a delayed write restore it after logout', async () => {
  const old = playbackCodes()
  old.rememberCode(first, 'one')
  expect((await latestCode('one'))?.code).toBe(first)
  const real = fullStorage()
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

test('an overlapping reservation cannot publish the older code when both tabs read the same counter', async () => {
  vi.resetModules()
  const other = await import('@filmes/finder/playback-code')
  const a = playbackCodes()
  const b = other.playbackCodes()
  const real = localStorage
  let interrupted = false
  function interrupt() {
    if (interrupted) return
    interrupted = true
    b.rememberCode(next, 'one')
  }
  vi.stubGlobal('localStorage', {
    getItem(key: string) {
      const value = real.getItem(key)
      if (key.endsWith(':order')) interrupt()
      return value
    },
    setItem: real.setItem.bind(real),
    removeItem: real.removeItem.bind(real),
  })
  const open = indexedDB.open.bind(indexedDB)
  vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
    interrupt()
    return open(...args)
  })
  a.rememberCode(first, 'one')
  await other.latestCode('one')
  expect(interrupted).toBe(true)
  expect((await latestCode('one'))?.code).toBe(next)
})

test.each(['confirm', 'logout', 'new play', 'cancel'] as const)(
  'Cast with localStorage full and IndexedDB available: %s',
  async (action) => {
    vi.resetModules()
    const other = await import('@filmes/finder/forget-links')
    const player = playbackCodes()
    player.rememberCode(first, 'one')
    expect((await latestCode('one'))?.code).toBe(first)
    fullStorage()
    const confirm = player.pendingChoice('one')
    if (action === 'new play') player.rememberCode(fresh, 'one')
    if (action === 'cancel') confirm()
    confirm(next)
    if (action === 'logout') await other.forgetFiles(localStorage)
    const expected = {
      confirm: next,
      logout: undefined,
      'new play': fresh,
      cancel: first,
    }
    expect((await latestCode('one'))?.code).toBe(expected[action])
    expect((await disk()).includes(next)).toBe(action === 'confirm')
  },
)

test('indistinguishable starts from different tabs hide both codes until a newer play', async () => {
  vi.resetModules()
  const other = await import('@filmes/finder/playback-code')
  vi.spyOn(performance, 'now').mockReturnValue(42)
  const a = playbackCodes()
  const b = other.playbackCodes()
  a.rememberCode(first, 'one')
  b.rememberCode(next, 'one')
  expect(await latestCode('one')).toBeUndefined()
  const stored = await disk()
  expect(stored).not.toContain(first)
  expect(stored).not.toContain(next)
  vi.setSystemTime(Date.now() + 1)
  a.rememberCode(fresh, 'one')
  expect((await latestCode('one'))?.code).toBe(fresh)
})

test('a profile saved before transactional Cast reservations survives the upgrade', async () => {
  const player = playbackCodes()
  const key = 'finder:playback-code'
  await latestCode('one')
  await new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open(key)
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const tx = db.transaction('codes', 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.objectStore('codes').put(
        [
          {
            profile: 'one',
            code: first,
            generation: localStorage.getItem(key + ':generation'),
            expires: Date.now() + 10000,
            order: 1,
          },
        ],
        key,
      )
      db.close()
    }
  })
  expect((await latestCode('one'))?.code).toBe(first)
  player.pendingChoice('one')(next)
  expect((await latestCode('one'))?.code).toBe(next)
})

test.each([
  { which: 'same', theirs: 'one', mine: fresh },
  { which: 'other', theirs: 'two', mine: next },
])(
  'a picker opened in another tab, of the $which profile, leaves the one that connects its code',
  async ({ theirs, mine }) => {
    vi.resetModules()
    const other = await import('@filmes/finder/playback-code')
    const a = playbackCodes()
    const b = other.playbackCodes()
    a.rememberCode(first, 'one')
    vi.setSystemTime(Date.now() + 1)
    const confirmA = a.pendingChoice('one')
    vi.setSystemTime(Date.now() + 1)
    const confirmB = b.pendingChoice(theirs)
    await other.latestCode('one')
    vi.setSystemTime(Date.now() + 1)
    confirmA(next)
    expect((await latestCode('one'))?.code).toBe(next)
    vi.setSystemTime(Date.now() + 1)
    confirmB(fresh)
    expect((await other.latestCode(theirs))?.code).toBe(fresh)
    expect((await latestCode('one'))?.code).toBe(mine)
  },
)

test('the next episode of a Cast leaves a picker open in another tab its code', async () => {
  vi.resetModules()
  const other = await import('@filmes/finder/playback-code')
  const casting = playbackCodes()
  casting.rememberCode(first, 'one')
  vi.setSystemTime(Date.now() + 1)
  const confirm = other.playbackCodes().pendingChoice('one')
  await other.latestCode('one')
  vi.setSystemTime(Date.now() + 1)
  casting.advanceCode('one', first, next)
  expect((await latestCode('one'))?.code).toBe(next)
  vi.setSystemTime(Date.now() + 1)
  confirm(fresh)
  expect((await latestCode('one'))?.code).toBe(fresh)
})

test.each([
  { failures: 1, others: first },
  // Nothing can be written: nobody's code is known to be the latest.
  { failures: Infinity, others: undefined },
])(
  'with no space for a new code ($failures writes fail), the older one is not the latest',
  async ({ failures, others }) => {
    const player = playbackCodes()
    player.rememberCode(first, 'one')
    player.rememberCode(first, 'two')
    expect((await latestCode('one'))?.code).toBe(first)
    vi.setSystemTime(Date.now() + 1)
    let left = failures
    const spy = vi.spyOn(FakeStore.prototype, 'put').mockImplementation(() => {
      if (--left < 1) spy.mockRestore()
      throw new DOMException('', 'QuotaExceededError')
    })
    player.rememberCode(next, 'one')
    await vi.waitFor(async () =>
      expect(await latestCode('one')).toBeUndefined(),
    )
    expect((await latestCode('two'))?.code).toBe(others)
  },
)

test('this tab hears that its own code changed, as the others do', async () => {
  const heard = vi.fn<() => void>()
  addEventListener(CODE_CHANGED, heard)
  onTestFinished(() => removeEventListener(CODE_CHANGED, heard))
  const player = playbackCodes()
  player.rememberCode(first, 'one')
  await latestCode('one')
  await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce())
  player.advanceCode('one', first, next)
  await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2))
  expect((await latestCode('one'))?.code).toBe(next)
})

test('a browser that never opens its database does not hold the logout', async () => {
  const player = playbackCodes()
  player.rememberCode(first, 'one')
  expect((await latestCode('one'))?.code).toBe(first)
  const open = vi
    .spyOn(indexedDB, 'open')
    .mockReturnValue({} as IDBOpenDBRequest)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const left = vi.fn<() => void>()
  void forgetFiles(localStorage).then(left)
  await vi.advanceTimersByTimeAsync(1000)
  expect(left).toHaveBeenCalledOnce()
  open.mockRestore()
  // The key went first, so what stayed on the disk is nobody's code.
  expect(await latestCode('one')).toBeUndefined()
})

test('the settings left open show the code of the next episode this tab sent', async () => {
  onTestFinished(cleanup)
  const player = playbackCodes()
  player.rememberCode(first, 'one')
  render(createElement(PlaybackDiagnostic, { person: 'one' }))
  expect(await screen.findByText(first)).toBeTruthy()
  player.advanceCode('one', first, next)
  expect(await screen.findByText(next)).toBeTruthy()
  expect(screen.queryByText(first)).toBeNull()
})

test.each([
  { act: 'confirms', code: next },
  { act: 'closes it', code: undefined },
  { act: 'plays another before it', code: next },
])(
  'with no space to reserve a Cast window, she $act',
  async ({ act, code }) => {
    const player = playbackCodes()
    player.rememberCode(first, 'one')
    expect((await latestCode('one'))?.code).toBe(first)
    vi.setSystemTime(Date.now() + 1)
    const spy = vi.spyOn(FakeStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('', 'QuotaExceededError')
    })
    const confirm = player.pendingChoice('one')
    expect((await latestCode('one'))?.code).toBe(first)
    if (act === 'plays another before it') {
      spy.mockRestore()
      vi.setSystemTime(Date.now() + 1)
      player.rememberCode(fresh, 'one')
      vi.setSystemTime(Date.now() + 1)
    }
    confirm(code)
    const left = { confirms: undefined, 'closes it': first }
    await vi.waitFor(async () =>
      expect((await latestCode('one'))?.code).toBe(
        act === 'plays another before it'
          ? fresh
          : left[act as keyof typeof left],
      ),
    )
  },
)

test('a Cast window that found no space to reserve still keeps its code once there is some', async () => {
  const player = playbackCodes()
  player.rememberCode(first, 'one')
  await latestCode('one')
  vi.setSystemTime(Date.now() + 1)
  const spy = vi.spyOn(FakeStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('', 'QuotaExceededError')
  })
  const confirm = player.pendingChoice('one')
  await latestCode('one')
  spy.mockRestore()
  vi.setSystemTime(Date.now() + 1)
  confirm(next)
  expect((await latestCode('one'))?.code).toBe(next)
})

import { expect, test, vi } from 'vite-plus/test'
import { forgetFiles } from '@filmes/finder/forget-links'
import {
  advanceCode,
  latestCode,
  pendingChoice,
  rememberCode,
} from '@filmes/finder/playback-code'

const first = 'a'.repeat(32)
const next = 'b'.repeat(32)

test('a restart recovers only this profile’s latest play until logout or seven days', () => {
  const disk = new Map<string, string>()
  const mount = () =>
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => disk.get(key) ?? null,
      setItem: (key: string, value: string) => disk.set(key, value),
      removeItem: (key: string) => disk.delete(key),
    })
  vi.useFakeTimers()
  try {
    mount()
    rememberCode(first, 'one')
    mount()
    expect(latestCode('one')?.code).toBe(first)
    expect(latestCode('two')).toBeUndefined()
    rememberCode(next, 'one')
    expect([...disk.values()].join()).not.toContain(first)
    vi.advanceTimersByTime(7 * 86400000 - 1)
    rememberCode(first, 'two')
    expect(latestCode('one')?.code).toBe(next)
    vi.advanceTimersByTime(1)
    expect(latestCode('one')).toBeUndefined()
    expect(latestCode('two')?.code).toBe(first)
    forgetFiles(localStorage)
    expect(latestCode('two')).toBeUndefined()
    rememberCode('https://invalid.example/title', 'one')
    expect(latestCode('one')).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test.each(['write', 'Cast update', 'picker', 'prune', 'remove'] as const)(
  'another tab signs out and starts a new play during a stale %s',
  (action) => {
    const disk = new Map<string, string>()
    let interrupt = () => {}
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => disk.get(key) ?? null,
      setItem(key: string, value: string) {
        interrupt()
        disk.set(key, value)
      },
      removeItem(key: string) {
        if (action === 'remove') interrupt()
        disk.delete(key)
      },
    })
    vi.useFakeTimers()
    try {
      rememberCode(first, 'one')
      vi.advanceTimersByTime(1)
      if (action !== 'remove') rememberCode(next, 'two')
      if (action === 'prune' || action === 'remove')
        vi.advanceTimersByTime(7 * 86400000 - 1)
      const confirm = action === 'picker' ? pendingChoice('one') : undefined
      const fresh = 'c'.repeat(32)
      interrupt = () => {
        interrupt = () => {}
        forgetFiles(localStorage)
        rememberCode(fresh, 'one')
      }
      let recovered: ReturnType<typeof latestCode>
      if (confirm) confirm(next)
      else if (action === 'Cast update') advanceCode('one', first, next)
      else if (action === 'write') rememberCode(next, 'one')
      else recovered = latestCode('two')
      expect(recovered).toBeUndefined()
      expect(latestCode('one')?.code).toBe(fresh)
      expect(latestCode('two')).toBeUndefined()
      expect([...disk.values()].join()).not.toContain(next)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  },
)

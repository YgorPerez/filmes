import { expect, test, vi } from 'vite-plus/test'
import { forgetFiles } from '@filmes/finder/forget-links'
import { latestCode, playbackCodes } from '@filmes/finder/playback-code'

const first = 'a'.repeat(32)
const next = 'b'.repeat(32)

test('a restart recovers only this profile’s latest play until logout or seven days', () => {
  const disk = new Map<string, string>()
  const mount = () =>
    vi.stubGlobal('localStorage', {
      get length() {
        return disk.size
      },
      key: (index: number) => [...disk.keys()][index] ?? null,
      getItem: (key: string) => disk.get(key) ?? null,
      setItem: (key: string, value: string) => disk.set(key, value),
      removeItem: (key: string) => disk.delete(key),
    })
  vi.useFakeTimers()
  try {
    mount()
    const { rememberCode } = playbackCodes()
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
    playbackCodes().rememberCode('https://invalid.example/title', 'one')
    expect(latestCode('one')).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test.each([
  ['write', true],
  ['Cast update', true],
  ['picker', true],
  ['prune', true],
  ['remove', true],
  ['Cast update', false],
  ['picker', false],
  ['prune', false],
  ['remove', false],
] as const)(
  'another tab starts a new play during a stale %s (logout %s)',
  (action, logout) => {
    const disk = new Map<string, string>()
    let interrupt = () => {}
    vi.stubGlobal('localStorage', {
      get length() {
        return disk.size
      },
      key: (index: number) => [...disk.keys()][index] ?? null,
      getItem: (key: string) => disk.get(key) ?? null,
      setItem(key: string, value: string) {
        interrupt()
        disk.set(key, value)
      },
      removeItem(key: string) {
        if (action === 'remove' || action === 'prune') interrupt()
        disk.delete(key)
      },
    })
    vi.useFakeTimers()
    try {
      const { rememberCode, advanceCode, pendingChoice } = playbackCodes()
      rememberCode(first, 'one')
      vi.advanceTimersByTime(1)
      if (action === 'prune') rememberCode('d'.repeat(32), 'two')
      if (action === 'prune' || action === 'remove')
        vi.advanceTimersByTime(7 * 86400000 - 1)
      const confirm = action === 'picker' ? pendingChoice('one') : undefined
      const fresh = 'c'.repeat(32)
      interrupt = () => {
        interrupt = () => {}
        if (logout) forgetFiles(localStorage)
        playbackCodes().rememberCode(fresh, 'one')
      }
      let recovered: ReturnType<typeof latestCode>
      if (confirm) confirm(next)
      else if (action === 'Cast update') advanceCode('one', first, next)
      else if (action === 'write') rememberCode(next, 'one')
      else recovered = latestCode('missing')
      expect(recovered).toBeUndefined()
      expect(latestCode('one')?.code).toBe(fresh)
      expect(latestCode('two')?.code).toBe(
        !logout && action === 'prune' ? 'd'.repeat(32) : undefined,
      )
      expect([...disk.values()].join()).not.toContain(next)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  },
)

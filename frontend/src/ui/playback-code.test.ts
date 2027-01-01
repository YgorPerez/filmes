import { expect, test, vi } from 'vite-plus/test'
import { forgetFiles } from '@filmes/finder/forget-links'
import { latestCode, rememberCode } from '@filmes/finder/playback-code'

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

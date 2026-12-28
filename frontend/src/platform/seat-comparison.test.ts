import { expect, test, vi } from 'vite-plus/test'
import { compareSeatMaps } from './seat-comparison'

test('only two checks at once, up to four distinct showtimes, with partial results at the deadline', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const calls: string[] = []
    const map = {
      checkedAt: '11:30',
      rows: [],
      screenCenter: 2,
      screenWidth: 5,
    }
    const batch = compareSeatMaps(
      ['a', 'a', 'b', 'c', 'd', 'e'],
      async (id) => {
        calls.push(id)
        if (id === 'a' || id === 'd') return new Promise<never>(() => {})
        return id === 'b' ? map : null
      },
    )
    expect(calls).toEqual(['a', 'b'])
    await vi.advanceTimersByTimeAsync(48_000)
    expect(await batch).toEqual([null, map, null, null])
    expect(calls).toEqual(['a', 'b', 'c', 'd'])
  } finally {
    vi.useRealTimers()
  }
})

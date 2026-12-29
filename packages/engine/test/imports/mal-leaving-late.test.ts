// `mal-leaving-scene.ts`: she disconnects it in the second half of a send.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { leavesAt, requestsOf } from './mal-leaving-scene.ts'
import { skipsPauses } from './no-pauses.ts'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  skipsPauses()
})
afterEach(() => void vi.useRealTimers())

test.each(requestsOf(2))(
  'she disconnects it at request %s of a send',
  async (nth) => {
    await expect(leavesAt(useAnime(), nth)).resolves.toBeUndefined()
  },
)

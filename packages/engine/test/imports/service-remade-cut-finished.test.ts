// Titles that `service-remade-scene.ts` cuts the undo of.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import type { SimklItem } from '../sources/simkl-site.ts'
import { skipsPauses } from './no-pauses.ts'
import { DAYS, endsTheSame, show } from './service-remade-scene.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each<[string, SimklItem]>([
  ['a show on hold', { ...show, status: 'hold' }],
  [
    'a completed show with no days',
    {
      ...show,
      status: 'completed',
      watchedAt: null,
      episodes: DAYS.map(([s, n]) => [s, n, null as never]),
    },
  ],
])('an undo of %s ends the same wherever it is cut', async (_name, was) => {
  await expect(endsTheSame(was)).resolves.toBeUndefined()
})

// Titles that `anilist-remade-scene.ts` cuts the undo of.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { endsTheSame } from './anilist-remade-scene.ts'
import { skipsPauses } from './no-pauses.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each([
  { status: 'DROPPED', score: 87, progress: 5 },
  { status: 'COMPLETED', score: 0, progress: 12 },
] as const)('an undo of %o ends the same wherever it is cut', async (was) => {
  await expect(endsTheSame(was)).resolves.toBeUndefined()
})

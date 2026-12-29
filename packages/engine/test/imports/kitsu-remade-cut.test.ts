// Titles that `kitsu-remade-scene.ts` cuts the undo of.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { endsTheSame } from './kitsu-remade-scene.ts'
import { skipsPauses } from './no-pauses.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const startedAt = '2015-03-04T12:00:00.000Z'

test.each([
  { status: 'planned', progress: 0, ratingTwenty: 15, startedAt },
  { status: 'completed', progress: 4, ratingTwenty: null, startedAt },
] as const)('an undo of %o ends the same wherever it is cut', async (was) => {
  await expect(endsTheSame(was)).resolves.toBeUndefined()
})

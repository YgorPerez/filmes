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
  { status: 'current', progress: 2, ratingTwenty: 15, startedAt },
  { status: 'on_hold', progress: 2, ratingTwenty: 15, startedAt },
] as const)('an undo of %o ends the same wherever it is cut', async (was) => {
  await expect(endsTheSame(was)).resolves.toBeUndefined()
})

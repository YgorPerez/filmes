// Titles that `service-remade-scene.ts` cuts the undo of.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import type { SimklItem } from '../sources/simkl-site.ts'
import { skipsPauses } from './no-pauses.ts'
import { endsTheSame, simklFilm, show } from './service-remade-scene.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each<[string, SimklItem]>([
  ['a show', show],
  ['a film', simklFilm],
])('an undo of %s ends the same wherever it is cut', async (_name, was) => {
  await expect(endsTheSame(was)).resolves.toBeUndefined()
})

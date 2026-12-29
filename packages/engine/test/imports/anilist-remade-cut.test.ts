// Titles that `anilist-remade-scene.ts` cuts the undo of.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { installed } from '../sources/anilist-logins.ts'
import { diesAt } from './anilist-many.ts'
import { endsTheSame, sceneOf, WANTED } from './anilist-remade-scene.ts'
import { cutsAt, untilCut } from './cuts.ts'
import { skipsPauses } from './no-pauses.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each([{ ...WANTED, progress: 0 }] as const)(
  'an undo of %o ends the same wherever it is cut',
  async (was) => {
    await expect(endsTheSame(was)).resolves.toBeUndefined()
  },
)

test('one she makes again while an undo is cut is hers', async () => {
  for (const how of ['lost', 'dies'] as const) {
    let wasCut = true
    let at = 1
    let begun = 0
    for (; wasCut; at++) {
      const scene = await sceneOf(1, 12)
      const { site, films, passes, takesOut, sync, undo, logins } = scene
      const { there } = films[0]!
      await takesOut(WANTED)
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, installed, at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      // The undo had put it there, and did not get to know.
      if (site.of(there)) {
        begun++
        site.remove(there)
      }
      site.put(there, { status: 'PAUSED', progress: 1 })
      const hers = { ...site.of(there)! }
      for (let i = 0; i < 4; i++) {
        for (let hours = 0; hours < 7; hours++) passes()
        await sync()
      }
      expect([how, at, site.of(there)]).toEqual([how, at, hers])
      vi.useRealTimers()
    }
    expect([how, begun > 1]).toEqual([how, true])
  }
})

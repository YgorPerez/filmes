// The play of a file or a height that she picked never goes round without a wait,
// whatever its addons, accounts and links take (#6242).
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import { drawPicked, raceClock, runRace } from '../test/play-races'

let restore = () => {}
beforeAll(() => {
  for (const level of ['info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockReturnValue(undefined)
  restore = raceClock()
})
afterAll(() => {
  restore()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const SEEDS = 500

test.each(['serial', 1, 2, 3] as const)(
  'what she picked never goes round, in series or with 1 to 3 at once (%s)',
  async (mode) => {
    const wrong: string[] = []
    for (let seed = 1; seed <= SEEDS; seed++)
      try {
        const { error } = await runRace(drawPicked(seed), mode)
        if (error === 'never ended')
          wrong.push(`seed ${String(seed)}: ${error}`)
      } catch (error) {
        wrong.push(String(error))
      }
    expect(wrong).toEqual([])
  },
)

// A title that the Finder took out of AniList and that she made again there: an undo leaves it as she made it (#4952).
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { markEpisodes, personRate } from '../../src/index.ts'
import { episodeId } from '../anime-shows.ts'
import { sceneOf, WANTED } from './anilist-remade-scene.ts'
import { skipsPauses } from './no-pauses.ts'
import { person } from './two-services.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const SCORES = [0, 87, 40]
const STATES = [
  ['PLANNING', [0]],
  ['CURRENT', [0, 1, 12]],
  ['PAUSED', [0, 1, 12]],
  ['DROPPED', [0, 1, 12]],
  ['COMPLETED', [12]],
] as const
const allOf = (episodes: number) =>
  STATES.flatMap(([status, all]) =>
    [...new Set(all.map((n) => Math.min(n, episodes)))].flatMap((progress) =>
      SCORES.map((score) => ({ status, progress, score })),
    ),
  )

const FINISHED = { status: 'COMPLETED', progress: 1, score: 87 } as const

test.each([
  ['film', 1, FINISHED, false],
  ['film', 1, FINISHED, true],
  ['show', 12, WANTED, false],
  ['show', 12, WANTED, true],
] as const)(
  'an undo leaves every %s of %i that she made again as %o (synced: %s)',
  async (kind, episodes, was, synced) => {
    const again = allOf(episodes)
    const { site, films, passes, takesOut, sync, undo } = await sceneOf(
      again.length,
      kind === 'show' ? episodes : undefined,
    )
    await takesOut(was)
    for (const [n, is] of again.entries()) site.put(films[n]!.there, is)
    const now = () => films.map(({ there }) => ({ ...site.of(there)! }))
    const hers = now()
    if (synced) await sync()
    expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
    expect(now()).toEqual(hers)
    passes()
    await sync(3)
    expect(now()).toEqual(hers)
  },
)

test.each(['rates', 'marks an episode'])(
  'once she made it again and %s here, the undo takes back only that',
  async (what) => {
    const { site, films, passes, takesOut, sync, undo, run } = await sceneOf(
      1,
      12,
    )
    const { id, there } = films[0]!
    await takesOut(WANTED)
    site.put(there, { status: 'PLANNING' })
    await sync(2)
    passes()
    const rates = what === 'rates'
    if (rates)
      await run(personRate({ person, ratings: [{ film: id, rating: 5 }] }))
    else
      await run(
        markEpisodes({
          person,
          show: id,
          episodes: [episodeId(id, 1, 1)],
          date: '2026-11-19',
        }),
      )
    await sync(2)
    expect(site.of(there)).toMatchObject(
      rates ? { score: 50 } : { progress: 1 },
    )
    passes()
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(there)).toMatchObject({
      status: 'PLANNING',
      progress: 0,
      score: 0,
    })
  },
)

test.each([87, 0])(
  'a planned one that an undo put back with score %i stays planned as she gives it another there',
  async (score) => {
    const { site, films, passes, takesOut, sync, undo } = await sceneOf(1, 12)
    const { there } = films[0]!
    await takesOut({ status: 'PLANNING', score })
    await undo()
    await sync(2)
    passes()
    site.put(there, { score: 40 })
    for (let i = 0; i < 4; i++) {
      await sync()
      expect(site.of(there)).toMatchObject({
        status: 'PLANNING',
        progress: 0,
        score: 40,
      })
    }
  },
)

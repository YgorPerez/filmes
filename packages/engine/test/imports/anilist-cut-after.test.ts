import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { manyFilms } from './anilist-many.ts'

// How an undo on AniList that was cut short ends (#4198), with titles that AniList refuses and with what she changes meanwhile.

/** The points an undo of 30 titles has: before its write, with the write there
 * and nothing kept, and with all but the agreement kept. */
const POINTS = [7, 8, 9, 10, 11, 12, 13, 14]

test.each(POINTS)(
  'the titles that AniList refuses are the only ones that stay (point %i)',
  async (at) => {
    const scene = await manyFilms(useAnime(), { count: 30 })
    const { site, films, undo, ends, passes, dies, now, summary } = scene
    for (const { there } of films.slice(0, 4)) site.refuses.add(there)
    const lives = dies(at)
    await undo().catch(() => null)
    expect(lives()).toBe(true)
    passes(60_000)
    await ends()
    expect(await now()).toEqual({
      '9 9 90 COMPLETED': 4,
      '9 9 63 PLANNING': 26,
    })
    // Her Nota, her watch and the state of each.
    expect((await summary()).undo?.stayed).toBe(12)
  },
)

test.each(POINTS)(
  'what she gives there and here after the cut is hers (point %i)',
  async (at) => {
    const scene = await manyFilms(useAnime(), { count: 30 })
    const { site, films, undo, ends, sync, dies, now, rate, nextDay } = scene
    const lives = dies(at)
    await undo().catch(() => null)
    expect(lives()).toBe(true)
    nextDay()
    site.put(films[0]!.there, { score: 41 })
    await rate(films.slice(1, 2), 3)
    await ends()
    nextDay()
    await sync()
    expect(await now()).toEqual({
      '9 9 63 PLANNING': 28,
      '4 4 41 PLANNING': 1,
      '3 3 30 PLANNING': 1,
    })
  },
)

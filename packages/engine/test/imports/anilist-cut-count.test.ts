import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { manyFilms } from './anilist-many.ts'

// What an undo on AniList says that stayed there (#4198), when it is cut short: at each point of `anilist-cut-later.test.ts`.

/** An undo that leaves a part of each title there, and what it says of it. */
const inPart = async (anime: ReturnType<typeof useAnime>, at: number) => {
  const scene = await manyFilms(anime, { count: 30, isSeen: true })
  const { site, films, undo, ends, passes, dies, now, summary } = scene
  // Four get a newer score of hers, two of them once the undo has read her list,
  // and no day goes away.
  const scores = (some: typeof films) => {
    for (const { there } of some) site.put(there, { score: 41 })
  }
  scores(films.slice(0, 2))
  let looks = 0
  site.beforeAnswer = (what) => {
    if (what === 'Viewer Page' && ++looks === 1) scores(films.slice(2, 4))
  }
  site.emptyDays = 'ignored'
  if (at > 0) {
    const lives = dies(at)
    await undo().catch(() => null)
    expect(lives()).toBe(true)
    passes(60_000)
  }
  await ends()
  return { now: await now(), stayed: (await summary()).undo?.stayed }
}

test.each([7, 9, 11, 13, 14])(
  'an undo cut short counts what stays as the one that is not (point %i)',
  async (at) => {
    const whole = await inPart(useAnime(), 0)
    // The four scores, and the day of each of the 30.
    expect(whole.stayed).toBe(34)
    expect(await inPart(useAnime(), at)).toEqual(whole)
  },
)

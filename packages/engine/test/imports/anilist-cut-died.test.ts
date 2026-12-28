import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { manyFilms } from './anilist-many.ts'

// The process dies in the middle of an undo on AniList (#4198), and what comes next: another try, the syncs of a day in which
// the undo waits, or another connection of hers.

/** What the undo of 60 titles asks the app for, from its first request on. The
 * later ones are in `anilist-cut-died-late.test.ts`, for the time a file may take. */
const POINTS = Array.from({ length: 9 }, (_, i) => i + 4)

test.each(POINTS)('dies at point %i of an undo of 60 titles', async (at) => {
  const { undo, ends, isRight, dies, passes } = await manyFilms(useAnime(), {
    count: 60,
  })
  const lives = dies(at)
  // Nothing of it is told but that it goes on.
  await undo().catch(() => null)
  expect(lives()).toBe(true)
  passes(60_000)
  await ends()
  await isRight()
})

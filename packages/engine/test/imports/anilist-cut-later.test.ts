import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import type { AniListLogins } from '../sources/anilist-logins.ts'
import { aniError } from '../sources/anilist-site.ts'
import { manyFilms } from './anilist-many.ts'

// What comes between an undo on AniList that was cut short and its next try (#4198): the syncs of the hours it waits, and
// another connection of hers. How it ends otherwise is in `anilist-cut-after.test.ts`.

/** The points an undo of 30 titles has: before its write, with the write there
 * and nothing kept, and with all but the agreement kept. */
const POINTS = [7, 8, 9, 10, 11, 12, 13, 14]

test.each(POINTS)(
  'the syncs of the hours that it waits take no restored score (point %i)',
  async (at) => {
    const scene = await manyFilms(useAnime(), { count: 30 })
    const { site, undo, sync, passes, nextDay, now, dies, isRight } = scene
    const { summary } = scene
    const lives = dies(at)
    await undo().catch(() => null)
    expect(lives()).toBe(true)
    // More that end at the first request, until it waits for six hours.
    site.beforeAnswer = () => site.answers.unshift(aniError(400, 'no'))
    for (let i = 0; i < 3; i++) {
      passes(60_000)
      await sync()
    }
    site.beforeAnswer = null
    site.asked.length = 0
    for (let i = 0; i < 3; i++) {
      passes(20 * 60_000)
      await sync()
      for (const is of Object.keys(await now())) expect(is).toMatch(/^9 9 /)
    }
    expect(site.asked).toContain('MediaListCollection')
    expect((await summary()).undo?.running).toBe(true)
    nextDay()
    await sync(2)
    await isRight()
  },
)

test.each(POINTS)(
  'she connects the same account again in the middle of it (point %i)',
  async (at) => {
    const scene = await manyFilms(useAnime(), { count: 30 })
    const { undo, sync, passes, dies, isRight, ends } = scene
    const logins: AniListLogins = scene.logins
    const lives = dies(at)
    await undo().catch(() => null)
    expect(lives()).toBe(true)
    passes(60_000)
    logins.connect('teo')
    await sync()
    passes(60_000)
    await ends()
    await isRight()
  },
)

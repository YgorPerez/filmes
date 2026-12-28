import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { aniError } from '../sources/anilist-site.ts'
import { manyFilms } from './anilist-many.ts'

// An undo on AniList that is cut short (#4198): what it had put back is no edit of hers, whenever it goes on. The process that
// dies in the middle of one is in `anilist-cut-died.test.ts`.

const tooMany = () =>
  aniError(429, 'Too Many Requests.', {}, { 'Retry-After': '120' })

test.each([1, 30])(
  'cut between two batches, no restored score takes the place of her Nota (%i of 30)',
  async (edited) => {
    const { site, undo, ends, isRight } = await manyFilms(useAnime(), {
      count: 30,
      edited,
    })
    let looks = 0
    site.beforeAnswer = (what) => {
      if (what === 'Viewer Page' && ++looks === 2)
        site.answers.unshift(tooMany())
    }
    expect(await undo()).toEqual({ status: 'running' })
    expect(looks).toBe(2)
    await ends()
    await isRight()
  },
)

// The two of the list, and a look and a write for each 25 titles.
test.each(Array.from({ length: 8 }, (_, i) => i + 1))(
  'an undo of 60 titles cut at its request %i',
  async (at) => {
    const { site, undo, ends, isRight } = await manyFilms(useAnime(), {
      count: 60,
    })
    let asked = 0
    site.beforeAnswer = () => {
      if (++asked === at) site.answers.unshift(tooMany())
    }
    expect(await undo()).toEqual({ status: 'running' })
    await ends()
    await isRight()
  },
)

test.each([1, 2, 3])(
  'an undo of 60 titles whose write %i gets there and nobody hears of it',
  async (at) => {
    const { site, undo, ends, isRight } = await manyFilms(useAnime(), {
      count: 60,
    })
    let writes = 0
    site.beforeAnswer = (what) => {
      if (what.startsWith('Save') && ++writes === at)
        site.failsWrite(aniError(400, 'no'), true)
    }
    expect(await undo()).toEqual({ status: 'running' })
    await ends()
    await isRight()
  },
)

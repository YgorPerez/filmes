// Seeds of `anilist-sequences.ts` in which the Finder takes out an entry of hers and the undo puts it there again, or that an
// independent review found: see `anilist-safety.test.ts`.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([10_028, 10_043, 10_069])(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    const { done, back, wrong } = await played(useAnime(), seed)
    expect({ done, back, wrong }).toEqual({ done, back: [], wrong: [] })
  },
)

// Seeds of `anilist-sequences.ts` that once found a mistake: see `anilist-safety.test.ts`.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([103, 127, 213, 243, 1068])(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    const { done, back, wrong } = await played(useAnime(), seed)
    expect({ done, back, wrong }).toEqual({ done, back: [], wrong: [] })
  },
)

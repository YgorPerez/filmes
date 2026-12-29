// Other seeds of `anilist-sequences.ts`: see `anilist-safety.test.ts`.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([1, 1012, 1020])(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    const { done, back, wrong } = await played(useAnime(), seed)
    expect({ done, back, wrong }).toEqual({ done, back: [], wrong: [] })
  },
)

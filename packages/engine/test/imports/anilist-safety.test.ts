// The first seeds of `anilist-sequences.ts`: in two files, for the time each may take.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([0, 1, 2, 3, 4, 103, 120, 1000, 1001, 1004])(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    const { done, ...end } = await played(useAnime(), seed)
    expect({ done, ...end }).toEqual({ done, back: [], wrong: [] })
  },
)

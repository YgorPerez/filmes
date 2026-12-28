// The other seeds of `anilist-sequences.ts`: in two files, for the time each may take.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([5, 6, 7, 8, 9])(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    const { done, ...end } = await played(useAnime(), seed)
    expect({ done, ...end }).toEqual({ done, back: [], left: null, wrong: [] })
  },
)

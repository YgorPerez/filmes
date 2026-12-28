// Seeds of `anilist-sequences.ts`: in five files, for the time each may take. Together they catch each rule of hers when it is
// broken on purpose, so a change to the steps asks for new ones.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([0, 1, 1003, 1012, 1020])(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    const { done, back, wrong } = await played(useAnime(), seed)
    expect({ done, back, wrong }).toEqual({ done, back: [], wrong: [] })
  },
)

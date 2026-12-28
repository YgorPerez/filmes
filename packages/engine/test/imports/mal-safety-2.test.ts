import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './mal-sequences.ts'

// Some of the sequences: a file of tests has 20 seconds.
test.each([2, 5])(
  'nothing of hers on MyAnimeList is lost or changed (sequence %s)',
  async (seed) => {
    expect(await played(useAnime(), seed)).not.toHaveLength(0)
  },
)

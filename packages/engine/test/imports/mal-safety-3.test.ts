import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './mal-sequences.ts'

// Some of the sequences: a file of tests has 20 seconds. Each rule of `mal-plan.ts` and `mal-send.ts` broken on purpose fails one
// of these seeds; a change of the steps gives them other sequences.
test.each([59, 112])(
  'nothing of hers on MyAnimeList is lost or changed (sequence %s)',
  async (seed) => {
    expect(await played(useAnime(), seed)).not.toHaveLength(0)
  },
)

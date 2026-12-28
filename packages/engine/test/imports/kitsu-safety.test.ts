// Seeds of `kitsu-sequences.ts`.
import { expect, test } from 'vite-plus/test'
import { lives, seedsOf } from './kitsu-sequences.ts'

test.each(seedsOf(1))(
  'nothing of hers on Kitsu is lost, and all three settle (seed %i)',
  async (seed) => {
    await expect(lives(seed)).resolves.toBeUndefined()
  },
  60_000,
)

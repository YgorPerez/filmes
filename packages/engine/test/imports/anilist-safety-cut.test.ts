// The random sequences with an undo of more than 25 titles, cut short at a point that the seed says: it ends just as the same
// one does with no cut, in what is there, in the Notas here and in what it says that stayed.
import { expect, test } from 'vite-plus/test'
import { useAnime } from '../anime-shows.ts'
import { played } from './anilist-sequences.ts'

test.each([1, 1012])(
  'an undo cut short is the same one in the end (seed %i)',
  async (seed) => {
    const whole = await played(useAnime(), seed, 0)
    const cut = await played(useAnime(), seed, 6 + (seed % 13))
    expect(cut.done.join()).toMatch(/cut at/)
    expect({ wrong: cut.wrong, undone: cut.undone }).toEqual({
      wrong: [],
      undone: whole.undone,
    })
  },
)

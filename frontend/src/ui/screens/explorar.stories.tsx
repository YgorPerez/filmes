import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { GalleryScreen } from '../gallery'
import { STORY_SENDS } from '../card-marks.fixture'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/explorar`, Explorar's grid (#989) as a Dono reads it: the filters'
// band, the services' row and the posters, with Já vi and Quero ver. The
// phone's and the TV's are in `packages/finder/explore-chips.stories.tsx`.

const option = (id: string, label: string, films: number) => ({
  id,
  label,
  films,
})

export default {
  title: 'Screens/Explorar',
  component: GalleryScreen,
  ...onScreen('/explorar'),
  args: {
    gallery: {
      films: SAMPLE_CARDS,
      total: 1284,
      more: false,
      options: {
        genres: [
          option('Drama', 'Drama', 640),
          option('Comedy', 'Comédia', 410),
          option('Crime', 'Crime', 230),
        ],
        countries: [option('Q155', 'Brasil', 312)],
        languages: [option('Q5146', 'português', 330)],
        moods: ['leve', 'pra rir', 'tenso'],
        services: [
          { id: 8, name: 'Netflix' },
          { id: 119, name: 'Prime Video' },
        ],
        curatedLists: [],
        awards: [],
        topRated: { size: 250, minVotes: 25000 },
        tags: [],
        serviceRow: [
          { id: 8, name: 'Netflix', logo: null },
          { id: 119, name: 'Prime Video', logo: null },
        ],
      },
    },
    search: {},
    onSearch: fn(),
    sessions: [],
    sends: STORY_SENDS,
  },
} satisfies Meta<typeof GalleryScreen>

export const Web: StoryObj<typeof GalleryScreen> = {}

/** With filters on: each in the chosen look, a seat, and none of them the
 * action's full velvet. */
export const Filtered: StoryObj<typeof GalleryScreen> = {
  args: {
    search: {
      tipo: 'filme',
      visto: 'nao',
      genero: 'Drama',
      'sem-genero': 'Crime',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Tirar Drama' }),
    ).toBeVisible()
    await expect(
      canvasElement.querySelector('main :is(a, button)[class~="bg-brand"]'),
    ).toBeNull()
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmListEditor } from '../film-list'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { MY_LISTS, POSTERS } from './social-samples.fixture'

// `/listas/$id`, the editor of one of Bruno's Listas (#596): its films in
// his order, with their notes, and the Catálogo search to add one.

const list = MY_LISTS[0]!

export default {
  title: 'Screens/Lista',
  component: FilmListEditor,
  ...onScreen(`/listas/${list.id}`),
  args: {
    actor: STORY_OWNER.name,
    list,
    covers: POSTERS,
    fractions: { tt9000601: 0.4 },
    search: null,
  },
} satisfies Meta<typeof FilmListEditor>

export const Web: StoryObj<typeof FilmListEditor> = {}

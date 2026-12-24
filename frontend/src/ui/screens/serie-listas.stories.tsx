import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmListsScreen } from '../film-list'
import { onScreen } from './screen.fixture'
import { listsWith } from './title-samples.fixture'

// `/serie/$id/listas` (#1174): the public Listas with the Série de TV.

export default {
  title: 'Screens/SerieListas',
  component: FilmListsScreen,
  ...onScreen('/serie/tt9000701/listas'),
  args: { lists: listsWith('tt9000701', 'Vila Serena', 'show') },
} satisfies Meta<typeof FilmListsScreen>

export const Web: StoryObj<typeof FilmListsScreen> = {}

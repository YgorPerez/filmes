import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmListsScreen } from '../film-list'
import { onScreen } from './screen.fixture'
import { listsWith } from './title-samples.fixture'

// `/filme/$id/listas` (#1174): the public Listas with the film, the
// followed owners' first.

export default {
  title: 'Screens/FilmeListas',
  component: FilmListsScreen,
  ...onScreen('/filme/tt9000101/listas'),
  args: { lists: listsWith('tt9000101', 'O Farol de Areia', 'film') },
} satisfies Meta<typeof FilmListsScreen>

export const Web: StoryObj<typeof FilmListsScreen> = {}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmScreen } from '../film-view'
import { onScreen } from './screen.fixture'
import { FILM_PAGE } from './title-samples.fixture'

// `/filme/$id`, a film's page (#472) as a Dono reads it in the app shell:
// the Catálogo's part, her Nota prevista and why, and her actions.

export default {
  title: 'Screens/Filme',
  component: FilmScreen,
  ...onScreen('/filme/tt9000101'),
  args: {
    page: FILM_PAGE,
    view: null,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
  },
} satisfies Meta<typeof FilmScreen>

export const Web: StoryObj<typeof FilmScreen> = {}

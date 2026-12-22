import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmScreen } from '../film-view'
import { onScreen } from './screen.fixture'
import { SHOW_PAGE } from './title-samples.fixture'

// `/serie/$id`, a Série de TV's page (#529): the film's page with its
// seasons and her place in them.

export default {
  title: 'Screens/Serie',
  component: FilmScreen,
  ...onScreen('/serie/tt9000701'),
  args: {
    page: SHOW_PAGE,
    view: null,
    address: 'https://finder.temestudo.cloud/serie/tt9000701',
  },
} satisfies Meta<typeof FilmScreen>

export const Web: StoryObj<typeof FilmScreen> = {}

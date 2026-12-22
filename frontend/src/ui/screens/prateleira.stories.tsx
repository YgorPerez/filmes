import type { Meta, StoryObj } from '@storybook/react-vite'
import { ShelfScreen } from '../shelf-page'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/prateleiras/$nome`, a shelf's own page (#1479): "Ver todos" of a Hoje
// row, every film it keeps in her taste order.

export default {
  title: 'Screens/Prateleira',
  component: ShelfScreen,
  ...onScreen('/prateleiras/para-voce'),
  args: {
    page: {
      title: 'Para você',
      total: SAMPLE_CARDS.length,
      films: SAMPLE_CARDS,
      next: null,
    },
  },
} satisfies Meta<typeof ShelfScreen>

export const Web: StoryObj<typeof ShelfScreen> = {}

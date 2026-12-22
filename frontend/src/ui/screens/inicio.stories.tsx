import type { Meta, StoryObj } from '@storybook/react-vite'
import { Home } from '../home'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/`, Início as a Dono reads it (#987): the recommendation, Pedir filme,
// her Prateleiras and what lives under Hoje. Bruno is past the guide and
// has no Sessão tonight.

const rows = (from: number) => [
  ...SAMPLE_CARDS.slice(from),
  ...SAMPLE_CARDS.slice(0, from),
]

export default {
  title: 'Screens/Inicio',
  component: Home,
  ...onScreen('/'),
  args: {
    home: {
      person: STORY_OWNER.person,
      setup: null,
      latest: null,
      mcpUrl: null,
      today: '2026-11-20',
      covers: {},
      stale: [],
    },
    shelves: {
      shelves: [
        {
          key: 'for_you',
          title: 'Para você',
          slug: 'para-voce',
          total: 24,
          films: SAMPLE_CARDS,
        },
        {
          key: 'mood',
          title: 'Leve',
          slug: 'leve',
          total: 12,
          films: rows(2),
        },
        {
          key: 'watchlist',
          title: 'Da sua lista',
          slug: 'da-sua-lista',
          total: 6,
          films: rows(4),
        },
      ],
    },
    shows: null,
    unfinished: [],
    toTell: '/sessoes?contar=1',
  },
} satisfies Meta<typeof Home>

export const Web: StoryObj<typeof Home> = {}

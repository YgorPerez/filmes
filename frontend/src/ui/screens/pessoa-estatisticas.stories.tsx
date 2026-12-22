import type { Meta, StoryObj } from '@storybook/react-vite'
import { StatsScreen } from '../stats'
import { BRUNO_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/pessoas/bruno/estatisticas`, Bruno's own Estatísticas of all time
// (#620), reached from Você.

export default {
  title: 'Screens/PessoaEstatisticas',
  component: StatsScreen,
  ...onScreen('/pessoas/bruno/estatisticas'),
  args: {
    slug: STORY_OWNER.person,
    own: true,
    page: BRUNO_STATS,
    kind: 'films',
  },
} satisfies Meta<typeof StatsScreen>

export const Web: StoryObj<typeof StatsScreen> = {}

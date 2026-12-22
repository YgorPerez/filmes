import type { Meta, StoryObj } from '@storybook/react-vite'
import { PublicStatsScreen } from '../stats'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { PUBLIC_STATS } from './stats-samples.fixture'

// `/u/$handle/estatisticas`, Olga's Estatísticas on her Perfil (#627): her
// sections of all time, as anyone who sees her Perfil sees them.

export default {
  title: 'Screens/PerfilEstatisticas',
  component: PublicStatsScreen,
  ...onScreen('/u/olga/estatisticas', 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="olga">
      <PublicStatsScreen {...args} />
    </PublicShell>
  ),
  args: { handle: 'olga', page: PUBLIC_STATS, kind: 'films' },
} satisfies Meta<typeof PublicStatsScreen>

export const Web: StoryObj<typeof PublicStatsScreen> = {}

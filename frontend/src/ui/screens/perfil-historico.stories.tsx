import type { Meta, StoryObj } from '@storybook/react-vite'
import { HistoryWatchScreen } from '../history-watch-page'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { POSTERS, SAMPLE_REACTIONS, WATCH } from './social-samples.fixture'

// `/u/$handle/historico/$id`, one watch of Olga's Histórico (#1744): her
// Nota and what she wrote, with the Curtidas and comments under it.

export default {
  title: 'Screens/PerfilHistorico',
  component: HistoryWatchScreen,
  ...onScreen(`/u/olga/historico/${WATCH.id}`, 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="olga">
      <HistoryWatchScreen {...args} />
    </PublicShell>
  ),
  args: {
    author: { handle: 'olga', name: 'Olga' },
    watch: WATCH,
    cover: POSTERS[WATCH.film] ?? null,
    linked: true,
    reactions: SAMPLE_REACTIONS,
  },
} satisfies Meta<typeof HistoryWatchScreen>

export const Web: StoryObj<typeof HistoryWatchScreen> = {}

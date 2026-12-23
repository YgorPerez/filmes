import type { Meta, StoryObj } from '@storybook/react-vite'
import { PublicShell } from '../shell'
import { WatchesScreen } from '../watches-page'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { SAMPLE_REACTIONS, WEEK, WEEK_WATCHES } from './social-samples.fixture'

// `/u/$handle/historico/$id` for many watches (#2960): what Caio saw in one
// week, the page the last place of a Feed row opens.

export default {
  title: 'Screens/PerfilFilmes',
  component: WatchesScreen,
  ...onScreen(`/u/caio/historico/${WEEK.id}`, 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="caio">
      <WatchesScreen {...args} />
    </PublicShell>
  ),
  args: {
    author: { handle: 'caio', name: 'Caio' },
    block: {
      ...WEEK,
      watches: WEEK_WATCHES,
      next: 'depois',
      visibility: 'public',
    },
    reactions: SAMPLE_REACTIONS,
  },
} satisfies Meta<typeof WatchesScreen>

export const Web: StoryObj<typeof WatchesScreen> = {}

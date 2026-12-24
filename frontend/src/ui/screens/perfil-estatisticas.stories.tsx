import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { smallTapTargets } from '#/platform/storybook/tap-targets'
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

/** The same column as her own page, every row that opens a film 44px
 * (#2835). */
export const Web: StoryObj<typeof PublicStatsScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement).getByRole('main')
    await expect(smallTapTargets(page)).toEqual([])
  },
}

import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PublicStatsScreen } from '../stats'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { MANY_TITLES } from './stats-opening-samples.fixture'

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
  args: {
    handle: 'olga',
    page: {
      name: 'Olga',
      reviewYears: [2025],
      opening: MANY_TITLES('all', null, true),
    },
    kind: 'all',
  },
} satisfies Meta<typeof PublicStatsScreen>

/** The same page as her own, in her name. */
export const Web: StoryObj<typeof PublicStatsScreen> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement).getByRole('main')
    await expect(
      within(page).getByRole('heading', { name: 'Quando Olga assistiu' }),
    ).toBeVisible()
    // The line of each month too, with what her Perfil shows (#3494).
    await expect(
      within(page).getByRole('table', { name: 'Mês a mês' }),
    ).toBeInTheDocument()
    await expect(within(page).queryByText(/você/i)).toBeNull()
    await expect(
      within(page).queryByRole('button', { name: 'Listas no Finder' }),
    ).toBeNull()
  },
}

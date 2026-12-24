import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import { PublicYearInReviewScreen } from '../stats-review'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { COVERS } from './stats-highlights-samples.fixture'
import { MANY_TITLES } from './stats-opening-samples.fixture'
import { PUBLIC_REVIEW } from './stats-samples.fixture'

// `/u/$handle/retrospectiva/$ano`, Olga's Retrospectiva of 2025 on her
// Perfil (#627): her story of the year, without her Sessões.

export default {
  title: 'Screens/PerfilRetrospectiva',
  component: PublicYearInReviewScreen,
  ...onScreen('/u/olga/retrospectiva/2025', 'none'),
  render: (args) => (
    <PublicShell owner={STORY_OWNER} handle="olga">
      <PublicYearInReviewScreen {...args} />
    </PublicShell>
  ),
  args: {
    handle: 'olga',
    year: 2025,
    page: {
      review: PUBLIC_REVIEW,
      covers: COVERS,
      opening: MANY_TITLES('all', 2025, true),
      reviewYears: [2025, 2024],
    },
    kind: 'all',
  },
} satisfies Meta<typeof PublicYearInReviewScreen>

/** The same form as her own page, at the Perfil's addresses. */
export const Web: StoryObj<typeof PublicYearInReviewScreen> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const years = canvas.getByRole('navigation', { name: STATS_PAGE.years })
    await expect(
      within(years).getByRole('link', { name: '2024' }),
    ).toHaveAttribute('href', '/u/olga/retrospectiva/2024')
    await expect(
      canvas.getByRole('region', { name: 'Marcos do ano' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('region', { name: 'Notas de Olga' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('region', { name: 'Sessões' })).toBeNull()
    // Neither her Listas nor her Watchlist.
    const progress = canvas.getByRole('region', { name: 'Progresso' })
    await expect(
      within(progress).getByRole('button', { name: 'Prêmios' }),
    ).toBeVisible()
    await expect(
      within(progress).queryByRole('button', { name: 'Listas no Finder' }),
    ).toBeNull()
    await expect(within(progress).queryByText('Watchlist')).toBeNull()
  },
}

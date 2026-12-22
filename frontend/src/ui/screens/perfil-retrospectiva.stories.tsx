import type { Meta, StoryObj } from '@storybook/react-vite'
import { PublicYearInReviewScreen } from '../stats'
import { PublicShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { POSTERS } from './social-samples.fixture'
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
    page: { review: PUBLIC_REVIEW, covers: POSTERS },
    kind: 'films',
  },
} satisfies Meta<typeof PublicYearInReviewScreen>

export const Web: StoryObj<typeof PublicYearInReviewScreen> = {}

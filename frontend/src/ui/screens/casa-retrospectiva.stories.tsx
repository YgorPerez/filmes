import type { Meta, StoryObj } from '@storybook/react-vite'
import { GroupYearInReviewScreen } from '../stats-group'
import { HOUSEHOLD_REVIEW } from './people-stats-samples.fixture'
import { onScreen } from './screen.fixture'

// `/casas/casa-do-bruno/retrospectiva/2025`, the Casa do Bruno's
// Retrospectiva of 2025 (#625), from the Casa's page.

export default {
  title: 'Screens/CasaRetrospectiva',
  component: GroupYearInReviewScreen,
  ...onScreen('/casas/casa-do-bruno/retrospectiva/2025'),
  args: {
    target: { household: 'casa-do-bruno' },
    year: 2025,
    page: HOUSEHOLD_REVIEW,
  },
} satisfies Meta<typeof GroupYearInReviewScreen>

export const Web: StoryObj<typeof GroupYearInReviewScreen> = {}

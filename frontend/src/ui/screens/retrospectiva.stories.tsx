import type { Meta, StoryObj } from '@storybook/react-vite'
import { GroupYearInReviewScreen } from '../stats'
import { GROUP_REVIEW } from './people-stats-samples.fixture'
import { onScreen } from './screen.fixture'

// `/estatisticas/retrospectiva/2025?p=bruno,iara`, the Retrospectiva of
// Bruno and Iara's 2025 together (#625).

export default {
  title: 'Screens/Retrospectiva',
  component: GroupYearInReviewScreen,
  ...onScreen('/estatisticas/retrospectiva/2025?p=bruno,iara'),
  args: {
    target: { people: ['bruno', 'iara'] },
    year: 2025,
    page: GROUP_REVIEW,
  },
} satisfies Meta<typeof GroupYearInReviewScreen>

export const Web: StoryObj<typeof GroupYearInReviewScreen> = {}

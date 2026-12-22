import type { Meta, StoryObj } from '@storybook/react-vite'
import { YearInReviewScreen } from '../stats'
import { BRUNO_REVIEW } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/pessoas/bruno/retrospectiva/2025`, Bruno's Retrospectiva of 2025 (#624):
// his year as a story, from his Estatísticas.

export default {
  title: 'Screens/PessoaRetrospectiva',
  component: YearInReviewScreen,
  ...onScreen('/pessoas/bruno/retrospectiva/2025'),
  args: {
    slug: STORY_OWNER.person,
    own: true,
    year: 2025,
    page: BRUNO_REVIEW,
    kind: 'films',
  },
} satisfies Meta<typeof YearInReviewScreen>

export const Web: StoryObj<typeof YearInReviewScreen> = {}

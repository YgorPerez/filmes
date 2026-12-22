import type { Meta, StoryObj } from '@storybook/react-vite'
import { HouseholdScreen } from '../household'
import { DEFAULT_CHOICES, HOUSEHOLD } from './household-samples.fixture'
import { HOUSEHOLD_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/casas/casa-do-bruno`, the Casa do Bruno's page (#487): its members, its
// Padrões, its Coleção and Lista, and its Estatísticas.

export default {
  title: 'Screens/Casa',
  component: HouseholdScreen,
  ...onScreen('/casas/casa-do-bruno'),
  args: {
    household: HOUSEHOLD,
    self: STORY_OWNER.person,
    defaults: { choices: DEFAULT_CHOICES },
    collection: { films: [] },
    list: { section: { films: [] } },
    stats: HOUSEHOLD_STATS,
  },
} satisfies Meta<typeof HouseholdScreen>

export const Web: StoryObj<typeof HouseholdScreen> = {}

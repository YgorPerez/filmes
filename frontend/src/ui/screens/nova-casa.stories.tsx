import type { Meta, StoryObj } from '@storybook/react-vite'
import { NewHousehold } from '../household'
import { NEW_HOUSEHOLD_PEOPLE } from './household-samples.fixture'
import { onScreen } from './screen.fixture'

// `/casas/nova`, a new Casa (#487): its name and the Pessoas Bruno may put
// in it.

export default {
  title: 'Screens/NovaCasa',
  component: NewHousehold,
  ...onScreen('/casas/nova'),
  args: { people: NEW_HOUSEHOLD_PEOPLE },
} satisfies Meta<typeof NewHousehold>

export const Web: StoryObj<typeof NewHousehold> = {}

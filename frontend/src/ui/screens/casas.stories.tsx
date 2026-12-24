import type { Meta, StoryObj } from '@storybook/react-vite'
import { HouseholdList } from '../household'
import { HOUSEHOLDS } from './household-samples.fixture'
import { onScreen } from './screen.fixture'

// `/casas`, the Casas Bruno is in (#487): the Casa do Bruno, with Iara and
// Teo.

export default {
  title: 'Screens/Casas',
  component: HouseholdList,
  ...onScreen('/casas'),
  args: { households: HOUSEHOLDS },
} satisfies Meta<typeof HouseholdList>

export const Web: StoryObj<typeof HouseholdList> = {}

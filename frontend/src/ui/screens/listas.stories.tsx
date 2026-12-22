import type { Meta, StoryObj } from '@storybook/react-vite'
import { MyListsScreen } from '../film-list'
import { onScreen, STORY_OWNER } from './screen.fixture'
import { MY_LISTS } from './social-samples.fixture'

// `/listas`, Bruno's Listas (#596), a public one and a private one, and
// "Nova lista".

export default {
  title: 'Screens/Listas',
  component: MyListsScreen,
  ...onScreen('/listas'),
  args: {
    actor: STORY_OWNER.name,
    person: STORY_OWNER.person,
    lists: MY_LISTS,
  },
} satisfies Meta<typeof MyListsScreen>

export const Web: StoryObj<typeof MyListsScreen> = {}

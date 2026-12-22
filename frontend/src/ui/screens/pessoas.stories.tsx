import type { Meta, StoryObj } from '@storybook/react-vite'
import { PeopleList } from '../people'
import { PEOPLE } from './people-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/pessoas`, the Pessoas the filmes knows (#273), as Bruno sees them, under
// the Pessoas tab.

export default {
  title: 'Screens/Pessoas',
  component: PeopleList,
  ...onScreen('/pessoas'),
  args: { people: PEOPLE, self: STORY_OWNER.person, admin: false },
} satisfies Meta<typeof PeopleList>

export const Web: StoryObj<typeof PeopleList> = {}

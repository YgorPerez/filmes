import type { Meta, StoryObj } from '@storybook/react-vite'
import { SessionList } from '../sessions'
import { onScreen, STORY_OWNER } from './screen.fixture'
import {
  OPEN_SESSION,
  STALE_SESSION,
  TOLD_SESSION,
} from './session-samples.fixture'

// `/sessoes`, Bruno's Sessões: tonight's open one, one still to tell and one
// told, under the Hoje tab.

export default {
  title: 'Screens/Sessoes',
  component: SessionList,
  ...onScreen('/sessoes'),
  args: {
    sessions: [OPEN_SESSION, STALE_SESSION, TOLD_SESSION],
    pendingOnly: false,
    viewer: STORY_OWNER.person,
    deleted: false,
  },
} satisfies Meta<typeof SessionList>

export const Web: StoryObj<typeof SessionList> = {}

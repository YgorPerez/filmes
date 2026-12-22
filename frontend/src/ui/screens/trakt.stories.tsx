import type { Meta, StoryObj } from '@storybook/react-vite'
import { TraktScreen } from '../login'
import { onScreen } from './screen.fixture'

// `/trakt` (#295), as a Dono sees it in the app shell: her Trakt connected,
// with the way back to Importar.

export default {
  title: 'Screens/Trakt',
  component: TraktScreen,
  ...onScreen('/trakt'),
  args: {
    page: { status: 'connected', name: 'bruno-trakt' },
    error: undefined,
    inApp: true,
  },
} satisfies Meta<typeof TraktScreen>

export const Web: StoryObj<typeof TraktScreen> = {}

/** Before she connects: what is read and sent, and the box to tick. */
export const Disconnected: StoryObj<typeof TraktScreen> = {
  args: { page: { status: 'disconnected', name: 'Bruno' } },
}

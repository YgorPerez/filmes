import type { Meta, StoryObj } from '@storybook/react-vite'
import { PlaybackSettings } from '../audio-profile-page'
import { onScreen } from './screen.fixture'
import { PLAYBACK_PROFILE } from './shared-household.fixture'

// `/reproducao`, Bruno's playback preferences: theme, audio, subtitles,
// quality and episodes, his Avatar and PIN, then this browser's and the
// Casa's settings.

export default {
  title: 'Screens/Reproducao',
  component: PlaybackSettings,
  ...onScreen('/reproducao'),
  args: {
    profile: { person: 'bruno', name: 'Bruno', profile: PLAYBACK_PROFILE },
    other: false,
  },
} satisfies Meta<typeof PlaybackSettings>

export const Web: StoryObj<typeof PlaybackSettings> = {}

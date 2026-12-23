import type { Meta, StoryObj } from '@storybook/react-vite'
import { PlaybackSettings } from '../audio-profile-page'
import { onScreen } from './screen.fixture'
import { PLAYBACK_PROFILE } from './shared-household.fixture'

// `/reproducao`, Bruno's playback preferences: audio, subtitles and their
// look, video and episodes, then what this browser keeps.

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

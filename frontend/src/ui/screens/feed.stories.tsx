import type { Meta, StoryObj } from '@storybook/react-vite'
import { FeedScreen, ProfileSearch } from '../feed'
import { onScreen } from './screen.fixture'
import {
  SAMPLE_FEED,
  PROFILE_RESULTS,
  SUGGESTIONS,
} from './social-samples.fixture'

// `/feed`, the Feed (#599): what the Pessoas Bruno follows left public, a
// watch, a Lista and a Sessão, under the search for a Perfil.

export default {
  title: 'Screens/Feed',
  component: FeedScreen,
  ...onScreen('/feed'),
  args: {
    page: { items: SAMPLE_FEED, next: null },
    people: (
      <ProfileSearch
        query=""
        results={PROFILE_RESULTS}
        suggestions={SUGGESTIONS}
        suggest={false}
      />
    ),
  },
} satisfies Meta<typeof FeedScreen>

export const Web: StoryObj<typeof FeedScreen> = {}

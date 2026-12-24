import type { Meta, StoryObj } from '@storybook/react-vite'
import { FeedList, FriendsLanding, FriendsTabs, ProfileSearch } from '../feed'
import { WRITEUPS } from '../social-labels'
import { onScreen, STORY_OWNER } from './screen.fixture'
import {
  SAMPLE_FEED,
  PROFILE_RESULTS,
  SUGGESTIONS,
} from './social-samples.fixture'

// `/amigos`, Amigos on its Seguindo tab (#987, #1456): the Feed of whom
// Bruno follows, with the search for a Perfil behind the header's icon.

export default {
  title: 'Screens/Amigos',
  component: FriendsLanding,
  ...onScreen('/amigos'),
  args: {
    person: STORY_OWNER.person,
    query: '',
    searchOpen: false,
    people: (
      <ProfileSearch
        tab="feed"
        query=""
        results={PROFILE_RESULTS}
        suggestions={SUGGESTIONS}
        suggest={false}
      />
    ),
    tabs: <FriendsTabs current="feed" />,
    heading: WRITEUPS.tabs.following,
    children: <FeedList page={{ items: SAMPLE_FEED, next: null }} />,
  },
} satisfies Meta<typeof FriendsLanding>

export const Web: StoryObj<typeof FriendsLanding> = {}

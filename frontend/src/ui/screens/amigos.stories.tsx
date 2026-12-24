import type { Meta, StoryObj } from '@storybook/react-vite'
import { followed } from '@filmes/finder/find-people'
import type { ProfileSearchView } from '@filmes/finder/social-views'
import { useState } from 'react'
import { FeedList, FriendsLanding, FriendsTabs } from '../feed'
import { FeedSuggestions, FindPeopleScreen } from '../find-people'
import { WRITEUPS } from '../social-labels'
import { onScreen, STORY_OWNER } from './screen.fixture'
import {
  SAMPLE_FEED,
  PEOPLE_FOUND,
  PEOPLE_SUGGESTED,
} from './social-samples.fixture'

// `/amigos`, Amigos on its Seguindo tab (#987, #1456): the Feed of whom
// Bruno follows, under the people of his Sessões and Casas while he follows
// few; and the page Adicionar opens (#3200).

export default {
  title: 'Screens/Amigos',
  component: FriendsLanding,
  ...onScreen('/amigos'),
  args: {
    person: STORY_OWNER.person,
    tabs: <FriendsTabs current="feed" />,
    heading: WRITEUPS.tabs.following,
    children: <FeedList page={{ items: SAMPLE_FEED, next: null }} />,
  },
} satisfies Meta<typeof FriendsLanding>

type Story = StoryObj<typeof FriendsLanding>

export const Web: Story = {}

/** The same, with fewer than five follows. */
export const WebFew: Story = {
  args: {
    children: (
      <>
        <FeedSuggestions view={PEOPLE_SUGGESTED} onFollow={() => undefined} />
        <FeedList page={{ items: SAMPLE_FEED, next: null }} />
      </>
    ),
  },
}

function Finding({
  from,
  failed = false,
}: {
  from: ProfileSearchView
  failed?: boolean
}) {
  const [view, setView] = useState(from)
  return (
    <FindPeopleScreen
      query={view.query}
      view={view}
      pending={false}
      failed={failed}
      onLook={(query) => setView(query ? PEOPLE_FOUND : PEOPLE_SUGGESTED)}
      onFollow={(handle, on) => setView(followed(view, handle, on))}
    />
  )
}

export const WebAdd: Story = {
  render: () => <Finding from={PEOPLE_SUGGESTED} />,
}

/** A name typed: one she follows already, one she does not. */
export const WebAddFound: Story = {
  render: () => <Finding from={PEOPLE_FOUND} />,
}

/** A search that did not come: a line, with nothing to press (#3169). */
export const WebAddFailed: Story = {
  render: () => <Finding from={PEOPLE_SUGGESTED} failed />,
}

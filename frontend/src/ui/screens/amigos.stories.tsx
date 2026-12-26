import type { Meta, StoryObj } from '@storybook/react-vite'
import { followed } from '@filmes/finder/find-people'
import type { FriendInviteView } from '@filmes/finder/friend-invite'
import type { ProfileSearchView } from '@filmes/finder/social-views'
import { useState } from 'react'
import {
  FeedList,
  FriendsLanding,
  FriendsTabs,
  FriendsWithoutConta,
} from '../feed'
import { FeedSuggestions, FindPeopleScreen } from '../find-people'
import { FriendInvitePanel } from '../friend-invite'
import { InviteSheet } from '../profile'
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

/** A profile of the Casa without a Conta (#3679): why, and nothing to press. */
export const WebWithoutConta: Story = {
  render: () => <FriendsWithoutConta />,
  play: async ({ canvas }) => {
    await canvas.findByText(/^Este perfil não tem Conta/)
  },
}

const INVITED: FriendInviteView = {
  profile: 'open',
  live: {
    url: `https://finder.example/u/bruno#convite=${'a'.repeat(43)}.${'b'.repeat(43)}`,
    lastDay: '2026-11-26',
  },
}

/** Her invite kept in the story (#3201): not made yet, or with her Perfil
 * closed until she opens it. */
const inviteFrom = (view: FriendInviteView) => (
  <FriendInvitePanel
    source={{
      read: async () => view,
      make: async (open) =>
        view.profile === 'closed' && !open ? view : INVITED,
      cancel: async () => undefined,
    }}
  />
)

function Finding({
  from,
  failed = false,
  invite = { profile: 'open', live: null },
}: {
  from: ProfileSearchView
  failed?: boolean
  invite?: FriendInviteView
}) {
  const [view, setView] = useState(from)
  return (
    <FindPeopleScreen
      query={view.query}
      view={view}
      invite={inviteFrom(invite)}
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

/** Her invite, made: the day it works until, and Cancelar. */
export const WebInvite: Story = {
  render: () => <Finding from={PEOPLE_SUGGESTED} invite={INVITED} />,
}

/** A closed Perfil is asked to open, and the QR she asked for follows. */
export const WebInviteClosed: Story = {
  render: () => (
    <Finding
      from={PEOPLE_SUGGESTED}
      invite={{ profile: 'closed', live: null }}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Mostrar meu QR' }),
    )
    await canvas.findByRole('heading', { name: 'Seu Perfil está fechado' })
  },
}

/** What a friend sees on opening the link: who invites, and Aceitar. */
export const WebInviteOpened: Story = {
  render: () => (
    <InviteSheet
      name="Iara"
      closed={false}
      open
      onClose={() => undefined}
      onAccept={async () => undefined}
    />
  ),
}

/** The same with her own Perfil closed: she opens it, or follows alone. */
export const WebInviteOpenedClosed: Story = {
  render: () => (
    <InviteSheet
      name="Iara"
      closed
      open
      onClose={() => undefined}
      onAccept={async () => undefined}
    />
  ),
}

/** A search that did not come: a line, with nothing to press (#3169). */
export const WebAddFailed: Story = {
  render: () => <Finding from={PEOPLE_SUGGESTED} failed />,
}

// `/u/<handle>`: a Perfil with her Histórico (#1743: a Nota, a rewatch, what
// she thought and one with a Spoiler folded), one empty, and her own closed
// Perfil.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FollowButton } from './follow-button'
import { FollowerViewBar } from './follower-view-bar'
import { ProfileScreen, ProfileSkeleton } from './profile'
import { ProfileFavorites } from './profile-favorites'
import { ProfileHistory } from './history'
import { HISTORY } from './history.copy'
import { HISTORY_CARDS, historyCard } from './history.fixture'
import { dark } from './ds/theme-decorators'
import { PROFILE } from './profile.copy'

/** Her Histórico on the Perfil, as the route puts it. */
const history = (items = HISTORY_CARDS, hasMore = false) => (
  <ProfileHistory
    handle="ana"
    history={{
      items: items.map((item) => ({ ...item, editable: false })),
      total: items.length,
      more: hasMore,
    }}
    more={{ more: fn(), loading: false, failed: false }}
  />
)

const HISTORY_COUNT = HISTORY_CARDS.length

const meta = {
  component: ProfileScreen,
  // Each link and button a finger can hit (#922).
  parameters: { layout: 'fullscreen', tapTargets: true },
  args: {
    profile: {
      handle: 'ana',
      name: 'Ana',
      memberSince: '2026-11-02',
      public: true,
      counts: {
        diary: 3,
        lists: 0,
        followers: 0,
        following: 0,
        watched: 0,
        history: HISTORY_COUNT,
      },
      favorites: [],
    },
    history: history(HISTORY_CARDS, true),
  },
} satisfies Meta<typeof ProfileScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Her own Perfil leads to her Histórico, her Listas and the switch. */
const herOwnLinks = async (canvasElement: HTMLElement) => {
  const href = (name: RegExp) =>
    within(canvasElement).getByRole('link', { name }).getAttribute('href')
  await expect(href(/^Seu Histórico/)).toBe('/historico')
  await expect(href(/^Suas Listas/)).toBe('/listas')
  await expect(href(/^Perfil público/)).toBe('/meu-gosto/conta#perfil')
  await expect(href(/^Como os outros me veem/)).toMatch(
    /^\/u\/[a-z]+\?como=seguidor$/,
  )
}

/** Another's Perfil has none of her own links. */
const noneOfHerLinks = async (canvasElement: HTMLElement) => {
  const page = within(canvasElement)
  await expect(page.queryByText(PROFILE.own.lead)).toBeNull()
  await expect(page.queryByRole('link', { name: /^Seu Histórico/ })).toBeNull()
}

export const WithEntries: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ana' }),
    ).toBeVisible()
    await expect(page.getByText('O farol no fim.')).toBeVisible()
    await expect(page.getByText(HISTORY.forgotten)).toBeVisible()
    // The Spoiler stays folded until asked.
    const spoiler = page.getByText('O barco afunda no final.')
    await expect(spoiler).not.toBeVisible()
    await userEvent.click(page.getByText(HISTORY.spoiler))
    await expect(spoiler).toBeVisible()
    await expect(
      page.getByRole('button', { name: HISTORY.pages.more }),
    ).toBeVisible()
    await noneOfHerLinks(canvasElement)
  },
}

/** Every watch is on the page: no button. */
export const LastPage: Story = {
  args: {
    history: history([historyCard('vistos:f', 'tt9000999', 'Fronteira')]),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', {
        name: HISTORY.pages.more,
      }),
    ).toBeNull()
  },
}

/** Her Favoritos (#1174) over her Histórico, as the route puts them. */
export const WithFavorites: Story = {
  args: {
    favorites: (
      <ProfileFavorites
        favorites={[
          { film: 'tt9000101', title: 'O Farol de Areia', year: 2012 },
          { film: 'tt9000102', title: 'Maré Baixa', year: 2015 },
          { film: 'tt9000103', title: 'Cidade de Vidro', year: 2018 },
          { film: 'tt9000104', title: 'As Horas Lentas', year: 2021 },
        ].map((favorite) => ({ ...favorite, poster: null }))}
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { name: 'Favoritos' })).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Cidade de Vidro (2018)' }),
    ).toHaveAttribute('href', '/filme/tt9000103')
  },
}

export const NoEntries: Story = {
  args: {
    profile: {
      handle: 'beto',
      name: 'Beto',
      memberSince: '2026-12-01',
      public: true,
      counts: {
        diary: 0,
        lists: 0,
        followers: 0,
        following: 0,
        watched: 0,
        history: HISTORY_COUNT,
      },
      favorites: [],
    },
    history: history([]),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // One line, not an empty block per section (#929).
    await expect(page.getByText(PROFILE.nothingYet)).toBeVisible()
    await expect(
      page.queryByRole('heading', { name: HISTORY.section.title }),
    ).toBeNull()
    await expect(
      page.queryByRole('button', { name: HISTORY.pages.more }),
    ).toBeNull()
  },
}

/** A newcomer on her own Perfil (#1039): how others see her, and the way
 * to her Histórico, her Listas and the switch. */
export const OwnNew: Story = {
  args: {
    own: true,
    profile: {
      handle: 'nova',
      name: 'Nova',
      memberSince: '2026-12-06',
      public: true,
      counts: {
        diary: 0,
        lists: 0,
        followers: 0,
        following: 0,
        watched: 0,
        history: HISTORY_COUNT,
      },
      favorites: [],
    },
    history: history([]),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(PROFILE.own.lead)).toBeVisible()
    await expect(
      page.getByRole('link', { name: new RegExp(PROFILE.own.history.label) }),
    ).toHaveAttribute('href', '/historico')
    await herOwnLinks(canvasElement)
  },
}

export const OwnClosed: Story = {
  args: {
    profile: {
      handle: 'ana',
      name: 'Ana',
      memberSince: '2026-11-02',
      public: false,
      counts: {
        diary: 1,
        lists: 0,
        followers: 0,
        following: 0,
        watched: 0,
        history: HISTORY_COUNT,
      },
      favorites: [],
    },
    history: history([
      historyCard('vistos:p', 'tt9000101', 'O Farol de Areia', {
        visibility: 'private',
        rating: 2,
      }),
    ]),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(PROFILE.closed)).toBeVisible()
  },
}

/** Another's Perfil, for a logged-in Pessoa: the follow button under the
 * numbers, which link to the lists. */
export const WithFollowButton: Story = {
  args: {
    follow: <FollowButton handle="ana" name="Ana" following={false} />,
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('button', { name: 'Seguir' })).toBeVisible()
    await expect(
      page.getByRole('link', { name: PROFILE.counts.followers(0) }),
    ).toHaveAttribute('href', '/u/ana/seguidores')
  },
}

/** While it loads: the screen's own shape, no spinner. */
export const Loading: Story = {
  render: () => <ProfileSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy]')).toBeTruthy()
  },
}

export const Dark: Story = { decorators: [dark] }

/** Her own Perfil as a follower sees it (#1683): the bar over it, and none
 * of her own links. */
export const AsFollower: Story = {
  args: { banner: <FollowerViewBar state="open" back="/u/ana" /> },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Assim quem te segue vê seu Perfil.',
    )
    await noneOfHerLinks(canvasElement)
  },
}

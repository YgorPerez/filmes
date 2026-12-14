// Amigos' tabs and its Resenhas (#1680): "Populares da semana" over the
// popular part and "Recentes" after it, a Spoiler folded, the cards leading
// to each entry's page; a page with no popular one; the empty tab; and
// the two tabs as links.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FEED } from './follow.copy'
import { FriendsTabs, WriteupsList } from './writeups'
import { WRITEUPS } from './writeups.copy'
import { REVIEW_ITEMS } from './writeups.fixture'
import { FriendsLanding } from './tab-landings'

const meta = {
  component: WriteupsList,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  args: { page: { items: REVIEW_ITEMS, next: null } },
  render: (args) => (
    <FriendsLanding
      handle="bruno"
      people={null}
      tabs={<FriendsTabs current="resenhas" />}
      heading={WRITEUPS.title}
    >
      <WriteupsList {...args} />
    </FriendsLanding>
  ),
} satisfies Meta<typeof WriteupsList>

export default meta

type Story = StoryObj<typeof meta>

export const Writeups: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const headings = page
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    await expect(headings).toEqual([WRITEUPS.popular, WRITEUPS.recent])
    // The tabs are links, Resenhas the open one.
    const tabs = within(
      page.getByRole('navigation', { name: WRITEUPS.tabs.label }),
    )
    await expect(
      tabs.getByRole('link', { name: WRITEUPS.tabs.following }),
    ).toHaveAttribute('href', '/amigos')
    await expect(
      tabs.getByRole('link', { name: WRITEUPS.tabs.writeups }),
    ).toHaveAttribute('aria-current', 'page')
    // Who wrote it, and the way to the entry's page.
    await expect(
      page.getAllByRole('link', { name: 'Beto viu' })[0],
    ).toHaveAttribute('href', '/u/beto')
    await expect(
      page.getAllByRole('link', { name: FEED.seeEntry })[0],
    ).toHaveAttribute('href', '/u/beto/historico/2026-12-10-1')
    // The Spoiler stays folded until asked.
    const spoiler = page.getByText('O barco afunda no final.')
    await expect(spoiler).not.toBeVisible()
    await userEvent.click(page.getByText(FEED.spoiler))
    await expect(spoiler).toBeVisible()
    await expect(page.getByText(WRITEUPS.end)).toBeVisible()
  },
}

/** No Resenha got a reaction this week: only "Recentes". */
export const OnlyRecent: Story = {
  args: {
    page: {
      items: REVIEW_ITEMS.map((item) => ({ ...item, popular: false })),
      next: null,
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([WRITEUPS.recent])
  },
}

export const Empty: Story = {
  args: { page: { items: [], next: null } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: WRITEUPS.empty.title,
      }),
    ).toBeVisible()
  },
}

/** Seguindo open: the Feed's tab. */
export const Tabs: Story = {
  render: () => <FriendsTabs current="feed" />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: WRITEUPS.tabs.following,
      }),
    ).toHaveAttribute('aria-current', 'page')
  },
}

export const Dark: Story = { decorators: [dark] }

// Amigos' tabs and its Resenhas (#1680): "Populares da semana" over the
// popular part and "Recentes" after it, a Spoiler folded, the cards leading
// to each entry's page; a page with no popular one; the empty tab; and
// the two tabs as links.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FEED } from './follow.copy'
import { FriendsTabs, ReviewsList } from './reviews'
import { REVIEWS } from './reviews.copy'
import { REVIEW_ITEMS } from './reviews.fixture'
import { FriendsLanding } from './tab-landings'

const meta = {
  component: ReviewsList,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  args: { page: { items: REVIEW_ITEMS, next: null } },
  render: (args) => (
    <FriendsLanding
      handle="bruno"
      people={null}
      tabs={<FriendsTabs current="resenhas" />}
      heading={REVIEWS.title}
    >
      <ReviewsList {...args} />
    </FriendsLanding>
  ),
} satisfies Meta<typeof ReviewsList>

export default meta

type Story = StoryObj<typeof meta>

export const Reviews: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const headings = page
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    await expect(headings).toEqual([REVIEWS.popular, REVIEWS.recent])
    // The tabs are links, Resenhas the open one.
    const tabs = within(
      page.getByRole('navigation', { name: REVIEWS.tabs.label }),
    )
    await expect(
      tabs.getByRole('link', { name: REVIEWS.tabs.following }),
    ).toHaveAttribute('href', '/amigos')
    await expect(
      tabs.getByRole('link', { name: REVIEWS.tabs.reviews }),
    ).toHaveAttribute('aria-current', 'page')
    // Who wrote it, and the way to the entry's page.
    await expect(
      page.getAllByRole('link', { name: 'Beto viu' })[0],
    ).toHaveAttribute('href', '/u/beto')
    await expect(
      page.getAllByRole('link', { name: FEED.seeEntry })[0],
    ).toHaveAttribute('href', '/u/beto/diario/2026-12-10-1')
    // The Spoiler stays folded until asked.
    const spoiler = page.getByText('O barco afunda no final.')
    await expect(spoiler).not.toBeVisible()
    await userEvent.click(page.getByText(FEED.spoiler))
    await expect(spoiler).toBeVisible()
    await expect(page.getByText(REVIEWS.end)).toBeVisible()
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
    ).toEqual([REVIEWS.recent])
  },
}

export const Empty: Story = {
  args: { page: { items: [], next: null } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: REVIEWS.empty.title,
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
        name: REVIEWS.tabs.following,
      }),
    ).toHaveAttribute('aria-current', 'page')
  },
}

export const Dark: Story = { decorators: [dark] }

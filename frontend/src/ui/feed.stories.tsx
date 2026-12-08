// `/feed`: entries with the day watched (#1108) and a Nota, a Resenha cut short and one with a Spoiler
// folded, a new Lista, a rewatch; the empty Feed's hint with the people
// search and the suggestions (#929); and "Carregar
// mais" adding the next page (#895).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FeedScreen, FeedSkeleton } from './feed'
import { dark } from './ds/theme-decorators'
import { FEED_ITEMS } from './feed.fixture'
import { FEED, PROFILE_SEARCH } from './follow.copy'
import { ProfileSearch } from './profile-search'

const meta = {
  component: FeedScreen,
  parameters: { layout: 'fullscreen' },
  args: { page: { items: FEED_ITEMS, next: null } },
} satisfies Meta<typeof FeedScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Items: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: FEED.title }),
    ).toBeVisible()
    await expect(page.getByLabelText(FEED.ratingLabel(9))).toBeVisible()
    // The day she watched, or that she does not remember it (#1108).
    await expect(page.getAllByText(FEED.on('19 nov 2026'))).toHaveLength(2)
    await expect(page.getByText(FEED.forgot)).toBeVisible()
    // The Spoiler stays folded until asked.
    const spoiler = page.getByText('O barco afunda no final.')
    await expect(spoiler).not.toBeVisible()
    await userEvent.click(page.getByText(FEED.spoiler))
    await expect(spoiler).toBeVisible()
    await expect(page.getByText(FEED.end)).toBeVisible()
  },
}

export const Empty: Story = {
  args: {
    page: { items: [], next: null },
    people: (
      <ProfileSearch
        query=""
        results={[]}
        suggestions={[
          { handle: 'iara', name: 'Iara', sessions: 2, household: false },
        ]}
        suggest
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: FEED.empty.title }),
    ).toBeVisible()
    // A way to find someone, and the Pessoas of her Sessões (#929).
    await expect(page.getByLabelText(PROFILE_SEARCH.label)).toBeVisible()
    await expect(page.getByRole('link', { name: /^Iara/ })).toBeVisible()
    await expect(page.queryByRole('button', { name: FEED.more })).toBeNull()
  },
}

export const LoadMore: Story = {
  args: { page: { items: FEED_ITEMS.slice(0, 2), next: 'next' } },
  render: function LoadMore(args) {
    const [items, setItems] = useState(args.page.items)
    const last = items.length === FEED_ITEMS.length
    return (
      <FeedScreen
        page={{ items, next: last ? null : 'next' }}
        more={{
          more: () => setItems(FEED_ITEMS),
          loading: false,
          failed: false,
        }}
      />
    )
  },
  // The end of two items is on the screen: the next page comes on its own.
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('heading', { name: 'Para ver com chuva' }),
    ).toBeVisible()
    await expect(page.queryByRole('button', { name: FEED.more })).toBeNull()
  },
}

/** A page that did not come says so, with the way to ask again. */
export const MoreFailed: Story = {
  args: {
    page: { items: FEED_ITEMS.slice(0, 2), next: 'next' },
    more: { more: fn(), loading: false, failed: true },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(FEED.failed)).toBeVisible()
    await expect(page.getByRole('button', { name: FEED.retry })).toBeVisible()
  },
}

/** While it loads: the screen's own shape, no spinner. */
export const Loading: Story = {
  render: () => <FeedSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy]')).toBeTruthy()
  },
}

export const Dark: Story = { decorators: [dark] }

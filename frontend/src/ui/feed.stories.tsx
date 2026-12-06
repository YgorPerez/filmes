// `/feed`: entries with a Nota, a Resenha cut short and one with a Spoiler
// folded, a new Lista, a rewatch; the empty Feed's hint; and "Carregar
// mais" adding the next page.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FeedScreen } from './feed'
import { FEED_ITEMS } from './feed.fixture'
import { FEED } from './follow.copy'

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
    // The Spoiler stays folded until asked.
    const spoiler = page.getByText('O barco afunda no final.')
    await expect(spoiler).not.toBeVisible()
    await userEvent.click(page.getByText(FEED.spoiler))
    await expect(spoiler).toBeVisible()
    await expect(page.getByText(FEED.end)).toBeVisible()
  },
}

export const Empty: Story = {
  args: { page: { items: [], next: null } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: FEED.empty.title }),
    ).toBeVisible()
    await expect(page.queryByRole('link', { name: FEED.more })).toBeNull()
  },
}

export const LoadMore: Story = {
  args: {
    page: { items: FEED_ITEMS.slice(0, 2), next: 'next' },
    loadMore: async () => ({ items: FEED_ITEMS.slice(2), next: null }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('link', { name: FEED.more }))
    await expect(await page.findByText('Para ver com chuva')).toBeVisible()
    await expect(page.queryByRole('link', { name: FEED.more })).toBeNull()
  },
}

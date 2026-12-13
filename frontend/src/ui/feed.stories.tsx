// `/feed`: entries with the day watched (#1108) and a Nota, a Resenha cut short and one with a Spoiler
// folded, a new Lista, a rewatch; the empty Feed's hint with the people
// search and the suggestions (#929); and "Carregar
// mais" adding the next page (#895).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FeedScreen, FeedSkeleton } from './feed'
import { dark } from './ds/theme-decorators'
import { FEED_ITEMS, FEED_PICK, WATCHED_ROWS } from './feed.fixture'
import { FEED, PROFILE_SEARCH } from './follow.copy'
import { ProfileSearch } from './profile-search'
import { WATCHED } from './watched-films.copy'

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
    // Who and what, each leading to the Perfil.
    await expect(
      page
        .getAllByRole('link', { name: 'Beto viu' })
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/u/beto', '/u/beto'])
    await expect(page.getByRole('link', { name: 'Caio reviu' })).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Caio criou uma Lista' }),
    ).toBeVisible()
    await expect(page.getByText('7 filmes · numerada')).toBeVisible()
    await expect(page.getByText('O Farol de Areia · Quermesse')).toBeVisible()
    // A long Resenha is cut short.
    await expect(page.getByText(/O farol no fim/u).textContent).toMatch(/…$/u)
    // Never the day she wrote it (#1108); a Lista has its own day.
    await expect(page.queryByText(/20 nov 2026/u)).toBeNull()
    await expect(page.getByText('19 nov 2026')).toBeVisible()
    // The title and the button open the entry's page (#1039).
    await expect(
      page.getAllByRole('link', { name: 'Curtir e comentar' })[0],
    ).toHaveAttribute('href', '/u/beto/diario/2026-11-20-2')
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/u/beto/diario/2026-11-20-2')
    await expect(page.getByText('2 curtidas · 1 comentário')).toBeVisible()
  },
}

/** A Sessão's film on the timeline (#1681): the night and her Nota,
 * opening her mark of it; under the timeline, "Também viram". */
export const SessionPick: Story = {
  args: {
    page: { items: [FEED_PICK, ...FEED_ITEMS.slice(0, 1)], next: null },
    watched: WATCHED_ROWS,
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(WATCHED.pick.on('15 nov 2026'))).toBeVisible()
    await expect(page.getByLabelText(FEED.ratingLabel(8))).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Sal e Ferrugem' }),
    ).toHaveAttribute('href', '/u/beto/viu/tt9000104')
    await expect(page.getByText('0 curtidas · 1 comentário')).toBeVisible()
    // The rows under the timeline, a link to the rest on her Perfil.
    await expect(
      page.getByRole('heading', { name: WATCHED.alsoWatched.title }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: WATCHED.alsoWatched.more('Beto', 804) }),
    ).toHaveAttribute('href', '/u/beto#ja-viu')
    await expect(
      page.queryByRole('link', { name: /Caio viu mais/u }),
    ).toBeNull()
    await expect(
      page.getAllByRole('link', { name: /Cais 2/u })[0],
    ).toHaveAttribute('href', '/u/beto/viu/tt9000201')
    await expect(
      page.getByText('2 curtidas e 1 comentário'),
    ).toBeInTheDocument()
  },
}

/** Nothing dated, only "Também viram": no empty Feed. */
export const OnlyWatched: Story = {
  args: { page: { items: [], next: null }, watched: WATCHED_ROWS },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.queryByRole('heading', { name: FEED.empty.title }),
    ).toBeNull()
    await expect(
      page.getByRole('heading', { name: WATCHED.alsoWatched.title }),
    ).toBeVisible()
  },
}

/** A Lista that changed says so, and leads to its page. */
export const ChangedList: Story = {
  args: {
    page: {
      items: FEED_ITEMS.filter((item) => item.kind === 'list').map((item) => ({
        ...item,
        list: { ...item.list, created: false },
      })),
      next: null,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: 'Caio mudou uma Lista' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Ver a Lista' }).getAttribute('href'),
    ).toMatch(/^\/u\/caio\/lista\//u)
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
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await expect(page.getByText(FEED.failed)).toBeVisible()
    // It asks for the page again by hand.
    await userEvent.click(page.getByRole('button', { name: FEED.retry }))
    await expect(args.more?.more).toHaveBeenCalled()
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

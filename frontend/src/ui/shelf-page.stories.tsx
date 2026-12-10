// A shelf's own page (#1479): every film in her taste order, the grid that
// grows as it scrolls, "Mais filmes" at its foot, the skeleton, and the
// shelf she has none of today.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { ShelfScreen, ShelfSkeleton, UnknownShelf } from './shelf-page'
import { SHELF_PAGE } from './shelves.copy'
import { FOR_YOU_ALL, shelfPageOf } from './shelves.fixture'

const first = shelfPageOf(0, 24)

const meta = {
  component: ShelfScreen,
  parameters: { layout: 'fullscreen' },
  args: { page: { ...first, title: 'Para você' } },
} satisfies Meta<typeof ShelfScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Grid: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Para você' }),
    ).toBeVisible()
    await expect(page.getByText(SHELF_PAGE.lead(60))).toBeVisible()
    // In her taste order, each poster opening the film's page.
    const grid = within(page.getByRole('list', { name: 'Filmes de Para você' }))
    await expect(grid.getAllByRole('link')[0]).toHaveAttribute(
      'href',
      `/filme/${FOR_YOU_ALL[0]?.id}`,
    )
    // The way back is Hoje.
    await expect(
      page.getByRole('link', { name: SHELF_PAGE.back }),
    ).toHaveAttribute('href', '/')
  },
}

export const GridDark: Story = { decorators: [dark] }

/** "Mais filmes" brings the next page, up to the shelf's last film. */
export const MoreByHand: Story = {
  render: function Render() {
    const [pages, setPages] = useState(1)
    const read = Array.from({ length: pages }, (_, i) =>
      shelfPageOf(i * 24, 24),
    )
    return (
      <ShelfScreen
        page={{
          title: 'Para você',
          total: 60,
          films: read.flatMap((p) => p.films),
          next: read.at(-1)?.next ?? null,
        }}
        more={{
          more: () => setPages((n) => n + 1),
          loading: false,
          failed: false,
        }}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const button = () =>
      page.queryByRole('button', { name: SHELF_PAGE.pages.more })
    // Three pages of 24 hold the 60 films; scrolling may bring one too.
    for (let n = 0; n < 3; n++) {
      const more = button()
      if (more) await userEvent.click(more)
    }
    await waitFor(() => expect(button()).toBeNull())
  },
}

export const Loading: Story = {
  render: () => <ShelfSkeleton />,
}

export const Unknown: Story = {
  render: () => <UnknownShelf />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: SHELF_PAGE.unknown.home,
      }),
    ).toHaveAttribute('href', '/')
  },
}

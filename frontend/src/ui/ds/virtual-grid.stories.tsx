// A long grid that scrolls with the page (#894): only the rows near the
// screen are drawn, and the end asks for more.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'
import { VirtualGrid } from './virtual-grid'

const ITEMS = Array.from({ length: 600 }, (_, i) => `Filme ${i + 1}`)

const meta = {
  component: VirtualGrid<string>,
  args: {
    items: ITEMS,
    keyOf: (item: string) => item,
    renderItem: (item: string) => (
      <div className="flex aspect-[2/3] items-center justify-center rounded-case bg-surface-2 text-meta">
        {item}
      </div>
    ),
    columns: [
      { from: 0, count: 3 },
      { from: 560, count: 4 },
    ],
    estimateRow: 200,
    label: 'Filmes',
    className: 'grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4',
    onEnd: fn(),
  },
  decorators: [
    (Story) => (
      <div className="p-lg">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof VirtualGrid<string>>

export default meta

type Story = StoryObj<typeof meta>

/** Six hundred films, but only the first rows on the page; the list keeps
 * its whole height, and the end is far. */
export const FirstRows: Story = {
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Filmes' })
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem').length).toBeLessThan(100),
    )
    await expect(within(list).getByText('Filme 1')).toBeVisible()
    await expect(list.getBoundingClientRect().height).toBeGreaterThan(10_000)
    await expect(args.onEnd).not.toHaveBeenCalled()
  },
}

/** Scrolled to the bottom: the last films are drawn, the first are not,
 * and the end asks for more. */
export const AtTheEnd: Story = {
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Filmes' })
    window.scrollTo(0, document.documentElement.scrollHeight)
    await waitFor(() =>
      expect(within(list).getByText('Filme 600')).toBeInTheDocument(),
    )
    await expect(within(list).queryByText('Filme 1')).toBeNull()
    await waitFor(() => expect(args.onEnd).toHaveBeenCalled())
    window.scrollTo(0, 0)
  },
}

/** A short list: every item, and the end is already in sight. */
export const Short: Story = {
  args: { items: ITEMS.slice(0, 5) },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Filmes' })
    await expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    await waitFor(() => expect(args.onEnd).toHaveBeenCalled())
  },
}

// A list of rows that grows as it scrolls (#895): only the rows near the
// screen are drawn, and "Mais" puts the focus on the first row it added.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { PagedList } from './paged-list'

const names = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `Pessoa ${from + i}`)

const WORDS = {
  more: 'Mais pessoas',
  loading: 'Carregando…',
  failed: 'Não deu para trazer mais.',
  retry: 'Tentar de novo',
}

const row = (name: string) => (
  <a href={`#${name}`} className="text-row-title underline">
    {name}
  </a>
)

const meta = {
  component: PagedList<string>,
  args: {
    items: names(1, 500),
    keyOf: (name: string) => name,
    itemId: (name: string) => name.replace(' ', '-'),
    renderItem: row,
    label: 'Pessoas',
    itemClassName: 'border-t border-rule py-lg',
    estimateRow: 64,
    hasMore: false,
    words: WORDS,
  },
  decorators: [
    (Story) => (
      <div className="flex flex-col gap-lg p-lg">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PagedList<string>>

export default meta

type Story = StoryObj<typeof meta>

/** Five hundred rows, but only the first ones on the page. */
export const LongList: Story = {
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole('list', { name: 'Pessoas' })
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem').length).toBeLessThan(100),
    )
    await expect(within(list).getByText('Pessoa 1')).toBeVisible()
  },
}

/** The button asks for the next page and the focus lands on its first
 * row. The list is long enough that its end starts off the screen; going
 * to the button may bring a page on its own first, so the focus lands on a
 * row past the first forty, whichever page added it. */
export const MoreByHand: Story = {
  args: { items: names(1, 40), hasMore: true },
  render: function MoreByHand(args) {
    const [items, setItems] = useState(args.items)
    const more = {
      more: () =>
        setItems((shown) => [...shown, ...names(shown.length + 1, 3)]),
      loading: false,
      failed: false,
    }
    return (
      <PagedList
        {...args}
        items={items}
        more={more}
        hasMore={items.length < 46}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Mais pessoas' }))
    await waitFor(() => {
      const focused = canvasElement.ownerDocument.activeElement
      const number = Number(focused?.textContent?.replace('Pessoa ', ''))
      if (focused?.tagName !== 'A' || !(number > 40))
        throw new Error('the focus is not on an added row')
    })
  },
}

/** A short list whose end is on the screen asks for the next page on its
 * own. */
export const MoreOnItsOwn: Story = {
  args: { items: names(1, 3), hasMore: true },
  render: function MoreOnItsOwn(args) {
    const [items, setItems] = useState(args.items)
    const more = {
      more: () =>
        setItems((shown) => [...shown, ...names(shown.length + 1, 3)]),
      loading: false,
      failed: false,
    }
    return (
      <PagedList
        {...args}
        items={items}
        more={more}
        hasMore={items.length < 6}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('link', { name: 'Pessoa 6' }),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: 'Mais pessoas' }),
    ).toBeNull()
  },
}

/** A page that failed says so and offers to try again. */
export const Failed: Story = {
  args: {
    items: names(1, 3),
    hasMore: true,
    more: { more: fn(), loading: false, failed: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Não deu para trazer mais.')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeVisible()
  },
}

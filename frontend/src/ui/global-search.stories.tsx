// The Catálogo search box (#476), on Explorar's canvas (#987): the
// list it offers as the Dono types, walked with the arrows. The search is
// the fixture's answer, whatever is typed. Focused and empty, the last
// searches and opened films this browser kept (#659), or nothing.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GlobalSearch } from './global-search'
import { forgetRecent, remember } from './recent-searches'
import { queryItem } from './search-items'
import { SEARCH_ANSWER } from './search-results.fixture'

const meta = {
  component: GlobalSearch,
  args: {
    go: fn(),
    search: (query: string) => Promise.resolve({ ...SEARCH_ANSWER, query }),
  },
  decorators: [
    (Story) => (
      <div className="flex min-h-[420px] items-start bg-canvas p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GlobalSearch>

export default meta

type Story = StoryObj<typeof meta>

/** No history: focused and empty, nothing opens. */
export const Empty: Story = {
  beforeEach: () => forgetRecent(),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('combobox'))
    await expect(page.queryByRole('listbox')).toBeNull()
  },
}

/** With history: the last searches and opened films, and "Limpar". */
export const Recent: Story = {
  beforeEach: () => {
    forgetRecent()
    remember({
      key: 'tt9000401',
      href: '/filme/tt9000401',
      title: 'Fronteira',
      year: 2008,
      original: 'Frontier',
      meta: 'Rui Tavares',
    })
    remember(queryItem('helena prado'))
    return forgetRecent
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('combobox'))
    const list = await page.findByRole('listbox', { name: 'Buscas recentes' })
    await expect(within(list).getAllByRole('option')).toHaveLength(2)
    await expect(page.getByRole('button', { name: 'Limpar' })).toBeVisible()
  },
}

export const Suggestions: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    const box = page.getByRole('combobox', {
      name: 'Buscar filmes, séries e pessoas',
    })
    await userEvent.type(box, 'fronteira')
    const list = await page.findByRole('listbox')
    await expect(within(list).getAllByRole('option')).toHaveLength(4)
    await userEvent.keyboard('{ArrowDown}')
    await expect(box).toHaveAttribute('aria-activedescendant')
    await userEvent.keyboard('{Enter}')
    await expect(args.go).toHaveBeenCalledWith('/filme/tt9000401')
  },
}

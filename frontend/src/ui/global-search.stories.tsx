// The top bar's search box (#476), on the case's black as in the bar: the
// list it offers as the Dono types, walked with the arrows. The search is
// the fixture's answer, whatever is typed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GlobalSearch } from './global-search'
import { SEARCH_ANSWER } from './search-results.fixture'

const meta = {
  component: GlobalSearch,
  args: {
    go: fn(),
    search: (query: string) => Promise.resolve({ ...SEARCH_ANSWER, query }),
  },
  decorators: [
    (Story) => (
      <div className="flex min-h-[420px] items-start bg-case p-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GlobalSearch>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {}

export const Suggestions: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    const box = page.getByRole('combobox', { name: 'Buscar filmes e pessoas' })
    await userEvent.type(box, 'fronteira')
    const list = await page.findByRole('listbox')
    await expect(within(list).getAllByRole('option')).toHaveLength(4)
    await userEvent.keyboard('{ArrowDown}')
    await expect(box).toHaveAttribute('aria-activedescendant')
    await userEvent.keyboard('{Enter}')
    await expect(args.go).toHaveBeenCalledWith('/filme/tt9000401')
  },
}

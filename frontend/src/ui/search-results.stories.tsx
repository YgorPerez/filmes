// `/buscar?q=` (#476): films, people and series the text finds; the page
// with no text; nothing found; and the text too short.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { SearchScreen } from './search-results'
import { SEARCH_ANSWER } from './search-results.fixture'

const meta = {
  component: SearchScreen,
  args: { answer: SEARCH_ANSWER },
} satisfies Meta<typeof SearchScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Found: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: /Fronteira \(2008\)/ }),
    ).toHaveAttribute('href', '/filme/tt9000401')
    await expect(page.getByRole('link', { name: /Lia Moura/ })).toHaveAttribute(
      'href',
      '/nome/Q9000006',
    )
  },
}

export const NoText: Story = { args: { answer: null } }

export const Nothing: Story = {
  args: {
    answer: {
      query: 'zzz',
      found: {
        query: 'zzz',
        films: [],
        people: [],
        genres: [],
        series: [],
        shows: [],
      },
    },
  },
}

export const TooShort: Story = {
  args: { answer: { query: 'z', refused: 'curta' } },
}

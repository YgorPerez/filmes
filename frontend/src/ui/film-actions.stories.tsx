import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmActions, FilmPageActions } from './film-actions'
import { FILM_PAGE, SHOW_PAGE } from './screens/title-samples.fixture'

// What she does with the title (#2974): the row of the page, and the buttons
// of the sheet a poster opens.

const viewer = FILM_PAGE.viewer!

const meta = {
  title: 'Title page/Actions',
  component: FilmPageActions,
  decorators: [dark],
  args: {
    page: FILM_PAGE,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
    mediaSlot: fn(),
  },
} satisfies Meta<typeof FilmPageActions>
export default meta
type Story = StoryObj<typeof meta>

export const Page: Story = {
  play: async ({ canvas, userEvent }) => {
    const more = canvas.getByRole('button', { name: 'Mais' })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(more)
    await expect(more).toHaveAttribute('aria-expanded', 'true')
  },
}

export const PageOfAShow: Story = { args: { page: SHOW_PAGE } }

export const PageOfAVisitor: Story = {
  args: { page: { ...FILM_PAGE, viewer: null } },
}

export const Sheet: Story = {
  render: () => (
    <FilmActions
      title={FILM_PAGE.title}
      film={FILM_PAGE.id}
      viewer={viewer}
      coverSheet
    />
  ),
}

/** With a Nota and no Declarado, the page asks why. */
export const SheetRated: Story = {
  render: () => (
    <FilmActions
      title={FILM_PAGE.title}
      film={FILM_PAGE.id}
      viewer={{
        ...viewer,
        predicted: null,
        rating: {
          id: 'n1',
          value: 9,
          text: '9',
          date: '2026-11-10',
          source: 'filmes',
          watch: null,
        },
      }}
    />
  ),
}

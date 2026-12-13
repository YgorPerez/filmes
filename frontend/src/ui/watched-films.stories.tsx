// What she watched outside the Diário (#1681): "Também viram" under the
// Feed and the Perfil's "Já viu", with her Nota, a reacted film's badge,
// the next page and her own switch off.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { WATCHED_ROWS } from './feed.fixture'
import { AlsoWatched, ProfileWatched } from './watched-films'
import { WATCHED } from './watched-films.copy'

// Her Perfil: one person's films, each once, one of them with reactions.
const FILMS = [
  ...(WATCHED_ROWS[0]?.films ?? []).filter((film) => film.film !== 'tt9000101'),
  ...(WATCHED_ROWS[1]?.films ?? []).filter((film) => film.film === 'tt9000101'),
]

const meta = {
  component: ProfileWatched,
  args: { handle: 'beto', films: FILMS, total: 812, hasMore: false },
} satisfies Meta<typeof ProfileWatched>

export default meta

type Story = StoryObj<typeof meta>

export const Grid: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: /Já viu/u }),
    ).toHaveTextContent('812 filmes')
    await expect(page.getAllByText('10 de 10')[0]).toBeVisible()
    await expect(
      page.getAllByRole('link', { name: /Cais 2/u })[0],
    ).toHaveAttribute('href', '/u/beto/viu/tt9000201')
    await expect(
      page.getByText('2 curtidas e 1 comentário'),
    ).toBeInTheDocument()
  },
}

/** The next page by hand. */
export const More: Story = {
  args: {
    hasMore: true,
    more: { more: fn(), loading: false, failed: false },
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', {
        name: WATCHED.section.pages.more,
      }),
    )
    await expect(args.more?.more).toHaveBeenCalled()
  },
}

/** Her own Perfil with the switch off: the line to turn it on. */
export const OwnOff: Story = {
  args: {
    films: [],
    total: 0,
    note: <a href="/meu-gosto/conta#perfil">{WATCHED.section.off}</a>,
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: WATCHED.section.off }),
    ).toBeVisible()
  },
}

/** Nothing to show, nothing drawn. */
export const Nothing: Story = {
  args: { films: [], total: 0 },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('#ja-viu')).toBeNull()
  },
}

/** "Também viram" under the Feed. */
export const AlsoWatchedRows: Story = {
  render: () => <AlsoWatched rows={WATCHED_ROWS} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { name: 'Beto' })).toBeVisible()
    await expect(
      page.getByRole('link', { name: WATCHED.alsoWatched.more('Beto', 804) }),
    ).toHaveAttribute('href', '/u/beto#ja-viu')
  },
}

export const Dark: Story = { decorators: [dark] }

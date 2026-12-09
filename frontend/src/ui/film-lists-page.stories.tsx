// `/filme/<id>/listas` (#1174): the second page of a film's Listas, with
// the way to the pages around it, and a film in no public Lista.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmListsScreen } from './film-lists-page'
import { FILM_SOCIAL_NONE, FILM_SOCIAL_SAMPLE } from './film-social.fixture'

const meta = {
  component: FilmListsScreen,
  parameters: { layout: 'fullscreen', tapTargets: true },
  args: { lists: { ...FILM_SOCIAL_SAMPLE.lists, page: 2 } },
} satisfies Meta<typeof FilmListsScreen>

export default meta

type Story = StoryObj<typeof meta>

export const MiddlePage: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Listas com O Farol de Areia' }),
    ).toBeVisible()
    await expect(page.getByText('7 Listas públicas')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Página anterior' }),
    ).toHaveAttribute('href', '/filme/tt9000101/listas')
    await expect(
      page.getByRole('link', { name: 'Próxima página' }),
    ).toHaveAttribute('href', '/filme/tt9000101/listas?pagina=3')
  },
}

export const NoLists: Story = {
  args: { lists: FILM_SOCIAL_NONE.lists },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Nenhuma Lista pública tem este título.'),
    ).toBeVisible()
    await expect(
      within(canvasElement).queryByRole('navigation', { name: 'Páginas' }),
    ).toBeNull()
  },
}

/** The first page: the way to the film and to the next page, none back. */
export const FirstPage: Story = {
  args: { lists: FILM_SOCIAL_SAMPLE.lists },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(
      page.getByRole('link', { name: 'Próxima página' }),
    ).toHaveAttribute('href', '/filme/tt9000101/listas?pagina=2')
    await expect(
      page.queryByRole('link', { name: 'Página anterior' }),
    ).toBeNull()
  },
}

/** The last page of a Série de TV's Listas. */
export const ShowLastPage: Story = {
  args: {
    lists: { ...FILM_SOCIAL_SAMPLE.lists, kind: 'show', page: 3, more: false },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: 'Página anterior' }),
    ).toHaveAttribute('href', '/serie/tt9000101/listas?pagina=2')
    await expect(
      page.queryByRole('link', { name: 'Próxima página' }),
    ).toBeNull()
  },
}

/** The engine failed: the page says so, with no Listas. */
export const Unavailable: Story = {
  args: { lists: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).not.toBe('')
    await expect(within(canvasElement).queryByText(/Listas com/u)).toBeNull()
  },
}

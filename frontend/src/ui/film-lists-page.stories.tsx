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
  },
}

export const Unavailable: Story = { args: { lists: null } }

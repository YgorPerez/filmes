// The film page (#472): a film the Dono never rated, with her Nota
// prevista; one she rated, with her Veto and Declarado; the 404; and the
// engine that failed. With the backdrop and without the critics (#570).
// With "Amigos que viram" (#600). A Série de TV's page with its seasons (#529).
// Redesigned for the phone (#990): dark by default, light too, Onde
// assistir, and the skeleton while it loads.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from './film-page'
import {
  FILM_PAGE_BACKDROP,
  FILM_PAGE_MANY_LINES,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { FILM_SOCIAL_SAMPLE } from './film-social.fixture'
import { FRIENDS_WATCHED } from './friends-watched.fixture'
import { WITH_LOGOS } from './watch-providers.fixture'

const meta = {
  component: FilmScreen,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: FILM_PAGE_SAMPLE, providers: WITH_LOGOS },
  decorators: [dark],
} satisfies Meta<typeof FilmScreen>

export default meta

type Story = StoryObj<typeof meta>

export const NotRated: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cais 2' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Helena Prado' }),
    ).toHaveAttribute('href', '/nome/Q9000001')
    await expect(page.getByText(/Nota prevista para você: 8,8/)).toBeVisible()
  },
}

export const Rated: Story = {
  args: { page: FILM_PAGE_RATED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // #1087: once, over the scale; a Sessão's Fonte by its day.
    await expect(page.getAllByText(/Sua nota/)).toHaveLength(1)
    await expect(page.getByText(/Sua nota: 10 de 10/)).toBeVisible()
    await expect(page.getByText('Fonte: Sessão de 28 nov')).toBeVisible()
    await expect(page.getByText(/Seu Veto: “nunca vê terror”/)).toBeVisible()
    // #930: her Letterboxd tags as tags, the list under a neutral title.
    await expect(
      page.getByText('Você marcou com as tags cinema e chuva'),
    ).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'O que o filmes sabe' }),
    ).toBeVisible()
  },
}

export const NotRatedLight: Story = { decorators: [light] }

/** 9 lines (#1086): the strongest 5, and the rest behind "Mais 4
 * motivos", which opens. */
export const ManyLines: Story = {
  args: { page: FILM_PAGE_MANY_LINES },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const more = page.getByText('Mais 4 motivos')
    await expect(more).toBeVisible()
    await expect(page.queryByText(/produzido por Caio Reis/u)).not.toBeVisible()
    await userEvent.click(more)
    await expect(page.getByText(/produzido por Caio Reis/u)).toBeVisible()
  },
}

export const WithBackdrop: Story = {
  args: { page: FILM_PAGE_BACKDROP, friends: FRIENDS_WATCHED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cais 2' }),
    ).toBeVisible()
    await expect(page.getByText('93% no Rotten Tomatoes')).toBeVisible()
  },
}

export const WithoutCritics: Story = {
  args: { page: { ...FILM_PAGE_SAMPLE, critics: [] } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Ficha técnica' }),
    ).toBeVisible()
    await expect(page.queryByText('Crítica')).toBeNull()
  },
}

export const AfterAnAction: Story = {
  args: { page: FILM_PAGE_RATED, notice: 'nota' },
}

/** The Listas the film is in and whose Favoritos (#1174), under Amigos
 * que viram. */
export const WithListsAndFavorites: Story = {
  args: { friends: FRIENDS_WATCHED, social: FILM_SOCIAL_SAMPLE },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Em 7 Listas' }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Nos Favoritos de' }),
    ).toBeVisible()
  },
}

export const WithFriends: Story = {
  args: { friends: FRIENDS_WATCHED },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: 'Registrar no diário' }),
    ).toHaveAttribute('href', '/diario?filme=tt9016502')
    await expect(page.getByText('Média dos amigos: 7,5 de 10')).toBeVisible()
  },
}

export const WithoutViewer: Story = {
  args: { page: { ...FILM_PAGE_SAMPLE, viewer: null } },
}

export const WithBackdropLight: Story = {
  args: { page: FILM_PAGE_BACKDROP },
  decorators: [light],
}

export const Unavailable: Story = { args: { page: null } }

/** While the page loads (#990): its shape, no spinner. */
export const Loading: Story = {
  render: () => <FilmScreenSkeleton />,
}

export const Unknown: Story = {
  render: () => <UnknownFilm />,
}

/** A Série de TV (#529): the year range, the seasons and her progress. */
export const Show: Story = {
  args: { page: SHOW_PAGE_SAMPLE },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Estação Norte' }),
    ).toBeVisible()
    await expect(page.getByText(/^2015– ·/)).toBeVisible()
    await expect(page.getByText(/^A seguir: T2E1/u)).toBeVisible()
  },
}

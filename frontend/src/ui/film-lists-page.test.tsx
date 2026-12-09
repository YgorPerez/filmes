// @vitest-environment jsdom
// `/filme/<id>/listas` (#1174): every Lista with the title, the pages
// around this one, the empty page and the engine that failed; and her
// Favoritos on the Perfil.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { FilmListsScreen } from './film-lists-page'
import { FILM_SOCIAL_NONE, FILM_SOCIAL_SAMPLE } from './film-social.fixture'
import { ProfileFavorites } from './profile-favorites'

afterEach(cleanup)

const href = (name: string) =>
  screen.getByRole('link', { name }).getAttribute('href')

it('lists the page’s Listas, with the way back and to the next page', () => {
  render(<FilmListsScreen lists={FILM_SOCIAL_SAMPLE.lists} />)
  expect(
    screen.getByRole('heading', { name: 'Listas com O Farol de Areia' }),
  ).toBeTruthy()
  expect(screen.getByText('7 Listas públicas')).toBeTruthy()
  expect(href('O Farol de Areia')).toBe('/filme/tt9000101')
  expect(href('Próxima página')).toBe('/filme/tt9000101/listas?pagina=2')
  expect(screen.queryByRole('link', { name: 'Página anterior' })).toBeNull()
})

it('links the page before on a later page of a show', () => {
  render(
    <FilmListsScreen
      lists={{
        ...FILM_SOCIAL_SAMPLE.lists,
        kind: 'show',
        page: 3,
        more: false,
      }}
    />,
  )
  expect(href('Página anterior')).toBe('/serie/tt9000101/listas?pagina=2')
  expect(screen.queryByRole('link', { name: 'Próxima página' })).toBeNull()
})

it('says when no Lista has the title, and when the engine failed', () => {
  render(<FilmListsScreen lists={{ ...FILM_SOCIAL_NONE.lists, total: 0 }} />)
  expect(
    screen.getByText('Nenhuma Lista pública tem este título.'),
  ).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Páginas' })).toBeNull()
  cleanup()
  render(<FilmListsScreen lists={null} />)
  expect(screen.getAllByText(/./).length).toBeGreaterThan(0)
  expect(screen.queryByText('Listas com')).toBeNull()
})

it('shows her Favoritos as links to each film, and nothing without one', () => {
  const { container } = render(<ProfileFavorites favorites={[]} />)
  expect(container.textContent).toBe('')
  cleanup()
  render(
    <ProfileFavorites
      favorites={[
        {
          film: 'tt9000101',
          title: 'O Farol de Areia',
          year: 2012,
          poster: 'https://image.tmdb.org/t/p/w342/a.jpg',
        },
        {
          film: 'tt9000104',
          title: 'As Horas Lentas',
          year: null,
          poster: null,
        },
      ]}
    />,
  )
  expect(screen.getByRole('heading', { name: 'Favoritos' })).toBeTruthy()
  expect(href('O Farol de Areia (2012)')).toBe('/filme/tt9000101')
  expect(href('As Horas Lentas')).toBe('/filme/tt9000104')
})

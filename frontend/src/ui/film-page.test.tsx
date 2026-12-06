// @vitest-environment happy-dom
// The film page (#472): the titles, chips, credits, series and distinctions
// the engine gives, the viewer's own part, and the pages for a failed engine
// and an unknown film.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { FilmPage } from '@filmes/engine'
import { FilmScreen, UnknownFilm } from './film-page'
import { FILM_PAGE } from './film-page.copy'
import { EMPTY_DETAILS } from './film-details.fixture'
import {
  FILM_PAGE_BACKDROP,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  SHOW_PAGE_FINISHED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { FRIENDS_WATCHED } from './friends-watched.fixture'

afterEach(cleanup)

const BARE: FilmPage = {
  ...FILM_PAGE_SAMPLE,
  originalTitle: null,
  year: null,
  runtime: null,
  duration: null,
  genres: [],
  directors: [],
  writers: [],
  cast: [],
  series: [],
  awards: [],
  curatedLists: [],
  synopsis: null,
  trailer: null,
  details: EMPTY_DETAILS,
  critics: [],
  viewer: null,
}

// FilmScreen:
it('shows the titles, the credits linked to their pages and the series', () => {
  render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
  expect(screen.getByRole('heading', { level: 1, name: 'Cais 2' })).toBeTruthy()
  expect(screen.getByText('Pier 2')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Helena Prado' })).toHaveProperty(
    'href',
    expect.stringContaining('/nome/Q9000001'),
  )
  expect(screen.getByRole('link', { name: /Cais 3/ })).toHaveProperty(
    'href',
    expect.stringContaining('/filme/tt9016503'),
  )
  expect(
    screen.getByText(/Cais 2/, { selector: '[aria-current]' }),
  ).toBeTruthy()
  expect(screen.getByText('na Criterion Collection')).toBeTruthy()
  const why = screen.getByRole('list', { name: FILM_PAGE.why })
  expect(within(why).getAllByRole('listitem')).toHaveLength(2)
})

it('lists the viewer’s Nota, Vetos and Declarados', () => {
  render(<FilmScreen page={FILM_PAGE_RATED} />)
  const you = screen.getByRole('region', { name: FILM_PAGE.you })
  expect(within(you).getByText(/nunca vê terror/)).toBeTruthy()
  expect(within(you).getByText(/odiei o final/)).toBeTruthy()
})

it('says when the viewer only saw the film, with no lines', () => {
  const page: FilmPage = {
    ...FILM_PAGE_RATED,
    synopsisLanguage: 'en',
    viewer: {
      ...FILM_PAGE_RATED.viewer!,
      rating: null,
      lines: [],
      vetoes: [],
      statements: [],
    },
  }
  render(<FilmScreen page={page} />)
  expect(screen.getByText(FILM_PAGE.withoutFact)).toBeTruthy()
  expect(document.querySelector('p[lang="en"]')).toBeTruthy()
})

it('leaves out every part the film lacks', () => {
  render(<FilmScreen page={BARE} />)
  expect(screen.queryByRole('region', { name: FILM_PAGE.you })).toBeNull()
  expect(screen.queryByText('Ficha técnica')).toBeNull()
  expect(screen.queryByText(FILM_PAGE.distinctions)).toBeNull()
  expect(screen.queryByText(FILM_PAGE.critics)).toBeNull()
  expect(screen.queryByRole('img', { name: /Classificação/i })).toBeNull()
  expect(screen.queryByTestId('film-backdrop')).toBeNull()
  expect(screen.queryByText('Pier 2')).toBeNull()
})

it('shows the Ficha técnica, the ClassInd badge and the critics', () => {
  render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
  expect(screen.getByRole('heading', { name: 'Ficha técnica' })).toBeTruthy()
  expect(screen.getByText('Duda Alves')).toBeTruthy()
  expect(
    screen.getAllByRole('img', { name: 'Classificação indicativa: 14 anos' })
      .length,
  ).toBeGreaterThan(0)
  expect(screen.getByText('93% no Rotten Tomatoes')).toBeTruthy()
  expect(screen.queryByTestId('film-backdrop')).toBeNull()
})

it('puts the header on the backdrop, in the dark', () => {
  render(<FilmScreen page={FILM_PAGE_BACKDROP} />)
  const header = screen.getByTestId('film-backdrop')
  expect(header.getAttribute('data-theme')).toBe('dark')
  expect(header.querySelector('img')?.getAttribute('src')).toBe(
    FILM_PAGE_BACKDROP.details.backdrop,
  )
  expect(
    within(header).getByRole('heading', { level: 1, name: 'Cais 2' }),
  ).toBeTruthy()
})

it('has "Registrar no diário" for the film and the friends who watched it', () => {
  render(<FilmScreen page={FILM_PAGE_SAMPLE} friends={FRIENDS_WATCHED} />)
  const you = screen.getByRole('region', { name: FILM_PAGE.you })
  expect(
    within(you).getByRole('link', { name: FILM_PAGE.logDiary }),
  ).toHaveProperty(
    'href',
    expect.stringContaining(`/diario?filme=${FILM_PAGE_SAMPLE.id}`),
  )
  expect(screen.getByRole('region', { name: 'Amigos que viram' })).toBeTruthy()
})

it('leaves out the friends when they could not be read', () => {
  render(<FilmScreen page={FILM_PAGE_SAMPLE} friends={null} />)
  expect(screen.queryByRole('region', { name: 'Amigos que viram' })).toBeNull()
})

it('draws a show: its year range, episode length and seasons (#529)', () => {
  render(<FilmScreen page={SHOW_PAGE_FINISHED} />)
  expect(
    screen.getByRole('heading', { level: 1, name: 'Estação Norte' }),
  ).toBeTruthy()
  expect(screen.getByText('2015–2022')).toBeTruthy()
  expect(screen.getByText(FILM_PAGE.episodeLength('30min'))).toBeTruthy()
  expect(screen.getByRole('list', { name: 'Temporada 2' })).toBeTruthy()
  // Her progress says it; no "Você já viu" for a show.
  expect(screen.queryByText(/^Você já viu/u)).toBeNull()
  expect(screen.getByRole('region', { name: FILM_PAGE.youShow })).toBeTruthy()
})

it('says a running show has no end year', () => {
  render(<FilmScreen page={SHOW_PAGE_SAMPLE} />)
  expect(screen.getByText('2015–')).toBeTruthy()
})

it('says the engine failed', () => {
  render(<FilmScreen page={null} />)
  expect(screen.getByText(FILM_PAGE.unavailable)).toBeTruthy()
})

describe('UnknownFilm', () => {
  it('says the Catálogo has no such film and links home', () => {
    render(<UnknownFilm />)
    expect(
      screen.getByRole('heading', { level: 1, name: FILM_PAGE.unknown.title }),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: FILM_PAGE.unknown.home }),
    ).toHaveProperty('href', expect.stringMatching(/\/$/))
  })
})

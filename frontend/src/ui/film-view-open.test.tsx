// @vitest-environment happy-dom
// The film page open to anyone (#1175): the shortcuts to the sections the
// page has, the share link, the day the offers were checked, and, for a
// visitor, the way in where her part would be, with nothing of a Pessoa.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import type { FilmPage } from '@filmes/engine'
import { EMPTY_DETAILS } from './film-details.fixture'
import { FilmScreen, FilmScreenSkeleton } from './film-page'
import { FILM_PAGE } from './film-page.copy'
import { SessionFilmSheetView } from './session-film-sheet'
import { OWNER_DECK } from './session-votes.fixture'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_SAMPLE,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { FILM_ACTIONS } from './film-actions.copy'
import { fichaOf, sectionsOf } from './film-sections'
import { WITH_LOGOS } from './watch-providers.fixture'

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

const ADDRESS = 'https://cinema.example/filme/tt9016502'
const VISITOR: FilmPage = { ...FILM_PAGE_SAMPLE, viewer: null }

const shortcuts = () =>
  within(screen.getByRole('navigation', { name: 'Nesta página' }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')])

it('leads to each section the page has, by an anchor on the page', () => {
  const { container } = render(
    <FilmScreen
      page={FILM_PAGE_SAMPLE}
      providers={WITH_LOGOS}
      address={ADDRESS}
    />,
  )

  expect(shortcuts()).toEqual([
    ['Onde assistir', '#onde-assistir'],
    ['Sinopse', '#sinopse'],
    ['Ficha', '#ficha'],
    ['Por que', '#por-que'],
  ])
  for (const [, href] of shortcuts())
    expect(container.querySelector(href!)).not.toBeNull()
})

it('leaves a prize tag to "Prêmios e listas" when the page has it', () => {
  const tags = [
    { tag: 'oscar (best picture)', label: 'Oscar de melhor filme' },
    { tag: 'criterion', label: 'Criterion' },
    { tag: 'heist', label: 'assalto' },
  ]
  const page: FilmPage = {
    ...VISITOR,
    details: { ...EMPTY_DETAILS, tags },
    awards: ['ganhou o Oscar de melhor filme'],
  }
  expect(fichaOf(page).tags.map(({ label }) => label)).toEqual(['assalto'])
  const bare: FilmPage = { ...page, awards: [], curatedLists: [] }
  expect(fichaOf(bare).tags).toEqual(tags)
})

it('has no shortcut to a section the page lacks', () => {
  const bare: FilmPage = {
    ...VISITOR,
    synopsis: null,
    details: EMPTY_DETAILS,
  }
  expect(sectionsOf(bare, null)).toEqual([])
  expect(sectionsOf(VISITOR, WITH_LOGOS)).not.toContain('why')

  render(<FilmScreen page={bare} address={ADDRESS} visitor />)
  expect(screen.queryByRole('navigation', { name: 'Nesta página' })).toBeNull()
})

it('shares the page’s address, and says when the offers were checked', () => {
  render(
    <FilmScreen
      page={FILM_PAGE_SAMPLE}
      providers={WITH_LOGOS}
      address={ADDRESS}
    />,
  )
  // Hydrated in the test: the button; the field is the page's without it.
  expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeTruthy()
  expect(screen.getByText('conferido em 8 dez')).toBeTruthy()
})

it('a visitor gets the way in, each action saying what it does, and back here', () => {
  render(
    <FilmScreen
      page={VISITOR}
      providers={WITH_LOGOS}
      address={ADDRESS}
      visitor
    />,
  )
  const part = within(screen.getByRole('region', { name: 'Você e este filme' }))
  const back = '/entrar?voltar=%2Ffilme%2Ftt9016502'

  expect(part.getByRole('link', { name: 'Entrar' }).getAttribute('href')).toBe(
    back,
  )
  const want = part.getByRole('link', { name: /Quero ver/ })
  expect(want.textContent).toContain('guardar o filme na sua lista')
  expect(want.getAttribute('href')).toBe(back)
  // No form posts, no way back into the app, no "Por que".
  expect(document.querySelector('form')).toBeNull()
  expect(document.querySelector('[data-back]')).toBeNull()
  expect(document.querySelector('#por-que')).toBeNull()
})

it('a series says série, and the skeleton has no way back for a visitor', () => {
  render(
    <FilmScreen
      page={{ ...SHOW_PAGE_SAMPLE, viewer: null }}
      address="https://cinema.example/serie/tt9050701"
      visitor
    />,
  )
  const part = within(screen.getByRole('region', { name: 'Você e esta série' }))
  expect(part.getByRole('link', { name: /Quero ver/ }).textContent).toContain(
    'guardar a série',
  )
  cleanup()

  render(<FilmScreenSkeleton visitor />)
  expect(document.querySelector('[data-back]')).toBeNull()
  cleanup()
  render(<FilmScreenSkeleton />)
  expect(document.querySelector('[data-back]')).not.toBeNull()
})

it('opened from a vote’s card, leads back to it, for a guest too (#1585)', () => {
  const stay = (event: Event) => event.preventDefault()
  document.addEventListener('click', stay)
  try {
    render(
      <SessionFilmSheetView
        id={FILM_PAGE_SAMPLE.id}
        onClose={() => {}}
        presentes={{ people: OWNER_DECK.people, sheet: null }}
        vote
        state={{
          status: 'ready',
          data: { page: FILM_PAGE_SAMPLE, friends: null, providers: null },
        }}
      />,
    )
    fireEvent.click(
      screen.getByRole('link', { hidden: true, name: FILM_PAGE.openPage }),
    )
  } finally {
    document.removeEventListener('click', stay)
  }
  cleanup()

  render(<FilmScreen page={VISITOR} visitor />)
  expect(
    screen
      .getByRole('link', { name: FILM_PAGE.backToVote })
      .getAttribute('href'),
  ).toBe(`${location.pathname}${location.search}`)
})

it('opened from anywhere else, has no way back to a vote (#1585)', () => {
  render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
  expect(screen.queryByRole('link', { name: FILM_PAGE.backToVote })).toBeNull()
})

it('opened from a vote’s card, her first button is the way back to it (#1648)', () => {
  const stay = (event: Event) => event.preventDefault()
  document.addEventListener('click', stay)
  try {
    render(
      <SessionFilmSheetView
        id={FILM_PAGE_SAMPLE.id}
        onClose={() => {}}
        presentes={{ people: OWNER_DECK.people, sheet: null }}
        vote
        state={{
          status: 'ready',
          data: { page: FILM_PAGE_SAMPLE, friends: null, providers: null },
        }}
      />,
    )
    fireEvent.click(
      screen.getByRole('link', { hidden: true, name: FILM_PAGE.openPage }),
    )
  } finally {
    document.removeEventListener('click', stay)
  }
  cleanup()

  render(<FilmScreen page={FILM_PAGE_ON_MY_LIST} />)
  const part = screen.getByRole('region', { name: FILM_PAGE.you })
  const first = part.querySelector<HTMLElement>('a, button')!
  expect(first.textContent).toBe(FILM_PAGE.backToVote)
  expect(first.getAttribute('href')).toBe(
    `${location.pathname}${location.search}`,
  )
  // The new Sessão, which led on a film on her list, joins the row.
  expect(
    within(part).getAllByRole('link', { name: FILM_ACTIONS.similar.film }),
  ).toHaveLength(1)
})

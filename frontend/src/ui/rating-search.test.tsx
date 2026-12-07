// @vitest-environment happy-dom
// Dar notas's Catálogo search (#923): before the JavaScript, a GET form
// whose pick opens the film on the card, the search kept; with it, each
// film found says her Nota, asked once as the films come up.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import {
  RatingSearch,
  type LoadRatings,
  type SearchedFilm,
} from './rating-search'
import { RATINGS } from './ratings.copy'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const film = (id: string, title: string) => ({
  id,
  title,
  year: 2021,
  votes: 1200,
  rating: 7.4,
  directors: ['Rui Tavares'],
  brTitle: null,
  originalTitle: null,
  exact: false,
})
const FOUND: SearchAnswer = {
  query: 'casa',
  found: {
    query: 'casa',
    people: [],
    genres: [],
    shows: [],
    series: [],
    films: [film('tt9000602', 'Casa Cheia'), film('tt9000603', 'Casa Vazia')],
  },
}

it('before the JavaScript, a pick opens the film on the card, with the search kept', () => {
  document.body.innerHTML = renderToString(
    <RatingSearch
      initial={FOUND}
      rated={{ tt9000602: 8 }}
      pending={{}}
      onRate={() => undefined}
    />,
  )
  const picks = [...document.querySelectorAll('a')]
    .map((a) => a.getAttribute('href'))
    .filter((href) => href?.includes('filme='))
  expect(picks).toContain('/meu-gosto/notas?filme=tt9000602&buscar=casa')
  expect(document.body.textContent).toContain(RATINGS.yourRating(8))
})

it('asks her Notas of the films found once, and says each in its row', async () => {
  const loadRatings = vi.fn<LoadRatings>((ids) =>
    Promise.resolve(
      ids.includes('tt9000603')
        ? { tt9000603: 6 }
        : ({} as Record<string, number>),
    ),
  )
  const onRate = vi.fn<(film: SearchedFilm, rating: number) => void>()
  render(
    <RatingSearch
      initial={FOUND}
      rated={{ tt9000602: 8 }}
      pending={{}}
      onRate={onRate}
      loadRatings={loadRatings}
    />,
  )
  // The Nota the page knew is not asked again.
  await waitFor(() => expect(loadRatings).toHaveBeenCalledWith(['tt9000603']))
  expect(loadRatings).toHaveBeenCalledTimes(1)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  await waitFor(() =>
    expect(
      screen.getByRole('option', { name: /^Casa Vazia/ }).textContent,
    ).toContain(RATINGS.yourRating(6)),
  )
  expect(
    screen.getByRole('option', { name: /^Casa Cheia/ }).textContent,
  ).toContain(RATINGS.yourRating(8))

  fireEvent.click(screen.getByRole('option', { name: /^Casa Cheia/ }))
  const scale = screen.getByRole('group', {
    name: RATINGS.scaleOf('Casa Cheia (2021)'),
  })
  // Her Nota is pressed on the scale.
  expect(
    within(scale)
      .getByRole('button', { name: 'Nota 8' })
      .getAttribute('aria-pressed'),
  ).toBe('true')
  fireEvent.click(within(scale).getByRole('button', { name: 'Nota 9' }))
  expect(onRate).toHaveBeenCalledWith(
    { id: 'tt9000602', title: 'Casa Cheia', year: 2021 },
    9,
  )
})

it('shows the draft’s Nota over the one written', () => {
  render(
    <RatingSearch
      initial={FOUND}
      rated={{ tt9000602: 8 }}
      pending={{ tt9000602: 5 }}
      onRate={() => undefined}
      loadRatings={() => Promise.reject(new Error('offline'))}
    />,
  )
  fireEvent.focus(screen.getByRole('combobox'))
  fireEvent.click(screen.getByRole('option', { name: /^Casa Cheia/ }))
  const scale = screen.getByRole('group', {
    name: RATINGS.scaleOf('Casa Cheia (2021)'),
  })
  expect(
    within(scale)
      .getByRole('button', { name: 'Nota 5' })
      .getAttribute('aria-pressed'),
  ).toBe('true')
})

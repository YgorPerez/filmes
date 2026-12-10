// @vitest-environment happy-dom
// The Catálogo search of the forms that post (#128): with the JavaScript,
// the Catálogo combobox (#924); before it, the field, the button and the
// answer, never a raw id.
import { cleanup, render, screen, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it } from 'vite-plus/test'
import type { SearchAnswer } from '#/platform/catalog-search'
import type { FeedbackPage } from '#/platform/feedback'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { FeedbackScreen } from './feedback'
import { NewSession } from './new-session'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const FOUND: SearchAnswer = {
  query: 'fronteira',
  found: {
    query: 'fronteira',
    films: [
      {
        id: 'tt9000401',
        title: 'Fronteira',
        year: 2008,
        votes: 40000,
        rating: 7.2,
        directors: ['Rui Tavares'],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
      {
        id: 'tt9001903',
        title: 'Fronteira II',
        year: null,
        votes: 8000,
        rating: null,
        directors: [],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [
      {
        id: 'Q9000006',
        label: 'Lia Moura',
        links: ['director', 'cast'],
        filmCount: 2,
        knownFor: [{ id: 'tt9000601', title: 'Pequenos Milagres', year: 2019 }],
        exact: false,
      },
    ],
    genres: [],
    shows: [
      {
        id: 'tt9050703',
        title: 'Estação Norte',
        year: 2015,
        endYear: null,
        seasons: 2,
        votes: 9000,
        rating: 7.6,
        exact: false,
      },
    ],
    series: [
      {
        id: 'Q9001903',
        label: 'Trilogia da Fronteira',
        links: ['series'],
        filmCount: 1,
        knownFor: [{ id: 'tt9000401', title: 'Fronteira', year: 2008 }],
        exact: false,
      },
    ],
  },
}

// Through the screens that show it: the card lives in `person-parts.tsx`,
// at fallow's coupling limit, so no test imports it on its own.
const PAGE: FeedbackPage = {
  id: '2026-11-20-bruno',
  date: '2026-11-20',
  request: null,
  attendees: [{ person: 'bruno', name: 'Bruno', owner: true }],
  moods: [],
  constraints: [],
  additions: [],
  stars: {},
  earlier: [],
  recommendation: [],
  satisfaction: [],
}

const showFeedback = (search: SearchAnswer) =>
  render(<FeedbackScreen session={PAGE.id} page={PAGE} search={search} />)

it('puts the film lookup in the same form as the request', () => {
  render(
    <NewSession
      options={{
        people: [{ person: 'bruno', name: 'Bruno', owner: true }],
        moods: [],
        noMoods: [],
        presets: [],
        today: null,
        sliders: [],
        popularTags: [],
      }}
      search={null}
      similar="tt1"
    />,
  )
  const form = screen.getByRole('form', {
    name: 'Nova Sessão',
  }) as HTMLFormElement
  const lookup = screen.getByRole('region', {
    name: CATALOG_SEARCH.title,
    hidden: true,
  })
  const search = within(lookup).getByRole('combobox', {
    hidden: true,
  }) as HTMLInputElement

  // With the JavaScript in, the search runs as the Dono types: no button.
  expect(search.form).toBe(form)
  expect(form.method).toBe('post')
  expect(within(lookup).queryByRole('button', { name: 'Buscar' })).toBeNull()
  expect(new FormData(form).get('parecido')).toBe('tt1')
  expect(screen.queryByRole('status')).toBeNull()
})

it('offers the films in the shared row, with no id', () => {
  showFeedback(FOUND)

  const box = screen.getByRole('combobox') as HTMLInputElement
  expect(box.value).toBe('fronteira')
  const list = screen.getByRole('listbox')
  const options = within(list).getAllByRole('option')
  expect(options).toHaveLength(2)
  expect(options[0]?.textContent).toContain('Rui Tavares · 40 mil votos')
  expect(options[1]?.textContent).toContain('Fronteira II')
  expect(list.textContent).not.toMatch(/tt\d+|Q\d+/u)
})

/** The Contar as the server sends it, before the JavaScript. */
const plainFeedback = (search: SearchAnswer) => {
  document.body.innerHTML = renderToString(
    <FeedbackScreen session={PAGE.id} page={PAGE} search={search} />,
  )
}

it('before the JavaScript, shows each kind with no id, "Usar" only on films', () => {
  plainFeedback(FOUND)

  const films = screen.getByRole('heading', { name: 'Filmes' })
    .nextElementSibling as HTMLElement
  expect(films.textContent).toContain('Rui Tavares · 40 mil votos')
  // The cover writes the title too, hidden from the reader (#1225).
  expect(
    within(films).getByText('Fronteira II', { ignore: '[aria-hidden="true"]' }),
  ).toBeTruthy()
  expect(screen.getAllByRole('link', { name: /^Usar/ })).toHaveLength(2)
  expect(
    screen.getByText('direção, elenco · 2 filmes · Pequenos Milagres (2019)'),
  ).toBeTruthy()
  expect(screen.getByText('série · 1 filme · Fronteira (2008)')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Gêneros' })).toBeNull()
  expect(document.body.textContent).not.toMatch(/tt\d{7}|Q\d{7}/u)
})

it('links each show to its page (#529)', () => {
  plainFeedback(FOUND)

  const shows = screen.getByRole('heading', {
    name: CATALOG_SEARCH.groups.shows,
  }).nextElementSibling as HTMLElement
  expect(
    within(shows).getByRole('link', { name: 'Estação Norte (2015–)' }),
  ).toHaveProperty('href', expect.stringMatching(/\/serie\/tt9050703$/u))
  expect(within(shows).getByText('2 temporadas · 9 mil votos')).toBeTruthy()
})

it('says when nothing matched, and why there is no answer', () => {
  const empty: SearchAnswer = {
    query: 'zzz',
    found: {
      query: 'zzz',
      films: [],
      people: [],
      genres: [],
      shows: [],
      series: [],
    },
  }
  showFeedback(empty)
  expect(screen.getByText(CATALOG_SEARCH.none).getAttribute('role')).toBe(
    'status',
  )

  cleanup()
  plainFeedback({ query: 'é', refused: 'curta' })
  expect(screen.getByRole('alert').textContent).toContain(
    CATALOG_SEARCH.refusals.curta,
  )
})

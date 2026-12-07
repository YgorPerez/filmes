// @vitest-environment jsdom
// `/buscar?q=` (#476): the films and the people of the Catálogo the text
// finds, each film to its page and each name to its; the genres and the
// series as text.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { SEARCH } from './search.copy'
import { SEARCH_ANSWER } from './search-results.fixture'
import { SearchScreen } from './search-results'

afterEach(cleanup)

const region = (name: string) => screen.getByRole('region', { name })

describe('SearchScreen', () => {
  it('links each film to its page, the Brazilian title over the original', () => {
    render(<SearchScreen answer={SEARCH_ANSWER} />)
    const films = region(CATALOG_SEARCH.groups.films)
    const link = within(films).getByRole('link', { name: /Fronteira \(2008\)/ })
    expect(link.getAttribute('href')).toBe('/filme/tt9000401')
    expect(link.textContent).toContain('Frontier')
    expect(link.textContent).toContain('Rui Tavares')
  })

  it('links each person to her name page, with her roles', () => {
    render(<SearchScreen answer={SEARCH_ANSWER} />)
    const people = region(CATALOG_SEARCH.groups.people)
    const link = within(people).getByRole('link', { name: /Lia Moura/ })
    expect(link.getAttribute('href')).toBe('/nome/Q9000006')
    expect(link.textContent).toContain('direção, elenco')
  })

  it('lists the series as text, and leaves out a kind with nothing', () => {
    render(<SearchScreen answer={SEARCH_ANSWER} />)
    const series = region(CATALOG_SEARCH.groups.series)
    expect(series.textContent).toContain('Trilogia da Fronteira')
    expect(within(series).queryByRole('link')).toBeNull()
    expect(
      screen.queryByRole('region', { name: CATALOG_SEARCH.groups.genres }),
    ).toBeNull()
  })

  it('lists the Séries de TV, each to its page, first when the query names one (#1042)', () => {
    const show = {
      id: 'tt9050701',
      title: 'Vila Serena',
      year: 2019,
      endYear: 2022,
      seasons: 3,
      votes: 52000,
      rating: 8.4,
      exact: true,
    }
    if (!('found' in SEARCH_ANSWER)) throw new Error('a found answer')
    const found = { ...SEARCH_ANSWER.found, shows: [show] }
    render(<SearchScreen answer={{ ...SEARCH_ANSWER, found }} />)
    const shows = region(CATALOG_SEARCH.groups.shows)
    const link = within(shows).getByRole('link', { name: /Vila Serena/ })
    expect(link.getAttribute('href')).toBe('/serie/tt9050701')
    expect(link.textContent).toContain('3 temporadas')
    // A film is exact too ("Fronteira"): the films stay first.
    const order = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'))
    expect(order.indexOf(CATALOG_SEARCH.groups.films)).toBeLessThan(
      order.indexOf(CATALOG_SEARCH.groups.shows),
    )
    cleanup()
    const films = found.films.map((f) => ({ ...f, exact: false }))
    render(
      <SearchScreen
        answer={{ ...SEARCH_ANSWER, found: { ...found, films } }}
      />,
    )
    const first = screen.getAllByRole('region')[0]
    expect(first?.getAttribute('aria-label')).toBe(CATALOG_SEARCH.groups.shows)
  })

  it('keeps the text in its own search form, a GET to /buscar', () => {
    render(<SearchScreen answer={SEARCH_ANSWER} />)
    const form = screen.getByRole('search', { name: SEARCH.title })
    expect(form.getAttribute('action')).toBe('/buscar')
    expect(within(form).getByRole('searchbox')).toHaveProperty(
      'value',
      'fronteira',
    )
  })

  it('asks for a text when there is none', () => {
    render(<SearchScreen answer={null} />)
    expect(screen.getByText(SEARCH.empty)).toBeTruthy()
  })

  it('says when nothing matched, and why it refused', () => {
    render(
      <SearchScreen
        answer={{
          query: 'zzz',
          found: {
            query: 'zzz',
            films: [],
            people: [],
            genres: [],
            series: [],
            shows: [],
          },
        }}
      />,
    )
    expect(screen.getByText(CATALOG_SEARCH.none)).toBeTruthy()
    cleanup()
    render(<SearchScreen answer={{ query: 'z', refused: 'curta' }} />)
    expect(screen.getByRole('alert').textContent).toBe(
      CATALOG_SEARCH.refusals.curta,
    )
  })
})

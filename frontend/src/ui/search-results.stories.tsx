// `/buscar?q=` (#476): films, people and series the text finds; the page
// with no text; nothing found; and the text too short.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { SEARCH } from './search.copy'
import { SearchScreen } from './search-results'
import { SEARCH_ANSWER } from './search-results.fixture'

const meta = {
  component: SearchScreen,
  args: { answer: SEARCH_ANSWER },
} satisfies Meta<typeof SearchScreen>

export default meta

type Story = StoryObj<typeof meta>

const regions = (canvasElement: HTMLElement) =>
  within(canvasElement)
    .getAllByRole('region')
    .map((r) => r.getAttribute('aria-label'))

/** Each film to its page, the Brazilian title over the original; each
 * person to her name page, with her roles. */
const filmsAndPeople = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const film = within(
    screen.getByRole('region', { name: CATALOG_SEARCH.groups.films }),
  ).getByRole('link', { name: /Fronteira \(2008\)/ })
  await expect(film.textContent).toContain('Frontier')
  await expect(film.textContent).toContain('Rui Tavares')
  const person = within(
    screen.getByRole('region', { name: CATALOG_SEARCH.groups.people }),
  ).getByRole('link', { name: /Lia Moura/ })
  await expect(person.textContent).toContain('direção, elenco')
}

/** The series as text, a kind with nothing left out, and the text kept
 * in its own search form, a GET to /buscar. */
const seriesAndForm = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const series = screen.getByRole('region', {
    name: CATALOG_SEARCH.groups.series,
  })
  await expect(series.textContent).toContain('Trilogia da Fronteira')
  await expect(within(series).queryByRole('link')).toBeNull()
  await expect(
    screen.queryByRole('region', { name: CATALOG_SEARCH.groups.genres }),
  ).toBeNull()
  const form = screen.getByRole('search', { name: SEARCH.title })
  await expect(form.getAttribute('action')).toBe('/buscar')
  await expect(within(form).getByRole('searchbox')).toHaveProperty(
    'value',
    'fronteira',
  )
}

const SHOW = {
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
const WITH_SHOW = { ...SEARCH_ANSWER.found, shows: [SHOW] }

export const Found: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('link', { name: /Fronteira \(2008\)/ }),
    ).toHaveAttribute('href', '/filme/tt9000401')
    await expect(page.getByRole('link', { name: /Lia Moura/ })).toHaveAttribute(
      'href',
      '/nome/Q9000006',
    )
    await filmsAndPeople(canvasElement)
    await seriesAndForm(canvasElement)
  },
}

/** A Série de TV to its page (#1042); a film is exact too, so the films
 * stay first. */
export const WithAShow: Story = {
  args: { answer: { ...SEARCH_ANSWER, found: WITH_SHOW } },
  play: async ({ canvasElement }) => {
    const shows = within(canvasElement).getByRole('region', {
      name: CATALOG_SEARCH.groups.shows,
    })
    const link = within(shows).getByRole('link', { name: /Vila Serena/ })
    await expect(link.getAttribute('href')).toBe('/serie/tt9050701')
    await expect(link.textContent).toContain('3 temporadas')
    const order = regions(canvasElement)
    await expect(order.indexOf(CATALOG_SEARCH.groups.films)).toBeLessThan(
      order.indexOf(CATALOG_SEARCH.groups.shows),
    )
  },
}

/** Only the show is exact: it comes first (#1042). */
export const TheShowFirst: Story = {
  args: {
    answer: {
      ...SEARCH_ANSWER,
      found: {
        ...WITH_SHOW,
        films: WITH_SHOW.films.map((f) => ({ ...f, exact: false })),
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(regions(canvasElement)[0]).toBe(CATALOG_SEARCH.groups.shows)
  },
}

export const NoText: Story = {
  args: { answer: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(SEARCH.empty)).toBeVisible()
  },
}

export const Nothing: Story = {
  args: {
    answer: {
      query: 'zzz',
      found: {
        query: 'zzz',
        films: [],
        people: [],
        genres: [],
        series: [],
        shows: [],
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(CATALOG_SEARCH.none),
    ).toBeVisible()
  },
}

export const TooShort: Story = {
  args: { answer: { query: 'z', refused: 'curta' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert').textContent).toBe(
      CATALOG_SEARCH.refusals.curta,
    )
  },
}

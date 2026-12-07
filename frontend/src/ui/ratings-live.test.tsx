// @vitest-environment happy-dom
// The rating screen with the JavaScript in (#240): Pronto posts by `fetch`,
// the page goes where the route answers through the router, and the
// draft hears the answer without a reload. The server's side is faked at
// its edge, `fetch`, answering `{ to }` as `answerFetch` does.
import type { FilmCard, RatingQueue } from '@filmes/engine'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { isRatingRefusal, writtenCount } from '#/content/rating-form'
import { RatingScreen } from './ratings'
import { RATINGS } from './ratings.copy'

const film = (id: string, title: string, year: number) => ({
  id,
  title,
  originalTitle: null,
  year,
  genres: [],
  directors: [],
  runtime: null,
})

const QUEUE: RatingQueue = {
  person: 'teo',
  rated: 0,
  needed: 20,
  films: [
    film('tt9000601', 'Pequenos Milagres', 2019),
    film('tt9000602', 'Casa Cheia', 2021),
  ],
}

/** The film picked in the search, on the card. */
const PICKED: FilmCard = {
  id: 'tt9000601',
  title: 'Pequenos Milagres',
  originalTitle: null,
  kind: 'film',
  year: 2019,
  endYear: null,
  seasons: null,
  runtime: null,
  directors: [],
  poster: null,
  synopsis: null,
  attributions: [],
}

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The screen under a router, reading `feito` and `erro` as its route. */
function renderRouted() {
  const router = createRouter({
    routeTree: createRootRoute({
      component: function Ratings() {
        const search: Record<string, unknown> = useSearch({ strict: false })
        return (
          <RatingScreen
            queue={QUEUE}
            search={null}
            film={PICKED.id}
            picked={PICKED}
            written={writtenCount(search.feito)}
            refusal={isRatingRefusal(search.erro) ? search.erro : undefined}
          />
        )
      },
    }),
    history: createMemoryHistory({ initialEntries: ['/meu-gosto/notas'] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

const card = async () => within(await screen.findByRole('article'))

const answering = (to: string) =>
  vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ to })))

it('writes the Notas by fetch, and the draft lets them go', async () => {
  const answered = answering('/meu-gosto/notas?feito=1')
  vi.stubGlobal('fetch', answered)
  // happy-dom lays nothing out: the notice scrolls into view in a browser.
  const scrolled = vi.fn<() => void>()
  Element.prototype.scrollIntoView = scrolled
  const router = renderRouted()
  const user = userEvent.setup()

  await user.click((await card()).getByRole('button', { name: 'Nota 8' }))
  expect(
    screen.getByText(RATINGS.announceRated(8, 'Pequenos Milagres')),
  ).toBeTruthy()
  await user.click(screen.getByRole('button', { name: RATINGS.doneLabel(1) }))

  expect(await screen.findByText(RATINGS.written(1))).toBeTruthy()
  // What the last tap said goes with the draft (#923).
  expect(
    screen.queryByText(RATINGS.announceRated(8, 'Pequenos Milagres')),
  ).toBeNull()
  expect(router.state.location.href).toBe('/meu-gosto/notas?feito=1')
  // Nothing left to send: the bar goes, and "Pedir filme" is the one
  // orange button (#274).
  expect(screen.queryByRole('region', { name: RATINGS.bar })).toBeNull()
  expect(scrolled).toHaveBeenCalled()
  const [, init] = answered.mock.calls[0] ?? []
  expect(new Headers(init?.headers).get('x-filmes-fetch')).toBe('1')
  expect((init?.body as FormData | undefined)?.get('nota.tt9000601')).toBe('8')
})

it('keeps the Notas when the post is refused', async () => {
  vi.stubGlobal('fetch', answering('/meu-gosto/notas?erro=indisponivel'))
  Element.prototype.scrollIntoView = () => {}
  renderRouted()
  const user = userEvent.setup()

  await user.click((await card()).getByRole('button', { name: 'Nota 8' }))
  await user.click(screen.getByRole('button', { name: RATINGS.doneLabel(1) }))

  expect((await screen.findByRole('alert')).textContent).toContain(
    RATINGS.refusals.indisponivel,
  )
  expect(
    screen.getByRole('button', { name: RATINGS.doneLabel(1) }),
  ).toBeTruthy()
})

it('says it is writing while Pronto runs, and takes no second post', async () => {
  const answered = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', answered)
  renderRouted()
  const user = userEvent.setup()

  await user.click((await card()).getByRole('button', { name: 'Nota 8' }))
  await user.click(screen.getByRole('button', { name: RATINGS.doneLabel(1) }))

  const writing = screen.getByRole('button', {
    name: RATINGS.writing,
  }) as HTMLButtonElement
  expect(writing.disabled).toBe(true)
  writing.form?.requestSubmit()
  expect(answered).toHaveBeenCalledOnce()
})

const GODFATHER_SEARCH = {
  query: 'poderoso chefao',
  found: {
    query: 'poderoso chefao',
    films: [
      {
        id: 'tt0068646',
        title: 'The Godfather',
        brTitle: 'O Poderoso Chefão',
        originalTitle: 'The Godfather',
        year: 1972,
        votes: 2100000,
        rating: null,
        directors: ['Francis Ford Coppola'],
        exact: true,
      },
    ],
    people: [],
    genres: [],
    series: [],
    shows: [],
  },
}

it('finds a film by its Brazilian title and rates it under that title (#479)', () => {
  render(<RatingScreen queue={QUEUE} search={GODFATHER_SEARCH} />)
  expect(
    screen.getByRole('button', {
      name: RATINGS.pickLabel('O Poderoso Chefão (1972)'),
    }),
  ).toBeTruthy()
  expect(screen.getByText('The Godfather')).toBeTruthy()
  cleanup()

  render(
    <RatingScreen queue={QUEUE} search={GODFATHER_SEARCH} film="tt0068646" />,
  )
  const filmCard = within(screen.getByRole('article'))
  expect(filmCard.getByRole('heading', { level: 2 }).textContent).toBe(
    'O Poderoso Chefão',
  )
  expect(filmCard.getByText('The Godfather')).toBeTruthy()
})

// @vitest-environment happy-dom
// Nova Sessão with the JavaScript in (#235): the search runs as the Dono
// types, and the form posts by `fetch`, a refusal shown in place. The
// server's side is faked at its edges: the Catálogo search (a server
// function) and `fetch`, answering `{ to }` as `answerFetch` does.
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { ADJUST } from './adjust.copy'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { POST_FAILED } from './kit/status'
import { POPULARITY } from './dj-panel.fixture'
import { POPULAR_TAGS } from './tag-picker.fixture'
import { NewSession } from './new-session'
import { SESSIONS } from './sessions.copy'

const { searched, GODFATHER } = vi.hoisted(() => ({
  searched: [] as string[],
  GODFATHER: {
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
}))

vi.mock('./kit/film-search', () => ({
  searchFilms: (query: string) => {
    searched.push(query)
    // An id the fake server fails on, as a server down.
    if (query === 'tt0000000') return Promise.reject(new Error('down'))
    // The Brazilian title finds the film the Catálogo names in English.
    if (query === 'poderoso chefao')
      return Promise.resolve({
        query,
        found: {
          query,
          films: [GODFATHER],
          people: [],
          genres: [],
          shows: [],
          series: [],
        },
      })
    return Promise.resolve({
      query,
      found: {
        query,
        films: [
          {
            id: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            votes: 32000,
            rating: null,
            directors: ['Helena Prado'],
          },
        ],
        people: [],
        genres: [],
        shows: [],
        series: [],
      },
    })
  },
}))

// The Grade de sementes's server functions (#499), answered from its
// fixture.
vi.mock('#/content/seed-grid', async () => ({
  seedLoaders: (await import('./seed-grid.fixture')).fixtureLoaders(),
}))

const OPTIONS = {
  people: [{ person: 'bruno', name: 'Bruno', owner: true }],
  moods: [],
  noMoods: [],
  presets: [],
  today: null,
  sliders: [POPULARITY],
  popularTags: POPULAR_TAGS,
}

beforeEach(() => {
  searched.length = 0
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const form = () =>
  screen.getByRole('form', { name: SESSIONS.form.label }) as HTMLFormElement

it('searches a whole IMDb id as it is typed, and Enter there sends nothing', async () => {
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()
  const sent = vi.fn<(event: SubmitEvent) => void>()
  form().addEventListener('submit', sent)

  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  const box = screen.getByRole('combobox', { name: SESSIONS.form.searchLabel })
  await user.type(box, 'tt9000102')
  await screen.findByRole('option', { name: /^Maré Baixa/ })
  // Enter takes the first film; it never sends the form (#924).
  await user.type(box, '{Enter}')
  expect(
    screen.getByRole('button', {
      name: CATALOG_SEARCH.remove('Maré Baixa (2015)'),
    }),
  ).toBeTruthy()
  expect(searched).toEqual(['tt9000102'])
  expect(sent).not.toHaveBeenCalled()
  // What the field holds is searched already: Enter elsewhere opens the
  // Session, not a search (`searchAsked`).
  expect(new FormData(form()).get('buscado')).toBe('tt9000102')
  expect(
    screen.queryByRole('button', { name: CATALOG_SEARCH.submit }),
  ).toBeNull()
})

it('shows the refusal the post came back with, keeping the form', async () => {
  const answered = vi.fn<typeof fetch>(() =>
    Promise.resolve(Response.json({ to: '/sessoes/nova?erro=presentes' })),
  )
  vi.stubGlobal('fetch', answered)
  // happy-dom lays nothing out: the alert scrolls into view in a browser.
  const scrolled = vi.fn<() => void>()
  Element.prototype.scrollIntoView = scrolled
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('checkbox', { name: /^Bruno/ }))
  await user.click(screen.getByRole('button', { name: SESSIONS.form.submit }))

  expect((await screen.findByRole('alert')).textContent).toContain(
    SESSIONS.refusals.presentes,
  )
  expect(scrolled).toHaveBeenCalled()
  const [url, init] = answered.mock.calls[0] ?? []
  expect(url).toBe(form().action)
  expect(new Headers(init?.headers).get('x-filmes-fetch')).toBe('1')
  expect(
    (screen.getByRole('checkbox', { name: /^Bruno/ }) as HTMLInputElement)
      .checked,
  ).toBe(false)
})

it('names the films that came by id, and searches nothing under 2 letters', async () => {
  render(<NewSession options={OPTIONS} similar="tt9000102" />)
  const user = userEvent.setup()

  expect(
    await screen.findByRole('button', {
      name: CATALOG_SEARCH.remove('Maré Baixa (2015)'),
      hidden: true,
    }),
  ).toBeTruthy()
  expect(searched).toEqual(['tt9000102'])
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  await user.type(
    screen.getByRole('combobox', { name: SESSIONS.form.searchLabel }),
    'm',
  )
  expect(searched).toEqual(['tt9000102'])
})

it('says it is reading while “Ler” runs, and takes no second post', async () => {
  const answered = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', answered)
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()

  await user.click(screen.getByRole('button', { name: SESSIONS.form.read }))
  const reading = screen.getByRole('button', {
    name: SESSIONS.form.reading.busy,
  }) as HTMLButtonElement
  expect(reading.disabled).toBe(true)
  expect(
    (
      screen.getByRole('button', {
        name: SESSIONS.form.submit,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true)
  form().requestSubmit()
  expect(answered).toHaveBeenCalledOnce()
})

it.each([
  [
    'answers another thing',
    () => Promise.resolve(new Response('Origem recusada', { status: 403 })),
  ],
  ['cannot be reached', () => Promise.reject(new TypeError('offline'))],
])('says so, sending nothing again, when the route %s', async (_, answer) => {
  const answered = vi.fn<typeof fetch>(answer)
  vi.stubGlobal('fetch', answered)
  // The plain post would be the form's own submit(): it must not run, as
  // the server may have done the post already.
  const plain = vi
    .spyOn(HTMLFormElement.prototype, 'submit')
    .mockImplementation(() => {})
  render(<NewSession options={OPTIONS} />)
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: SESSIONS.form.read }))

  expect((await screen.findByRole('alert')).textContent).toBe(POST_FAILED)
  expect(answered).toHaveBeenCalledOnce()
  expect(plain).not.toHaveBeenCalled()
  plain.mockRestore()
})

it('says the search failed when the server fails it', async () => {
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  await user.type(
    screen.getByRole('combobox', { name: SESSIONS.form.searchLabel }),
    'tt0000000',
  )

  expect((await screen.findByRole('alert')).textContent).toBe(
    CATALOG_SEARCH.refusals.indisponivel,
  )
})

it('goes to the Session the post opened, through the router', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({ to: '/sessoes/2026-11-20-bruno?feito=aberta' }),
      ),
    ),
  )
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <NewSession options={OPTIONS} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/sessoes/nova'] }),
  })
  render(<RouterProvider router={router} />)

  await userEvent
    .setup()
    .click(await screen.findByRole('button', { name: SESSIONS.form.submit }))

  await waitFor(() =>
    expect(router.state.location.href).toBe(
      '/sessoes/2026-11-20-bruno?feito=aberta',
    ),
  )
})

it('keeps the id of a film it cannot name', async () => {
  render(<NewSession options={OPTIONS} similar="tt0000000" />)
  await waitFor(() => expect(searched).toEqual(['tt0000000']))
  expect(
    screen.getByRole('button', {
      name: CATALOG_SEARCH.remove('tt0000000'),
      hidden: true,
    }),
  ).toBeTruthy()
})

it('finds a film by its Brazilian title and shows it over the original', async () => {
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  await user.type(
    screen.getByRole('combobox', { name: SESSIONS.form.searchLabel }),
    'poderoso chefao',
  )
  const pick = await screen.findByRole('option', {
    name: /^O Poderoso Chefão/,
  })
  expect(screen.getByText('The Godfather')).toBeTruthy()
  await user.click(pick)

  expect(
    screen.getByRole('button', {
      name: CATALOG_SEARCH.remove('O Poderoso Chefão (1972)'),
    }),
  ).toBeTruthy()
})

it('opens the sheet from "Ajustar", and Pronto at its foot or Esc closes it (#1157)', async () => {
  render(<NewSession options={OPTIONS} />)
  const user = userEvent.setup()
  const sheet = () => screen.queryByRole('dialog', { name: ADJUST.title })
  expect(sheet()).toBeNull()
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  // Full height, as the Galeria's Filtros.
  expect(sheet()?.dataset.size).toBe('full')
  // Pronto says what the filters leave (#1424): the foot's one button.
  const done = within(
    sheet()?.querySelector('footer') as HTMLElement,
  ).getByRole('button')
  expect(sheet()?.querySelector('footer')?.contains(done)).toBe(true)
  await user.click(done)
  expect(sheet()).toBeNull()
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  fireEvent(sheet() as HTMLElement, new Event('cancel', { cancelable: true }))
  expect(sheet()).toBeNull()
})

it('two tiles of the grid go to "Parecido com", and the Painel’s line names them (#499)', async () => {
  // happy-dom lays nothing out: in a browser the grid is near the screen
  // once the Dono scrolls to it (#888).
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly seen: IntersectionObserverCallback
      constructor(seen: IntersectionObserverCallback) {
        this.seen = seen
      }
      observe() {
        this.seen(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        )
      }
      disconnect() {}
    },
  )
  render(<NewSession options={OPTIONS} attendees={['bruno']} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: ADJUST.title }))
  await user.click(
    await screen.findByRole('button', { name: /^O Farol de Areia/u }),
  )
  await user.click(screen.getByRole('button', { name: /^Maré Baixa/u }))
  expect(new FormData(form()).get('parecido')).toBe('tt9000101,tt9000102')
  // Named on "Ajustar" (#1353) and on the bar (#1166).
  expect(screen.getByRole('button', { name: ADJUST.title }).textContent).toBe(
    `${ADJUST.title}${ADJUST.changed(['parecidos com O Farol de Areia (2012) e Maré Baixa (2015)'])}`,
  )
  expect(
    document.querySelector('[data-action-bar] p:last-of-type')?.textContent,
  ).toContain('parecidos com O Farol de Areia (2012) e Maré Baixa (2015)')
})

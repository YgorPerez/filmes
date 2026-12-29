// @vitest-environment happy-dom
// "Play now" in the address is used once (#3912, spec #3911): coming back to the page, or loading it again, finds the
// player closed. The page is drawn twice at one address, which is what Back and a reload do to it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createBrowserHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import './finder-player'
import { FilmWatch } from './film-head'
import { ShowSeasons } from './film-seasons'
import { FILM, SHOW_OPEN } from './screens/shared-household.fixture'
import { FILM_PAGE, playable, SHOW_PAGE } from './screens/title-samples.fixture'
import { CasaPlayer } from './shared-household-player'
import { useShowControls } from './show-controls'

vi.mock('#/content/season-previews', async (original) => ({
  ...(await original<object>()),
  readSeason: async () => null,
}))

type CasaItem = ComponentProps<typeof CasaPlayer>['item']

/** The titles a play asked a source for, a series' for its episode. */
let plays: string[]
/** What each of them said of her press. */
let presses: unknown[]
let viewers: string[][]

beforeEach(() => {
  plays = []
  presses = []
  viewers = []
  localStorage.clear()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse((init?.body as string | undefined) ?? '{}') as {
      film: string
      attendees: string[]
      list?: boolean
      pressed?: true
    }
    // The list the page looks for by itself (#3241) is no play.
    if (url.endsWith('resolver') && !body.list) {
      plays.push(body.film)
      presses.push(body.pressed)
      viewers.push(body.attendees)
    }
    return url.endsWith('resolver')
      ? new Promise<Response>(() => {})
      : Response.json({ position: 0, revisions: [1] })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ENTRY = 'the-tap'

/** Opens `address` from another page, as a tap does. */
function open(address: string) {
  window.history.pushState({ __TSR_key: ENTRY, __TSR_index: 1 }, '', address)
}

function around(page: ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createBrowserHistory(),
  })
  const app = (
    <QueryClientProvider client={new QueryClient()}>
      <RouterContextProvider router={router}>{page}</RouterContextProvider>
    </QueryClientProvider>
  )
  return { router, app }
}

/** Draws the page at the address, and what is there once it settled. */
async function visit(page: ReactNode) {
  const { router, app } = around(page)
  const drawn = render(app)
  await act(async () => {})
  return {
    router,
    leave: () => {
      drawn.unmount()
      router.history.destroy()
    },
  }
}

const address = () =>
  window.location.pathname + window.location.search + window.location.hash

const film = playable(FILM_PAGE)

test('a film from Continuar assistindo starts once, and again at the next tap', async () => {
  open(`/filme/${film.id}#continuar`)
  const entries = window.history.length
  const page = <FilmWatch page={film} paged />
  const first = await visit(page)
  await waitFor(() => expect(plays).toEqual([film.id]))
  expect(address()).toBe(`/filme/${film.id}`)
  // The same entry, so Back goes to the page before it.
  expect(window.history.length).toBe(entries)
  expect(window.history.state).toMatchObject({ __TSR_key: ENTRY })
  first.leave()

  const second = await visit(page)
  expect(screen.getByRole('button', { name: 'Assistir filme' })).toBeDefined()
  expect(plays).toHaveLength(1)
  second.leave()

  open(`/filme/${film.id}#continuar`)
  await visit(page)
  await waitFor(() => expect(plays).toHaveLength(2))
})

// The document is on the screen before React takes it (#4951). Its press on
// "Assistir" is what lets a file be downloaded for her (#4669).
test('Assistir pressed before the page hydrates starts one play, as her press', async () => {
  open(`/filme/${film.id}`)
  const { router, app } = around(<FilmWatch page={film} paged />)
  const place = document.body.appendChild(document.createElement('div'))
  place.innerHTML = renderToString(app)
  const button = screen.getByRole('button', { name: 'Assistir filme' })
  // Nobody listens yet, and no script keeps this press for later.
  button.click()
  const root = hydrateRoot(place, app)
  // React listens, and has not taken the button.
  expect(Object.keys(button)).toEqual([])
  button.click()
  await act(async () => {})
  await waitFor(() => expect(plays).toEqual([film.id]))
  expect(presses).toEqual([true])
  await act(async () => root.unmount())
  place.remove()
  router.history.destroy()
})

const show = playable(SHOW_PAGE)
const linked = show.seasons[0]!.episodes[1]!

function Seasons() {
  const controls = useShowControls(
    show.seasons.flatMap((s) => s.episodes),
    () => undefined,
  )
  return <ShowSeasons show={controls} page={show} />
}

test('an episode from Continuar assistindo starts once', async () => {
  vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue()
  open(`/serie/${show.id}#${linked.episode}`)
  const first = await visit(<Seasons />)
  await waitFor(() => expect(plays).toHaveLength(1))
  expect(address()).toBe(`/serie/${show.id}`)
  expect(document.querySelector('[data-playing]')).not.toBeNull()
  first.leave()

  await visit(<Seasons />)
  expect(document.querySelector('[data-playing]')).toBeNull()
  expect(plays).toHaveLength(1)
})

/** A Casa's title, as `/perfis` draws it at the address. */
function Casa({ view, item }: { view: typeof FILM; item: CasaItem }) {
  const search = new URLSearchParams(window.location.search)
  // The router says what it read as the page opened, whatever the address says
  // now.
  const [continuar] = useState(search.get('continuar') ?? undefined)
  return (
    <CasaPlayer
      title={view.title}
      household={view.household}
      selected={view.selected!}
      item={item}
      ask={{
        person: 'bruno',
        session: '',
        explore: undefined,
        film: item.id,
      }}
      continuar={continuar}
    />
  )
}

const casaFilm = FILM.selected!.home.unfinished[0]! as CasaItem
const casaEpisode = SHOW_OPEN.selected!.seasons[0]!.episodes[1]!
const casaShow = {
  ...(SHOW_OPEN.selected!.shelves[1]!.films[0]! as CasaItem),
  position: 600_000,
  episode: casaEpisode,
} as CasaItem

test.each([
  ['a film', FILM, casaFilm],
  ['an episode', SHOW_OPEN, casaShow],
])(
  'in a Casa, restart opens %s for the selected viewers',
  async (_, view, item) => {
    vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue()
    open(`/perfis?pessoa=bruno&sessao=&filme=${item.id}`)
    await visit(<Casa view={view} item={item} />)
    await act(async () =>
      screen.getByRole('button', { name: 'Começar do início' }).click(),
    )
    await waitFor(() => expect(plays).toEqual([item.id]))
    expect(viewers).toEqual([
      view.selected!.viewers.map((viewer) => viewer.person),
    ])
  },
)

test.each([
  ['a film', FILM, casaFilm],
  ['an episode', SHOW_OPEN, casaShow],
])(
  'in a Casa, %s from Continuar assistindo starts once',
  async (_, view, item) => {
    const kept = `/perfis?pessoa=bruno&sessao=&filme=${item.id}`
    open(kept + '&continuar=sim')
    const page = <Casa view={view} item={item} />
    const first = await visit(page)
    await waitFor(() => expect(plays).toEqual([item.id]))
    expect(address()).toBe(kept)
    first.leave()

    await visit(page)
    expect(document.querySelector('[data-playing]')).toBeNull()
    expect(plays).toHaveLength(1)
  },
)

test.each([
  [false, 'Pular fillers', 'Incluir fillers'],
  [true, 'Incluir fillers', 'Pular fillers'],
])(
  "in a Casa, an anime's page offers the choice about fillers (skips: %s)",
  async (skipsFiller, offered, other) => {
    const title = FILM.title!
    const view = {
      ...FILM,
      title: { ...title, you: { ...title.you!, skipsFiller } },
    }
    open(`/perfis?pessoa=bruno&sessao=&filme=${casaFilm.id}`)
    await visit(<Casa view={view} item={casaFilm} />)
    expect(screen.getByRole('button', { name: offered })).toBeDefined()
    expect(screen.queryByRole('button', { name: other })).toBeNull()
  },
)

test('a page the browser kept whole comes back with its player closed', async () => {
  open(`/filme/${film.id}`)
  await visit(<FilmWatch page={film} paged />)
  await act(async () =>
    screen.getByRole('button', { name: 'Assistir filme' }).click(),
  )
  expect(document.querySelector('[data-playing]')).not.toBeNull()
  // As it opens, too, but not from the browser's memory.
  await act(async () => void window.dispatchEvent(shown(false)))
  expect(document.querySelector('[data-playing]')).not.toBeNull()
  await act(async () => void window.dispatchEvent(shown(true)))
  expect(document.querySelector('[data-playing]')).toBeNull()
})

const shown = (persisted: boolean) =>
  Object.assign(new Event('pageshow'), { persisted })

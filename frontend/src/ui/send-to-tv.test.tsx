// @vitest-environment happy-dom
// Assistir na TV on a title's page (#4023): the page against what the server
// and the TV say on its connection.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { receiveFailures } from '@filmes/finder/failure-report'
import type { FilmPage } from '@filmes/engine'
import {
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import * as hand from './use-hand-to-tv'
import { FilmView } from './film-view'
import type { TitlePage } from '@filmes/finder/title-page'
import { FILM, SHOW_OPEN } from './screens/shared-household.fixture'
import { CasaPlayer } from './shared-household-player'
import { FILM_PAGE, playable, SHOW_PAGE } from './screens/title-samples.fixture'

// FilmView also asks for similar titles when the browser goes idle.
vi.mock('#/content/film-page', async (original) => ({
  ...(await original<object>()),
  readSimilarTitles: async () => [],
}))

vi.mock('#/content/season-previews', async (original) => ({
  ...(await original<object>()),
  readSeason: async () => null,
  readRemoteTitle: async () => null,
}))

// Files of their own, which the page fetches later.
beforeAll(() =>
  Promise.all([
    import('./sending'),
    import('./tv-remote'),
    import('./ds/modal-dialog'),
    import('./ds/overlay-parts'),
  ]),
)

type Frame = Record<string, unknown>
const SEND = 'Assistir na TV'
const sala = { id: 'aabbccdd', name: 'TV da sala' }
const quarto = { id: 'eeff0011', name: 'TV do quarto' }

/** The page's side of each connection. */
class Socket {
  static OPEN = 1
  static all: Socket[] = []
  readyState = 1
  heard: Frame[] = []
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: (event: { code: number }) => void
  constructor() {
    Socket.all.push(this)
    queueMicrotask(() => this.onopen?.())
  }
  send(frame: string) {
    this.heard.push(JSON.parse(frame) as Frame)
  }
  close() {
    this.readyState = 3
  }
}
let asked: { url: string; body: Frame }[]

beforeEach(() => {
  Socket.all = []
  asked = []
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (typeof init?.body === 'string')
      asked.push({ url, body: JSON.parse(init.body) as Frame })
    return Response.json({})
  })
  vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** She saw the first episode. */
const HALFWAY: TitlePage = {
  id: SHOW_PAGE.id,
  about: { imdbUrl: SHOW_PAGE.imdbUrl },
  viewerProgress: { watched: ['tt9000711'], next: 'T1E2' },
}

/** The page open, with these TVs, which take a place. */
const opened = (page: FilmPage, ...tvs: (typeof sala)[]) =>
  drawing(
    <FilmView
      page={page}
      view={page.kind === 'show' ? HALFWAY : null}
      address="https://finder.example/x"
    />,
    tvs,
  )

async function drawing(page: ReactNode, tvs: (typeof sala)[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const router = createRouter({ routeTree: createRootRoute() })
  const drawn = render(
    <QueryClientProvider client={client}>
      <RouterContextProvider router={router}>{page}</RouterContextProvider>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(Socket.all[0]?.heard).toHaveLength(1))
  const socket = Socket.all[0]!
  const say = (...frames: Frame[]) =>
    act(async () => {
      for (const frame of frames)
        socket.onmessage?.({ data: JSON.stringify(frame) })
    })
  await say({ type: 'tvs', tvs })
  return {
    ...drawn,
    say,
    socket,
    heard: () => socket.heard.splice(0),
    takes: (
      tv = sala,
      on: Frame = { type: 'idle' },
      accepts: string[] = ['place'],
    ) => say({ type: 'connected', tv: tv.id, name: tv.name, accepts }, on),
  }
}
const press = async (
  name: string | RegExp,
  within_: HTMLElement = document.body,
) =>
  act(async () =>
    fireEvent.click(await within(within_).findByRole('button', { name })),
  )
const none = () =>
  expect(screen.queryByRole('button', { name: SEND })).toBeNull()

function reports() {
  const send = vi.fn<(failure: object) => void>()
  onTestFinished(receiveFailures({ leaves: async () => true, send }))
  return () => send.mock.calls.map(([failure]) => failure)
}

it('releases the Android phone reservation if the remote fails to load', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Linux; Android 16; K) Chrome/148 Mobile Safari',
  )
  const failures = reports()
  const remote = Promise.withResolvers<typeof import('./tv-remote')>()
  vi.spyOn(hand, 'loadRemote').mockReturnValue(remote.promise)
  const { say } = await opened(playable(FILM_PAGE))
  await say({ type: 'tvs', tvs: [sala] })
  const button = screen.getByText(SEND).closest('button')
  expect(button?.disabled).toBe(true)
  none()
  await act(async () => remote.reject(new TypeError('offline')))
  expect(screen.queryByText(SEND)).toBeNull()
  expect(Socket.all).toHaveLength(1)
  expect(failures()).toEqual([{ operation: 'page', code: 'tv_remote_load' }])
})

function pendingConnection() {
  const failures = reports()
  const pending = Promise.withResolvers<typeof import('./sending')>()
  const load = vi.fn<() => typeof pending.promise>(() => pending.promise)
  vi.doMock('./sending', load)
  onTestFinished(() => {
    vi.doUnmock('./sending')
  })
  const { unmount } = render(<FilmView page={playable(FILM_PAGE)} />)
  return { failures, pending, load, unmount }
}

it('releases the reservation and reports only the connection code on failure', async () => {
  const { failures, pending, load } = pendingConnection()
  await waitFor(() => expect(load).toHaveBeenCalledOnce())
  expect(screen.getByText(SEND).closest('button')?.disabled).toBe(true)
  await act(async () => {
    pending.reject(new TypeError('private chunk address'))
    await vi.dynamicImportSettled()
  })
  expect(screen.queryByText(SEND)).toBeNull()
  expect(failures()).toEqual([
    { operation: 'page', code: 'tv_sending_connect' },
  ])
  expect(Socket.all).toEqual([])
})

it.each(['success', 'failure'])(
  'ignores a late connection import after unmount (%s)',
  async (result) => {
    const original =
      await vi.importActual<typeof import('./sending')>('./sending')
    const { failures, pending, load, unmount } = pendingConnection()
    await waitFor(() => expect(load).toHaveBeenCalledOnce())
    unmount()
    if (result === 'success') pending.resolve(original)
    else pending.reject(new TypeError('private chunk address'))
    await vi.dynamicImportSettled()
    expect(failures()).toEqual([])
    expect(Socket.all).toEqual([])
  },
)

it('ignores a failed remote download after disconnecting', async () => {
  const failures = reports()
  const remote = Promise.withResolvers<typeof import('./tv-remote')>()
  const load = vi.spyOn(hand, 'loadRemote').mockReturnValue(remote.promise)
  const { unmount, socket } = await opened(playable(FILM_PAGE), sala)
  expect(load).toHaveBeenCalled()
  unmount()
  await act(async () => remote.reject(new TypeError('private chunk address')))
  expect(failures()).toEqual([])
  expect(socket.readyState).toBe(3)
  expect(Socket.all).toHaveLength(1)
})

it('is there only while Finder is open on a TV that remembers this browser', async () => {
  const { say, heard, unmount, socket } = await opened(playable(FILM_PAGE))
  expect(heard()).toEqual([
    { type: 'watch', household: 'casa-do-bruno', person: 'bruno' },
  ])
  none()
  await say({ type: 'tvs', tvs: [sala] })
  await screen.findByRole('button', { name: SEND })
  await say({ type: 'tvs', tvs: [] })
  none()
  unmount()
  expect(socket.readyState).toBe(3)
})

it('a visitor, and a title none of her Casas plays, open no connection', async () => {
  for (const page of [FILM_PAGE, { ...playable(FILM_PAGE), viewer: null }]) {
    render(<FilmView page={page} visitor={page.viewer === null} />)
    await act(async () => new Promise((later) => setTimeout(later, 0)))
    none()
    cleanup()
  }
  expect(Socket.all).toEqual([])
})

it('sends the film with no place of its own, and the remote opens once the TV accepts', async () => {
  const { heard, takes, say } = await opened(playable(FILM_PAGE), sala)
  heard()
  await press(SEND)
  await screen.findByRole('dialog', { name: 'Esperando TV da sala…' })
  expect(heard()).toEqual([{ type: 'control', id: sala.id }])
  await takes()
  expect(heard()).toEqual([{ type: 'title', film: FILM_PAGE.id }])
  expect(screen.queryByRole('button', { name: 'Sair do controle' })).toBeNull()
  await say({ type: 'title', answer: 'opening' })
  expect(screen.queryByRole('dialog', { name: /^Esperando/ })).toBeNull()
  await screen.findByRole('button', { name: 'Sair do controle' })
  // Fechar keeps the film there, and the page goes on offering the TV.
  await press('Fechar')
  expect(heard()).not.toContainEqual({ type: 'release' })
  await screen.findByRole('button', { name: SEND })
})

it('several TVs ask which one', async () => {
  const { heard } = await opened(playable(FILM_PAGE), sala, quarto)
  heard()
  await press(SEND)
  const which = await screen.findByRole('dialog', {
    name: 'Assistir em qual TV?',
  })
  await press('TV do quarto', which)
  expect(heard()).toEqual([{ type: 'control', id: quarto.id }])
})

it('asks before it replaces what is on', async () => {
  const { heard, takes } = await opened(playable(FILM_PAGE), sala)
  await press(SEND)
  heard()
  await takes(sala, {
    type: 'state',
    film: 'tt9000109',
    generation: 3,
    nonce: 'a',
    playing: true,
    position: 0,
    duration: 60_000,
  })
  const replace = await screen.findByRole('dialog', {
    name: 'Substituir o que está passando na TV?',
  })
  expect(heard()).toEqual([])
  await press('Substituir na TV', replace)
  expect(heard()).toEqual([
    expect.objectContaining({ type: 'replace', film: FILM_PAGE.id }),
  ])
})

it('asks while the TV still opens another title, and says when this one lost its place', async () => {
  const { heard, takes, say } = await opened(playable(FILM_PAGE), sala)
  await press(SEND)
  heard()
  await takes(sala, { type: 'idle', loading: { film: 'tt9000109' } }, [
    'place',
    'replace',
  ])
  const replace = await screen.findByRole('dialog', {
    name: 'Substituir o que está passando na TV?',
  })
  expect(heard()).toEqual([])
  await press('Substituir na TV', replace)
  expect(heard()).toEqual([
    { type: 'title', replace: true, film: FILM_PAGE.id },
  ])
  await say(
    { type: 'title', answer: 'opening' },
    { type: 'tvs', tvs: [sala], replaced: { film: FILM_PAGE.id } },
  )
  await screen.findByText(
    'O título que você mandou para a TV foi substituído por outro.',
  )
})

it('says in words what the TV refuses, and that it closed', async () => {
  const { takes, say } = await opened(playable(FILM_PAGE), sala)
  await press(SEND)
  await takes()
  await say({ type: 'title', answer: 'nobody' })
  const refused = await screen.findByRole('dialog', {
    name: 'Na TV, escolha quem vai assistir e tente de novo.',
  })
  await press('Fechar', refused)
  expect(screen.queryByRole('dialog')).toBeNull()

  await press(SEND)
  await say({ type: 'tvs', tvs: [] })
  await screen.findByRole('dialog', {
    name: 'TV da sala não respondeu. Veja se o Finder está aberto nela.',
  })
  none()
})

it('asks for the Termos de reprodução before the TV plays as her', async () => {
  const page = playable(FILM_PAGE)
  const { heard } = await opened(
    { ...page, viewer: { ...page.viewer!, playbackTerms: true } },
    sala,
  )
  heard()
  await press(SEND)
  const terms = await screen.findByRole('dialog', { name: 'Antes de assistir' })
  expect(heard()).toEqual([])
  await press('Aceito', terms)
  await waitFor(() =>
    expect(heard()).toEqual([{ type: 'control', id: sala.id }]),
  )
  expect(asked.at(-1)).toMatchObject({
    url: '/api/tv/termos-reproducao',
    body: { household: 'casa-do-bruno', person: 'bruno' },
  })
})

it("sends the series' next episode beside its play, and any other from its menu", async () => {
  const page = playable(SHOW_PAGE)
  const [, second, third] = page.seasons[0]!.episodes
  const target = (episode: typeof second) => ({
    type: 'title',
    film: page.id,
    episodeId: episode!.episode,
    season: episode!.season,
    episode: episode!.number,
  })
  const { heard, takes, say, container } = await opened(page, sala)
  heard()
  await press(SEND)
  await takes()
  const [, sent] = heard()
  expect(sent).toEqual(target(second))
  await say({ type: 'title', answer: 'declined' })
  await press('Fechar', await screen.findByRole('dialog'))

  const card = container.querySelector<HTMLElement>(
    `li[id="${third!.episode}"]`,
  )!
  await press(/^Mais sobre/, card)
  await press(SEND, card)
  // In control already, the TV gets it at once.
  expect(heard()).toEqual([target(third)])
})

it('the remote of an episode opens on the page, once, and Fechar takes it away', async () => {
  const { takes, say } = await opened(playable(SHOW_PAGE), sala)
  await press(SEND)
  await takes()
  await say({ type: 'title', answer: 'opening' })
  await screen.findByRole('button', { name: 'Sair do controle' })
  await press('Fechar')
  expect(screen.queryByRole('button', { name: 'Sair do controle' })).toBeNull()
  await screen.findByRole('button', { name: SEND })
})

type CasaItem = ComponentProps<typeof CasaPlayer>['item']
/** A Casa's title, as `/perfis` draws it (#4068). */
const casa = (view: typeof FILM, item: CasaItem) => (
  <CasaPlayer
    title={view.title}
    household={view.household}
    selected={view.selected!}
    item={item}
    ask={{ person: 'bruno', session: '', explore: undefined, film: item.id }}
    continuar={undefined}
  />
)

it("a film on the Casa's own page goes to the TV as who watches there", async () => {
  const item = FILM.selected!.home.unfinished[0]! as CasaItem
  const { heard, takes } = await drawing(casa(FILM, item), [sala])
  expect(heard()).toEqual([
    expect.objectContaining({
      household: FILM.household,
      person: FILM.selected!.viewers[0]!.person,
    }),
  ])
  await press(SEND)
  await takes()
  expect(heard().at(-1)).toMatchObject({ type: 'title', film: item.id })
})

it("an episode on the Casa's own page has its remote there", async () => {
  const item = SHOW_OPEN.selected!.shelves[1]!.films[0]! as CasaItem
  const { takes, say, heard } = await drawing(casa(SHOW_OPEN, item), [sala])
  await press(SEND)
  await takes()
  expect(heard().at(-1)).toMatchObject({
    type: 'title',
    film: item.id,
    episodeId: expect.any(String),
  })
  await say({ type: 'title', answer: 'opening' })
  await screen.findByRole('button', { name: 'Sair do controle' })
  await press('Fechar')
  await screen.findByRole('button', { name: SEND })
})

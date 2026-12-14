// The loaders of Meu gosto (#926), its pages Dados and Conta (#1419), Dar
// notas (#923) and the Feed (#929): each part of Meu gosto reads only what
// it shows, Dar notas asks her Notas of
// the films on screen, and the Feed searches the Perfis beside its first
// page. The server functions are faked: their own tests run the engine.
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Route as Home } from '#/routes/_owner/index'
import { Route as Friends } from '#/routes/_owner/amigos/index'
import { Route as Feed } from '#/routes/_owner/feed'
import { Route as Account } from '#/routes/_owner/meu-gosto/conta'
import { Route as MyData } from '#/routes/_owner/meu-gosto/dados'
import { Route as MyTaste } from '#/routes/_owner/meu-gosto/index'
import { Route as Ratings } from '#/routes/_owner/meu-gosto/notas'

const calls = vi.hoisted(() => ({ list: [] as string[] }))
const answers = vi.hoisted(() => ({
  trakt: { status: 'connected' } as { status: string },
  queue: null as unknown,
  search: null as unknown,
  feed: null as unknown,
}))

/** A server function that notes its call and answers `value`. */
const fake = vi.hoisted(
  () => (name: string, value: () => unknown) => (input?: unknown) => {
    calls.list.push(
      input === undefined ? name : `${name} ${JSON.stringify(input)}`,
    )
    return Promise.resolve(value())
  },
)

vi.mock('#/content/sessions', async (original) => ({
  ...(await original<object>()),
  readHomeLanding: fake('landing', () => ({
    home: { person: 'ana' },
    stremio: { list: [] },
    shows: null,
  })),
}))
vi.mock('#/content/shelves', () => ({
  readHomeShelves: fake('shelves', () => ({ shelves: [] })),
}))

vi.mock('#/content/people', async (original) => ({
  ...(await original<object>()),
  readMyStart: fake('start', () => ({ steps: [] })),
  readPersonPage: fake('page', () => ({ person: 'ana' })),
  readShows: fake('shows', () => []),
}))
vi.mock('#/content/trakt', async (original) => ({
  ...(await original<object>()),
  readTraktPage: fake('trakt', () => answers.trakt),
}))
vi.mock('#/content/imports', async (original) => ({
  ...(await original<object>()),
  readQueue: fake('queue', () => answers.queue),
}))
vi.mock('#/content/ratings', () => ({
  readTasteSummary: fake('taste', () => ({ genres: [] })),
  readRatingQueue: fake('ratingQueue', () => ({ films: [] })),
  readFilmCard: fake('card', () => ({ id: 'tt9000601' })),
  readMyRatings: fake('myRatings', () => ({ tt9000601: 8 })),
}))
vi.mock('#/content/programs-page', () => ({
  readMyPrograms: fake('programs', () => []),
}))
vi.mock('#/content/moderation', async (original) => ({
  ...(await original<object>()),
  readMyModeration: fake('moderation', () => ({ hidden: null, blocked: [] })),
}))
vi.mock('#/content/stremio-page', () => ({
  readStremioPanel: fake('stremio', () => ({ connected: false })),
}))
vi.mock('#/content/my-data-restore', async (original) => ({
  ...(await original<object>()),
  readRestorePreview: fake('restore', () => ({ counts: {} })),
}))
vi.mock('#/content/push', async (original) => ({
  ...(await original<object>()),
  readPushSettings: fake('push', () => ({ devices: [] })),
}))
vi.mock('#/content/profile', async (original) => ({
  ...(await original<object>()),
  readProfileSwitch: fake('profile', () => ({
    handle: 'ana',
    public: true,
    showWatched: true,
  })),
}))
vi.mock('#/content/catalog-search', async (original) => ({
  ...(await original<object>()),
  searchFor: (query: string | undefined) =>
    Promise.resolve(query === undefined ? null : answers.search),
}))
vi.mock('#/content/profile-search', async (original) => ({
  ...(await original<object>()),
  readFriendsLanding: fake('friends', () => ({
    people: { query: '', results: [] },
    feed: answers.feed,
    watched: [],
  })),
}))
vi.mock('#/content/feed', () => ({
  readFeedPage: fake('feed', () => answers.feed),
  readFeedWatched: fake('watched', () => []),
}))

type Loader = (context: object) => Promise<Record<string, unknown>>
const loaderOf = (route: { options: { loader?: unknown } }) =>
  route.options.loader as Loader
const searchOf = (route: { options: { validateSearch?: unknown } }) =>
  route.options.validateSearch as (search: object) => Record<string, unknown>
const depsOf = (route: { options: { loaderDeps?: unknown } }) =>
  route.options.loaderDeps as (opts: { search: object }) => object

const OWNER = { person: 'ana' }

beforeEach(() => {
  calls.list = []
  answers.trakt = { status: 'connected' }
  answers.queue = null
  answers.search = null
  answers.feed = null
})

describe('Meu gosto’s loader', () => {
  const ROUTES = { dados: MyData, conta: Account } as const
  const load = (
    tab: string,
    restaurar?: string,
    { queryClient = new QueryClient(), cause = 'enter' } = {},
  ) =>
    loaderOf(tab === 'dados' || tab === 'conta' ? ROUTES[tab] : MyTaste)({
      context: { owner: OWNER, queryClient },
      deps: { tab, restaurar },
      cause,
    })

  it('reads the tab the address names, and the one its answer belongs to', () => {
    const search = searchOf(MyTaste)
    const deps = depsOf(MyTaste)
    expect(search({ aba: 'disse' }).aba).toBe('disse')
    expect(search({ aba: 'x' }).aba).toBeUndefined()
    expect(deps({ search: search({ aba: 'afinar' }) })).toEqual({
      tab: 'disse',
      restaurar: undefined,
    })
    expect(deps({ search: search({}) })).toMatchObject({ tab: 'gosto' })
  })

  it('Gosto counts the films of the queue that wait for her', async () => {
    answers.queue = {
      items: [
        { people: ['ana', 'teo'] },
        { people: ['teo'] },
        { people: ['ana'] },
      ],
    }
    const data = await load('gosto')
    expect(data).toMatchObject({ pending: 2, trakt: 'connected' })
    expect(data.page).toEqual({ person: 'ana' })
    expect(calls.list).not.toContain('push')
    expect(calls.list).not.toContain('profile')
  })

  it('Gosto has no Trakt state for a Trakt the app has not set up, and no queue', async () => {
    answers.trakt = { status: 'off' }
    expect(await load('gosto')).toMatchObject({ pending: 0, trakt: null })
  })

  it('Dados e apps reads the restore only with a package sent', async () => {
    expect((await load('dados')).restore).toBeNull()
    expect(calls.list).toContain('stremio {"data":"ana"}')
    calls.list = []
    expect(await load('dados', 'abc')).toMatchObject({
      restore: { counts: {} },
    })
    expect(calls.list).toContain('restore {"data":"abc"}')
    expect(calls.list).not.toContain('taste')
  })

  it('Conta reads her Perfil and her devices, nothing else (#1364)', async () => {
    expect(await load('conta')).toMatchObject({
      profile: { handle: 'ana', public: true },
      push: { devices: [] },
      taste: null,
    })
    expect(calls.list).not.toContain('trakt')
  })
})

describe('Meu gosto’s tabs (#1041)', () => {
  const load = (tab: string, queryClient: QueryClient, cause: string) =>
    loaderOf(MyTaste)({
      context: { owner: OWNER, queryClient },
      deps: { tab },
      cause,
    })
  const pageReads = () => calls.list.filter((call) => call.startsWith('page'))
  // The app's client keeps a read a minute (`router.tsx`).
  const appClient = () =>
    new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })

  it('keeps her page and Moderação on a switch of tab, and reads them coming from another page', async () => {
    const queryClient = appClient()
    await load('gosto', queryClient, 'enter')
    await load('disse', queryClient, 'stay')
    expect(pageReads()).toHaveLength(1)
    expect(calls.list.filter((call) => call === 'moderation')).toHaveLength(1)
    await load('gosto', queryClient, 'enter')
    expect(pageReads()).toHaveLength(2)
  })

  it('reads her page again on a switch after a post marked it stale', async () => {
    const queryClient = appClient()
    await load('gosto', queryClient, 'enter')
    await queryClient.invalidateQueries({ refetchType: 'none' })
    await load('disse', queryClient, 'stay')
    expect(pageReads()).toHaveLength(2)
  })
})

describe('Dar notas’s loader', () => {
  const load = (buscar?: string, filme?: string) =>
    loaderOf(Ratings)({ deps: { buscar, filme } })

  it('asks no Notas when nothing is on screen', async () => {
    expect(await load()).toMatchObject({ picked: null, rated: {} })
    expect(calls.list).not.toContain(expect.stringMatching(/^myRatings/))
  })

  it('asks her Notas of the films found and of the film on the card', async () => {
    answers.search = {
      query: 'casa',
      found: { films: [{ id: 'tt9000602' }] },
    }
    const data = await load('casa', 'tt9000601')
    expect(data).toMatchObject({
      picked: { id: 'tt9000601' },
      rated: { tt9000601: 8 },
    })
    expect(calls.list).toContain(
      'myRatings {"data":{"ids":["tt9000602","tt9000601"]}}',
    )
  })

  it('takes only a film id and a count the page knows', () => {
    const search = searchOf(Ratings)
    expect(search({ filme: 'tt9000601', feito: '3' })).toMatchObject({
      filme: 'tt9000601',
    })
    expect(search({ filme: 'Q1', erro: 'nada' })).toMatchObject({
      filme: undefined,
      erro: undefined,
    })
    expect(depsOf(Ratings)({ search: { buscar: 'casa' } })).toEqual({
      buscar: 'casa',
      filme: undefined,
    })
  })
})

it('streams the shelves separately from the Home landing unless the no-script link asks for them', async () => {
  const load = (now: boolean) => loaderOf(Home)({ deps: { now } })
  const first = await load(false)
  expect(calls.list).toEqual(['shelves', 'landing'])
  expect(first).toMatchObject({
    home: { person: 'ana' },
    stremio: { list: [] },
    shows: null,
  })
  expect(first.shelves).toBeInstanceOf(Promise)
  expect((await load(true)).shelves).toEqual(await first.shelves)
})

describe('the Feed’s loader', () => {
  const load = (pessoa: string) =>
    loaderOf(Feed)({
      context: { queryClient: new QueryClient() },
      deps: { pessoa },
    })

  it('searches the Perfis beside the first page', async () => {
    answers.feed = { items: [], next: null }
    expect(await load('ana')).toEqual({ people: { query: '', results: [] } })
    expect(calls.list).toContain(
      'friends {"data":{"query":"ana","feed":true,"watched":true,"writeups":false}}',
    )
  })

  it('keeps the scrolled Feed when opening Resenhas in Amigos', async () => {
    const queryClient = new QueryClient()
    const feed = {
      pages: [{ next: 'cursor' }, { next: null }],
      pageParams: [undefined, 'cursor'],
    }
    queryClient.setQueryData(['feed'], feed)
    queryClient.setQueryData(['feed', 'viram'], [])
    answers.feed = undefined
    await loaderOf(Friends)({
      context: { queryClient },
      deps: { pessoa: '', tab: 'resenhas' },
    })
    expect(calls.list).toEqual([
      'friends {"data":{"query":"","feed":false,"watched":false,"writeups":true}}',
    ])
    expect(queryClient.getQueryData(['feed'])).toEqual(feed)
  })

  it('fails when the engine cannot read the Feed', async () => {
    answers.feed = null
    await expect(load('')).rejects.toThrow('feed unavailable')
  })

  it('keeps a search only with a text', () => {
    const search = searchOf(Feed)
    expect(search({ pessoa: '  ana ' })).toEqual({ pessoa: 'ana' })
    expect(search({ pessoa: '  ' })).toEqual({})
    expect(depsOf(Feed)({ search: {} })).toEqual({ pessoa: '' })
  })
})

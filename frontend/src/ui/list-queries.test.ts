// The lists that grow as they scroll (#894, #895, map #887): each infinite
// query reads one page per call, says the cursor of the next and stops on
// the last; the views put the pages read together. The server functions
// are faked: their own tests run the engine.
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { isNotFound } from '@tanstack/react-router'
import { beforeEach, expect, test, vi } from 'vite-plus/test'
import type { GalleryPage } from '#/platform/gallery'
import { Route as Diary } from '#/routes/_owner/diario/index'
import { Route as Gallery } from '#/routes/_owner/explorar'
import { Route as RatingMode } from '#/routes/_owner/galeria/avaliar'
import { Route as Followers } from '#/routes/u/$handle/seguidores'
import { Route as Following } from '#/routes/u/$handle/seguindo'
import type { CursorListQuery } from './infinite-list'
import {
  galleryQuery,
  galleryViewOf,
  nominationSessionsQuery,
  ratingModeQuery,
} from './gallery-query'
import {
  feedQuery,
  followListQuery,
  followListView,
  myDiaryQuery,
  profileQuery,
  profileView,
} from './social-queries'

type Read = (input: { data: Record<string, unknown> }) => Promise<unknown>

/** Each fake server function answers from its queue, one page per call. */
const pages = vi.hoisted(() => ({
  gallery: [] as unknown[],
  rating: [] as unknown[],
  feed: [] as unknown[],
  diary: [] as unknown[],
  follows: [] as unknown[],
  profile: [] as unknown[],
  profileDiary: [] as unknown[],
}))
const calls = vi.hoisted(() => [] as { fn: string; data: object }[])
const fake = vi.hoisted(
  () =>
    (fn: string, queue: () => unknown[]): Read =>
    ({ data }) => {
      calls.push({ fn, data })
      return Promise.resolve(queue().shift() ?? null)
    },
)

vi.mock('#/content/gallery', () => ({
  readExploreLanding: fake('landing', () => [
    {
      gallery: pages.gallery.shift(),
      arrivals: { withServices: 1 },
      sessions: [{ id: 's1' }],
    },
  ]),
  readGallery: fake('gallery', () => pages.gallery),
  readRatingMode: fake('rating', () => pages.rating),
  readNominationSessions: () => Promise.resolve([{ id: 's1' }]),
}))
vi.mock('#/ui/explore-tabs-query', () => ({
  arrivalsTab: () => Promise.resolve(false),
}))
vi.mock('#/content/catalog-search', async (original) => ({
  ...(await original<object>()),
  searchFor: (query: string | undefined) =>
    Promise.resolve(query === undefined ? null : { found: query }),
}))
vi.mock('#/content/ratings', () => ({
  readFilmCard: fake('card', () => [{ id: 'tt9000101' }]),
  readMyRating: fake('rating', () => [{ rating: 8 }]),
}))
vi.mock('#/content/feed', () => ({
  readFeedPage: fake('feed', () => pages.feed),
}))
vi.mock('#/content/diary', () => ({
  readMyDiary: fake('diary', () => pages.diary),
}))
vi.mock('#/content/follows', async (original) => ({
  ...(await original<object>()),
  readFollowList: fake('follows', () => pages.follows),
}))
vi.mock('#/content/profile', async (original) => ({
  ...(await original<object>()),
  readProfilePage: fake('profile', () => pages.profile),
  readProfileDiary: fake('profileDiary', () => pages.profileDiary),
}))

beforeEach(() => {
  for (const queue of Object.values(pages)) queue.length = 0
  calls.length = 0
})

/** Reads the first page of `query` and then each next one, as the grid
 * asks while it scrolls; the pages read. */
async function readAll<P>(query: CursorListQuery<P>, max = 5): Promise<P[]> {
  const observer = new InfiniteQueryObserver(new QueryClient(), query)
  await observer.refetch()
  for (let i = 1; i < max && observer.getCurrentResult().hasNextPage; i += 1)
    await observer.fetchNextPage()
  return [...(observer.getCurrentResult().data?.pages ?? [])] as P[]
}

const film = (id: string) => ({ id }) as unknown as GalleryPage['films'][0]
const OPTIONS = { genres: [] } as unknown as GalleryPage['options']

test('the Galeria reads a page per cursor and the view joins them', async () => {
  pages.gallery.push(
    {
      films: [film('tt1')],
      total: 2,
      next: 'c1',
      warnings: ['sem chave'],
      options: OPTIONS,
    },
    {
      films: [film('tt2')],
      total: 2,
      next: null,
      warnings: ['sem chave'],
      streaming: { looked: 200, stopped: true },
    },
  )
  const read = await readAll<GalleryPage>(galleryQuery({ tipo: 'serie' }))
  expect(calls.map((c) => c.data)).toEqual([
    { search: { tipo: 'serie' }, cursor: undefined },
    { search: { tipo: 'serie' }, cursor: 'c1' },
  ])
  expect(galleryViewOf(read)).toEqual({
    films: [film('tt1'), film('tt2')],
    total: 2,
    more: false,
    streaming: { looked: 200, stopped: true },
    warnings: ['sem chave'],
    options: OPTIONS,
  })
})

test('a Galeria whose first page could not be read is no view', () => {
  expect(galleryViewOf([])).toBeNull()
  expect(galleryViewOf([null])).toBeNull()
  expect(
    galleryViewOf([
      { films: [], total: 0, next: 'c1', options: OPTIONS },
      null,
    ]),
  ).toEqual({ films: [], total: 0, more: true, options: OPTIONS })
})

test('a page after the first that cannot be read fails, to be asked again', async () => {
  pages.gallery.push({ films: [], total: 0, next: 'c1', options: OPTIONS })
  const observer = new InfiniteQueryObserver(new QueryClient(), {
    ...galleryQuery({}),
    retry: false,
  })
  await observer.refetch()
  const next = await observer.fetchNextPage()
  expect(next.error).toEqual(new Error('page unavailable'))
  expect(next.isFetchNextPageError).toBe(true)
})

test('the rating mode goes on only while it gives a page of the Galeria', async () => {
  pages.rating.push(
    {
      kind: 'page',
      gallery: { films: [], total: 0, next: 'c1', options: OPTIONS },
    },
    { kind: 'page', gallery: null },
  )
  const read = await readAll(ratingModeQuery({ pessoa: 'teo' }))
  expect(read).toHaveLength(2)
  expect(calls.map((c) => c.data)).toEqual([
    { search: { pessoa: 'teo' }, cursor: undefined },
    { search: { pessoa: 'teo' }, cursor: 'c1' },
  ])
  pages.rating.push({ kind: 'refused', reason: 'dono' })
  expect(await readAll(ratingModeQuery({}))).toHaveLength(1)
})

test('the Feed pages by the engine’s cursor', async () => {
  pages.feed.push({ items: [], next: '2026-11-19' }, { items: [], next: null })
  await readAll(feedQuery())
  expect(calls.map((c) => c.data)).toEqual([
    { before: undefined },
    { before: '2026-11-19' },
  ])
})

test('her Diário pages by number while the pages hold fewer than the total', async () => {
  pages.diary.push(
    { handle: 'bruno', page: 1, total: 21, entries: [] },
    { handle: 'bruno', page: 2, total: 21, entries: [] },
  )
  expect(await readAll(myDiaryQuery())).toHaveLength(2)
  expect(calls.map((c) => c.data)).toEqual([{ page: 1 }, { page: 2 }])
})

const diaryPage = (page: number, pages: number, id: string) => ({
  handle: 'vera',
  page,
  pages,
  total: pages,
  entries: [{ id }],
  counts: { [id]: { hearts: page, comments: 0 } },
})

test('the Perfil reads itself whole first and then only its Diário', async () => {
  pages.profile.push({
    profile: { handle: 'vera' },
    lists: [{ id: 'l1' }],
    diary: diaryPage(1, 2, 'e1'),
  })
  pages.profileDiary.push({ diary: diaryPage(2, 2, 'e2') })
  const read = await readAll(profileQuery('vera'))
  expect(calls).toEqual([
    { fn: 'profile', data: { handle: 'vera', page: 1 } },
    { fn: 'profileDiary', data: { handle: 'vera', page: 2 } },
  ])
  expect(profileView(read as Parameters<typeof profileView>[0])).toEqual({
    profile: { handle: 'vera' },
    lists: [{ id: 'l1' }],
    diary: {
      entries: [{ id: 'e1' }, { id: 'e2' }],
      counts: {
        e1: { hearts: 1, comments: 0 },
        e2: { hearts: 2, comments: 0 },
      },
      more: false,
    },
  })
})

test('an unknown or unread Perfil is no view, and stops', async () => {
  pages.profile.push('unknown')
  expect(await readAll(profileQuery('ninguem'))).toEqual(['unknown'])
  expect(profileView([])).toBeNull()
  expect(profileView([null])).toBeNull()
  expect(profileView(['unknown'])).toBeNull()
  expect(profileView([{ diary: diaryPage(1, 1, 'e1') } as never])).toBeNull()
})

const followPage = (page: number, more: boolean, slug: string) => ({
  profile: { handle: 'vera', name: 'Vera' },
  list: {
    handle: 'vera',
    page,
    total: 2,
    more,
    people: [{ slug }],
  },
})

test('a follow list reads page after page and the view joins the people', async () => {
  pages.follows.push(followPage(1, true, 'ana'), followPage(2, false, 'teo'))
  const read = await readAll(followListQuery('vera', 'following'))
  expect(calls.map((c) => c.data)).toEqual([
    { handle: 'vera', side: 'following', page: 1 },
    { handle: 'vera', side: 'following', page: 2 },
  ])
  expect(followListView(read as Parameters<typeof followListView>[0])).toEqual({
    profile: { handle: 'vera', name: 'Vera' },
    list: { total: 2, people: [{ slug: 'ana' }, { slug: 'teo' }], more: false },
  })
  expect(followListView([])).toBeNull()
  expect(followListView([null])).toBeNull()
  expect(followListView(['unknown'])).toBeNull()
})

type Loader = (context: object) => Promise<unknown>

/** What a loader threw, or `undefined` when it returned. */
async function thrown(load: Promise<unknown>) {
  try {
    await load
    return undefined
  } catch (error) {
    return error
  }
}

test('each follow list’s loader is the 404 for an unknown Perfil and the error page without the engine', async () => {
  for (const route of [Followers, Following]) {
    const load = () =>
      (route.options.loader as Loader)({
        params: { handle: 'vera' },
        context: { queryClient: new QueryClient() },
      })
    pages.follows.push(followPage(1, false, 'ana'))
    expect(await thrown(load())).toBeUndefined()
    pages.follows.push('unknown')
    expect(isNotFound(await thrown(load()))).toBe(true)
    expect(await thrown(load())).toEqual(new Error('follow list unavailable'))
  }
})

test('the Galeria’s landing fills the grid and both menus in one request', async () => {
  const queryClient = new QueryClient()
  pages.gallery.push({ films: [], total: 0, next: null, options: OPTIONS })
  const landing = await (Gallery.options.loader as Loader)({
    deps: { genero: 'Drama' },
    context: { queryClient },
    cause: 'enter',
  })
  expect(landing).toEqual({ arrivals: true })
  expect(queryClient.getQueryData(nominationSessionsQuery().queryKey)).toEqual([
    { id: 's1' },
  ])
  pages.rating.push({ kind: 'unavailable' })
  await (RatingMode.options.loader as Loader)({
    deps: { pessoa: 'teo' },
    context: { queryClient },
  })
  expect(calls.map((c) => c.fn)).toEqual(['landing', 'rating'])
  expect(
    queryClient.getQueryData(galleryQuery({ genero: 'Drama' }).queryKey),
  ).toBeTruthy()
})

test('a change of the Galeria’s filters does not wait for its list (#1040)', async () => {
  const queryClient = new QueryClient()
  pages.gallery.push({ films: [], total: 0, next: null, options: OPTIONS })
  const loading = (Gallery.options.loader as Loader)({
    deps: { genero: 'Comedy' },
    context: { queryClient },
    cause: 'stay',
  })
  // It asks for the list and returns: the screen waits for it in the grid.
  expect(calls.map((c) => c.fn)).toContain('gallery')
  expect(await loading).toEqual({ arrivals: false })
})

test('the Diário’s loader fills her first page, the search and the picked film', async () => {
  const load = (deps: object) =>
    (Diary.options.loader as Loader)({
      deps,
      context: { queryClient: new QueryClient() },
    })
  pages.diary.push({ handle: 'bruno', page: 1, total: 0, entries: [] })
  expect(await load({ buscar: 'farol', filme: 'tt9000101' })).toEqual({
    search: { found: 'farol' },
    picked: { id: 'tt9000101' },
    current: { rating: 8 },
  })
  expect(await load({})).toEqual({
    search: null,
    picked: null,
    current: null,
  })
})

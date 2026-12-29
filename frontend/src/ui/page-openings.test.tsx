// @vitest-environment happy-dom
// A page or a list slow to open is a Falha of the site (#3167): held loaders
// and reads, over a clock the test moves.
import { receiveFailures } from '@filmes/finder/failure-report'
import {
  infiniteQueryOptions,
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { listOpening, pageReady, watchOpeningsOf } from './page-openings'
import { readFetch } from './page-reads'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** A read the test answers when it wants. */
function held() {
  const { promise, resolve } = Promise.withResolvers<string>()
  return { read: () => promise, answer: () => act(async () => resolve('ok')) }
}

/** The site with a film's page, whose loader is `film`, and a list whose
 * pages are `list`. */
async function site({
  film = async () => 'ok',
  list = async () => 'ok',
  other = async () => 'ok',
}: Partial<Record<'film' | 'list' | 'other', () => Promise<string>>> = {}) {
  let time = 0
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([])
  const said: unknown[] = []
  onTestFinished(
    receiveFailures({
      leaves: async () => true,
      send: (failure) => void said.push(failure),
    }),
  )
  const query = infiniteQueryOptions({
    queryKey: ['list'],
    queryFn: list,
    initialPageParam: 0,
    getNextPageParam: () => 1,
  })
  function List() {
    const { data, fetchNextPage } = useInfiniteQuery(query)
    const more = useQuery({ queryKey: ['script'], queryFn: other })
    return (
      <button onClick={() => void fetchNextPage()}>
        {data ? `${data.pages.length} pages` : 'waiting'} {more.data}
      </button>
    )
  }
  const root = createRootRoute({ component: Outlet })
  const page = (
    path: string,
    component: () => React.ReactNode,
    loader = film,
  ) => createRoute({ getParentRoute: () => root, path, component, loader })
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const router = createRouter({
    routeTree: root.addChildren([
      page(
        '/',
        () => 'Início',
        async () => 'ok',
      ),
      page('/filme/$id', () => 'Film'),
      page('/diario', List, async () => 'ok'),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    context: { queryClient },
  })
  onTestFinished(watchOpeningsOf(router, queryClient))
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await screen.findByText('Início')
  pageReady()
  return {
    said,
    router,
    go: (to: string) =>
      act(async () => {
        void router.navigate({ to })
      }),
    pass: (ms: number) => void (time += ms),
  }
}

const slow = (route: string, took: number, film?: string) => ({
  operation: 'page',
  code: 'slow',
  route,
  film,
  took,
})

it('a page that took over 3 s says so once it opens, by its route and never its address', async () => {
  const film = held()
  const { said, go, pass } = await site({ film: film.read })
  await go('/filme/tt9000301?q=duna')
  pass(4300)
  expect(said).toEqual([])
  await film.answer()
  await screen.findByText('Film')
  expect(said).toEqual([slow('/filme/$id', 4300, 'tt9000301')])
})

it('a page she gave up on says how long she waited, and a fast one says nothing', async () => {
  const { said, go, pass } = await site({ film: held().read })
  await go('/filme/tt9000301')
  pass(6000)
  await go('/diario')
  await screen.findByText(/1 pages/)
  expect(said).toEqual([slow('/filme/$id', 6000, 'tt9000301')])
})

it('a slow page she closes says so before it goes', async () => {
  const { said, go, pass } = await site({ film: held().read })
  await go('/filme/tt9000301')
  pass(3000)
  dispatchEvent(new Event('pagehide'))
  expect(said).toHaveLength(1)
})

it('time hidden or without a connection does not count', async () => {
  const film = held()
  const { said, go, pass } = await site({ film: film.read })
  await go('/filme/tt9000301')
  pass(1000)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  pass(50_000)
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  dispatchEvent(new Event('offline'))
  pass(50_000)
  online.mockReturnValue(true)
  dispatchEvent(new Event('online'))
  pass(1000)
  await film.answer()
  await screen.findByText('Film')
  expect(said).toEqual([])
})

it('a list that waits for its first page or its next one is slow too; other reads are not', async () => {
  const first = held()
  const next = held()
  const script = held()
  const reads = [first, next]
  const { said, go, pass } = await site({
    list: () => reads.shift()!.read(),
    other: script.read,
  })
  await go('/diario')
  await screen.findByText(/waiting/)
  pass(3200)
  await first.answer()
  const list = await screen.findByText(/1 pages/)
  expect(said).toEqual([slow('/diario', 3200)])
  pass(60_000)
  await act(async () => list.click())
  pass(3900)
  await next.answer()
  await screen.findByText(/2 pages/)
  expect(said.slice(1)).toEqual([slow('/diario', 3900)])
  await script.answer()
  await screen.findByText(/ok/)
  expect(said).toHaveLength(2)
})

it('a read again behind what she already sees is no opening', async () => {
  const again = held()
  const reads = [async () => 'ok', again.read]
  const { said, go, pass, router } = await site({
    list: () => reads.shift()!(),
  })
  await go('/diario')
  await screen.findByText(/1 pages/)
  pass(5000)
  const { queryClient } = router.options.context as { queryClient: QueryClient }
  void queryClient.invalidateQueries({ queryKey: ['list'] })
  pass(9000)
  await again.answer()
  // Neither is what a change she saved reads again.
  await act(() => router.invalidate())
  expect(said).toEqual([])
})

it('what a page waits for outside the queries counts by its promise', async () => {
  const shelves = held()
  const { said, pass } = await site()
  pass(9000)
  listOpening(shelves.read())
  pass(3500)
  await shelves.answer()
  expect(said).toEqual([slow('/', 3500)])
})

it('the server’s time comes with its answer, and the slow page says it', async () => {
  const film = held()
  const { said, go, pass } = await site({
    film: async () => {
      const response = await readFetch('/_serverFn/film', { method: 'GET' })
      return response.text()
    },
  })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    await film.read()
    return new Response('ok', {
      headers: {
        'Server-Timing':
          'serverWait;dur=2600, server;dur=300.4, engine;dur=5000',
      },
    })
  })
  await go('/filme/tt9000301')
  pass(3400)
  await film.answer()
  await screen.findByText('Film')
  expect(said).toEqual([
    {
      ...slow('/filme/$id', 3400, 'tt9000301'),
      answer: 3400,
      server: 300,
      serverWait: 2600,
      after: 0,
    },
  ])
})

it.each([
  [
    'the document’s answer and the wait in it',
    { fetchStart: 0 },
    { answer: 3100, server: 500, serverWait: 2000, after: 900 },
  ],
  [
    'the redirects before it apart',
    { fetchStart: 2500 },
    { redirect: 2500, answer: 600, server: 500, after: 900 },
  ],
  [
    'no redirect while the service worker starts',
    { workerStart: 0.2, fetchStart: 400 },
    { answer: 3100, server: 500, serverWait: 2000, after: 900 },
  ],
])('the page the browser loaded says %s', async (_, load, parts) => {
  vi.spyOn(performance, 'now').mockReturnValue(4000)
  vi.spyOn(performance, 'getEntriesByType').mockImplementation((type) =>
    type === 'navigation'
      ? [
          {
            ...load,
            responseStart: 3100,
            responseEnd: 3200,
            serverTiming: [
              { name: 'serverWait', duration: 2000 },
              { name: 'server', duration: 500 },
            ],
          } as unknown as PerformanceEntry,
        ]
      : [{ name: 'visible', startTime: 0 } as PerformanceEntry],
  )
  const said: unknown[] = []
  onTestFinished(
    receiveFailures({
      leaves: async () => true,
      send: (failure) => void said.push(failure),
    }),
  )
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  onTestFinished(watchOpeningsOf(router, new QueryClient()))
  pageReady()
  expect(said).toEqual([
    {
      operation: 'page',
      code: 'slow',
      route: '__root__',
      film: undefined,
      took: 4000,
      ...parts,
    },
  ])
})

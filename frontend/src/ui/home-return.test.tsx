// @vitest-environment happy-dom
// A return to Início (#2877): the shelves she last saw stay until new ones
// arrive, whenever she left. The route is the app's, under a bare root; the
// server's side is faked at the reads, the shelves' answered by the test.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { receiveFailures } from '@filmes/finder/failure-report'
import {
  afterEach,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { Route as Inicio } from '#/routes/index'
import type { readHomeShelves, readShelfPage } from '#/content/home-shelves'
import { homeSends } from './last-shelves'
import { ValidatedForm } from './post-form'

type HomeShelves = Awaited<ReturnType<typeof readHomeShelves>>
type ShelfPage = Awaited<ReturnType<typeof readShelfPage>>

const reads = vi.hoisted(() => ({
  unfinished: vi.fn<() => object[]>(() => []),
  remove: vi.fn<() => Promise<boolean>>(),
  shelves: vi.fn<() => Promise<HomeShelves>>(),
  page: vi.fn<(asked: { data: { cursor: number } }) => Promise<ShelfPage>>(),
}))
vi.mock('#/content/home-shelves', async (original) => ({
  ...(await original<object>()),
  readHomeShelves: reads.shelves,
  readShelfPage: reads.page,
}))
vi.mock('#/content/sessions', async (original) => ({
  ...(await original<object>()),
  readHomeLanding: async () => ({
    home: {
      person: 'bruno',
      setup: null,
      sessions: { today: '2026-11-20', tonight: null, last: null, waiting: 0 },
      mcpUrl: null,
    },
    unfinished: reads.unfinished(),
    fractions: {},
  }),
}))
vi.mock('#/content/continue-watching', async (original) => ({
  ...(await original<object>()),
  removeFromContinue: reads.remove,
}))
// The app's frame is not under test.
vi.mock('./open-page', () => ({
  OpenPage: ({ children }: { children: React.ReactNode }) => children,
  OpenPageFailed: () => 'failed',
  OpenPagePending: () => 'pending',
}))

const shelf = (title: string): HomeShelves => ({
  shelves: [
    {
      key: 'mood',
      slug: 'leve',
      title,
      total: 1,
      films: [{ id: 'tt9000101', title: 'O Farol', year: 2019 }],
    } as unknown as HomeShelves['shelves'][number],
  ],
})

/** Each read of the shelves, waiting for its answer. */
let asked: PromiseWithResolvers<HomeShelves>[]
beforeEach(() => {
  asked = []
  reads.shelves.mockImplementation(() => {
    const read = Promise.withResolvers<HomeShelves>()
    asked.push(read)
    return read.promise
  })
})
afterEach(cleanup)

const SKELETON = '[aria-busy="true"], [data-hero-skeleton]'
const row = (name: string) => screen.queryByRole('region', { name })

/** The app on Início, and every skeleton drawn since `watch`. */
async function open() {
  const root = createRootRouteWithContext<{
    owner: { person: string; name: string; admin: boolean }
    queryClient: QueryClient
  }>()({ component: Outlet })
  const other = createRoute({
    getParentRoute: () => root,
    path: '/outra',
    component: () => (
      <ValidatedForm
        submit={async () => ({ to: '/outra?feito=1' })}
        action="/acao"
        label="Mudar"
      >
        {() => <button type="submit">Mudar</button>}
      </ValidatedForm>
    ),
  })
  const index = Inicio.update({
    id: '/',
    path: '/',
    getParentRoute: () => root,
  } as never)
  const context = {
    owner: { person: 'bruno', name: 'Bruno', admin: false },
    // As the app's (`router.tsx`): a read is not asked again on its own.
    queryClient: new QueryClient({
      defaultOptions: { queries: { retry: false } },
    }),
  }
  const router = createRouter({
    routeTree: root.addChildren([index as never, other]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    context,
  })
  let busy = 0
  const observer = new MutationObserver(() => {
    if (document.querySelector(SKELETON)) busy++
  })
  await act(async () => {
    render(
      <QueryClientProvider client={context.queryClient}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>,
    )
  })
  await waitFor(() => expect(asked).toHaveLength(1))
  const go = (to: string) =>
    act(async () => {
      await router.navigate({ to } as never)
    })
  return {
    router,
    client: context.queryClient,
    leave: () => go('/outra'),
    /** Back on Início, and how many times it drew a skeleton. */
    back: async () => {
      busy = 0
      observer.observe(document.body, { subtree: true, childList: true })
      await go('/')
      await act(async () => {})
      observer.disconnect()
      return busy
    },
    as: (person: string) =>
      act(async () => {
        router.update({
          context: { ...context, owner: { ...context.owner, person } },
        } as never)
      }),
  }
}

const answer = (n: number, shelves: HomeShelves) =>
  act(async () => asked[n]!.resolve(shelves))

it('keeps the shelves when she left before the reread settled', async () => {
  const page = await open()
  await waitFor(() => expect(document.querySelector(SKELETON)).not.toBeNull())
  await answer(0, shelf('Antes'))
  expect(row('Antes')).not.toBeNull()

  await page.leave()
  expect(await page.back()).toBe(0)
  await waitFor(() => expect(asked).toHaveLength(2))
  // The reread is still held as she leaves and returns.
  await page.leave()
  expect(await page.back()).toBe(0)
  expect(row('Antes')).not.toBeNull()

  await waitFor(() => expect(asked).toHaveLength(3))
  await answer(2, shelf('Depois'))
  await waitFor(() => expect(row('Depois')).not.toBeNull())
  expect(row('Antes')).toBeNull()
})

it('draws at once the shelves that came while she was away', async () => {
  const page = await open()
  await page.leave()
  await answer(0, shelf('Antes'))
  expect(await page.back()).toBe(0)
  expect(row('Antes')).not.toBeNull()
})

it('keeps the shelves when the reread fails', async () => {
  const page = await open()
  await answer(0, shelf('Antes'))
  await page.leave()
  await page.back()
  await waitFor(() => expect(asked).toHaveLength(2))
  await answer(1, { failed: true, shelves: [] })
  expect(row('Antes')).not.toBeNull()
  await page.leave()
  await page.back()
  await waitFor(() => expect(asked).toHaveLength(3))
  await act(async () => asked[2]!.reject(new Error('down')))
  expect(row('Antes')).not.toBeNull()
})

it('keeps the page when the shelves pass 10 s, and draws them if they come (#3166)', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    await open()
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(screen.queryByText('Esta página não abriu')).toBeNull()
    expect(screen.getByText(/As Prateleiras não vieram agora/u)).toBeTruthy()
    await answer(0, shelf('Tarde'))
    await waitFor(() => expect(row('Tarde')).not.toBeNull())
    expect(screen.queryByText(/não vieram agora/u)).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('shows the skeletons after a mutation or for another person', async () => {
  const page = await open()
  await answer(0, shelf('Antes'))
  await page.leave()
  await page.back()
  await page.leave()
  await act(async () => screen.getByRole('button', { name: 'Mudar' }).click())
  // The reread from before the mutation brings nothing back.
  await answer(1, shelf('Antes'))
  expect(await page.back()).toBeGreaterThan(0)
  expect(row('Antes')).toBeNull()
  await answer(2, shelf('Depois'))
  await waitFor(() => expect(row('Depois')).not.toBeNull())

  await page.leave()
  await page.back()
  await page.leave()
  await page.as('iara')
  expect(await page.back()).toBeGreaterThan(0)
  expect(row('Depois')).toBeNull()
})

// A row that grew (#1479, #3487): what she brought stays for her return.

const film = (n: number) => ({ id: `tt90001${n}`, title: `Filme ${n}` })
const films = (from: number, count = 12) =>
  Array.from({ length: count }, (_, i) => film(from + i))
const LONG = {
  shelves: [
    {
      key: 'mood',
      slug: 'leve',
      title: 'Leve',
      total: 60,
      films: films(100),
    } as unknown as HomeShelves['shelves'][number],
  ],
}
const pageFrom = (cursor: number, next: number | null = cursor + 12) =>
  ({ total: 60, films: films(100 + cursor), next }) as unknown as ShelfPage

/** The marks on the page that wait to come on screen. */
const watched = new Set<() => void>()
beforeEach(() => {
  watched.clear()
  reads.page.mockReset()
  reads.page.mockImplementation(async ({ data }) => pageFrom(data.cursor))
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly seen: () => void
      constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
        this.seen = () => tell([{ isIntersecting: true }])
      }
      observe() {
        watched.add(this.seen)
      }
      disconnect() {
        watched.delete(this.seen)
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

const scrollToEnd = () => act(async () => watched.forEach((seen) => seen()))
const cards = () => row('Leve')!.querySelectorAll('a[href^="/filme/"]').length
const link = (n: number) =>
  row('Leve')!.querySelector(`a[href="/filme/${film(n).id}"]`)
const cursors = () => reads.page.mock.calls.map(([{ data }]) => data.cursor)
const retry = () => screen.queryByRole('button', { name: /Tentar novamente/u })

it('brings more titles near the end of a row, up to 48, and then Ver todos', async () => {
  await open()
  await answer(0, LONG)
  expect(cards()).toBe(12)
  for (const count of [24, 36, 48]) {
    await scrollToEnd()
    await waitFor(() => expect(cards()).toBe(count))
  }
  expect(cursors()).toEqual([12, 24, 36])
  await scrollToEnd()
  expect(cursors()).toHaveLength(3)
  expect(screen.getByText('60 títulos')).toBeTruthy()
})

it('finds the row as she left it, without reading it again', async () => {
  const page = await open()
  await answer(0, LONG)
  await scrollToEnd()
  await waitFor(() => expect(cards()).toBe(24))
  await page.leave()
  await page.back()
  expect(cards()).toBe(24)
  await waitFor(() => expect(asked).toHaveLength(2))
  await answer(1, structuredClone(LONG))
  expect(cards()).toBe(24)
  expect(cursors()).toEqual([12])
})

it('starts the row over when the shelf changed, or after a mutation', async () => {
  const page = await open()
  await answer(0, LONG)
  await scrollToEnd()
  await waitFor(() => expect(cards()).toBe(24))
  await page.leave()
  await page.back()
  await waitFor(() => expect(asked).toHaveLength(2))
  const [shelf] = LONG.shelves
  const changed = { shelves: [{ ...shelf!, films: films(101) }] } as HomeShelves
  await answer(1, changed)
  await waitFor(() => expect(cards()).toBe(12))
  expect(link(112)).not.toBeNull()
  expect(link(100)).toBeNull()
  await scrollToEnd()
  await waitFor(() => expect(cards()).toBeGreaterThan(12))

  await page.leave()
  await act(async () => screen.getByRole('button', { name: 'Mudar' }).click())
  await page.back()
  await waitFor(() => expect(asked).toHaveLength(3))
  await answer(2, changed)
  await waitFor(() => expect(cards()).toBe(12))
})

const DOWN = new TypeError('Failed to fetch')
it.each([
  [
    'did not answer',
    () => Promise.reject(DOWN),
    [{ operation: 'page', error: DOWN }],
  ],
  // Its log has why.
  ['refused', () => Promise.resolve(null), []],
])(
  'offers the titles of a row again when the server %s',
  async (_, fail, said) => {
    const send = vi.fn<(failure: object) => void>()
    onTestFinished(receiveFailures({ leaves: async () => true, send }))
    await open()
    await answer(0, LONG)
    reads.page.mockImplementationOnce(fail)
    await scrollToEnd()
    await waitFor(() => expect(retry()).not.toBeNull())
    expect(within(row('Leve')!).getByRole('status').textContent).toBe(
      'Não deu para trazer mais títulos.',
    )
    expect(cards()).toBe(12)
    expect(send.mock.calls.map(([failure]) => failure)).toEqual(said)
    // It asks again only when she says so.
    await scrollToEnd()
    expect(cursors()).toEqual([12])

    await act(async () => retry()!.click())
    await waitFor(() => expect(cards()).toBe(24))
    expect(cursors()).toEqual([12, 12])
    expect(retry()).toBeNull()
  },
)

it('keeps what she marked on a title the row brought', async () => {
  const page = await open()
  await answer(0, LONG)
  await scrollToEnd()
  await waitFor(() => expect(cards()).toBe(24))
  expect(link(115)?.getAttribute('aria-label')).not.toContain('Já vi')
  homeSends(page.client, 'bruno').keep?.(film(115).id, { seen: 'seen' })
  await page.leave()
  await page.back()
  expect(link(115)?.getAttribute('aria-label')).toContain('Já vi')
})

it('moves the show only on successful removal and honors resumed progress', async () => {
  // The row and its menu load on demand, sometimes after the query deadline.
  await Promise.all([import('./ds/continue-row'), import('./ds/card-options')])
  const film = { id: 'tt9050701', kind: 'show' as const, title: 'Vila Serena' }
  const playing = () => [
    { ...film, household: 'casa', episode: { code: 'T1:E1' } },
  ]
  reads.unfinished.mockImplementation(playing)
  onTestFinished(() => {
    reads.unfinished.mockImplementation(() => [])
  })
  reads.remove.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const page = await open()
  const name = 'Próximos episódios'
  const upcoming: HomeShelves = {
    shelves: [
      ...shelf('Leve').shelves,
      {
        key: 'episodes',
        slug: 'proximos-episodios',
        title: name,
        total: 1,
        films: [
          {
            ...film,
            airing: { date: '2026-11-22', season: 1, number: 2, airsAt: null },
          },
        ],
      },
    ],
  }
  await answer(0, upcoming)
  const all = await screen.findByRole('link', { name: 'Ver todas' })
  expect(all.getAttribute('href')).toBe('/para-ver?situacao=comecados')
  const remove = async () => {
    const menu = await screen.findByLabelText('Opções: Vila Serena')
    await act(async () => menu.click())
    const button = await screen.findByText('Remover de Continuar assistindo')
    await act(async () => button.click())
  }
  expect(row(name)).toBeNull()
  await remove()
  await screen.findByText('Não foi possível remover. Tente novamente.')
  expect(row(name)).toBeNull()
  await remove()
  expect(reads.remove).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(row(name)).not.toBeNull())
  expect(row('Continuar assistindo')).toBeNull()
  expect(asked).toHaveLength(1)
  await act(async () => page.router.invalidate())
  await answer(1, upcoming)
  await waitFor(() => expect(row('Continuar assistindo')).not.toBeNull())
  expect(row(name)).toBeNull()
})

it('does not reuse a shelf from another time zone', async () => {
  const options = Intl.DateTimeFormat().resolvedOptions()
  const zone = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
  onTestFinished(() => {
    zone.mockRestore()
  })
  zone.mockReturnValue({ ...options, timeZone: 'America/Manaus' })
  const page = await open()
  expect(reads.shelves).toHaveBeenCalledWith({ data: 'America/Manaus' })
  await answer(0, shelf('Em Manaus'))
  await page.leave()
  zone.mockReturnValue({ ...options, timeZone: 'America/Sao_Paulo' })
  await page.back()
  expect(row('Em Manaus')).toBeNull()
  await answer(1, shelf('Em São Paulo'))
  expect(row('Em São Paulo')).not.toBeNull()
})

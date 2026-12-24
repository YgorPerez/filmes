// @vitest-environment happy-dom
// A return to Início (#2877): the shelves she last saw stay until new ones
// arrive, whenever she left. The route is the app's, under a bare root; the
// server's side is faked at the reads, the shelves' answered by the test.
import { QueryClient } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { Route as Inicio } from '#/routes/index'
import type { readHomeShelves } from '#/content/gallery'
import { ValidatedForm } from './post-form'

type HomeShelves = Awaited<ReturnType<typeof readHomeShelves>>

const reads = vi.hoisted(() => ({
  shelves: vi.fn<() => Promise<HomeShelves>>(),
}))
vi.mock('#/content/gallery', async (original) => ({
  ...(await original<object>()),
  readHomeShelves: reads.shelves,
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
    shows: null,
    unfinished: [],
    fractions: {},
  }),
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
    queryClient: new QueryClient(),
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
    render(<RouterProvider router={router as never} />)
  })
  await waitFor(() => expect(asked).toHaveLength(1))
  const go = (to: string) =>
    act(async () => {
      await router.navigate({ to } as never)
    })
  return {
    router,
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

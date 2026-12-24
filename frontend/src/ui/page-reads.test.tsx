// @vitest-environment happy-dom
// What a person sees while a page opens and when it does not (#3169): the
// server's answers are the test's, over a clock it moves.
import {
  createMemoryHistory,
  createRootRoute,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { QueryClient } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { LoadFailed } from './lost-page'
import NavigationRecovery from './navigation-recovery'
import { readFetch } from './page-reads'
import { PageSkeleton } from './page-skeleton'

let online = true
beforeEach(() => {
  online = true
  vi.useFakeTimers()
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The site with a page at `/diario`, whose read the test answers. */
async function openDiary() {
  const asked: PromiseWithResolvers<Response>[] = []
  vi.stubGlobal('fetch', () => {
    const next = Promise.withResolvers<Response>()
    asked.push(next)
    return next.promise
  })
  const root = createRootRoute({ component: Outlet })
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => 'Início',
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/diario',
        component: () => 'Diário',
        loader: async () => {
          const answer = await readFetch('/_serverFn/diary', { method: 'GET' })
          if (!answer.ok) throw new Error('refused')
          return null
        },
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    defaultPendingMs: 150,
    defaultPendingMinMs: 200,
    defaultPendingComponent: PageSkeleton,
    defaultErrorComponent: LoadFailed,
  })
  render(<RouterProvider router={router} />)
  await pass(0)
  await act(async () => void router.navigate({ to: '/diario' }))
  await pass(200)
  return {
    asked,
    answer: (status = 200) =>
      act(async () => asked.at(-1)!.resolve(new Response('', { status }))),
    drop: () => act(async () => asked.at(-1)!.reject(new TypeError('network'))),
  }
}

it('a slow page shows only its grey shapes, is asked once and simply opens', async () => {
  const { asked, answer } = await openDiary()
  await pass(9000)
  // The hidden line of the screen reader is the only text.
  expect(screen.getByRole('main').textContent).toBe('Abrindo a página')
  expect(screen.queryByRole('progressbar')).toBeNull()
  await answer()
  await pass(0)
  expect(screen.getByText('Diário')).toBeTruthy()
  expect(asked).toHaveLength(1)
})

it('at 10 s the page says it did not open, with the way home alone', async () => {
  const { asked } = await openDiary()
  await pass(9800)
  expect(
    screen.getByRole('heading', { name: 'Esta página não abriu' }),
  ).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Ir para o início' })).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  expect(asked).toHaveLength(1)
})

it('a read that fails is asked once more by itself', async () => {
  const broken = await openDiary()
  await broken.answer(500)
  expect(broken.asked).toHaveLength(2)
  await broken.answer()
  await pass(200)
  expect(screen.getByText('Diário')).toBeTruthy()
})

it('a second failure is the error, without a third try', async () => {
  const { asked, drop, answer } = await openDiary()
  await drop()
  await answer(500)
  await pass(200)
  expect(screen.getByText('Esta página não abriu')).toBeTruthy()
  expect(asked).toHaveLength(2)
})

it('without a connection it waits, and the page opens when it returns', async () => {
  const { asked, drop, answer } = await openDiary()
  online = false
  await drop()
  await pass(200)
  expect(screen.getByRole('heading', { name: 'Sem conexão' })).toBeTruthy()
  expect(screen.queryByText('Esta página não abriu')).toBeNull()
  expect(asked).toHaveLength(1)

  online = true
  await act(async () => void dispatchEvent(new Event('online')))
  await pass(0)
  expect(asked).toHaveLength(2)
  await answer()
  await pass(200)
  expect(screen.getByText('Diário')).toBeTruthy()
})

it('a change she makes is never sent twice nor cut short', async () => {
  const send = vi.fn<() => Promise<Response>>(() =>
    Promise.reject(new TypeError('network')),
  )
  vi.stubGlobal('fetch', send)
  await expect(
    readFetch('/_serverFn/rate', { method: 'POST' }),
  ).rejects.toThrow('network')
  expect(send).toHaveBeenCalledTimes(1)
})

it('a page dropped behind a video is read again when she opens it later', async () => {
  let broken = true
  const asked = vi.fn<() => Promise<Response>>(() =>
    Promise.resolve(new Response('', { status: broken ? 500 : 200 })),
  )
  vi.stubGlobal('fetch', asked)
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const root = createRootRouteWithContext<{ owner: null }>()({
    component: () => (
      <>
        <NavigationRecovery />
        <Outlet />
      </>
    ),
  })
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => (
          <dialog open>
            <div data-playing="" />
          </dialog>
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/chegou',
        component: () => 'Chegou',
        loader: () =>
          queryClient.ensureQueryData({
            queryKey: ['arrivals'],
            queryFn: async () => {
              const answer = await readFetch('/_serverFn/a', { method: 'GET' })
              if (!answer.ok) throw new Error('refused')
              return true
            },
          }),
      }),
    ]),
    context: { owner: null },
    history: createMemoryHistory({ initialEntries: ['/'] }),
    defaultErrorComponent: LoadFailed,
  })
  const { container } = render(<RouterProvider router={router} />)
  await pass(0)
  const video = container.querySelector('[data-playing]')
  expect(video).not.toBeNull()

  await act(async () => void router.navigate({ to: '/chegou' }))
  await pass(200)
  expect(asked).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('alert').textContent).toBe('A página não abriu.')
  // The same element: the video was never taken off the page.
  expect(container.querySelector('[data-playing]')).toBe(video)
  expect(router.state.location.pathname).toBe('/')

  broken = false
  await act(async () => void router.navigate({ to: '/chegou' }))
  await pass(200)
  expect(asked).toHaveBeenCalledTimes(3)
  expect(screen.getByText('Chegou')).toBeTruthy()
})

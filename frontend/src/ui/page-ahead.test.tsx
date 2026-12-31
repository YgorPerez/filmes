// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { GalleryFilmSheet } from './film-sheet'
import { filmViewQuery, type FilmViewData } from './my-taste-queries'

vi.mock('./film-view', () => ({ FilmView: () => null }))
vi.mock('#/content/film-page', async (original) => ({
  ...(await original<object>()),
  // The title comes when the test says so.
  readTitleBundle: () => new Promise(() => {}),
}))

const film = {
  page: { id: 'tt9000602', kind: 'film', title: 'Casa Vazia' },
  view: null,
} as unknown as FilmViewData

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

/** The sheet over a list, in a router that counts the pages it reads. */
async function open() {
  const client = new QueryClient()
  const read = vi.fn<(id: string) => void>()
  const root = createRootRoute()
  const list = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <GalleryFilmSheet id="tt9000602" onClose={() => {}} />,
  })
  const page = createRoute({
    getParentRoute: () => root,
    path: '/filme/$id',
    loader: ({ params }) => read(params.id),
    component: () => null,
  })
  const router = createRouter({
    routeTree: root.addChildren([list, page]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  // What the sheet draws the title with.
  await act(async () => void (await vi.dynamicImportSettled()))
  const comes = async () => {
    client.setQueryData(filmViewQuery('tt9000602').queryKey, film)
    // Query says it in a timer, and the sheet is drawn after it.
    await pass(0)
    await pass(0)
  }
  return { read, comes, unmount }
}

it('reads the title’s page once its sheet is drawn and rests, and not before (#4914)', async () => {
  const { read, comes } = await open()
  await pass(5000)
  expect(read).not.toHaveBeenCalled()
  await comes()
  expect(read).not.toHaveBeenCalled()
  await pass(500)
  expect(read).toHaveBeenCalledExactlyOnceWith('tt9000602')
})

it('does not read the page of a sheet closed at once', async () => {
  const { read, comes, unmount } = await open()
  await comes()
  unmount()
  await pass(5000)
  expect(read).not.toHaveBeenCalled()
})

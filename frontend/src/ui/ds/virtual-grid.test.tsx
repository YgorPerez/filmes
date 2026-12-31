// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { VirtualGrid } from './virtual-grid'

// A list she comes back to (#4914): drawn once, where she left it, instead of whole, then at the top, then there.

const ROW = 200
const PLACE = ROW * 16
const ITEMS = Array.from({ length: 90 }, (_, i) => `Filme ${i + 1}`)
const COLUMNS = [{ from: 0, count: 3 }]

const drawn = vi.fn<(item: string) => void>()

function Item({ item }: { item: string }) {
  drawn(item)
  return <span>{item}</span>
}

const keyOf = (item: string) => item
const renderItem = (item: string) => <Item item={item} />

function Films() {
  return (
    <VirtualGrid
      items={ITEMS}
      keyOf={keyOf}
      renderItem={renderItem}
      columns={COLUMNS}
      estimateRow={ROW}
      label="Filmes"
      className="grid"
    />
  )
}

function site() {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: Films,
  })
  const title = createRoute({
    getParentRoute: () => root,
    path: '/voltar',
    component: () => <h1>Filme</h1>,
  })
  return createRouter({
    routeTree: root.addChildren([list, title]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    scrollRestoration: true,
  })
}

const scrollTo = (y: number) => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
  document.dispatchEvent(new Event('scroll', { bubbles: true }))
}

/** Down the list as a finger goes, every row measured on the way. */
async function goTo(y: number) {
  for (let at = 0; at <= y; at += ROW * 2) await act(async () => scrollTo(at))
}

const items = () =>
  screen.getAllByRole('listitem').map((one) => one.textContent)

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(ROW)
  vi.spyOn(window, 'scrollTo').mockImplementation(((to: ScrollToOptions) =>
    scrollTo(to.top ?? 0)) as typeof window.scrollTo)
})

afterEach(() => {
  cleanup()
  scrollTo(0)
  vi.restoreAllMocks()
})

test('back to a list draws only the rows she left, in one go', async () => {
  const router = site()
  render(<RouterProvider router={router} />)
  await screen.findByRole('list', { name: 'Filmes' })
  await goTo(PLACE)
  const left = items()
  expect(left).not.toContain('Filme 1')

  await act(() => router.navigate({ to: '/voltar' }))
  await screen.findByRole('heading', { name: 'Filme' })
  drawn.mockClear()

  await act(async () => router.history.back())
  await screen.findByRole('list', { name: 'Filmes' })
  expect(window.scrollY).toBe(PLACE)
  expect(items()).toEqual(left)
  expect([...new Set(drawn.mock.calls.map(([item]) => item))]).toEqual(left)
})

test('a new visit to the list starts at its top', async () => {
  const router = site()
  render(<RouterProvider router={router} />)
  await screen.findByRole('list', { name: 'Filmes' })
  await goTo(PLACE)
  await act(() => router.navigate({ to: '/voltar' }))
  drawn.mockClear()

  await act(() => router.navigate({ to: '/' }))
  expect(window.scrollY).toBe(0)
  expect(items()).toContain('Filme 1')
  expect(items()).not.toContain('Filme 90')
  // Never the whole list, not even in the first commit.
  expect(drawn.mock.calls.map(([item]) => item)).not.toContain('Filme 90')
})

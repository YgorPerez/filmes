// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { AppLink } from './outside-shell'

// Whoever reaches a link and presses at once is ahead of the router's wait to read on hover (#4814).

const read = vi.fn<() => string>(() => 'read')

beforeEach(async () => {
  const root = createRootRoute({ component: Outlet })
  const links = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <>
        <AppLink href="/reproducao">Reprodução</AppLink>
        <AppLink href="/meu-gosto/conta">Conta</AppLink>
        <AppLink href="/reproducao" preload={false}>
          Ficha
        </AppLink>
      </>
    ),
  })
  const page = createRoute({
    getParentRoute: () => root,
    path: '/reproducao',
    loader: read,
    component: () => <h1>Página</h1>,
  })
  const account = createRoute({
    getParentRoute: () => root,
    path: '/meu-gosto/conta',
    loader: read,
    component: () => <h1>Conta</h1>,
  })
  render(
    <RouterProvider
      router={createRouter({
        routeTree: root.addChildren([links, page, account]),
        history: createMemoryHistory({ initialEntries: ['/'] }),
        defaultPreload: 'intent',
        defaultPreloadStaleTime: 60_000,
      })}
    />,
  )
  await screen.findByRole('link', { name: 'Reprodução' })
})

afterEach(() => {
  cleanup()
  read.mockClear()
})

test('the page is read as the mouse goes down on its link, and once', async () => {
  const link = screen.getByRole('link', { name: 'Reprodução' })
  fireEvent.mouseDown(link)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('heading')).toBeNull()
  fireEvent.click(link)
  await screen.findByRole('heading', { name: 'Página' })
  expect(read).toHaveBeenCalledTimes(1)
})

test('a press that does not open the page here reads nothing', async () => {
  const link = screen.getByRole('link', { name: 'Reprodução' })
  await act(async () => {
    fireEvent.mouseDown(link, { button: 2 })
    fireEvent.mouseDown(link, { button: 0, ctrlKey: true })
    fireEvent.mouseDown(screen.getByRole('link', { name: 'Ficha' }))
  })
  expect(read).not.toHaveBeenCalled()
})

test('a quick press on Conta leaves the read to the click', async () => {
  const link = screen.getByRole('link', { name: 'Conta' })
  await act(async () => {
    fireEvent.mouseDown(link)
  })
  expect(read).not.toHaveBeenCalled()
  fireEvent.click(link)
  await screen.findByRole('heading', { name: 'Conta' })
  expect(read).toHaveBeenCalledTimes(1)
})

import { AppLink } from './ds/button'
// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

afterEach(cleanup)

it('navigates on a normal click, keeping the query and fragment, without reading visible links', async () => {
  const load = vi.fn<() => string>(() => 'ok')
  const root = createRootRoute()
  const home = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <nav>
        <AppLink href="/pessoas?aba=gosto#quim">Pessoas</AppLink>
      </nav>
    ),
  })
  const people = createRoute({
    getParentRoute: () => root,
    path: '/pessoas',
    loader: load,
    component: () => <h1>Quim</h1>,
  })
  const router = createRouter({
    routeTree: root.addChildren([home, people]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    defaultPreload: 'intent',
  })
  render(<RouterProvider router={router} />)
  const link = await screen.findByRole('link', { name: 'Pessoas' })
  expect(load).not.toHaveBeenCalled()
  expect(link.getAttribute('href')).toBe('/pessoas?aba=gosto#quim')
  fireEvent.click(link, { button: 0 })
  expect(await screen.findByRole('heading', { name: 'Quim' })).toBeTruthy()
  expect(router.state.location.href).toBe('/pessoas?aba=gosto#quim')
  expect(load).toHaveBeenCalledOnce()
})

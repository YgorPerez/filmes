// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { SettingsScreen } from './settings-head'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

/** Reprodução, whose way back is Ajustes unless it is of someone else. */
async function open(other: boolean) {
  const code = vi.fn<() => Promise<{ default: () => ReactNode }>>(async () => ({
    default: () => <h1>Ajustes</h1>,
  }))
  const data = vi.fn<() => null>(() => null)
  const root = createRootRoute()
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/reproducao',
        component: () => (
          <SettingsScreen title="Reprodução" profile={null} other={other}>
            {() => null}
          </SettingsScreen>
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/voce/ajustes',
        loader: data,
        component: lazyRouteComponent(code),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/reproducao'] }),
  })
  const page = render(<RouterProvider router={router as never} />)
  await pass(0)
  expect(screen.getByRole('heading').textContent).toBe('Reprodução')
  expect(code).not.toHaveBeenCalled()
  return { code, data, page }
}

it('brings the code of Ajustes once the page rests, and none of its data (#4814)', async () => {
  const { code, data } = await open(false)
  await pass(500)
  expect(code).toHaveBeenCalledOnce()
  expect(data).not.toHaveBeenCalled()
})

it('brings nothing to a page left before the browser rests', async () => {
  const { code, page } = await open(false)
  page.unmount()
  await pass(5000)
  expect(code).not.toHaveBeenCalled()
})

it('brings nothing where the way back is a Pessoa', async () => {
  const { code } = await open(true)
  await pass(5000)
  expect(code).not.toHaveBeenCalled()
})

// @vitest-environment happy-dom
// A tab left open hears of a new version (#3171, #3166): the browser's worker
// registration is the test's.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { takeNextVersion } from './next-version'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('asks for a new version as she changes pages, at most every 10 minutes', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubGlobal('navigator', { serviceWorker: new EventTarget() })
  const root = createRootRoute()
  const at = (path: string) =>
    createRoute({ getParentRoute: () => root, path, validateSearch: (s) => s })
  const router = createRouter({
    routeTree: root.addChildren([at('/'), at('/voce'), at('/amigos')]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  const update = vi.fn<() => Promise<void>>(() => Promise.reject(new Error()))
  const reg = Object.assign(new EventTarget(), {
    installing: null,
    waiting: null,
    update,
  }) as unknown as ServiceWorkerRegistration
  const stop = new AbortController()
  type App = Parameters<typeof takeNextVersion>[0]
  takeNextVersion(router as unknown as App, reg, stop.signal)
  const go = (href: string) => router.navigate({ href })

  await go('/voce')
  expect(update).not.toHaveBeenCalled()
  vi.setSystemTime(Date.now() + 10 * 60_000)
  await go('/amigos')
  await go('/')
  expect(update).toHaveBeenCalledTimes(1)

  vi.setSystemTime(Date.now() + 10 * 60_000)
  stop.abort()
  await go('/voce')
  expect(update).toHaveBeenCalledTimes(1)
})

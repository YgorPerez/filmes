// @vitest-environment happy-dom
// Sustained UI frame drops outside the video player emit `page/low_fps` (#4420):
// driven by active interaction/navigation via rAF, idle when static or playing.
import { describePlaying, receiveFailures } from '@filmes/finder/failure-report'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { watchLowFpsOf } from './page-low-fps'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function setup() {
  let time = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => time)

  let nextId = 1
  const pending = new Map<number, FrameRequestCallback>()
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const id = nextId++
    pending.set(id, cb)
    return id
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    pending.delete(id)
  })

  const said: unknown[] = []
  onTestFinished(
    receiveFailures({
      leaves: async () => true,
      send: (failure) => void said.push(failure),
    }),
  )

  const root = createRootRoute({ component: Outlet })
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/explorar',
        component: () => 'Explorar',
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/explorar'] }),
  })
  onTestFinished(watchLowFpsOf(router))
  render(<RouterProvider router={router} />)
  await screen.findByText('Explorar')

  /** Advances the clock by `dt` ms and flushes one queued rAF callback. */
  function tick(dt: number) {
    time += dt
    const [[id, cb] = []] = pending.entries()
    if (id === undefined || !cb) return false
    pending.delete(id)
    cb(time)
    return true
  }

  return {
    said,
    pending,
    tick,
    scroll: () => window.dispatchEvent(new Event('scroll')),
  }
}

it('stays idle with no rAF scheduled when the user is not interacting', async () => {
  const { pending, said } = await setup()
  // Flush any navigation-triggered rAF past the active window (1.5 s).
  while (pending.size > 0) {
    const [[id, cb]] = pending.entries()
    pending.delete(id)
    cb(10_000)
  }
  expect(pending.size).toBe(0)
  expect(said).toEqual([])
})

it('emits page/low_fps on sustained scroll jank and stops rAF once idle', async () => {
  const { said, pending, tick, scroll } = await setup()
  scroll()
  expect(pending.size).toBe(1)
  // Feed 55 frames at 40 ms (25 fps) while keeping scroll active.
  for (let i = 0; i < 55; i++) {
    if (i % 20 === 0) scroll()
    expect(tick(40)).toBe(true)
  }
  expect(said).toEqual([
    {
      operation: 'page',
      code: 'low_fps',
      route: '/explorar',
      fps: {
        low: 25,
        mean: 25,
        worst: 40,
        ms: 2000,
        frames: 50,
        late: 50,
        launch: 3040,
        open: 2040,
      },
    },
  ])
  // Past active window -> rAF stops completely (zero idle CPU).
  tick(2000)
  expect(pending.size).toBe(0)
})

it('skips frame measurement while video playback is active', async () => {
  const { said, pending, scroll } = await setup()
  onTestFinished(
    describePlaying(() => [
      { operation: 'playback', code: 'reported', film: 'tt9000102' },
      ['bruno'],
    ]),
  )
  // Clear any pre-existing rAF before starting playback.
  pending.clear()
  scroll()
  expect(pending.size).toBe(0)
  expect(said).toEqual([])
})

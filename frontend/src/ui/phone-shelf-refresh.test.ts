// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { savedPages } from '../../../packages/finder/page-cache'

vi.mock('../../../packages/finder/app-screens', () => ({}))
vi.mock('../../../packages/finder/app-device', () => ({
  device: { television: false },
  get pages() {
    return pages
  },
}))
vi.mock('../../../packages/finder/app-shelves', () => ({ newerHome: {} }))
vi.mock('../../../packages/finder/use-visit', () => ({
  visit: { last: () => undefined, begin: () => {}, keep: () => {} },
}))

// Import by path so Expo's ambient types stay out of the site.
const SCREEN = '../../../packages/finder/use-screen.ts'
const KEPT = '../../../packages/finder/use-kept-pages.ts'
const { useScreen } = await vi.importActual<{
  useScreen: () => {
    screen: { kind: string; shelf?: unknown }
    open: (
      load: () => Promise<{ kind: string }>,
      options?: { shelves: boolean },
    ) => Promise<void>
    reread: () => Promise<void>
  }
}>(SCREEN)
const { useKeptPages } = await vi.importActual<{
  useKeptPages: (reread: () => Promise<void>, restart: () => void) => void
}>(KEPT)

afterEach(cleanup)

let pages: ReturnType<typeof savedPages>

async function launch() {
  const update = Promise.withResolvers<unknown>()
  pages = savedPages(() => update.promise, {
    read: async () => ({ page: 'old', savedAt: new Date().toISOString() }),
    write: async () => {},
    clear: async () => {},
    forgetPerson: async () => {},
  })
  const { result } = renderHook(() => {
    const screen = useScreen()
    useKeptPages(screen.reread, vi.fn<() => void>())
    return screen
  })
  const home = async () => ({
    kind: 'shelf',
    shelf: await pages.request('prateleiras', { person: 'ana' }),
  })
  await act(() => result.current.open(home, { shelves: true }))
  const fresh = Promise.withResolvers<void>()
  const stop = pages.listen((event) => {
    if (event.kind === 'fresh') fresh.resolve()
  })
  const refresh = async () => {
    await act(async () => {
      update.resolve('new')
      await fresh.promise
    })
    stop()
  }
  return { result, refresh, home }
}

test.each(['pending', 'approved'])(
  'a late refresh does not repeat a %s playback approval (#5057)',
  async (stage) => {
    const approval = Promise.withResolvers<void>()
    const { result, refresh } = await launch()
    const start = vi.fn<() => Promise<{ kind: string }>>(async () => {
      await approval.promise
      return { kind: 'administration', section: 'playback' }
    })
    await act(async () => {
      const opening = result.current.open(start)
      if (stage === 'pending') await refresh()
      approval.resolve()
      await opening
    })
    if (stage === 'approved') await refresh()
    expect(result.current.screen.kind).toBe('administration')
    expect(start).toHaveBeenCalledTimes(1)
  },
)

test('the new shelves still replace the saved ones on Home', async () => {
  const { result, refresh } = await launch()
  expect(result.current.screen.shelf).toBe('old')
  await refresh()
  expect(result.current.screen.shelf).toBe('new')
})

test('a shelf refreshed while waiting for sessions opens with the newer rows', async () => {
  const { result, refresh, home } = await launch()
  const sessions = Promise.withResolvers<void>()
  const cached = Promise.withResolvers<void>()
  const viewers = vi.fn<() => ReturnType<typeof home>>(async () => {
    const screen = await home()
    cached.resolve()
    await sessions.promise
    return screen
  })
  await act(async () => {
    const opening = result.current.open(viewers, { shelves: false })
    await cached.promise
    await refresh()
    expect(viewers).toHaveBeenCalledTimes(1)
    sessions.resolve()
    await opening
  })
  expect(result.current.screen.shelf).toBe('new')
})

test('a superseded opening cannot replay its pending refresh on either shelf', async () => {
  const { result, refresh } = await launch()
  const sessions = Promise.withResolvers<void>()
  const previous = vi.fn<() => Promise<{ kind: string }>>(async () => {
    await sessions.promise
    return { kind: 'shelf', shelf: 'previous' }
  })
  const next = vi.fn<() => Promise<{ kind: string }>>(async () => ({
    kind: 'shelf',
    shelf: 'next',
  }))
  await act(async () => {
    const opening = result.current.open(previous)
    await refresh()
    await result.current.open(next)
    sessions.resolve()
    await opening
  })
  expect(previous).toHaveBeenCalledTimes(1)
  expect(next).toHaveBeenCalledTimes(1)
  expect(result.current.screen.shelf).toBe('next')
})

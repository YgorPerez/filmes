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
    screen: { shelf?: unknown }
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
  return { result, refresh }
}

test('a late home refresh does not start a second playback approval (#5057)', async () => {
  const { result, refresh } = await launch()
  const start = vi.fn<() => Promise<{ kind: string }>>(async () => ({
    kind: 'administration',
    section: 'playback',
  }))
  await act(() => result.current.open(start))
  await refresh()
  expect(start).toHaveBeenCalledTimes(1)
})

test('the new shelves still replace the saved ones on Home', async () => {
  const { result, refresh } = await launch()
  expect(result.current.screen.shelf).toBe('old')
  await refresh()
  expect(result.current.screen.shelf).toBe('new')
})

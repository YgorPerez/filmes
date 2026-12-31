// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

const asked = vi.hoisted(() => ({ sheet: 0, page: 0, fails: false }))
vi.mock('./film-sheet', () => ({
  get GalleryFilmSheet() {
    asked.sheet++
    if (asked.fails) throw new TypeError('the sheet did not come')
    return () => null
  },
}))
vi.mock('./film-view', () => {
  asked.page++
  return { FilmView: () => null }
})

// The page keeps what it loaded: each case has a page of its own.
let FilmSheetHost: typeof import('./gallery').FilmSheetHost
beforeEach(async () => {
  vi.resetModules()
  ;({ FilmSheetHost } = await import('./gallery'))
  Object.assign(asked, { sheet: 0, page: 0, fails: false })
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'connection')
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const list = () => render(<FilmSheetHost>the list</FilmSheetHost>)

it('has the sheet’s files once the list rests, before any title is reached for, and not the title page’s (#4914)', async () => {
  list()
  await pass(1000)
  await vi.dynamicImportSettled()
  expect(asked).toMatchObject({ sheet: 1, page: 0 })
})

it('waits for the end of a scroll, however long', async () => {
  list()
  for (let i = 0; i < 50; i++) {
    window.dispatchEvent(new Event('scroll'))
    await pass(100)
  }
  await vi.dynamicImportSettled()
  expect(asked.sheet).toBe(0)
  await pass(1000)
  await vi.dynamicImportSettled()
  expect(asked.sheet).toBe(1)
})

it('brings nothing to a list left before it rests', async () => {
  list().unmount()
  await pass(5000)
  await vi.dynamicImportSettled()
  expect(asked).toMatchObject({ sheet: 0, page: 0 })
})

it('brings nothing to whoever saves data', async () => {
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: { saveData: true },
  })
  list()
  await pass(5000)
  await vi.dynamicImportSettled()
  expect(asked.sheet).toBe(0)
})

it('says why it did not come, and leaves the next reach to ask again', async () => {
  const { receiveFailures } = await import('@filmes/finder/failure-report')
  const told: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => told.push(failure),
  })
  asked.fails = true
  list()
  await pass(1000)
  await vi.dynamicImportSettled()
  await pass(0)
  expect(told).toEqual([
    { operation: 'page', error: expect.any(TypeError) as unknown },
  ])
  asked.fails = false
  const { preloadTitleSheet } = await import('./title-ahead')
  preloadTitleSheet()
  await pass(0)
  await vi.dynamicImportSettled()
  expect(asked.sheet).toBe(2)
  stop()
})

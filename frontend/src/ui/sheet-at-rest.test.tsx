// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { FilmSheetHost } from './gallery'

const asked = vi.hoisted(() => ({ sheet: 0, page: 0 }))
vi.mock('./film-sheet', () => {
  asked.sheet++
  return { GalleryFilmSheet: () => null }
})
vi.mock('./film-view', () => {
  asked.page++
  return { FilmView: () => null }
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

// The page keeps what it loaded: this one comes first.
it('brings nothing to a list left before the browser rests', async () => {
  render(<FilmSheetHost>the list</FilmSheetHost>).unmount()
  await pass(5000)
  expect(asked).toEqual({ sheet: 0, page: 0 })
})

it('has the sheet’s files once the list rests, before any title is reached for, and not the title page’s (#4914)', async () => {
  render(<FilmSheetHost>the list</FilmSheetHost>)
  await pass(500)
  await vi.dynamicImportSettled()
  expect(asked).toEqual({ sheet: 1, page: 0 })
})

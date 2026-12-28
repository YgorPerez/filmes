// @vitest-environment happy-dom
// Explorar's search box (#1478, #3489): when what she types goes to the
// address, and with which filters. The test is the page around it, over a
// clock it moves.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import { GalleryTitleSearch, useTitleSearch } from './gallery'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The box over an address, with a chip that turns Séries on. */
function openBox() {
  const gone: GallerySearch[] = []
  function Explore() {
    const [search, setSearch] = useState<GallerySearch>({})
    const go = (next: GallerySearch) => {
      gone.push(next)
      setSearch(next)
    }
    return (
      <>
        <GalleryTitleSearch field={useTitleSearch(search, go)} />
        <button type="button" onClick={() => go({ ...search, tipo: 'serie' })}>
          Séries
        </button>
      </>
    )
  }
  const page = render(<Explore />)
  const box = () => screen.getByRole<HTMLInputElement>('searchbox')
  return {
    gone,
    box,
    leave: page.unmount,
    type: (value: string) => fireEvent.change(box(), { target: { value } }),
  }
}

it('searches once, for the last text, after she stops typing', async () => {
  const { gone, type } = openBox()
  for (const text of ['fa', 'far', 'farol']) {
    type(text)
    await pass(200)
  }
  expect(gone).toEqual([])
  await pass(100)
  expect(gone).toEqual([{ q: 'farol' }])
})

it('keeps a filter chosen while the text still waits', async () => {
  const { gone, type } = openBox()
  type('farol')
  fireEvent.click(screen.getByRole('button', { name: 'Séries' }))
  await pass(300)
  expect(gone.at(-1)).toEqual({ q: 'farol', tipo: 'serie' })
})

it('searches at once on Enter, and not again after', async () => {
  const { gone, type, box } = openBox()
  type('farol')
  fireEvent.keyDown(box(), { key: 'Enter' })
  expect(gone).toEqual([{ q: 'farol' }])
  await pass(1000)
  expect(gone).toHaveLength(1)
})

it('empties the box at once on ×, and asks for the whole list right after', async () => {
  const { gone, type, box } = openBox()
  type('farol')
  await pass(300)
  fireEvent.click(screen.getByRole('button', { name: 'Limpar a busca' }))
  expect(box().value).toBe('')
  expect(gone).toEqual([{ q: 'farol' }])
  await pass(50)
  expect(gone).toEqual([{ q: 'farol' }, {}])
})

it('keeps the search she types right after ×', async () => {
  const { gone, type } = openBox()
  type('farol')
  await pass(300)
  fireEvent.click(screen.getByRole('button', { name: 'Limpar a busca' }))
  type('casa')
  await pass(1000)
  expect(gone).toEqual([{ q: 'farol' }, { q: 'casa' }])
})

it('searches nothing once she leaves the page', async () => {
  const { gone, type, leave } = openBox()
  type('farol')
  leave()
  await pass(1000)
  expect(gone).toEqual([])
})

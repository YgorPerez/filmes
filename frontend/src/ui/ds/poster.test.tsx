// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { Poster } from './poster'

afterEach(cleanup)

it('offers small TMDB files for a shelf slot and leaves other URLs alone', () => {
  const { container, rerender } = render(
    <Poster
      title="Lua"
      src="https://image.tmdb.org/t/p/w342/lua.jpg"
      sizes="154px"
    />,
  )
  const image = container.querySelector('img')
  expect(image?.sizes).toBe('154px')
  expect(image?.srcset).toContain(
    'https://image.tmdb.org/t/p/w154/lua.jpg 154w',
  )
  expect(image?.srcset).toContain(
    'https://image.tmdb.org/t/p/w185/lua.jpg 185w',
  )
  rerender(<Poster title="Lua" src="/lua.jpg" sizes="154px" />)
  expect(image?.hasAttribute('srcset')).toBe(false)
  expect(image?.hasAttribute('sizes')).toBe(false)
})

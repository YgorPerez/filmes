// @vitest-environment jsdom
import { describe, afterEach, expect, it, test } from 'vite-plus/test'
import { cleanup, render } from '@testing-library/react'
import { Poster } from './poster'
import { TmdbImage } from './tmdb-image'
import { coverWordStyle } from './nota'

describe('poster', () => {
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
})

describe('tmdb-image', () => {
  // A TMDB image sized for the screen (#897): the CDN's widths in `srcset`,
  // the slot's `sizes`, the intrinsic box, and how it loads.

  afterEach(cleanup)

  const POSTER = 'https://image.tmdb.org/t/p/w185/abc.jpg'

  const imageOf = (container: HTMLElement) => {
    const img = container.querySelector('img')
    if (img === null) throw new Error('no image')
    return img
  }

  it('offers a poster at each TMDB width, for the slot it fills', () => {
    const img = imageOf(
      render(<TmdbImage src={POSTER} kind="poster" sizes="64px" alt="" />)
        .container,
    )
    expect(img.getAttribute('srcset')).toBe(
      [92, 154, 185, 342, 500, 780]
        .map((w) => `https://image.tmdb.org/t/p/w${w}/abc.jpg ${w}w`)
        .join(', '),
    )
    expect(img.getAttribute('sizes')).toBe('64px')
    expect(img.getAttribute('src')).toBe(POSTER)
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual([
      '342',
      '513',
    ])
    expect(img.getAttribute('decoding')).toBe('async')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('fetchpriority')).toBeNull()
  })

  it('offers a backdrop at w780 and w1280, in 16:9', () => {
    const img = imageOf(
      render(
        <TmdbImage
          src="https://image.tmdb.org/t/p/w1280/fundo.jpg"
          kind="backdrop"
          sizes="100vw"
          alt=""
        />,
      ).container,
    )
    expect(img.getAttribute('srcset')).toBe(
      'https://image.tmdb.org/t/p/w780/fundo.jpg 780w, https://image.tmdb.org/t/p/w1280/fundo.jpg 1280w',
    )
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual([
      '1280',
      '720',
    ])
  })

  it('loads the first poster on the screen first, and eagerly', () => {
    const img = imageOf(
      render(
        <TmdbImage
          src={POSTER}
          kind="poster"
          sizes="64px"
          load="priority"
          alt=""
        />,
      ).container,
    )
    expect(img.getAttribute('fetchpriority')).toBe('high')
    expect(img.getAttribute('loading')).toBe('eager')
  })

  it('leaves an image that is not from TMDB as it is', () => {
    const img = imageOf(
      render(<TmdbImage src="/p.jpg" kind="poster" sizes="64px" alt="" />)
        .container,
    )
    expect(img.getAttribute('srcset')).toBeNull()
    expect(img.getAttribute('sizes')).toBeNull()
    expect(img.getAttribute('src')).toBe('/p.jpg')
  })
})

describe('cover-title', () => {
  test('the cover sizes its type by the title’s longest word', () => {
    expect(coverWordStyle('O Farol de Areia')).toEqual({ '--cover-word': 5 })
    expect(coverWordStyle('Casablanca')).toEqual({ '--cover-word': 10 })
    expect(coverWordStyle('')).toEqual({ '--cover-word': 1 })
  })
})

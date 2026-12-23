import { describe, expect, it } from 'vite-plus/test'
import { createElement } from 'react'
import tokens from '#/ui/ds/tokens.css?raw'
import { Route as DefaultCard } from '#/routes/cartao/finder[.]jpg'
import { Route as Root } from '#/routes/__root'
import { cardVersion, DEFAULT_CARD, THEME_COLOR } from '#/ui/link-preview'
import { cardResponse, type FetchImage } from './card-image'

// The link previews (#1994, map #1993): the default card's route as a link-preview bot asks for it, the cache rule
// of a card's `v`, and the root's tags every page carries.

type Get = (input: { request: Request; params: object }) => Promise<Response>

const get = (route: { options: object }, url: string) =>
  (route.options as { server: { handlers: { GET: Get } } }).server.handlers.GET(
    { request: new Request(url), params: {} },
  )

/** A JPEG's width and height, from its frame header (SOF0 or SOF2). */
const jpegSize = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let at = 2
  while (at < bytes.length) {
    const marker = view.getUint16(at)
    if (marker === 0xffc0 || marker === 0xffc2)
      return `${view.getUint16(at + 7)}x${view.getUint16(at + 5)}`
    at += 2 + view.getUint16(at + 2)
  }
  return null
}

const DEFAULT = 'https://finder.example/cartao/finder.jpg'

describe('the default card', () => {
  it('is a 1200×630 JPEG light enough for WhatsApp, cached a day at its v', async () => {
    const response = await get(
      DefaultCard,
      `${DEFAULT}?v=${cardVersion(DEFAULT_CARD.shows)}`,
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8])
    expect(jpegSize(bytes)).toBe('1200x630')
    expect(bytes.length).toBeLessThan(300_000)
  })

  it('is cached a minute without its v or with a stale one', async () => {
    for (const url of [DEFAULT, `${DEFAULT}?v=old`]) {
      const response = await get(DefaultCard, url)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('public, max-age=60')
    }
  })
})

/** A card with one poster. */
function PosterCard({ href }: { href: string }) {
  return createElement(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width: 40, height: 20 },
    createElement('image', { href, width: 20, height: 20 }),
  )
}

describe('a card with a poster', () => {
  const poster = 'https://image.tmdb.org/t/p/w500/missing.jpg'
  const card = { path: '/cartao/teste', shows: { poster } }
  const request = () =>
    new Request(
      `https://finder.example/cartao/teste?v=${cardVersion(card.shows)}`,
    )

  it('that did not come is cached a minute and drawn again next time', async () => {
    const asked: string[] = []
    const fetchImage: FetchImage = async (url) => {
      asked.push(url)
      return null
    }
    const draw = () =>
      cardResponse(request(), {
        card,
        component: PosterCard,
        props: { href: poster },
        fetchImage,
      })

    const first = await draw()
    expect(first.headers.get('cache-control')).toBe('public, max-age=60')
    await draw()
    expect(asked).toEqual([poster, poster])
  })
})

describe('the root', () => {
  type Head = (ctx: {
    match: { context: { origin: string }; pathname: string }
    matches: { routeId: string; status: string; pathname: string }[]
  }) => { meta: Record<string, string>[] }

  it('gives every page the site preview with the default card', () => {
    const { meta } = (Root.options as unknown as { head: Head }).head({
      match: { context: { origin: 'https://finder.example' }, pathname: '/' },
      matches: [
        { routeId: '__root__', status: 'success', pathname: '/' },
        { routeId: '/entrar', status: 'success', pathname: '/entrar/' },
      ],
    })
    const tag = (key: string) =>
      meta.find((m) => m.property === key || m.name === key)?.content
    expect(tag('og:image')).toBe(
      `https://finder.example/cartao/finder.jpg?v=${cardVersion(DEFAULT_CARD.shows)}`,
    )
    expect(tag('og:url')).toBe('https://finder.example/entrar')
    expect(tag('og:site_name')).toBe('Finder')
    expect(tag('og:locale')).toBe('pt_BR')
    expect(tag('twitter:card')).toBe('summary_large_image')
    expect(tag('og:image:alt')).toMatch(/^Finder: O Finder escolhe/)
    expect(tag('theme-color')).toBe(THEME_COLOR)
  })

  it('paints the browser bar in the dark room of the tokens', () => {
    expect(THEME_COLOR).toBe(
      /--color-logo-shade:\s*(#[0-9a-f]{6});/u.exec(tokens)?.[1],
    )
  })
})

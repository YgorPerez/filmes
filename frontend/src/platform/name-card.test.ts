import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test'
import { makeEngine, type Engine } from '@filmes/engine'
import { createElement } from 'react'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import { Route as DefaultCard } from '#/routes/cartao/finder[.]jpg'
import { Route as NameCard } from '#/routes/cartao/nome/{$id}[.]jpg'
import { Route as NameRoute } from '#/routes/nome/$id'
import { cardVersion } from '#/ui/link-preview'
import { namePreview } from '#/ui/name-preview'
import { tvOwner } from '../../test/finder'
import { cardSvg, drawCard } from './card-image'
import * as engines from './engine'
import { appNamePage } from './film-page'

// The name page's link preview (#1996, map #1993): `/cartao/nome/<QID>.jpg` as a link-preview bot asks for it, and
// the tags of `/nome/<QID>`. Helena Prado (Q9000001) directs the fixture's films and has no TMDB photo; Rita Lobo
// (Q9001902) acts and has one. TMDB's images come from a stand-in `fetch`: no test uses the network.

type Get = (input: {
  request: Request
  params: Record<string, string>
}) => Promise<Response>

const get = (route: { options: object }, url: string, id = '') =>
  (route.options as { server: { handlers: { GET: Get } } }).server.handlers.GET(
    { request: new Request(url), params: { id } },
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

/** A small PNG, what TMDB's image server answers in these tests. */
const png = async () =>
  (
    await drawCard(
      cardSvg(
        () =>
          createElement(
            'svg',
            { xmlns: 'http://www.w3.org/2000/svg', width: 4, height: 6 },
            createElement('rect', { width: 4, height: 6 }),
          ),
        {},
      ),
      { type: 'png', keep: false },
    )
  ).bytes

/** TMDB's image server, answering `image` (or nothing); the URLs asked. */
const tmdbImages = (image: Uint8Array<ArrayBuffer> | null) => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith('https://image.tmdb.org/'))
      throw new Error(`no network in tests: ${url}`)
    asked.push(url)
    return image === null
      ? new Response(null, { status: 404 })
      : new Response(image, { headers: { 'content-type': 'image/png' } })
  })
  return asked
}

// One engine over one fixture copy for the suite: it only reads.
const fixture = suiteFixture((copy) => copy)
let engine: Engine | undefined
beforeEach(() => {
  // TMDB answers from the recordings.
  engine ??= makeEngine({
    ...fixture().vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
afterAll(() => engine?.dispose())

/** The page's tags, by `property` or `name`, as its `head` writes them
 * from what its loader read. */
const tagsOf = (read: Awaited<ReturnType<typeof appNamePage>>) => {
  const { meta } = (
    NameRoute.options as unknown as {
      head: (ctx: object) => { meta: Record<string, string>[] }
    }
  ).head({
    match: { context: { origin: 'https://finder.example' } },
    loaderData: read,
  })
  return (key: string) =>
    meta.find((m) => m.property === key || m.name === key)?.content
}

const cardUrl = (path: string, v: string) =>
  `https://finder.example${path}?v=${v}`

describe('the name card', () => {
  // First: a drawing the next test keeps would answer this one.
  it('is cached a minute with a stale v or a photo that did not come', async () => {
    const read = await appNamePage('Q9001902', null)
    if (read === 'unknown' || read.page === null) throw new Error()
    const path = '/cartao/nome/Q9001902.jpg'
    const v = cardVersion(namePreview(read.page, read.covers).card.shows)

    tmdbImages(await png())
    const stale = await get(NameCard, cardUrl(path, 'old'), 'Q9001902')
    expect(stale.headers.get('cache-control')).toBe('public, max-age=60')

    tmdbImages(null)
    const missing = await get(NameCard, cardUrl(path, v), 'Q9001902')
    expect(missing.status).toBe(200)
    expect(missing.headers.get('cache-control')).toBe('public, max-age=60')
  })

  it('is a 1200×630 JPEG of her photo and films, cached a day at the page’s v', async () => {
    const read = await appNamePage('Q9001902', null)
    if (read === 'unknown' || read.page === null) throw new Error('no page')
    const tag = tagsOf(read)
    const image = tag('og:image') ?? ''
    expect(image).toMatch(
      /^https:\/\/finder\.example\/cartao\/nome\/Q9001902\.jpg\?v=\w+$/,
    )
    expect(tag('og:title')).toBe('Rita Lobo')
    expect(tag('og:description')).toMatch(/^No elenco de .+ · \d+ filmes?$/)
    expect(tag('og:url')).toBe('https://finder.example/nome/Q9001902')
    expect(tag('og:image:alt')).toBe(
      `Rita Lobo: ${tag('og:description') ?? ''}`,
    )
    expect(tag('robots')).toBe('noindex')

    const asked = tmdbImages(await png())
    const response = await get(NameCard, image, 'Q9001902')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(jpegSize(bytes)).toBe('1200x630')
    expect(bytes.length).toBeLessThan(300_000)
    expect(asked).toContain('https://image.tmdb.org/t/p/h632/rItAlObO77001.jpg')
  })

  it('shows the initials of a name with no photo, and never the Dono who shares it', async () => {
    const visitor = await appNamePage('Q9000001', null)
    const bruno = await appNamePage('Q9000001', tvOwner)
    if (visitor === 'unknown' || visitor.page === null) throw new Error()
    if (bruno === 'unknown' || bruno.page === null) throw new Error()
    const preview = namePreview(visitor.page, visitor.covers)

    expect(preview.card.shows).toMatchObject({
      name: 'Helena Prado',
      photo: null,
      role: expect.stringMatching(/^Direção · \d+ filmes$/),
    })
    expect(preview.card.shows.films).toHaveLength(3)
    expect(preview.description).toMatch(/^Direção de .+, .+ e .+ · \d+ filmes$/)
    // The page Bruno reads has his Notas; its card is the visitor's.
    expect(bruno.page.viewer).not.toBeNull()
    expect(namePreview(bruno.page, bruno.covers)).toEqual(preview)
  })

  it('is the default card for a name out of the Catálogo', async () => {
    tmdbImages(null)
    const name = await get(
      NameCard,
      'https://finder.example/cartao/nome/Q0000000.jpg',
      'Q0000000',
    )
    const fallback = await get(
      DefaultCard,
      'https://finder.example/cartao/finder.jpg',
    )
    expect(name.status).toBe(200)
    expect(new Uint8Array(await name.arrayBuffer())).toEqual(
      new Uint8Array(await fallback.arrayBuffer()),
    )
  })
})

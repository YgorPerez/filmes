import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { ReleasesSearch } from '#/content/paths'
import { Route as ReleasesCard } from '#/routes/cartao/lancamentos[.]jpg'
import { releasesPath, releasesPreview } from './releases-card'
import type { ReleasesPage } from './open-releases'
import { previewTags } from './title-card'
import { defaultCardResponse } from './card-image'

// The Lançamentos' link preview (#2065, map #2059): the card route and the page's words read the Lançamentos as a
// visitor reads them (`releasesPage`, faked here: `open-releases.test.ts` reads the engine), with the genres
// and the order a visitor has. The card draws what is in cinemas, never what is coming; its `v` follows the posters.

const visitor = vi.hoisted(() => ({
  asked: [] as unknown[],
  page: null as unknown,
}))

vi.mock('#/content/gallery', async (original) => ({
  ...(await original<object>()),
  releasesPage: (viewer: unknown, search: unknown) => {
    visitor.asked.push(viewer === null ? search : { viewer })
    return Promise.resolve(visitor.page)
  },
}))

type Release = ReleasesPage['items'][number]

const TODAY = '2026-11-20'

const release = (i: number, date = TODAY): Release => ({
  tmdbId: 64000 + i,
  filmId: i % 2 === 0 ? `tt90002${String(i).padStart(2, '0')}` : null,
  title: `Lançamento ${i}`,
  originalTitle: null,
  popularity: 100 - i,
  date,
  kind: 'film',
  where: 'cinema',
  poster: `https://image.tmdb.org/t/p/w185/release-${i}.jpg`,
  predicted: null,
  confidence: null,
  safe: null,
  genres: ['Drama'],
})

/** In cinemas: 14 films out on Today or before; then 3 coming. */
const page = (changes: Partial<ReleasesPage> = {}): ReleasesPage => ({
  today: TODAY,
  items: [
    ...Array.from({ length: 14 }, (_, i) =>
      release(i + 1, i % 3 === 0 ? TODAY : '2026-11-01'),
    ),
    ...Array.from({ length: 3 }, (_, i) => release(i + 31, '2026-12-10')),
  ],
  warnings: [],
  genres: ['Drama', 'Terror'],
  services: [],
  ...changes,
})

type Get = (input: { request: Request }) => Promise<Response>

const get = (url: string) =>
  (
    ReleasesCard.options as unknown as { server: { handlers: { GET: Get } } }
  ).server.handlers.GET({ request: new Request(url) })

const tagsOf = (search: ReleasesSearch, changes?: Partial<ReleasesPage>) =>
  previewTags(
    'https://finder.example',
    releasesPath(search),
    releasesPreview(search, page(changes)),
  )

const tag = (meta: ReturnType<typeof tagsOf>, key: string) =>
  meta.find(
    (m) =>
      ('property' in m && m.property === key) ||
      ('name' in m && m.name === key),
  )

/** The card's address as the page's `og:image` gives it, with its `v`. */
const imageOf = (search: ReleasesSearch, changes?: Partial<ReleasesPage>) => {
  const image = tag(tagsOf(search, changes), 'og:image')
  return image !== undefined && 'content' in image ? String(image.content) : ''
}

const vOf = (url: string) => new URL(url).searchParams.get('v')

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

const fetched: string[] = []

/** A poster as TMDB would send it: a 1×1 PNG. */
const PIXEL = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

beforeEach(() => {
  visitor.asked = []
  visitor.page = page()
  fetched.length = 0
  // No test uses the network: TMDB's posters are a pixel each.
  vi.stubGlobal('fetch', (url: string) => {
    fetched.push(url)
    return Promise.resolve(
      new Response(PIXEL, { headers: { 'content-type': 'image/png' } }),
    )
  })
})
afterEach(() => vi.unstubAllGlobals())

const posters = (ids: readonly number[]) =>
  ids.map((i) => `https://image.tmdb.org/t/p/w185/release-${i}.jpg`).toSorted()

describe('the card route', () => {
  it('reads the Lançamentos as a visitor and is a 1200×630 JPEG of the first posters in cinemas, a day at its v', async () => {
    const response = await get(imageOf({}))

    expect(visitor.asked).toEqual([{}])
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(jpegSize(new Uint8Array(await response.arrayBuffer()))).toBe(
      '1200x630',
    )
    // The first twelve in cinemas; nothing that is coming.
    expect(fetched.toSorted()).toEqual(
      posters(Array.from({ length: 12 }, (_, i) => i + 1)),
    )
  })

  it('takes the page’s genres and order, a visitor’s alone', async () => {
    const url = imageOf({ genero: 'Drama', ordem: 'data', visto: 'nao' })
    expect(url).toMatch(
      /^https:\/\/finder\.example\/cartao\/lancamentos\.jpg\?ordem=data&genero=Drama&v=\w+$/,
    )
    await get(url)
    expect(visitor.asked).toEqual([{ genero: 'Drama', ordem: 'data' }])
  })

  it('is the default card with nothing in cinemas, or when the engine cannot run', async () => {
    const fallback = new Uint8Array(
      await (
        await defaultCardResponse(
          new Request('https://finder.example/cartao/finder.jpg'),
        )
      ).arrayBuffer(),
    )
    visitor.page = page({
      items: [release(31, '2026-12-10'), release(32, '2026-12-24')],
    })
    const coming = await get('https://finder.example/cartao/lancamentos.jpg')
    expect(new Uint8Array(await coming.arrayBuffer())).toEqual(fallback)

    visitor.page = null
    const failed = await get('https://finder.example/cartao/lancamentos.jpg')
    expect(new Uint8Array(await failed.arrayBuffer())).toEqual(fallback)
    expect(fetched).toEqual([])
  })
})

describe('the preview', () => {
  it('is "Nos cinemas agora" with films alone, with complete tags', () => {
    const meta = tagsOf({ tipo: 'filme', ordem: 'nota', lista: 'sim' })
    expect(tag(meta, 'og:title')).toMatchObject({
      content: 'Nos cinemas agora',
    })
    expect(tag(meta, 'og:url')).toMatchObject({
      content:
        'https://finder.example/explorar?destaque=lancamentos&tipo=filme',
    })
    expect(tag(meta, 'og:image:alt')).toMatchObject({
      content:
        'Nos cinemas agora: Os filmes nos cinemas do Brasil e os que estreiam nos próximos três meses, no Finder.',
    })
    const { card } = releasesPreview({ tipo: 'filme' }, page())
    expect(card.shows).toMatchObject({
      title: 'Nos cinemas agora',
      subtitle: '14 filmes em cartaz, dos mais populares',
    })
  })

  it('says films and shows, or the shows alone (#4084)', () => {
    const both = releasesPreview({}, page())
    expect(both.title).toBe('Já estreou')
    expect(both.description).toBe(
      'Os filmes e as séries que acabaram de estrear e os que estreiam nos próximos três meses, no Finder.',
    )
    expect(both.card.shows.subtitle).toBe(
      '14 títulos já estrearam, dos mais populares',
    )
    const shows = releasesPreview({ tipo: 'serie', genero: 'Drama' }, page())
    expect(shows.title).toBe('Séries de Drama')
    expect(shows.description).toBe(
      '14 séries de Drama que acabaram de estrear e as que estreiam nos próximos três meses, no Finder.',
    )
  })

  it('says the genres and the order', () => {
    const { title, description, card } = releasesPreview(
      { tipo: 'filme', genero: 'Drama,Terror', ordem: 'data' },
      page(),
    )
    expect(title).toBe('Drama e Terror nos cinemas agora')
    expect(description).toBe(
      '14 filmes de Drama e Terror nos cinemas do Brasil, e os que estreiam nos próximos três meses, no Finder.',
    )
    expect(card.shows.subtitle).toBe('14 filmes em cartaz, por data de estreia')
  })

  it('changes the card’s v when the posters in cinemas change, and only then', () => {
    const before = vOf(imageOf({}))
    // A film coming is not on the card.
    expect(
      vOf(imageOf({}, { items: [...page().items, release(40, '2027-01-15')] })),
    ).toBe(before)
    // Another film out in cinemas first is.
    expect(
      vOf(imageOf({}, { items: [release(50), ...page().items] })),
    ).not.toBe(before)
    expect(
      vOf(
        imageOf(
          {},
          {
            items: page().items.map((item) =>
              item.tmdbId === 64001
                ? { ...item, poster: 'https://image.tmdb.org/t/p/w185/new.jpg' }
                : item,
            ),
          },
        ),
      ),
    ).not.toBe(before)
  })
})

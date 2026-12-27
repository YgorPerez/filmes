import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { GallerySearch } from '#/content/gallery-search'
import { Route as ExploreCard } from '#/routes/cartao/explorar[.]jpg'
import { explorePath, explorePreview } from './explore-card'
import type { GalleryFilm, GalleryPage } from './people'
import { previewTags } from './title-card'
import { cardSvg, defaultCardResponse } from './card-image'
import { MosaicLinkCard } from '#/ui/ds/mosaic-link-card'

// Explorar's link preview (#2064, map #2059): the card route and the page's words read the first page as a visitor
// reads it (`appVisitorGallery`, faked here: its own tests read the engine), with the same filters as the page, and
// what a visitor does not have dropped. A filter changes the words and the card's `v`.

const visitor = vi.hoisted(() => ({
  asked: [] as unknown[],
  page: null as unknown,
}))

vi.mock('./people', async (original) => ({
  ...(await original<object>()),
  appVisitorGallery: (search: unknown) => {
    visitor.asked.push(search)
    return Promise.resolve(visitor.page)
  },
}))

const film = (i: number): GalleryFilm => ({
  id: `tt90001${String(i).padStart(2, '0')}`,
  title: `Filme ${i}`,
  year: 2000 + i,
  imdbRating: 7.5,
  poster: `https://image.tmdb.org/t/p/w185/poster-${i}.jpg`,
})

/** The first page a visitor reads, with the options that name the
 * filters. */
const page = (changes: Partial<GalleryPage> = {}): GalleryPage => ({
  films: Array.from({ length: 20 }, (_, i) => film(i + 1)),
  total: 1234,
  next: 'cursor',
  options: {
    genres: [
      { id: 'Horror', label: 'Terror', films: 3 },
      { id: 'Comedy', label: 'Comédia', films: 5 },
      { id: 'Sci-Fi', label: 'Ficção científica', films: 2 },
    ],
    countries: [{ id: 'Q155', label: 'Brasil', films: 4 }],
    languages: [],
    moods: ['assustador', 'leve'],
    services: [],
    curatedLists: [],
    awards: [],
    topRated: { size: 250 },
    tags: [],
    serviceRow: [],
  } as unknown as GalleryPage['options'],
  ...changes,
})

const words = (search: GallerySearch, changes?: Partial<GalleryPage>) => {
  const { title, description, card } = explorePreview(search, page(changes))
  return {
    title,
    description,
    cardTitle: card.shows.title,
    subtitle: card.shows.subtitle,
  }
}

type Get = (input: { request: Request }) => Promise<Response>

const get = (url: string) =>
  (
    ExploreCard.options as unknown as { server: { handlers: { GET: Get } } }
  ).server.handlers.GET({ request: new Request(url) })

/** The card's address as the page's `og:image` gives it, with its `v`. */
const imageOf = (search: GallerySearch) =>
  previewTags(
    'https://finder.example',
    explorePath(search),
    explorePreview(search, page()),
  ).flatMap((meta) =>
    'property' in meta && meta.property === 'og:image' ? [meta.content] : [],
  )[0] ?? ''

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

describe('the card route', () => {
  it('reads the first page as a visitor and is a 1200×630 JPEG of its first posters, a day at its v', async () => {
    const response = await get(imageOf({}))

    expect(visitor.asked).toEqual([{}])
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(jpegSize(new Uint8Array(await response.arrayBuffer()))).toBe(
      '1200x630',
    )
    expect(fetched.toSorted()).toEqual(
      Array.from(
        { length: 12 },
        (_, i) => `https://image.tmdb.org/t/p/w185/poster-${i + 1}.jpg`,
      ).toSorted(),
    )
  })

  it('takes the page’s filters, a visitor’s alone', async () => {
    const url = imageOf({ genero: 'Horror', decada: 1980, visto: 'nao' })
    expect(url).toMatch(
      /^https:\/\/finder\.example\/cartao\/explorar\.jpg\?genero=Horror&decada=1980&v=\w+$/,
    )
    await get(url)
    expect(visitor.asked).toEqual([{ genero: 'Horror', decada: 1980 }])
  })

  it('is a minute’s card at a stale v, and the default card when the engine cannot run', async () => {
    const stale = await get('https://finder.example/cartao/explorar.jpg?v=old')
    expect(stale.headers.get('cache-control')).toBe('public, max-age=60')

    visitor.page = null
    const failed = await get('https://finder.example/cartao/explorar.jpg')
    expect(failed.headers.get('content-type')).toBe('image/jpeg')
    expect(fetched).not.toContain(
      'https://image.tmdb.org/t/p/w185/poster-13.jpg',
    )
  })
})

describe('the preview’s words', () => {
  it('with no filter is "Explorar o Catálogo"', () => {
    expect(words({})).toEqual({
      title: 'Explorar o Catálogo',
      description:
        'Todo o Catálogo do Finder, dos mais votados. Filtre por gênero, década e Clima, ou busque pelo título.',
      cardTitle: 'Explorar o Catálogo',
      subtitle: '1.234 títulos, dos mais votados',
    })
    // A Dono's filter is not a visitor's: the same card.
    expect(words({ visto: 'nao', ordem: 'prevista' }).title).toBe(
      'Explorar o Catálogo',
    )
  })

  it('follows the genre, the decades and the Clima', () => {
    expect(words({ genero: 'Horror' }, { total: 48 })).toEqual({
      title: 'Terror no Finder',
      description: '48 títulos no Catálogo do Finder, dos mais votados.',
      cardTitle: 'Terror',
      subtitle: '48 títulos, dos mais votados',
    })
    expect(words({ genero: 'Horror,Sci-Fi', decada: '1980,1990' }).title).toBe(
      'Terror e Ficção científica dos anos 80 e 90 no Finder',
    )
    expect(words({ decada: 2000 }).title).toBe(
      'Títulos dos anos 2000 no Finder',
    )
    expect(words({ tipo: 'filme', decada: 2000 }).title).toBe(
      'Filmes dos anos 2000 no Finder',
    )
    expect(words({ tipo: 'anime' }, { total: 2 })).toMatchObject({
      title: 'Anime no Finder',
      subtitle: '2 títulos, dos mais votados',
    })
    expect(words({ clima: 'leve' }).title).toBe('Leve no Finder')
    expect(
      words({ tipo: 'serie', genero: 'Comedy' }, { total: 1 }),
    ).toMatchObject({
      title: 'Séries de comédia no Finder',
      subtitle: '1 série, dos mais votados',
    })
    // Kinds combine (#3172).
    expect(
      words({ tipo: 'serie', 'sem-tipo': 'anime' }, { total: 3 }),
    ).toMatchObject({
      title: 'Séries no Finder',
      description:
        '3 séries no Catálogo do Finder, sem Anime, dos mais votados.',
    })
    expect(words({ tipo: 'filme,anime' }).title).toBe(
      'Filmes e Anime no Finder',
    )
  })
})

describe('the preview’s tags', () => {
  it('says when every tag is asked (#3843)', () => {
    const { options } = page()
    const tags = [
      { name: 'heist', label: 'assalto' },
      { name: 'love', label: 'amor' },
    ]
    const named = {
      options: { ...options, tags } as unknown as GalleryPage['options'],
    }
    const tag = 'heist,love'
    expect(words({ tag, todas_tags: 'sim' }, named).description).toBe(
      '1.234 títulos no Catálogo do Finder, com todas as tags: assalto e amor, dos mais votados.',
    )
    expect(words({ tag }, named).description).toBe(
      '1.234 títulos no Catálogo do Finder, tag: assalto e amor, dos mais votados.',
    )
  })
})

describe('the preview’s description', () => {
  it('says the search, the other filters, what is out and the order', () => {
    expect(words({ q: 'farol' }, { total: 1 })).toEqual({
      title: 'Busca por “farol” no Finder',
      description: '1 título no Catálogo do Finder, dos mais votados.',
      cardTitle: 'Busca por “farol”',
      subtitle: '1 título, dos mais votados',
    })
    expect(
      words({
        genero: 'Horror',
        q: 'casa',
        pais: 'Q155',
        'sem-genero': 'Comedy',
        nota: 7.5,
        votos: 10000,
        classificacao: 12,
        decada: 'este',
        maior_nota: 'sim',
        ordem: 'curtos',
      }).description,
    ).toBe(
      '1.234 títulos no Catálogo do Finder, com “casa” no título, país: Brasil, sem Comédia, nota 7,5 ou mais no IMDb, 10.000 votos ou mais, classificação até 12 anos, deste ano, entre os 250 de maior nota, dos mais curtos.',
    )
    expect(
      words({ classificacao: 'L', decada: 'passado', ordem: 'titulo' })
        .description,
    ).toBe(
      '1.234 títulos no Catálogo do Finder, classificação livre, do ano passado, em ordem alfabética.',
    )
    // What a second tap takes out (#3173).
    expect(
      words({ 'sem-nota': 7.5, 'sem-maior_nota': 'sim' }).description,
    ).toBe(
      '1.234 títulos no Catálogo do Finder, nota abaixo de 7,5 no IMDb, fora dos 250 de maior nota, dos mais votados.',
    )
    expect(
      words({
        'sem-votos': 10000,
        'sem-classificacao': 12,
        'sem-decada': 'passado',
      }).description,
    ).toBe(
      '1.234 títulos no Catálogo do Finder, sem ano passado, menos de 10.000 votos, classificação acima de 12 anos, dos mais votados.',
    )
    // One set of years (#3175): the title says them together.
    expect(words({ genero: 'Horror', decada: '1990,este' }).title).toBe(
      'Terror dos anos 90 e deste ano no Finder',
    )
    // A filter the title does not name keeps the page's title.
    expect(words({ com: 'Q42' }).title).toBe('Explorar o Catálogo')
  })
})

describe('the preview’s card', () => {
  it('changes the card’s v with the filter', () => {
    const plain = vOf(imageOf({}))
    const horror = vOf(imageOf({ genero: 'Horror' }))
    const comedy = vOf(imageOf({ genero: 'Comedy' }))
    expect(new Set([plain, horror, comedy]).size).toBe(3)
    expect(vOf(imageOf({ genero: 'Horror', visto: 'sim' }))).toBe(horror)
  })

  it('writes complete tags, the page’s query in og:url', () => {
    const meta = previewTags(
      'https://finder.example',
      explorePath({ genero: 'Horror', lista: 'sim' }),
      explorePreview({ genero: 'Horror' }, page()),
    )
    const tag = (key: string) =>
      meta.find(
        (m) =>
          ('property' in m && m.property === key) ||
          ('name' in m && m.name === key),
      )
    expect(tag('og:title')).toMatchObject({ content: 'Terror no Finder' })
    expect(tag('og:url')).toMatchObject({
      content: 'https://finder.example/explorar?genero=Horror',
    })
    expect(tag('og:image:alt')).toMatchObject({
      content:
        'Terror no Finder: 1.234 títulos no Catálogo do Finder, dos mais votados.',
    })
  })
})

/** The posters' rectangles of the card the preview draws. */
const drawn = (films: number, changes: Partial<GalleryFilm> = {}) => {
  const { card } = explorePreview(
    { q: 'farol' },
    page({
      films: Array.from({ length: films }, (_, i) => ({
        ...film(i + 1),
        ...changes,
      })),
      total: films,
    }),
  )
  const svg = cardSvg(MosaicLinkCard, card.shows)
  return {
    films: card.shows.films.length,
    posters: [...svg.matchAll(/<rect [^>]*rx="6"[^>]*>/g)].map((rect) => {
      const [, x, y, w, h] =
        /x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(
          rect[0],
        ) ?? []
      return { x: Number(x), y: Number(y), w: Number(w), h: Number(h) }
    }),
  }
}

describe('a short list', () => {
  it('draws one, three or four of five films in an even grid, inside the card', () => {
    for (const [films, shown] of [
      [1, 1],
      [3, 3],
      [5, 4],
      [7, 6],
    ] as const) {
      const card = drawn(films)
      expect(card.films).toBe(shown)
      expect(card.posters).toHaveLength(shown)
      for (const { x, y, w, h } of card.posters) {
        expect(x).toBeGreaterThanOrEqual(574)
        expect(x + w).toBeLessThanOrEqual(1136)
        expect(y).toBeGreaterThanOrEqual(64)
        expect(y + h).toBeLessThanOrEqual(566)
      }
      // Every row is full: as many posters at each height.
      const rows = Map.groupBy(card.posters, (p) => p.y)
      expect(new Set([...rows.values()].map((row) => row.length)).size).toBe(1)
    }
    expect(drawn(1).posters[0]?.h).toBeGreaterThan(400)
  })

  it('skips a film with no poster when the others fill the grid', () => {
    const { card } = explorePreview(
      {},
      page({
        films: [
          { ...film(1), poster: undefined },
          ...Array.from({ length: 4 }, (_, i) => film(i + 2)),
        ],
      }),
    )
    expect(card.shows.films.map((f) => f.id)).toEqual([
      'tt9000102',
      'tt9000103',
      'tt9000104',
      'tt9000105',
    ])
    // Too few posters for the grid: the film shows its title.
    expect(drawn(3, { poster: undefined }).films).toBe(3)
  })

  it('is the default card with no film', async () => {
    visitor.page = page({ films: [], total: 0 })
    const empty = await get('https://finder.example/cartao/explorar.jpg?q=zz')
    const fallback = await defaultCardResponse(
      new Request('https://finder.example/cartao/finder.jpg'),
    )
    expect(new Uint8Array(await empty.arrayBuffer())).toEqual(
      new Uint8Array(await fallback.arrayBuffer()),
    )
  })
})

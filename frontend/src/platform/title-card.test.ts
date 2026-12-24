import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { FilmPage } from '@filmes/engine'
import { Route as FilmCard } from '#/routes/cartao/filme/{$id}[.]jpg'
import { Route as ShowCard } from '#/routes/cartao/serie/{$id}[.]jpg'
import { Route as FilmRoute } from '#/routes/filme/$id/index'
import { Route as LoginRoute } from '#/routes/entrar'
import { cardVersion } from '#/ui/link-preview'
import { titlePreview } from './title-card'

// The link preview of a film's and a series' page (#1995, map #1993): the card route reads the title through
// `filmPage` with no viewer and no Conta, draws a 1200×630 JPEG, and draws the default card for what is no title; a
// logged-in page gives the same preview as a visitor's. The engine is faked: its own tests run `filmPage`.

const engine = vi.hoisted(() => ({
  asked: [] as unknown[],
  options: [] as unknown[],
  page: null as unknown,
}))

vi.mock('@filmes/engine', async (original) => ({
  ...(await original<object>()),
  filmPage: (request: unknown) => {
    engine.asked.push(request)
    return { filmPage: request }
  },
}))
vi.mock('./engine', async (original) => ({
  ...(await original<object>()),
  appEngine: () => ({
    run: (_operation: unknown, options?: unknown) => {
      engine.options.push(options)
      return Promise.resolve(
        engine.page === null
          ? {
              exitCode: 1,
              output: { error: { code: 'unknown_target', message: '' } },
            }
          : { exitCode: 0, output: engine.page },
      )
    },
  }),
}))

// The server function runs its handler only in Start's runtime: here, the
// same read as its handler.
vi.mock('#/content/film-page', async (original) => ({
  ...(await original<object>()),
  readTitlePreview: async ({ data }: { data: string }) => {
    const { appTitlePreview } = await import('./title-card')
    const preview = await appTitlePreview(data)
    return preview === 'unknown' ? null : preview
  },
  // The page's own read: the title as `filmPage` gives it, and its preview
  // as the server function builds it.
  readTitleBundle: async ({ data }: { data: { id: string } }) => {
    const { titlePreview: preview } = await import('./title-card')
    const page = { ...(engine.page as FilmPage), id: data.id }
    return {
      page,
      view: null,
      preview: preview(page),
    }
  },
  readTitleFrame: () => Promise.resolve([null, 'https://finder.example']),
}))

const POSTER = 'https://image.tmdb.org/t/p/w500/arrival.jpg'

/** A film's page as `filmPage` gives it, the Catálogo's part. */
const film = (changes: Partial<FilmPage> = {}) =>
  ({
    id: 'tt2543164',
    kind: 'film',
    endYear: null,
    seasons: [],
    title: 'A Chegada',
    originalTitle: 'Arrival',
    year: 2016,
    runtime: 116,
    duration: '1h56',
    imdbRatingText: '7,9',
    directors: [{ id: 'Q1', name: 'Denis Villeneuve' }],
    poster: null,
    synopsis:
      'Quando doze naves pousam pelo mundo, uma linguista é chamada. Ela tenta falar com elas.',
    synopsisLanguage: 'pt',
    details: { ageRating: '10' },
    viewer: null,
    ...changes,
  }) as unknown as FilmPage

type Get = (input: {
  request: Request
  params: { id: string }
}) => Promise<Response>

const get = (route: { options: object }, url: string, id: string) =>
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

const fetched: string[] = []

beforeEach(() => {
  engine.asked = []
  engine.options = []
  engine.page = null
  fetched.length = 0
  // TMDB's image server does not answer: no test uses the network.
  vi.stubGlobal('fetch', (url: string) => {
    fetched.push(url)
    return Promise.resolve(new Response(null, { status: 404 }))
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('the card of a film', () => {
  it('reads the film with no viewer and no Conta and is a 1200×630 JPEG, a day at its v', async () => {
    engine.page = film()
    const { card } = titlePreview(film())
    const response = await get(
      FilmCard,
      `https://finder.example${card.path}?v=${cardVersion(card.shows)}`,
      'tt2543164',
    )

    expect(engine.asked).toEqual([{ id: 'tt2543164' }])
    expect(engine.options).toEqual([undefined])
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(jpegSize(new Uint8Array(await response.arrayBuffer()))).toBe(
      '1200x630',
    )
  })

  it('whose poster did not come is cached a minute and asked for again', async () => {
    engine.page = film({ poster: POSTER, title: 'Sem Pôster' })
    const { card } = titlePreview(engine.page as FilmPage)
    const url = `https://finder.example${card.path}?v=${cardVersion(card.shows)}`

    const first = await get(FilmCard, url, 'tt2543164')
    expect(first.headers.get('cache-control')).toBe('public, max-age=60')
    await get(FilmCard, url, 'tt2543164')
    expect(fetched).toEqual([POSTER, POSTER])
  })

  it('is the default card for an id out of the Catálogo or not a title', async () => {
    for (const id of ['tt0000001', 'Q42']) {
      const response = await get(
        ShowCard,
        `https://finder.example/cartao/serie/${id}.jpg`,
        id,
      )
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/jpeg')
    }
    // Only the IMDb id reaches the engine.
    expect(engine.asked).toEqual([{ id: 'tt0000001' }])
  })
})

describe('the preview', () => {
  it('says the first sentence of the pt-BR synopsis, else the year, the director and the IMDb', () => {
    expect(titlePreview(film()).description).toBe(
      'Quando doze naves pousam pelo mundo, uma linguista é chamada.',
    )
    expect(
      titlePreview(film({ synopsis: 'In English.', synopsisLanguage: 'en' }))
        .description,
    ).toBe('2016 · Direção de Denis Villeneuve · 7,9 no IMDb')
  })

  it('of a series says its years and seasons', () => {
    const { card } = titlePreview(
      film({
        kind: 'show',
        year: 2019,
        endYear: 2022,
        seasons: [1, 2, 3].map((number) => ({ number, episodes: [] })),
      }),
    )
    expect(card.path).toBe('/cartao/serie/tt2543164.jpg')
    expect(card.shows.facts).toEqual(['2019–2022', '3 temporadas'])
  })

  it('of an anime says Anime, a film or a series with its seasons (#3188)', () => {
    const movie = titlePreview(film({ anime: true }))
    const show = titlePreview(
      film({
        kind: 'show',
        anime: true,
        year: 2020,
        endYear: 2021,
        seasons: [{ number: 1, episodes: [] }],
        synopsis: null,
      }),
    )
    const bare = titlePreview(
      film({
        anime: true,
        year: null,
        directors: [],
        imdbRatingText: null,
        synopsis: null,
      }),
    )

    expect(movie.card.path).toBe('/cartao/filme/tt2543164.jpg')
    expect(movie.card.shows.facts).toEqual(['Anime', '2016', '1h56'])
    expect(show.card.path).toBe('/cartao/serie/tt2543164.jpg')
    expect(show.card.shows.facts).toEqual(['Anime', '2020–2021', '1 temporada'])
    expect(show.description).toMatch(/^Anime · 2020–2021 · /)
    expect(bare.description).toBe('Um anime no Finder')
  })

  it('is the same for a logged-in Pessoa as for a visitor', () => {
    const viewer = {
      person: 'bruno',
      predicted: { value: 9.1, text: '9,1', raters: 4, confidence: 1 },
      lines: [{ text: 'deu 10 de 10 a Duna' }],
    }
    expect(
      titlePreview(film({ viewer } as unknown as Partial<FilmPage>)),
    ).toEqual(titlePreview(film()))
  })
})

describe('the page’s head', () => {
  type Head = (ctx: object) => { meta: Record<string, string>[] }
  const head = (route: { options: object }, ctx: object) =>
    (route.options as { head: Head }).head(ctx).meta
  const tag = (meta: Record<string, string>[], key: string) =>
    meta.find((m) => m.property === key || m.name === key)?.content

  it('of the film writes its preview and stays noindex', async () => {
    engine.page = film()
    const options = FilmRoute.options as unknown as {
      loader: (ctx: object) => Promise<object>
    }
    const loaderData = await options.loader({
      params: { id: 'tt2543164' },
      context: { owner: null },
    })
    const meta = head(FilmRoute, { loaderData })
    const { card } = titlePreview(film())
    expect(tag(meta, 'robots')).toBe('noindex')
    expect(tag(meta, 'og:title')).toBe('A Chegada')
    expect(tag(meta, 'og:url')).toBe('https://finder.example/filme/tt2543164')
    expect(tag(meta, 'og:image')).toBe(
      `https://finder.example/cartao/filme/tt2543164.jpg?v=${cardVersion(card.shows)}`,
    )
    // Its 404 stays out of the search engines.
    expect(head(FilmRoute, {})).toEqual([
      { name: 'robots', content: 'noindex' },
    ])
  })

  it('of /entrar coming back to a film reads it as a visitor and shows its card', async () => {
    engine.page = film()
    const options = LoginRoute.options as unknown as {
      loader: (ctx: object) => Promise<object>
    }
    const data = await options.loader({
      deps: { voltar: '/filme/tt2543164' },
      context: { origin: 'https://finder.example' },
    })
    expect(engine.asked).toEqual([{ id: 'tt2543164' }])
    expect(engine.options).toEqual([undefined])
    const meta = head(LoginRoute, { loaderData: data })
    expect(tag(meta, 'og:url')).toBe(
      'https://finder.example/entrar?voltar=%2Ffilme%2Ftt2543164',
    )
    expect(tag(meta, 'og:title')).toBe('A Chegada')
    expect(tag(meta, 'og:image')).toMatch(/\/cartao\/filme\/tt2543164\.jpg\?v=/)
  })
})

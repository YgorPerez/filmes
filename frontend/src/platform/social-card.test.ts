import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { FilmListJson, PublicProfile } from '@filmes/engine'
import { Route as ProfileCard } from '#/routes/cartao/perfil/{$handle}[.]jpg'
import { Route as ListCard } from '#/routes/cartao/lista/$handle/{$id}[.]jpg'
import { Route as ProfileRoute } from '#/routes/u/$handle/index'
import { Route as ListRoute } from '#/routes/u/$handle/lista/$id'
import { previewTags } from './title-card'
import { listPreview, profilePreview } from './social-card'

// The link preview of a Perfil and of a public Lista (#1999, map #1993): the card routes and the pages' tags read
// through `publicProfile` and `listGet` with no viewer and no Conta, so what a visitor does not see (a closed Perfil,
// a private or Oculto Lista, a Bloqueio) is `not_found` and gives the default card and no tag of the item. The engine
// is faked: its own tests run the Visibilidade.

type Operation = { op: string; input: Record<string, unknown> }

const engine = vi.hoisted(() => ({
  asked: [] as Operation[],
  options: [] as unknown[],
  profile: null as unknown,
  list: null as unknown,
}))

vi.mock('@filmes/engine', async (original) => ({
  ...(await original<object>()),
  publicProfile: (input: object) => ({ op: 'publicProfile', input }),
  listGet: (input: object) => ({ op: 'listGet', input }),
  filmCovers: (input: object) => ({ op: 'filmCovers', input }),
}))

const NOT_FOUND = {
  exitCode: 1,
  output: { error: { code: 'not_found', message: '' } },
}

vi.mock('./engine', async (original) => ({
  ...(await original<object>()),
  appEngine: () => ({
    run: (operation: Operation, options?: unknown) => {
      engine.asked.push(operation)
      engine.options.push(options)
      const answer =
        operation.op === 'filmCovers'
          ? {}
          : operation.op === 'publicProfile'
            ? engine.profile
            : engine.list
      return Promise.resolve(
        answer === null ? NOT_FOUND : { exitCode: 0, output: answer },
      )
    },
  }),
}))

// The server functions run their handlers only in Start's runtime: here, the
// same reads as their handlers.
vi.mock('#/content/social-preview', async () => {
  const card = await import('./social-card')
  const { previewTags: tags } = await import('./title-card')
  const origin = 'https://finder.example'
  return {
    readProfilePreview: async ({ data }: { data: string }) =>
      tags(origin, `/u/${data}`, await card.appProfilePreview(data)),
    readListPreview: async ({
      data,
    }: {
      data: { handle: string; id: string }
    }) =>
      tags(
        origin,
        `/u/${data.handle}/lista/${data.id}`,
        await card.appListPreview(data.handle, data.id),
      ),
  }
})
vi.mock('#/content/profile-reads', async (original) => ({
  ...(await original<object>()),
  readFollowState: () => Promise.resolve(null),
}))
vi.mock('#/content/lists', async (original) => ({
  ...(await original<object>()),
  readPublicList: () =>
    Promise.resolve({ list: engine.list, name: 'Ana', covers: {} }),
}))
vi.mock('#/content/household-collection', async (original) => ({
  ...(await original<object>()),
  readReactions: () => Promise.resolve(null),
}))

/** Ana's Perfil as `publicProfile` gives it to a visitor. */
const profile = (changes: Partial<PublicProfile> = {}) =>
  ({
    handle: 'ana',
    name: 'Ana Ruiz',
    memberSince: '2026-03-03',
    public: true,
    counts: { lists: 1, followers: 0, following: 0, watched: 0, history: 0 },
    favorites: [
      { film: 'tt9000001', kind: 'film', title: 'Cais 2', year: 2019 },
      { film: 'tt9000002', kind: 'film', title: 'Sal e Ferrugem', year: 2021 },
      { film: 'tt9000003', kind: 'film', title: 'Deserto Branco', year: 2018 },
      { film: 'tt9000004', kind: 'film', title: 'Maré Baixa', year: 2020 },
    ],
    ...changes,
  }) as PublicProfile

/** Her public Lista as `listGet` gives it to a visitor. */
const list = (changes: Partial<FilmListJson> = {}) =>
  ({
    id: '0a1b2c3d4e',
    owner: 'ana',
    title: 'Noites de chuva',
    description: null,
    ranked: true,
    visibility: 'public',
    createdOn: '2026-11-01',
    editedOn: '2026-11-02',
    clonedFrom: null,
    items: [
      'Cais 2',
      'Sal e Ferrugem',
      'Deserto Branco',
      'Maré Baixa',
      'Vila Serena',
      'Porão Escuro',
    ].map((title, i) => ({
      film: `tt900000${i + 1}`,
      title,
      year: 2020,
      note: null,
    })),
    ...changes,
  }) as FilmListJson

type Get = (input: {
  request: Request
  params: Record<string, string>
}) => Promise<Response>

const get = (
  route: { options: object },
  url: string,
  params: Record<string, string>,
) =>
  (route.options as { server: { handlers: { GET: Get } } }).server.handlers.GET(
    { request: new Request(url), params },
  )

/** The card's address as the page's `og:image` gives it, with its `v`. */
const imageOf = (preview: Parameters<typeof previewTags>[2]) =>
  previewTags('https://finder.example', '/', preview).flatMap((meta) =>
    'property' in meta && meta.property === 'og:image' ? [meta.content] : [],
  )[0] ?? ''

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

beforeEach(() => {
  engine.asked = []
  engine.options = []
  engine.profile = null
  engine.list = null
  // No test uses the network.
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response(null, { status: 404 })),
  )
})
afterEach(() => vi.unstubAllGlobals())

const reads = (op: string) =>
  engine.asked.filter((asked) => asked.op === op).map((asked) => asked.input)

describe('the card of a Perfil', () => {
  it('reads her Perfil with no viewer and no Conta and is a 1200×630 JPEG, a day at its v', async () => {
    engine.profile = profile()
    const response = await get(
      ProfileCard,
      imageOf(profilePreview(profile(), {})),
      { handle: 'ana' },
    )

    expect(reads('publicProfile')).toEqual([{ handle: 'ana', viewer: null }])
    expect(reads('filmCovers')).toEqual([
      { films: ['tt9000001', 'tt9000002', 'tt9000003', 'tt9000004'] },
    ])
    expect(engine.options.every((options) => options === undefined)).toBe(true)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(jpegSize(new Uint8Array(await response.arrayBuffer()))).toBe(
      '1200x630',
    )
  })

  it('is the default card where a visitor sees no Perfil (closed, Oculto, Bloqueio, unknown)', async () => {
    const response = await get(
      ProfileCard,
      'https://finder.example/cartao/perfil/ana.jpg',
      { handle: 'ana' },
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    // Nothing of hers is read past the Perfil a visitor does not see.
    expect(reads('filmCovers')).toEqual([])
  })
})

describe('the card of a Lista', () => {
  it('reads the Lista and her Perfil with no viewer and is a JPEG with its first five posters', async () => {
    engine.profile = profile()
    engine.list = list()
    const response = await get(
      ListCard,
      imageOf(listPreview(list(), 'Ana Ruiz', {})),
      { handle: 'ana', id: '0a1b2c3d4e' },
    )

    expect(reads('listGet')).toEqual([{ id: '0a1b2c3d4e', viewer: null }])
    expect(reads('publicProfile')).toEqual([{ handle: 'ana', viewer: null }])
    expect(reads('filmCovers')).toEqual([
      {
        films: [
          'tt9000001',
          'tt9000002',
          'tt9000003',
          'tt9000004',
          'tt9000005',
        ],
      },
    ])
    expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(jpegSize(new Uint8Array(await response.arrayBuffer()))).toBe(
      '1200x630',
    )
  })

  it('is the default card for a Lista a visitor does not see, or under another handle', async () => {
    engine.profile = profile()
    for (const answer of [null, list({ owner: 'bruno' })]) {
      engine.list = answer
      const response = await get(
        ListCard,
        'https://finder.example/cartao/lista/ana/0a1b2c3d4e.jpg',
        { handle: 'ana', id: '0a1b2c3d4e' },
      )
      expect(response.headers.get('content-type')).toBe('image/jpeg')
    }
    expect(reads('filmCovers')).toEqual([])
  })
})

describe('the preview', () => {
  it('of a Perfil says since when and her Favoritos; without them, since when alone', () => {
    expect(profilePreview(profile(), {}).description).toBe(
      'No Finder desde 3 mar 2026 · Favoritos: Cais 2, Sal e Ferrugem, Deserto Branco e Maré Baixa',
    )
    const empty = profilePreview(profile({ favorites: [] }), {})
    expect(empty.description).toBe('No Finder desde 3 mar 2026')
    expect(empty.card.shows.favorites).toEqual([])
  })

  it('of a Lista shows its first posters in its order, numbered when it is ranked', () => {
    const ranked = listPreview(list(), 'Ana Ruiz', {
      tt9000001: 'https://image.tmdb.org/t/p/w500/cais.jpg',
    })
    expect(ranked.card.path).toBe('/cartao/lista/ana/0a1b2c3d4e.jpg')
    expect(ranked.description).toBe(
      'Uma Lista de Ana Ruiz · 6 títulos, numerada',
    )
    expect(ranked.card.shows.films.map((film) => film.title)).toEqual([
      'Cais 2',
      'Sal e Ferrugem',
      'Deserto Branco',
      'Maré Baixa',
      'Vila Serena',
    ])
    expect(ranked.card.shows.films[0]?.poster).toBe(
      'https://image.tmdb.org/t/p/w500/cais.jpg',
    )
    const own = listPreview(
      list({ ranked: false, description: 'Para ver com o barulho lá fora.' }),
      'Ana Ruiz',
      {},
    )
    expect(own.description).toBe('Para ver com o barulho lá fora.')
    expect(own.card.shows.count).toBe('6 títulos')
  })
})

describe('the page’s head', () => {
  type Head = (ctx: object) => { meta: Record<string, string>[] }
  const head = (route: { options: object }, ctx: object) =>
    (route.options as { head: Head }).head(ctx).meta
  const tag = (meta: Record<string, string>[], key: string) =>
    meta.find((m) => m.property === key || m.name === key)?.content
  const load = (route: { options: object }, ctx: object) =>
    (
      route.options as unknown as {
        loader: (ctx: object) => Promise<object>
      }
    ).loader(ctx)

  const profileContext = {
    params: { handle: 'ana' },
    deps: {},
    context: {
      owner: { person: 'ana' },
      queryClient: {
        ensureInfiniteQueryData: () => Promise.resolve({ pages: [{}] }),
        removeQueries: () => undefined,
      },
    },
  }

  it('of a Perfil writes its preview, read as a visitor even by her, and stays noindex', async () => {
    engine.profile = profile()
    const meta = head(ProfileRoute, {
      loaderData: await load(ProfileRoute, profileContext),
    })
    expect(reads('publicProfile')).toEqual([{ handle: 'ana', viewer: null }])
    expect(tag(meta, 'robots')).toBe('noindex')
    expect(tag(meta, 'og:title')).toBe('Ana Ruiz')
    expect(tag(meta, 'og:url')).toBe('https://finder.example/u/ana')
    expect(tag(meta, 'og:image')).toBe(imageOf(profilePreview(profile(), {})))
    expect(tag(meta, 'og:image')).toMatch(
      /^https:\/\/finder\.example\/cartao\/perfil\/ana\.jpg\?v=\w+$/,
    )
  })

  it('of a closed Perfil has no tag of hers', async () => {
    const meta = head(ProfileRoute, {
      loaderData: await load(ProfileRoute, profileContext),
    })
    expect(meta).toEqual([{ name: 'robots', content: 'noindex' }])
  })

  it('of a public Lista writes its preview; a private one, none, even for its Dona', async () => {
    engine.profile = profile()
    engine.list = list()
    const context = {
      params: { handle: 'ana', id: '0a1b2c3d4e' },
      context: { owner: { person: 'ana' } },
    }
    const meta = head(ListRoute, { loaderData: await load(ListRoute, context) })
    expect(reads('listGet')).toEqual([{ id: '0a1b2c3d4e', viewer: null }])
    expect(tag(meta, 'og:title')).toBe('Noites de chuva')
    expect(tag(meta, 'og:url')).toBe(
      'https://finder.example/u/ana/lista/0a1b2c3d4e',
    )
    expect(tag(meta, 'og:image')).toMatch(
      /^https:\/\/finder\.example\/cartao\/lista\/ana\/0a1b2c3d4e\.jpg\?v=/,
    )

    // Her private Lista: her page reads it, a visitor's read does not.
    engine.list = list({ visibility: 'private' })
    const hidden = head(ListRoute, {
      loaderData: await load(ListRoute, context),
    })
    expect(hidden).toEqual([{ name: 'robots', content: 'noindex' }])
  })
})

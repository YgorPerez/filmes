import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import {
  makeEngine,
  setProfilePublic,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import { watch } from '../../../packages/engine/test/social/watch.ts'
import { Route as DefaultCard } from '#/routes/cartao/finder[.]jpg'
import { Route as HistoryCard } from '#/routes/cartao/historico[.]jpg'
import { Route as WatchRoute } from '#/routes/u/$handle/historico/$id'
import * as engines from './engine'
import { historyPreviewOf, historyWatchWithPreview } from './history-card'

// The link preview of a watch of her Histórico, the old Diário entry (#2000, map #1993): the tags of
// `/u/<handle>/historico/<id>` and `/cartao/historico.jpg` as a link-preview bot asks for them. Ana has a public watch
// with a Nota and a Resenha with a Spoiler, a public Reprise without a Nota and a "só eu" one; Beto, whose Perfil is
// closed, a public one. TMDB's images never come (no network in tests): the card draws the spine.

type Get = (input: { request: Request }) => Promise<Response>

const get = (route: { options: object }, url: string) =>
  (route.options as { server: { handlers: { GET: Get } } }).server.handlers.GET(
    { request: new Request(url) },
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

const RESENHA = 'O farol apaga no fim e ela morre.'

// One engine over one fixture copy for the suite: the watches are written
// once, and the tests only read.
const fixture = suiteFixture(async (copy) => {
  const as = async (sub: string, name: string): Promise<RunOptions> => {
    const result = await copy.ok(
      signedUp({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return { account: result.account, owner: result.login.person }
  }
  const ana = await as('ana', 'Ana')
  const beto = await as('beto', 'Beto')
  const noted = await copy.ok(
    watch('ana', {
      film: 'tt9000101',
      watched: '2026-11-15',
      rating: 8,
      text: RESENHA,
      spoiler: true,
    }),
    {},
    ana,
  )
  const rewatch = await copy.ok(
    watch('ana', { film: 'tt9000401', watched: '2026-11-16', rewatch: true }),
    {},
    ana,
  )
  const hidden = await copy.ok(
    watch('ana', { film: 'tt9000501', rating: 2, private: true }),
    {},
    ana,
  )
  const closed = await copy.ok(
    watch('beto', { film: 'tt9000101', rating: 9 }),
    {},
    beto,
  )
  await copy.ok(setProfilePublic({ person: 'beto', public: false }), {}, beto)
  return { copy, ids: { noted, rewatch, hidden, closed } }
})

let engine: Engine | undefined
beforeEach(() => {
  engine ??= makeEngine({
    ...fixture().copy.vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith('https://image.tmdb.org/'))
      throw new Error(`no network in tests: ${url}`)
    return new Response(null, { status: 404 })
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
afterAll(() => engine?.dispose())

// The page's loader reads the watch through its server function; here it
// is the visitor's read, straight.
vi.mock('#/content/profile-reads', async (original) => ({
  ...(await original<object>()),
  readHistoryWatchPage: async ({
    data,
  }: {
    data: { handle: string; id: string }
  }) =>
    (await import('./history-card')).historyWatchWithPreview(
      data.handle,
      data.id,
      null,
    ),
}))
vi.mock('#/content/household-collection', async (original) => ({
  ...(await original<object>()),
  readReactions: async () => null,
}))

/** The page's tags, by `property` or `name`, as its loader and `head`
 * write them for a visitor. */
const tagsOf = async (handle: string, id: string) => {
  const { loader, head } = WatchRoute.options as unknown as {
    loader: (ctx: object) => Promise<object>
    head: (ctx: object) => { meta: Record<string, string>[] }
  }
  const loaderData = await loader({
    params: { handle, id },
    deps: {},
    context: { origin: 'https://finder.example' },
  })
  const { meta } = head({ loaderData })
  return {
    meta,
    tag: (key: string) =>
      meta.find((m) => m.property === key || m.name === key)?.content,
  }
}

it('a public watch has its title, description and card, never the Resenha', async () => {
  const { id } = fixture().ids.noted
  const { meta, tag } = await tagsOf('ana', id)

  expect(meta).toContainEqual({ title: `${tag('og:title') ?? ''} · Finder` })
  expect(tag('og:title')).toMatch(/^Ana viu /)
  expect(tag('og:description')).toMatch(
    /^4 de 5 estrelas · .+ no Diário de Ana$/,
  )
  expect(tag('description')).toBe(tag('og:description'))
  expect(tag('og:url')).toBe(
    `https://finder.example/u/ana/historico/${encodeURIComponent(id)}`,
  )
  expect(tag('og:image:alt')).toBe(
    `${tag('og:title') ?? ''}: ${tag('og:description') ?? ''}`,
  )
  expect(tag('robots')).toBe('noindex')
  expect(JSON.stringify(meta)).not.toContain('farol apaga')

  const image = tag('og:image') ?? ''
  expect(image).toMatch(
    /^https:\/\/finder\.example\/cartao\/historico\.jpg\?pessoa=ana&id=.+&v=\w+$/,
  )
  const response = await get(HistoryCard, image)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('image/jpeg')
  const bytes = new Uint8Array(await response.arrayBuffer())
  expect(jpegSize(bytes)).toBe('1200x630')
  expect(bytes.length).toBeLessThan(300_000)
})

it('a Reprise without a Nota says "reviu" and no rating', async () => {
  const preview = await historyPreviewOf('ana', fixture().ids.rewatch.id)
  expect(preview?.title).toMatch(/^Ana reviu /)
  expect(preview?.description).not.toMatch(/Nota/)
  expect(preview?.card.shows).toMatchObject({ who: 'Ana reviu', rating: null })
})

it('her own page has the visitor’s preview: none for her "só eu" watch', async () => {
  const { noted, hidden } = fixture().ids
  const own = await historyWatchWithPreview('ana', noted.id, 'ana')
  const mine = await historyWatchWithPreview('ana', hidden.id, 'ana')
  if (own === null || own === 'unknown' || own.kind !== 'watch')
    throw new Error()
  if (mine === null || mine === 'unknown' || mine.kind !== 'watch')
    throw new Error()

  expect(own.preview).toEqual(await historyPreviewOf('ana', noted.id))
  expect(mine.watch.visibility).toBe('private')
  expect(mine.preview).toBeNull()
})

it('a "só eu" watch, a closed Perfil or a forged address gets the default card', async () => {
  const { hidden, closed } = fixture().ids
  expect(await historyPreviewOf('ana', hidden.id)).toBeNull()
  expect(await historyPreviewOf('beto', closed.id)).toBeNull()

  const fallback = new Uint8Array(
    await (
      await get(DefaultCard, 'https://finder.example/cartao/finder.jpg')
    ).arrayBuffer(),
  )
  for (const query of [
    `pessoa=ana&id=${encodeURIComponent(hidden.id)}`,
    `pessoa=beto&id=${encodeURIComponent(closed.id)}`,
    'pessoa=ana&id=..%2F..',
    '',
  ]) {
    const card = await get(
      HistoryCard,
      `https://finder.example/cartao/historico.jpg?${query}&v=old`,
    )
    expect(card.status).toBe(200)
    expect(new Uint8Array(await card.arrayBuffer())).toEqual(fallback)
  }
})

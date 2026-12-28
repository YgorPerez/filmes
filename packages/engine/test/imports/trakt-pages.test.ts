// Every page of her Trakt lists (#4779). What did not come is never read as gone, nor sent again.
import { onTestFinished, expect, test } from 'vite-plus/test'
import { Effect } from 'effect'
import {
  Fetch,
  makeEngine,
  personSeen,
  sendAllToTrakt,
  syncTrakt,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { traktPage } from '../sources/trakt-paging.ts'

const FILM = 'tt9000101'

type Lists = Record<string, unknown[]>

const film = (n: number, imdb = `tt8${String(n).padStart(6, '0')}`) => ({
  ids: { trakt: n, imdb },
  title: `Filme ${n}`,
  year: 2001,
})
const play = (n: number, imdb?: string) => ({
  id: n,
  watched_at: '2026-01-02T20:00:00.000Z',
  type: 'movie',
  movie: film(n, imdb),
})
/** `size` plays, the newest first, down to number 1. */
const plays = (size: number) =>
  Array.from({ length: size }, (_, i) => play(size - i))
const numbered = (items: unknown) =>
  (items as { id: number }[]).map(({ id }) => id).sort((a, b) => a - b)
const upTo = (size: number) => Array.from({ length: size }, (_, i) => i + 1)

const useTrakt = (start: Lists) => {
  const fixture = useFixture()
  const lists: Lists = { ...start }
  const asked: string[] = []
  const sent: { path: string; movies: { ids: { imdb: string } }[] }[] = []
  /** Answers some requests in its own way, or changes the lists first. */
  const site: {
    answers: (list: string, page: number, url: URL) => Response | undefined
  } = { answers: () => undefined }
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (init?.method === 'POST') {
      sent.push({
        path: url.pathname,
        ...(JSON.parse(init.body as string) as { movies: never }),
      })
      return Response.json({ not_found: { movies: [] } })
    }
    const list = url.pathname.replace(/^\/users\/[^/]+\//, '')
    const page = Number(url.searchParams.get('page') ?? 1)
    asked.push(`${list} ${page}`)
    return site.answers(list, page, url) ?? traktPage(url, lists[list] ?? [])
  }
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: undefined },
    {
      trakt: {
        clientId: 'fixture',
        accessToken: async () => 'token',
      },
    },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    engine.run(Effect.provideService(effect, Fetch, fetch))
  const read = async (user?: string) => {
    const done = await run(
      syncTrakt({
        person: 'teo',
        ...(user && { user }),
        author: { name: 'filmes', email: '' },
      }),
    )
    if (done.exitCode !== 0) return { done, kept: null, warnings: null }
    const { file, warnings } = done.output as {
      file: string
      warnings?: string[]
    }
    return {
      done,
      warnings,
      kept: JSON.parse(fixture.docs.read(file)!) as Lists,
    }
  }
  return {
    lists,
    asked,
    sent,
    site,
    read,
    sends: () => run(sendAllToTrakt({ person: 'teo' })),
    sees: () =>
      run(personSeen({ person: 'teo', film: FILM, watched: '2026-10-02' })),
  }
}

test('every page of every list comes', async () => {
  const about = (size: number, kind: string, more: object) =>
    Array.from({ length: size }, (_, i) => ({
      type: kind,
      [kind]: film(i + 1),
      ...more,
    }))
  const listed = (size: number, kind: string) =>
    about(size, kind, { listed_at: '2026-01-02T20:00:00.000Z' })
  const rated = (size: number, kind: string) =>
    about(size, kind, { rated_at: '2026-01-02T20:00:00.000Z', rating: 7 })
  const { read, lists } = useTrakt({
    'history/movies': plays(620),
    'ratings/movies': rated(260, 'movie'),
    'watchlist/movies': listed(120, 'movie'),
    'history/episodes': plays(501),
    'ratings/shows': rated(251, 'show'),
    'ratings/episodes': rated(300, 'episode'),
    'watchlist/shows': listed(270, 'show'),
  })
  const { kept, warnings } = await read()
  expect(numbered(kept!['history'])).toEqual(upTo(620))
  expect(numbered(kept!['episodeHistory'])).toEqual(upTo(501))
  expect(kept!['ratings']).toEqual(lists['ratings/movies'])
  expect(kept!['watchlist']).toEqual(lists['watchlist/movies'])
  expect(kept!['showRatings']).toEqual(lists['ratings/shows'])
  expect(kept!['episodeRatings']).toEqual(lists['ratings/episodes'])
  expect(kept!['showWatchlist']).toEqual(lists['watchlist/shows'])
  expect(warnings).toBeUndefined()
})

test('a play added or taken out while the pages come is neither lost nor counted twice', async () => {
  for (const change of [
    (all: unknown[]) => [play(601), ...all],
    // Item 251 moves to the first page, which was read already.
    (all: unknown[]) => all.slice(1),
    // The same size, and another list.
    (all: unknown[]) => [play(601), ...all.slice(1)],
  ]) {
    const { read, lists, site } = useTrakt({ 'history/movies': plays(600) })
    let changed = false
    site.answers = (list, page) => {
      if (list === 'history/movies' && page === 2 && !changed) {
        changed = true
        lists[list] = change(lists[list]!)
      }
      return undefined
    }
    const { kept, warnings } = await read()
    expect(numbered(kept!['history'])).toEqual(
      numbered(lists['history/movies']),
    )
    expect(warnings).toBeUndefined()
  }
})

test('a list that does not stand still keeps what was here, and says so', async () => {
  const { read, lists, site, sends, sees, sent } = useTrakt({
    'history/movies': plays(400),
  })
  await sees()
  await read()
  let next = 400
  site.answers = (list) => {
    if (list === 'history/movies')
      lists[list] = [play(++next), ...lists[list]!.slice(0, 399)]
    return undefined
  }
  const { kept, warnings } = await read()
  expect(numbered(kept!['history'])).toEqual(expect.arrayContaining(upTo(400)))
  expect(warnings).toEqual([expect.stringContaining('lista inteira')])
  expect(await sends()).toMatchObject({ exitCode: 1 })
  expect(sent).toEqual([])
})

test.each([
  ['fewer items than Trakt counts', 'short'],
  ['more pages than are read', 'ceiling'],
])('%s: not whole', async (_, why) => {
  const { read, site, sends, sent, sees } = useTrakt({
    'history/movies': plays(300),
  })
  await sees()
  await read()
  site.answers = (list, page, url) => {
    if (list !== 'history/movies') return undefined
    if (why === 'short') return traktPage(url, plays(120), { count: 121 })
    return Response.json(page === 1 ? plays(20) : [play(1000 + page)], {
      headers: {
        'x-pagination-page-count': '201',
        'x-pagination-item-count': '50250',
      },
    })
  }
  const { kept, warnings } = await read()
  expect(numbered(kept!['history'])).toEqual(expect.arrayContaining(upTo(300)))
  expect(warnings).toHaveLength(1)
  expect(await sends()).toMatchObject({ exitCode: 1 })
  expect(sent).toEqual([])
})

test.each([401, 403, 404, 418])(
  'a later page that answers %i keeps the last read, and nothing goes',
  async (status) => {
    const { read, site, sends, sent, sees } = useTrakt({
      'history/movies': plays(300),
    })
    await sees()
    site.answers = (list, page) =>
      list === 'history/movies' && page === 2
        ? new Response(null, { status })
        : undefined
    expect((await read()).done).toMatchObject({ exitCode: 1 })
    expect(await sends()).toMatchObject({ exitCode: 1 })
    expect(sent).toEqual([])
  },
)

test('a refused watchlist of her own account is not an empty one', async () => {
  const listed = [
    {
      id: 1,
      listed_at: '2026-01-02T20:00:00.000Z',
      type: 'movie',
      movie: film(1),
    },
  ]
  const { read, site } = useTrakt({ 'watchlist/movies': listed })
  await read()
  site.answers = (list) =>
    list === 'watchlist/movies'
      ? new Response(null, { status: 403 })
      : undefined
  expect((await read()).kept!['watchlist']).toEqual(listed)
  // Of a public profile it is hidden, and she has none here.
  expect((await read('teo')).kept!['watchlist']).toEqual([])
})

test('a list with no counts ends at an empty page, or was all in the first', async () => {
  const { read, lists, site } = useTrakt({ 'history/movies': plays(300) })
  let pages = true
  site.answers = (list, page) =>
    list === 'history/movies'
      ? Response.json(
          pages
            ? lists[list]!.slice((page - 1) * 100, page * 100)
            : lists[list]!,
        )
      : undefined
  expect(numbered((await read()).kept!['history'])).toEqual(upTo(300))
  pages = false
  lists['history/movies'] = plays(310)
  const { kept, warnings } = await read()
  expect(numbered(kept!['history'])).toEqual(upTo(310))
  expect(warnings).toBeUndefined()
})

test('sending all does not send again a film of an older page', async () => {
  const { sends, sees, sent } = useTrakt({
    'history/movies': [...plays(300), play(9001, FILM)],
  })
  await sees()
  await sends()
  const again = sent
    .filter(({ path }) => path === '/sync/history')
    .flatMap(({ movies }) => movies.map(({ ids }) => ids.imdb))
  expect(again).not.toContain(FILM)
})

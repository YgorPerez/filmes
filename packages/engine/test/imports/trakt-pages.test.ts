// Every page of her Trakt lists (#4779). What did not come is never read as gone, nor sent again.
import { expect, test } from 'vite-plus/test'
import { traktPage } from '../sources/trakt-paging.ts'
import {
  film,
  FILM,
  numbered,
  play,
  plays,
  upTo,
  useTrakt,
} from './trakt-support.ts'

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
  const { read, site } = useTrakt({
    'watchlist/movies': listed,
    'history/movies': plays(1),
  })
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

test('a list with no counts loses nothing taken out between its only two pages', async () => {
  const { read, lists, site } = useTrakt({ 'history/movies': plays(101) })
  let taken = false
  site.answers = (list, page) => {
    if (list !== 'history/movies') return undefined
    const items = lists[list]!.slice((page - 1) * 100, page * 100)
    // Play 1 moves up to the first page, which was read already.
    if (!taken) lists[list] = lists[list]!.slice(1)
    taken = true
    return Response.json(items)
  }
  const { kept } = await read()
  expect(numbered(kept!['history'])).toEqual(upTo(100))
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

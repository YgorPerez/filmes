// What the Retrospectiva of a Pessoa reads for the site (#3321, spec #3290): the story and the charts of the kind asked
// for, and the years on offer, which on a Perfil tell nothing of her private watches, her Sessões or her Listas.
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  listCreate,
  makeEngine,
  markEpisodes,
  personSeen,
  signIn,
  type Engine,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  moreStatsEntries,
  moreStatsTitles,
  publicYearInReviewSitePage,
  yearInReviewSitePage,
} from './stats'

const FAROL = 'tt9000101'
const MARE = 'tt9000102'
const VILA = 'tt9050701'

/** Ana, with a film and an episode in 2025 and only a private watch in
 * 2023. */
async function withAna({ vars }: ReturnType<typeof useFixture>) {
  const engine = makeEngine(vars)
  onTestFinished(engine.dispose)
  const signed = await engine.run(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.exitCode !== 0 || signed.output.kind !== 'account')
    throw new Error('no account')
  const as = { account: signed.output.account, owner: 'ana' }
  const see = (film: string, watched: string, hidden: boolean) =>
    personSeen({
      person: 'ana',
      film,
      watched,
      source: 'página do filme',
      rating: '4',
      private: hidden,
    })
  for (const write of [
    see(FAROL, '2025-03-10', false),
    see(MARE, '2023-05-01', true),
  ])
    expect((await engine.run(write, as)).exitCode).toBe(0)
  const marked = await engine.run(
    markEpisodes({
      person: 'ana',
      show: VILA,
      episodes: ['tt9050711'],
      date: '2025-01-05',
    }),
    as,
  )
  expect(marked.exitCode).toBe(0)
  return engine
}

const hers = async (engine: Engine, kind: 'all' | 'films' | 'shows') => {
  const page = await yearInReviewSitePage(engine, 'ana', 2025, kind)
  if (page === null || page === 'unknown' || 'soon' in page)
    throw new Error('no Retrospectiva')
  return page
}

test('her page tells the kind asked for, over its own charts', async () => {
  const engine = await withAna(useFixture())

  const all = await hers(engine, 'all')
  expect(all.reviewYears).toEqual([2025, 2023])
  expect(all.review.highlights.first?.filmId).toBe(VILA)
  expect(all.opening.values.titles).toBe(2)
  // The Séries she began come with the page, all of them.
  expect(all.opening.titles['started']).toMatchObject({
    total: 1,
    titles: [{ id: VILA }],
  })
  expect(Object.keys(all.covers).sort()).toEqual([FAROL, VILA])

  const films = await hers(engine, 'films')
  expect(films.review.highlights.first?.filmId).toBe(FAROL)
  expect(films.opening.titles).not.toHaveProperty('started')

  const shows = await hers(engine, 'shows')
  expect(shows.opening.values.titles).toBe(1)
})

test('in the browser the page opens before its lists', async () => {
  const engine = await withAna(useFixture())

  const page = await yearInReviewSitePage(engine, 'ana', 2025, 'all', false)

  expect(page).toMatchObject({ opening: { values: { titles: 2 } } })
  expect(page).toHaveProperty('opening.titles.total')
  expect(page).toHaveProperty('opening.lists', {})
})

test('her Perfil offers no year she has only private watches in', async () => {
  const engine = await withAna(useFixture())

  const page = await publicYearInReviewSitePage(
    engine,
    'ana',
    null,
    2025,
    'all',
  )

  expect(page).toMatchObject({
    reviewYears: [2025],
    opening: { values: { titles: 2 } },
  })
  expect(JSON.stringify(page)).not.toContain(MARE)
  // By its address, the private year is as empty as any other.
  const hidden = await publicYearInReviewSitePage(
    engine,
    'ana',
    null,
    2023,
    'all',
  )
  expect(hidden).toMatchObject({
    reviewYears: [2025],
    review: { highlights: { top: [], first: null } },
    opening: { values: { titles: 0 } },
  })
})

/** Ana, with a Lista of her own too. */
async function withLista(fixture: ReturnType<typeof useFixture>) {
  const engine = await withAna(fixture)
  const made = await engine.run(
    listCreate({
      title: 'Para rever',
      visibility: 'public',
      items: [{ film: FAROL }],
    }),
    { owner: 'ana' },
  )
  expect(made.exitCode).toBe(0)
  return engine
}

test('her Perfil has the whole year without her Sessões and her Listas', async () => {
  const engine = await withLista(useFixture())

  const mine = await hers(engine, 'all')
  expect(mine.review).toHaveProperty('sessions')
  expect(mine.opening.lists).toMatchObject({
    progress: { kinds: expect.arrayContaining(['filmLists']) as unknown },
  })

  const open = await publicYearInReviewSitePage(
    engine,
    'ana',
    null,
    2025,
    'all',
  )
  // The sections of her Estatísticas of the year come with it.
  expect(open).toMatchObject({
    opening: { values: { ratings: { count: 1 } }, lists: { progress: {} } },
  })
  for (const hidden of ['"sessions"', '"favouriteChoice"', 'filmLists'])
    expect(JSON.stringify(open)).not.toContain(hidden)
})

test('her Listas and her Watchlist are not on her Perfil by their address either', async () => {
  const engine = await withLista(useFixture())
  const of = 'filmLists'
  const read = (subject: Parameters<typeof moreStatsEntries>[1]) =>
    moreStatsEntries(engine, subject, 2025, 'all', { of })
  const visitor = { handle: 'ana', viewer: null }

  expect(await read(visitor)).toMatchObject({ total: 0, entries: [] })
  const own = await read({ person: 'ana' })
  const keys = own?.entries.map(({ key }) => key) ?? []
  expect(keys).toHaveLength(1)
  const asked = [...keys, `${of}/watchlist`].flatMap((key) => [
    `${key}/seen`,
    `${key}/left`,
  ])
  const titles = await Promise.all(
    asked.map((side) =>
      moreStatsTitles(engine, visitor, 2025, 'all', { of: side }),
    ),
  )
  expect(titles.flatMap((list) => list?.titles ?? [])).toEqual([])
})

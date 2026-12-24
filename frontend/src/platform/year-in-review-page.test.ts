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

test('her Perfil has the whole year without her Sessões and her Listas, by their address too', async () => {
  const engine = await withAna(useFixture())
  const made = await engine.run(
    listCreate({
      title: 'Para rever',
      visibility: 'public',
      items: [{ film: FAROL }],
    }),
    { owner: 'ana' },
  )
  expect(made.exitCode).toBe(0)

  const mine = await hers(engine, 'all')
  expect(mine.review).toHaveProperty('sessions')
  expect(mine.opening.lists['progress']?.kinds).toContain('filmLists')

  const open = await publicYearInReviewSitePage(
    engine,
    'ana',
    null,
    2025,
    'all',
  )
  if (open === null || open === 'unknown') throw new Error('no Perfil')
  // The sections of her Estatísticas of the year come with it.
  expect(open.opening.values.ratings.count).toBe(1)
  expect(open.opening.lists).toHaveProperty('progress')
  expect(open.review).not.toHaveProperty('sessions')
  expect(open.review).not.toHaveProperty('favouriteChoice')
  expect(JSON.stringify(open)).not.toContain('filmLists')

  const visitor = { handle: 'ana', viewer: null }
  const lists = await moreStatsEntries(engine, visitor, 2025, 'all', {
    of: 'filmLists',
  })
  expect(lists).toMatchObject({ total: 0, entries: [], kinds: [] })
  const own = await moreStatsEntries(engine, { person: 'ana' }, 2025, 'all', {
    of: 'filmLists',
  })
  const key = own?.entries[0]?.key ?? ''
  expect(key).toMatch(/^filmLists\//)
  for (const side of ['seen', 'left']) {
    for (const list of [key, 'filmLists/watchlist'])
      expect(
        (
          await moreStatsTitles(engine, visitor, 2025, 'all', {
            of: `${list}/${side}`,
          })
        )?.total ?? 0,
      ).toBe(0)
  }
})

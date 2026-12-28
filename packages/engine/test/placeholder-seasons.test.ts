// A season the IMDb lists with one Episódio because the show was renewed (#4950). Vila Serena is 1x1, 1x2, 2x1, 2x2
// and 3x1 in the Catálogo; here TMDB has the first two seasons, and the third is the placeholder.

import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  feedbackEpisodes,
  filmPage,
  filmTileMeta,
  householdProgress,
  markEpisodes,
  markHouseholdEpisodes,
  nameEpisodes,
  personStats,
  progress,
  refreshReleases,
  recommendSession,
  searchTitles,
  seasonPreviews,
  showEpisodes,
  unfinishedFilms,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDED, recordFailure, recordingsCopy } from './sources/support.ts'

const SHOW = 'tt9050701'

const inDatabase = (fixture: Fixture, sql: string) => {
  const db = new DatabaseSync(fixture.database)
  try {
    db.exec(sql)
  } finally {
    db.close()
  }
}

interface Told {
  /** How many Episódios TMDB has in each season; none, and it failed. */
  readonly sizes?: ReadonlyArray<number>
  readonly status?: string
  /** What else the Catálogo has. */
  readonly sql?: string
  /** TMDB's day for the Episódio of the third season. */
  readonly day?: string
}

/** The show as TMDB tells it, read once. */
const renewed = async (
  fixture: Fixture,
  { sizes, status = 'Returning Series', sql = '', day }: Told = {
    sizes: [2, 2],
  },
) => {
  inDatabase(
    fixture,
    `UPDATE episodios SET ano = NULL WHERE id = 'tt9050715'; ${sql}`,
  )
  const dir = recordingsCopy(fixture)
  const write = (key: string, body: unknown) =>
    writeFileSync(join(dir, `tmdb/${key}.json`), JSON.stringify(body))
  if (sizes)
    write('extras-tv-9501', {
      id: 9501,
      status,
      aggregate_credits: {},
      seasons: sizes.map((episode_count, n) => ({
        season_number: n + 1,
        episode_count,
      })),
    })
  else recordFailure(dir, 'tmdb', 'extras-tv-9501', { motivo: 'timed out' })
  if (day)
    for (const language of ['pt-BR', 'en-US'])
      write(`temporada-9501-3-${language}`, {
        episodes: [
          {
            season_number: 3,
            episode_number: 1,
            name: 'Despedida',
            air_date: day,
          },
        ],
      })
  await fixture.run(nameEpisodes(SHOW), {
    ...RECORDED,
    FILMES_GRAVACOES: dir,
  })
  return fixture
}

// What follows runs with no TMDB at all: the rule reads what was kept.

const codes = async (fixture: Fixture, person?: string) =>
  (
    await fixture.ok(
      showEpisodes({ show: SHOW, viewer: person ? { person } : undefined }),
    )
  ).episodes.map((e) => e.code)

const LISTED = ['T1E1', 'T1E2', 'T2E1', 'T2E2']

test('a coming season with only a placeholder is not in the list of the show', async () => {
  expect(await codes(await renewed(useFixture()))).toEqual(LISTED)
})

const ONE_MORE = (id: string, season: number, number: number) =>
  `INSERT INTO episodios VALUES ('${id}', '${SHOW}', ${season}, ${number}, 'Episode #${season}.${number}', NULL, NULL);`

test('every season to come with only a placeholder is out, one after the other', async () => {
  const sql = ONE_MORE('tt9999804', 4, 1) + ONE_MORE('tt9999805', 5, 1)
  const fixture = await renewed(useFixture(), { sizes: [2, 2], sql })
  expect(await codes(fixture)).toEqual(LISTED)
})

test.each<[string, Told]>([
  ['TMDB failed', {}],
  ['TMDB lists it', { sizes: [2, 2, 1] }],
  ['it has a day', { sizes: [2, 2], day: '2027-01-08' }],
  [
    'it has a second Episódio',
    { sizes: [2, 2], sql: ONE_MORE('tt9999803', 3, 2) },
  ],
  [
    'the IMDb says it aired in a past year',
    {
      sizes: [2, 2],
      sql: "UPDATE episodios SET ano = 2022 WHERE id = 'tt9050715';",
    },
  ],
  ['the show ended', { sizes: [2, 2], status: 'Ended' }],
])('the season stays when %s', async (_, told) => {
  const listed = await codes(await renewed(useFixture(), told))
  expect(listed.slice(0, 5)).toEqual([...LISTED, 'T3E1'])
})

test('the season stays when TMDB was never asked', async () => {
  const fixture = useFixture()
  inDatabase(fixture, "UPDATE episodios SET ano = NULL WHERE id = 'tt9050715'")
  expect(await codes(fixture)).toEqual([...LISTED, 'T3E1'])
})

test('a new show with one season and one Episódio is never hidden', async () => {
  const fixture = await renewed(useFixture(), {
    sizes: [2],
    sql: `DELETE FROM episodios WHERE serie_id = '${SHOW}' AND id <> 'tt9050715';`,
  })
  expect(await codes(fixture)).toEqual(['T3E1'])
})

test('the page has the season apart, counts without it and says no next Episódio after the last one', async () => {
  const fixture = await renewed(useFixture())
  await fixture.ok(
    markEpisodes({ person: 'bruno', show: SHOW, upTo: 'tt9050714' }),
  )
  const page = await fixture.ok(filmPage({ id: SHOW, viewer: 'bruno' }))
  expect(page.seasons.map((s) => s.number)).toEqual([1, 2])
  expect(page.placeholders).toMatchObject([
    { number: 3, episodes: [{ episode: 'tt9050715' }] },
  ])
  expect(page.viewer?.progress).toMatchObject({ last: 'T2E2', next: null })
  const [tile] = await fixture.ok(filmTileMeta([SHOW]))
  expect(tile?.seasonCount).toBe(2)
  const { titles } = await fixture.ok(searchTitles({ query: 'Vila Serena' }))
  expect(titles[0]).toMatchObject({ id: SHOW, seasons: 2 })
})

test('she is up to date with the show: it is finished, and there is nothing to continue', async () => {
  const fixture = await renewed(useFixture())
  const { progress: after } = await fixture.ok(
    markEpisodes({ person: 'bruno', show: SHOW, upTo: 'tt9050714' }),
  )
  expect(after).toBeNull()
  const { shows, finished } = await fixture.ok(progress({ person: 'bruno' }))
  expect(shows).toEqual([])
  expect(finished).toMatchObject([{ show: SHOW, last: { code: 'T2E2' } }])
  const owner = { owner: 'bruno' }
  const left = await fixture.ok(unfinishedFilms(), {}, owner)
  expect(left.filter(({ id }) => id === SHOW)).toEqual([])
  const { shows: stats } = await fixture.ok(
    personStats({ person: 'bruno', period: 'all' }),
  )
  expect(stats?.finished).toMatchObject([{ showId: SHOW }])
})

test('while TMDB says the show goes on, she is up to date with it and has not finished it', async () => {
  const fixture = await renewed(useFixture())
  const recordings = join(fixture.root, 'recordings')
  const sheet = join(recordings, 'tmdb', 'temporadas-tv-9501.json')
  writeFileSync(
    sheet,
    JSON.stringify({
      ...(JSON.parse(readFileSync(sheet, 'utf8')) as object),
      status: 'Returning Series',
    }),
  )
  await fixture.ok(refreshReleases, {
    ...RECORDED,
    FILMES_GRAVACOES: recordings,
  })
  await fixture.ok(
    markEpisodes({ person: 'bruno', show: SHOW, upTo: 'tt9050714' }),
  )
  const page = await fixture.ok(filmPage({ id: SHOW, viewer: 'bruno' }))
  expect(page.viewer?.progress).toMatchObject({ next: null, caughtUp: true })
  expect(await fixture.ok(progress({ person: 'bruno' }))).toMatchObject({
    shows: [],
    finished: [],
  })
})

test('the season of an Episódio she marked stays for her, and only for her', async () => {
  const fixture = await renewed(useFixture())
  const { marked } = await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: SHOW,
      episodes: ['tt9050715'],
      rating: 8,
    }),
  )
  expect(marked).toMatchObject([{ code: 'T3E1' }])
  expect(await codes(fixture, 'bruno')).toEqual([...LISTED, 'T3E1'])
  expect(await codes(fixture, 'iara')).toEqual(LISTED)
  const hers = await fixture.ok(filmPage({ id: SHOW, viewer: 'bruno' }))
  expect(hers.seasons.map((s) => s.number)).toEqual([1, 2, 3])
  const other = await fixture.ok(filmPage({ id: SHOW, viewer: 'iara' }))
  expect(other.seasons.map((s) => s.number)).toEqual([1, 2])
})

test('"Vi até aqui" on a linked placeholder marks it and leaves out the ones before it', async () => {
  const fixture = await renewed(useFixture(), {
    sizes: [2, 2],
    sql: ONE_MORE('tt9999804', 4, 1),
  })
  const { marked } = await fixture.ok(
    markEpisodes({ person: 'bruno', show: SHOW, upTo: 'tt9999804' }),
  )
  expect(marked.map((e) => e.code)).toEqual([...LISTED, 'T4E1'])
})

test('the Casa finishes the show without waiting for the placeholder', async () => {
  const fixture = await renewed(useFixture())
  const owner = { owner: 'bruno' }
  const household = 'casa-do-bruno'
  await fixture.ok(
    markHouseholdEpisodes({ household, show: SHOW, upTo: 'tt9050714' }),
    {},
    owner,
  )
  const casa = await fixture.ok(householdProgress({ household }), {}, owner)
  expect(casa.shows).toEqual([])
  expect(casa.finished).toMatchObject([{ show: SHOW, next: null }])
})

test('the season is found when it is asked for by its number', async () => {
  const fixture = await renewed(useFixture())
  const { episodes } = await fixture.ok(seasonPreviews(SHOW, 3))
  expect(episodes).toMatchObject([{ episode: 'tt9050715', code: 'T3E1' }])
})

test('a Sessão of the show starts at the last Episódio there is, and offers no placeholder', async () => {
  const fixture = await renewed(useFixture())
  for (const person of ['bruno', 'iara'])
    await fixture.ok(markEpisodes({ person, show: SHOW, upTo: 'tt9050714' }))
  const attendees = ['bruno', 'iara']
  const { session } = await fixture.ok(
    recommendSession({ attendees, count: 2, kind: 'show' }),
  )
  const { shows } = await fixture.ok(
    feedbackEpisodes({ session: session.id, shows: [SHOW] }),
  )
  expect(shows[SHOW]?.episodes.map((e) => e.code)).toEqual(LISTED)
  expect(shows[SHOW]?.start).toBe('tt9050714')
})

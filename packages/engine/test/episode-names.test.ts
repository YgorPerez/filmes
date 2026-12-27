// The name of an episode (#3790): TMDB's in Portuguese, else in English, else none. Vila Serena is made German here,
// with names in German in the Catálogo.

import { DatabaseSync } from 'node:sqlite'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  filmPage,
  markEpisodes,
  nameEpisodes,
  nameWatchedShows,
  progress,
  seasonPreviews,
  showEpisodes,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDED, recordFailure, recordingsCopy } from './sources/support.ts'

const SHOW = 'tt9050701'

const change = (fixture: Fixture, sql: string) => {
  using db = new DatabaseSync(fixture.database)
  db.exec(sql)
}

/** The show made in `language`, its episodes named "Die Reise <id>". */
const made = (fixture: Fixture, language: string) =>
  change(
    fixture,
    `UPDATE idiomas_originais SET codigo = '${language}' WHERE filme_id = '${SHOW}';
     UPDATE episodios SET titulo = 'Die Reise ' || id WHERE serie_id = '${SHOW}'`,
  )

/** The first season as TMDB names it. */
const named = (fixture: Fixture, pt: string[], en: string[]) => {
  const dir = recordingsCopy(fixture)
  for (const [language, names] of [
    ['pt-BR', pt],
    ['en-US', en],
  ] as const)
    writeFileSync(
      join(dir, 'tmdb', `temporada-9501-1-${language}.json`),
      JSON.stringify({
        episodes: names.map((name, n) => ({
          season_number: 1,
          episode_number: n + 1,
          name,
          air_date: '2019-05-01',
        })),
      }),
    )
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

test('a localized title can still need the English synopsis and episode credits', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Chegada', 'Volta'], ['Arrival', 'Return'])
  writeFileSync(
    join(vars.FILMES_GRAVACOES, 'tmdb', 'temporada-9501-1-en-US.json'),
    JSON.stringify({
      episodes: [1, 2].map((number) => ({
        season_number: 1,
        episode_number: number,
        name: 'Arrival',
        air_date: '2019-05-03',
        overview: number === 1 ? 'A storm comes.' : '',
        crew: [
          { job: 'Director', name: 'Ana' },
          { job: 'Screenplay', name: 'Leo' },
          { job: 'Writer', name: 'Leo' },
          { job: 'Editor', name: 'Lou' },
        ],
        guest_stars: [{ name: 'Eva' }],
      })),
    }),
  )
  const { episodes } = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  expect(episodes[0]).toMatchObject({
    title: 'Chegada',
    airDate: '2019-05-01',
    synopsis: 'A storm comes.',
    synopsisLanguage: 'en',
    directors: ['Ana'],
    writers: ['Leo'],
    guests: ['Eva'],
  })
  expect(episodes[1]).not.toHaveProperty('synopsisLanguage')
})

test('a failed English lookup keeps the Brazilian episode name and synopsis', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Chegada', 'Volta'], [])
  const dir = vars.FILMES_GRAVACOES
  writeFileSync(
    join(dir, 'tmdb', 'temporada-9501-1-pt-BR.json'),
    JSON.stringify({
      episodes: [
        {
          season_number: 1,
          episode_number: 1,
          name: 'Atracando',
          overview: 'Uma tempestade.',
        },
        { season_number: 1, episode_number: 2, name: 'Volta' },
      ],
    }),
  )
  recordFailure(dir, 'tmdb', 'temporada-9501-1-en-US', { motivo: 'HTTP 503' })
  const read = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  expect(read).toMatchObject({
    sourceFailed: true,
    episodes: [
      {
        title: 'Atracando',
        synopsis: 'Uma tempestade.',
        synopsisLanguage: 'pt',
      },
      { title: 'Volta' },
    ],
  })
})

const names = async (fixture: Fixture) =>
  (await fixture.ok(showEpisodes({ show: SHOW }))).episodes
    .filter((e) => e.season === 1)
    .map((e) => e.title)

test('a name in another language never shows: Portuguese, else English, else the code alone', async () => {
  const fixture = useFixture()
  made(fixture, 'de')
  expect(await names(fixture)).toEqual(['', ''])
  const vars = named(
    fixture,
    ['Expostos', 'Episódio 2'],
    ['Exposed', 'Noblesse Oblige'],
  )
  const { episodes } = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  expect(episodes.map((e) => e.airDate)).toEqual(['2019-05-01', '2019-05-01'])
  expect(episodes.map((e) => e.title)).toEqual(['Expostos', 'Noblesse Oblige'])
  const page = await fixture.ok(filmPage({ id: SHOW }), vars)
  expect(page.seasons[0]?.episodes[0]).toMatchObject({
    airDate: '2019-05-01',
    today: '2026-11-20',
  })
  // The player's list and Continuar assistindo read the stored ones.
  expect(await names(fixture)).toEqual(['Expostos', 'Noblesse Oblige'])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  const { shows } = await fixture.ok(progress({ person: 'iara' }))
  expect(shows.find((s) => s.show === SHOW)?.next).toMatchObject({
    code: 'T1E2',
    title: 'Noblesse Oblige',
  })
})

test('with placeholders in both languages, only a show made in English keeps the IMDb name', async () => {
  const fixture = useFixture()
  const vars = named(
    fixture,
    ['Episódio 1', 'Episódio 2'],
    ['Episode 1', 'Episode 2'],
  )
  made(fixture, 'de')
  await fixture.ok(nameEpisodes(SHOW, { first: 1 }), vars)
  expect(await names(fixture)).toEqual(['', ''])
  made(fixture, 'en')
  expect(await names(fixture)).toEqual([
    'Die Reise tt9050711',
    'Die Reise tt9050712',
  ])
  change(
    fixture,
    "UPDATE episodios SET titulo = 'Episode #1.1' WHERE id = 'tt9050711'",
  )
  expect(await names(fixture)).toEqual(['', 'Die Reise tt9050712'])
})

test('a season TMDB does not answer is read again', async () => {
  const fixture = useFixture()
  made(fixture, 'en')
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  const key = 'temporada-9501-1-pt-BR'
  recordFailure(vars.FILMES_GRAVACOES, 'tmdb', key, { motivo: 'HTTP 503' })
  await fixture.ok(nameEpisodes(SHOW), vars)
  expect(await names(fixture)).toEqual(['', ''])
  rmSync(join(vars.FILMES_GRAVACOES, 'tmdb', `${key}.falha.json`))
  await fixture.ok(nameEpisodes(SHOW), vars)
  expect(await names(fixture)).toEqual(['Expostos', 'Nobreza'])
})

test('the daily read revises pending dates even when every name is known', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  const path = join(vars.FILMES_GRAVACOES, 'tmdb/temporada-9501-1-pt-BR.json')
  const schedule = (date: string) =>
    writeFileSync(
      path,
      JSON.stringify({
        episodes: ['Expostos', 'Nobreza'].map((name, n) => ({
          season_number: 1,
          episode_number: n + 1,
          name,
          air_date: n ? date : '2019-05-01',
        })),
      }),
    )
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  const read = async (day: string) =>
    (await fixture.ok(seasonPreviews(SHOW, 1), { ...vars, FILMES_HOJE: day }))
      .episodes[1]?.airDate
  change(fixture, "UPDATE episodios SET ano = NULL WHERE id = 'tt9050712'")
  schedule('2019')
  const uncertain = await fixture.ok(seasonPreviews(SHOW, 1), {
    ...vars,
    FILMES_HOJE: '2019-04-30',
  })
  expect(uncertain.episodes[1]).toMatchObject({ year: 2019 })
  expect(uncertain.episodes[1]).not.toHaveProperty('airDate')
  schedule('2019-02-29')
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-01' })
  expect(await read('2019-05-01')).toBeUndefined()
  schedule('2019-05-04')
  expect(await read('2019-05-01')).toBeUndefined()
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-02' })
  expect(await read('2019-05-02')).toBe('2019-05-04')
  schedule('2019-05-07')
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-03' })
  expect(await read('2019-05-03')).toBe('2019-05-07')
  recordFailure(vars.FILMES_GRAVACOES, 'tmdb', 'temporada-9501-1-pt-BR', {
    motivo: 'HTTP 503',
  })
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-04' })
  expect(await read('2019-05-04')).toBe('2019-05-07')
})

test('a missing episode keeps its season pending after the others aired', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Expostos'], ['Exposed', 'Nobility'])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  await fixture.ok(seasonPreviews(SHOW, 1), vars)
  writeFileSync(
    join(vars.FILMES_GRAVACOES, 'tmdb/temporada-9501-1-pt-BR.json'),
    JSON.stringify({
      episodes: ['Expostos', 'Nobreza'].map((name, n) => ({
        season_number: 1,
        episode_number: n + 1,
        name,
        air_date: '2019-05-02',
      })),
    }),
  )
  const tomorrow = { ...vars, FILMES_HOJE: '2026-11-21' }
  await fixture.ok(nameWatchedShows, tomorrow)
  const read = await fixture.ok(seasonPreviews(SHOW, 1), tomorrow)
  expect(read.episodes[1]?.airDate).toBe('2019-05-02')
})

test('the shows someone watches are named ahead', async () => {
  const fixture = useFixture()
  made(fixture, 'de')
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  expect(await fixture.ok(nameWatchedShows, vars)).toBeGreaterThan(0)
  expect(await names(fixture)).toEqual(['Expostos', 'Nobreza'])
})

// TV Time's own "export my data" (#796, research #508): `tvtime-movies.csv`,
// `tvtime-series.csv` and `tvtime-series-episodes.csv`, or the same data as
// JSON in the Liberator's shape, zipped or alone. The fixture's
// tests/fixture/tvtime/app-export holds the Liberator backup's films and
// shows (see the LEIAME), with no rating: the in-app export has none.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  exportSource,
  importTvTime,
  progress,
  reloadData,
  Sqlite,
  Zip,
  type Vars,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { zipOf } from './zip.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TVTIME = join(ROOT, 'tests/fixture/tvtime')
const TMDB_ON: Vars = {
  FILMES_GRAVACOES: RECORDINGS,
  FILMES_TMDB_CHAVE: 'chave-de-teste',
}

const files = (folder: string) =>
  readdirSync(join(TVTIME, folder))
    .sort()
    .map((file) => [file, readFileSync(join(TVTIME, folder, file))] as const)

const APP_ZIP = zipOf(files('app-export').map(([f, c]) => [`export/${f}`, c]))
const LIBERATOR_ZIP = zipOf(files('liberator'))
const appFile = (file: string) => readFileSync(join(TVTIME, 'app-export', file))

/** The Liberator's films and shows as the app's JSON: its shape, without
 * the ratings and the account's ids. */
const appJson = (file: string) =>
  JSON.stringify(
    JSON.parse(readFileSync(join(TVTIME, 'liberator', file), 'utf8'), (k, v) =>
      k === 'rating' || k === 'uuid' ? undefined : (v as unknown),
    ),
  )

const importFile = (fixture: Fixture, original: string, content: Uint8Array) =>
  fixture.ok(
    importTvTime({ person: 'vera', original, content, author: AUTHOR }),
    TMDB_ON,
  )

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
  )

const TV_TIME = `pessoa = 'vera' AND fonte = 'TV Time de Vera'`

/** What the import gave Vera: Já vistos, watchlist (films and shows),
 * Notas, the episodes she watched and her progress. */
const imported = async (fixture: Fixture) => {
  const read = await fixture.ok(progress({ person: 'vera' }))
  return {
    seen: await query(
      fixture,
      `SELECT filme_id, data FROM ja_visto WHERE ${TV_TIME} AND filme_id LIKE 'tt9000%' ORDER BY 1, 2`,
    ),
    watchlist: await query(
      fixture,
      `SELECT filme_id, data FROM watchlist WHERE ${TV_TIME} ORDER BY 1`,
    ),
    ratings: await query(
      fixture,
      `SELECT filme_id, nota, data FROM notas WHERE ${TV_TIME} ORDER BY 1`,
    ),
    episodes: await query(
      fixture,
      `SELECT episodio_id, data, nota FROM episodios_vistos WHERE ${TV_TIME} ORDER BY 1`,
    ),
    progress: read.shows.map((s) => [s.show, s.last.code, s.next.code]),
    finished: read.finished.map((s) => [s.show, s.last.code]),
  }
}

const withoutRatings = (facts: Awaited<ReturnType<typeof imported>>) => ({
  ...facts,
  ratings: [],
  episodes: facts.episodes.map(([id, day]) => [id, day, null]),
})

describe('importTvTime, the app export', () => {
  test('gives what the Liberator backup of the same account gives, without ratings', async () => {
    const liberator = useFixture()
    const fromLiberator = await importFile(
      liberator,
      'tv-time-export.zip',
      LIBERATOR_ZIP,
    )
    const app = useFixture()
    const report = await importFile(app, 'tvtime-export.zip', APP_ZIP)

    expect(await imported(app)).toEqual(
      withoutRatings(await imported(liberator)),
    )
    expect(report.newFacts).toEqual({
      ...fromLiberator.newFacts,
      ratings: 0,
    })
    expect(report.queue.map((i) => [i.name, i.year])).toEqual([
      ['Filme Perdido', null],
    ])
    expect(report.outsideCatalog).toEqual(fromLiberator.outsideCatalog)
    expect(report.shows).toEqual(fromLiberator.shows)
    expect(report.episodes).toEqual({ ...fromLiberator.episodes, rated: 0 })
  })
})

describe('importTvTime, the app export again and kept', () => {
  test('the same export again adds no Fato, and the kept copy is the Liberator shape without the account', async () => {
    const fixture = useFixture()
    const report = await importFile(fixture, 'tvtime-export.zip', APP_ZIP)
    const facts = await imported(fixture)

    const again = await importFile(fixture, 'outro.zip', APP_ZIP)
    expect(again.newFile).toBe(false)
    expect(again.newFacts).toEqual({
      ratings: 0,
      seen: 0,
      stated: 0,
      watchlist: 0,
    })
    expect(again.newShowFacts).toEqual({ watchlist: 0 })
    expect(again.episodes).toMatchObject({ new: 0, rated: 0 })
    expect(await imported(fixture)).toEqual(facts)

    const kept = new Zip(readFileSync(join(fixture.data, report.file)))
    expect(kept.names()).toEqual(['movies.json', 'shows.json'])
    const text = kept
      .names()
      .map((member) => kept.read(member).toString('utf8'))
      .join('\n')
    for (const decoy of ['CONTA-NAO-LER', 'uuid'])
      expect(text).not.toContain(decoy)

    // Offline, from the kept copy.
    await fixture.ok(reloadData)
    expect(await imported(fixture)).toEqual(facts)
  })
})

describe('importTvTime, the app export in other shapes', () => {
  test('the JSON, zipped, gives what the CSVs give', async () => {
    const csv = useFixture()
    await importFile(csv, 'tvtime-export.zip', APP_ZIP)
    const json = useFixture()
    await importFile(
      json,
      'tvtime-export.zip',
      zipOf([
        ['tvtime-movies.json', appJson('movies.json')],
        ['tvtime-series.json', appJson('shows.json')],
      ]),
    )
    expect(await imported(json)).toEqual(await imported(csv))
  })

  test.each([
    ['tvtime-series-episodes.csv', 'episodes'],
    ['tvtime-movies.csv', 'seen'],
  ] as const)('%s sent alone is a backup', async (file, part) => {
    const alone = useFixture()
    await importFile(alone, 'qualquer-nome.csv', appFile(file))
    const all = useFixture()
    await importFile(all, 'tvtime-export.zip', APP_ZIP)
    expect((await imported(alone))[part]).toEqual((await imported(all))[part])
  })

  test('the series JSON sent alone is a backup', async () => {
    const fixture = useFixture()
    const report = await importFile(
      fixture,
      'tvtime-series.json',
      new TextEncoder().encode(appJson('shows.json')),
    )
    expect(report.episodes.new).toBe(3)
  })

  test('a film with no IMDb id waits in the queue with its year', async () => {
    const fixture = useFixture()
    const movies = [
      'uuid,tvdb_id,imdb_id,title,year,created_at,watched_at,is_watched,rewatch_count',
      'x,900999,,Filme Perdido,2011,2022-12-25T18:00:00Z,2022-12-25T18:00:00Z,true,0',
    ].join('\n')
    const report = await importFile(
      fixture,
      'tvtime-export.zip',
      zipOf([['tvtime-movies.csv', movies]]),
    )
    expect(report.queue.map((i) => [i.name, i.year])).toEqual([
      ['Filme Perdido', 2011],
    ])
  })

  test('a CSV without the columns it needs is invalid_file', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      importTvTime({
        person: 'vera',
        original: 'tvtime-export.zip',
        content: zipOf([
          ['tvtime-series-episodes.csv', 'series_tvdb_id,title\n1,X\n'],
        ]),
        author: AUTHOR,
      }),
    )
    expect(outcome.output).toEqual({
      error: {
        code: 'invalid_file',
        message:
          'tvtime-export.zip: tvtime-series-episodes.csv sem as colunas season, episode, is_watched',
      },
    })
  })
})

describe('exportSource, the app export', () => {
  test.each([
    ['its ZIP', zipOf(files('app-export'))],
    ['a CSV alone', appFile('tvtime-series.csv')],
    ['the movies JSON alone', new TextEncoder().encode(appJson('movies.json'))],
  ])('%s is TV Time', (_, content) => {
    expect(exportSource(content)).toBe('tvtime')
  })

  test.each([
    ['another JSON list', '[{"id": 1}]'],
    ['a JSON object', '{"id": {"tvdb": 1}}'],
    ['a CSV with a NUL', 'tvdb_id,imdb_id\0,title\n'],
  ])('%s is not', (_, text) => {
    expect(exportSource(new TextEncoder().encode(text))).toBeNull()
  })
})

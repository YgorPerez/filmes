import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  confirmQueueItem,
  exportSource,
  importLetterboxd,
  importTvTime,
  personCreate,
  personImports,
  reloadData,
  removeImport,
  Sqlite,
  TMDB_ATTRIBUTION,
  viewQueue,
  Zip,
  type Vars,
  progress,
} from '../../src/index.ts'
import { engineRecommendation, film } from '../recommendation/support.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { zipOf } from './zip.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const TVTIME = join(ROOT, 'tests/fixture/tvtime')

const TMDB_ON: Vars = {
  FILMES_GRAVACOES: RECORDINGS,
  FILMES_TMDB_CHAVE: 'chave-de-teste',
}

const zipFolder = (name: string, folder: string) =>
  zipOf(
    readdirSync(join(TVTIME, name))
      .sort()
      .map(
        (file) =>
          [`${folder}${file}`, readFileSync(join(TVTIME, name, file))] as const,
      ),
  )

const GDPR_ZIP = zipFolder('gdpr-data', 'gdpr-data/')

const LIBERATOR_ZIP = zipFolder('liberator', '')

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
  )

// Tvtime

// The TV Time import (#300): the backups former users kept after TV Time
// shut down. The GDPR export has no film ids, so its films go through the
// Letterboxd resolution chain and queue; the Liberator export names the
// tconst. The fixture's backups are in tests/fixture/tvtime (LEIAME.md says
// what each film is for); Vera has no Nota in the fixture.

/** A folder of the fixture as the ZIP the service gave, inside `folder`. */

const importZip = (
  fixture: Fixture,
  content: Uint8Array,
  person = 'vera',
  original = 'gdpr-data.zip',
) =>
  fixture.ok(
    importTvTime({ person, original, content, author: AUTHOR }),
    TMDB_ON,
  )

/** Her Fatos on films: tvtime-shows.test.ts has the Séries de TV. */
const FILMS =
  "pessoa = 'vera' AND filme_id NOT IN (SELECT id FROM filmes WHERE kind = 'show')"

const veraFacts = (fixture: Fixture) =>
  Promise.all([
    query(
      fixture,
      `SELECT filme_id, nota, data, fonte FROM notas WHERE ${FILMS} ORDER BY filme_id, data`,
    ),
    query(
      fixture,
      `SELECT filme_id, data, fonte FROM ja_visto WHERE ${FILMS} ORDER BY filme_id, data`,
    ),
    query(
      fixture,
      `SELECT filme_id, data, fonte FROM watchlist WHERE ${FILMS} ORDER BY filme_id`,
    ),
  ])

/** The names inside a ZIP and the text of all its members. */
const unzipped = (content: Uint8Array) => {
  const zip = new Zip(Buffer.from(content))
  return {
    names: zip.names(),
    text: zip
      .members()
      .map((m) => m.read().toString('utf8'))
      .join('\n'),
  }
}

describe('importTvTime, the GDPR export', () => {
  test('films resolve by the English slug and the year, or wait in the queue', async () => {
    const fixture = useFixture()
    const report = await importZip(fixture, GDPR_ZIP)

    expect(report.person).toBe('vera')
    expect(report.newFile).toBe(true)
    expect(report.resolved).toEqual({ wikidata: 3, tmdb: 1, manual: 0 })
    expect(report.queue.map((i) => [i.name, i.year, i.reason])).toEqual([
      ['Filme Perdido', null, 'o export não traz o ano do filme'],
      ['Vento Norte', 2020, 'o TMDB achou mais de um filme com esse título'],
    ])
    expect(report.attributions).toEqual([TMDB_ATTRIBUTION])
    expect(report.outsideCatalog).toEqual([])

    const [ratings, seen, watchlist] = await veraFacts(fixture)
    expect(ratings).toEqual([
      // Great, on the rewatch: the latest watch.
      ['tt9000101', 4, '2025-01-10', 'TV Time de Vera'],
      // Localized as ガラスの街; bad, the day it was logged.
      ['tt9000103', 1, '2022-08-15', 'TV Time de Vera'],
      // Good; through TMDB's search.
      ['tt9009311', 3, '2021-07-04', 'TV Time de Vera'],
    ])
    expect(seen).toEqual([
      ['tt9000101', '2023-05-01', 'TV Time de Vera'],
      ['tt9000101', '2025-01-10', 'TV Time de Vera'],
      ['tt9000103', '2022-08-15', 'TV Time de Vera'],
      ['tt9009311', '2021-07-04', 'TV Time de Vera'],
    ])
    expect(watchlist).toEqual([['tt9000301', '2024-09-01', 'TV Time de Vera']])
    expect(report.newFacts).toEqual({
      ratings: 3,
      seen: 4,
      stated: 0,
      watchlist: 1,
    })
  })

  test('keeps only the film and show files: credentials, emotions and the account stay out', async () => {
    const fixture = useFixture()
    const report = await importZip(fixture, GDPR_ZIP)

    const kept = unzipped(fixture.docs.bytes(report.file))
    expect(report.file).toMatch(/^imports\/vera\/tvtime-[0-9a-f]{64}\.zip$/)
    expect(kept.names).toEqual([
      'gdpr-data/ratings-live-votes.csv',
      'gdpr-data/tracking-prod-records-v2.csv',
      'gdpr-data/tracking-prod-records.csv',
    ])
    for (const decoy of [
      'TOKEN-NAO-LER',
      'SENHA-NAO-LER',
      'vera@example.org',
      'EMOCAO-NAO-LER',
      'CONTA-NAO-LER',
      'user_id',
      '4242',
    ])
      expect(kept.text).not.toContain(decoy)
    // Only the film rows and the columns the reader takes.
    expect(kept.text).toContain(
      'uuid,type,entity_type,alpha_range_key,release_date,created_at,watch_date_range_key,movie_name\r\n',
    )
  })

  test('the same backup again adds nothing, and the reload gives the same Fatos', async () => {
    const fixture = useFixture()
    await importZip(fixture, GDPR_ZIP)
    const before = await veraFacts(fixture)

    const again = await importZip(fixture, GDPR_ZIP, 'Vera', 'outro.zip')
    expect(again.newFile).toBe(false)
    expect(again.newFacts).toEqual({
      ratings: 0,
      seen: 0,
      stated: 0,
      watchlist: 0,
    })
    expect(await veraFacts(fixture)).toEqual(before)

    await fixture.ok(reloadData)
    expect(await veraFacts(fixture)).toEqual(before)
  })

  test("the Dono's decision is the one the Letterboxd queue shares", async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd.zip',
        content: zipOf([
          [
            'watched.csv',
            'Date,Name,Year,Letterboxd URI\n2024-07-16,Vento Norte,2020,https://boxd.it/9a7\n',
          ],
        ]),
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    await importZip(fixture, GDPR_ZIP)

    const queue = await fixture.ok(viewQueue, TMDB_ON)
    const vento = queue.items.find((i) => i.name === 'Vento Norte')
    expect(vento?.people).toEqual(['olga', 'vera'])

    await fixture.ok(
      confirmQueueItem({
        id: vento?.id ?? '',
        film: 'tt9000104',
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    expect(
      await query(
        fixture,
        "SELECT pessoa, data, fonte FROM ja_visto WHERE filme_id = 'tt9000104' ORDER BY pessoa",
      ),
    ).toEqual([
      ['olga', '2024-07-16', 'Letterboxd de Olga'],
      ['vera', '2024-03-03', 'TV Time de Vera'],
    ])
  })

  test('a film on the TV Time list is a Declarado in favour', async () => {
    const fixture = useFixture()
    await importZip(fixture, GDPR_ZIP)

    const lines = film(
      await engineRecommendation(fixture, { attendees: ['vera'], count: 50 }),
      'Jardim Suspenso',
    ).evidence['vera']

    expect(lines?.find((l) => l.kind === 'stated')).toMatchObject({
      text: 'está na lista do TV Time',
      source: 'TV Time de Vera',
      date: '2024-09-01',
      strength: 'moderate',
      kind: 'stated',
    })
  })
})

describe('importTvTime, the Liberator export', () => {
  test('films come by their tconst; one without it waits in the queue', async () => {
    const fixture = useFixture()
    const report = await importZip(
      fixture,
      LIBERATOR_ZIP,
      'vera',
      'tv-time-export.zip',
    )

    expect(report.outsideCatalog).toEqual([
      { film: 'tt9099999', title: 'Fora do Catálogo' },
    ])
    expect(report.queue.map((i) => [i.name, i.year])).toEqual([
      ['Filme Perdido', null],
    ])
    const [ratings, seen, watchlist] = await veraFacts(fixture)
    expect(ratings).toEqual([
      ['tt9000202', 4, '2025-03-08', 'TV Time de Vera'],
      ['tt9000303', 5, '2023-06-19', 'TV Time de Vera'],
    ])
    expect(seen).toEqual([
      ['tt9000202', '2025-03-08', 'TV Time de Vera'],
      ['tt9000303', '2023-06-19', 'TV Time de Vera'],
      // No watched_at: the day it was added.
      ['tt9000601', '2024-02-01', 'TV Time de Vera'],
    ])
    expect(watchlist).toEqual([['tt9000301', '2024-10-05', 'TV Time de Vera']])

    const kept = unzipped(fixture.docs.bytes(report.file))
    expect(kept.names).toEqual(['movies.json', 'shows.json'])
    expect(kept.text).not.toContain('LISTA-NAO-LER')
    // Without TV Time's own ids: the IMDb id and what the reader takes.
    const movies = new Zip(fixture.docs.bytes(report.file))
      .read('movies.json')
      .toString('utf8')
    expect(movies).not.toContain('tvdb')
    expect(kept.text).not.toContain('uuid')
  })
})

describe('importTvTime, rows it skips', () => {
  test('the GDPR export takes only film watches with a day, and the rating of a level', async () => {
    const fixture = useFixture()
    const records = [
      'uuid,type,created_at,movie_name,entity_type,alpha_range_key,release_date,watch_date_range_key',
      // The epoch in milliseconds.
      'u1,watch,,O Farol de Areia,movie,watch-alpha-o-farol-de-areia,2012-03-02,watch-date-1682974800000',
      'u1,follow,2024-01-01 10:00:00,O Farol de Areia,movie,watch-alpha-o-farol-de-areia,2012-03-02,',
      'u2,watch,2024-01-01 10:00:00,SERIE-NAO-LER,series,watch-alpha-serie,2012-03-02,',
      // No day it can read: 30 February, and no date at all.
      'u3,watch,2023-02-30 10:00:00,Cais,movie,watch-alpha-cais,2012-03-02,',
      'u4,watch,,Cais,movie,watch-alpha-cais,2012-03-02,watch-date-x',
      ',watch,2024-01-01 10:00:00,Sem Uuid,movie,watch-alpha-sem-uuid,2012-03-02,',
    ].join('\n')
    const ratings = [
      'uuid,vote_key',
      'u1,stars_wording_scalev2-3',
      'u1,stars_wording_scalev2-99',
      ',stars_wording_scalev2-1',
    ].join('\n')
    const report = await importZip(
      fixture,
      zipOf([
        ['tracking-prod-records.csv', records],
        ['ratings-v2-prod-votes.csv', ratings],
      ]),
    )
    expect(report.queue).toEqual([])
    const [notas, seen, watchlist] = await veraFacts(fixture)
    // Wow; the unknown level after it, and the row with no uuid, are skipped.
    expect(notas).toEqual([['tt9000101', 5, '2023-05-01', 'TV Time de Vera']])
    expect(seen).toEqual([['tt9000101', '2023-05-01', 'TV Time de Vera']])
    expect(watchlist).toEqual([])
  })

  test('the Liberator export skips a film with no name nor id, or no day', async () => {
    const fixture = useFixture()
    const movies = [
      // watched_at unreadable: the day it was added; a rating off the scale.
      {
        id: { imdb: 'tt9000202' },
        title: 'Cais',
        is_watched: true,
        watched_at: 'ontem',
        created_at: '2025-03-08T10:00:00Z',
        rating: 11,
      },
      { id: { imdb: '-1' }, title: '', is_watched: true },
      'não é um filme',
      // On the list, but no day it was added; watched, with no day at all.
      { id: { imdb: 'tt9000303' }, title: 'Ilha', is_watched: false },
      { id: { imdb: 'tt9000301' }, title: 'Jardim', is_watched: true },
    ]
    await importZip(
      fixture,
      zipOf([['movies.json', JSON.stringify(movies)]]),
      'vera',
      'tv-time-export.zip',
    )
    expect(await veraFacts(fixture)).toEqual([
      [],
      [['tt9000202', '2025-03-08', 'TV Time de Vera']],
      [],
    ])
  })
})

describe('personImports', () => {
  test('counts the TV Time Fatos, and removing the import takes them', async () => {
    const fixture = useFixture()
    const { file } = await importZip(
      fixture,
      LIBERATOR_ZIP,
      'vera',
      'tv-time-export.zip',
    )
    const report = await fixture.ok(personImports('vera'))
    expect(report.imports).toEqual([
      {
        kind: 'tvtime',
        file,
        date: '2026-11-20',
        original: 'tv-time-export.zip',
      },
    ])
    expect(report.tvtime).toEqual({
      ratings: 2,
      seen: 3,
      stated: 0,
      watchlist: 1,
    })
    // By film, as the notice counts (#274): the rated films are seen too.
    expect(report.films.tvtime).toEqual({ rated: 2, seen: 1, watchlist: 1 })
    // What the notice said was left out stays on the page (#348).
    expect(report.leftOut.tvtime).toEqual([
      { name: 'Fora do Catálogo', year: null, id: 'tt9099999' },
    ])

    const removed = await fixture.ok(removeImport({ file, author: AUTHOR }))
    // O Vale Calado, a Série de TV on her list (#517), goes too.
    expect(removed.removedFacts).toEqual({
      ratings: 2,
      seen: 3,
      stated: 0,
      watchlist: 2,
    })
    expect((await veraFacts(fixture)).flat()).toEqual([])
  })
})

describe('importTvTime', () => {
  test.each([
    [
      'a ZIP with neither backup',
      zipOf([['notas.csv', 'x']]),
      'backup.zip: o ZIP não tem o tracking-prod-records.csv do export do TV Time nem o movies.json do TV Time Liberator',
    ],
    [
      'records without their columns',
      zipOf([['tracking-prod-records.csv', 'uuid,type\nx,watch\n']]),
      'backup.zip: tracking-prod-records.csv sem as colunas uuid, type, entity_type, alpha_range_key, release_date, created_at e watch_date_range_key',
    ],
    [
      'a movies.json that is not JSON',
      zipOf([['movies.json', '[{']]),
      'backup.zip: movies.json não é um JSON válido',
    ],
    [
      'a movies.json that is not a list',
      zipOf([['movies.json', '{}']]),
      'backup.zip: movies.json não é uma lista de filmes',
    ],
    [
      'a ratings file without its columns',
      zipOf([
        [
          'tracking-prod-records.csv',
          'uuid,type,entity_type,alpha_range_key,release_date,created_at,watch_date_range_key\n',
        ],
        ['ratings-live-votes.csv', 'uuid\nx\n'],
      ]),
      'backup.zip: ratings-live-votes.csv sem as colunas uuid e vote_key',
    ],
    [
      'records not in UTF-8',
      zipOf([['tracking-prod-records.csv', new Uint8Array([0x75, 0xff])]]),
      'backup.zip: tracking-prod-records.csv não está em UTF-8',
    ],
    [
      'bytes that are not a ZIP',
      new TextEncoder().encode('uuid,type\n'),
      'backup.zip: não é um ZIP',
    ],
  ])('%s is invalid_file', async (_, content, message) => {
    const fixture = useFixture()
    expect(
      (
        await fixture.run(
          importTvTime({
            person: 'vera',
            original: 'backup.zip',
            content,
            author: AUTHOR,
          }),
        )
      ).output,
    ).toEqual({ error: { code: 'invalid_file', message } })
  })
})

describe('exportSource', () => {
  test('either TV Time backup is tvtime', () => {
    expect(exportSource(GDPR_ZIP)).toBe('tvtime')
    expect(exportSource(LIBERATOR_ZIP)).toBe('tvtime')
  })
})

// Tvtime shows

// The Séries de TV of a TV Time backup (#517): TV Time names a show by its
// TheTVDB id, so the import places it by the Liberator's IMDb id, Wikidata's
// P4835 (the fixture's metadados_wikidata.csv has Vila Serena and Estação
// Norte) or TMDB's /find (O Vale Calado, recorded); Série Perdida stays out.
// Episodes go into the episode history of #513 by show, season and number;
// a show followed and not started is on her watchlist. The backups are in
// tests/fixture/tvtime (see the LEIAME); Vera already has two episodes of
// Estação Norte by hand.

const VILA = 'tt9050701'
const VALE = 'tt9050702'
const ESTACAO = 'tt9050703'

const tvtimeShowsImportZip = (
  fixture: Fixture,
  content: Uint8Array,
  original = 'gdpr-data.zip',
) =>
  fixture.ok(
    importTvTime({ person: 'vera', original, content, author: AUTHOR }),
    TMDB_ON,
  )

const history = (fixture: Fixture) =>
  query(
    fixture,
    `SELECT episodio_id, data, fonte, nota FROM episodios_vistos
     WHERE pessoa = 'vera' ORDER BY episodio_id`,
  )

const showFacts = (fixture: Fixture) =>
  Promise.all([
    query(
      fixture,
      `SELECT filme_id, nota, data, fonte, substr(fato_id, 1, instr(fato_id, ':')) FROM notas
       WHERE pessoa = 'vera' AND filme_id LIKE 'tt90507%' ORDER BY filme_id`,
    ),
    query(
      fixture,
      `SELECT filme_id, data, fonte FROM watchlist
       WHERE pessoa = 'vera' AND filme_id LIKE 'tt90507%' ORDER BY filme_id`,
    ),
  ])

const progressOf = async (fixture: Fixture) => {
  const read = await fixture.ok(progress({ person: 'vera' }))
  return {
    shows: read.shows.map((s) => [s.show, s.last.code, s.next.code]),
    finished: read.finished.map((s) => [s.show, s.last.code]),
  }
}

// importTvTime with Séries de TV, the GDPR export:
test('gives the episode history, the derived Nota, the progress and the show watchlist', async () => {
  const fixture = useFixture()
  const report = await tvtimeShowsImportZip(fixture, GDPR_ZIP)

  // The films count as before: the shows are apart.
  expect(report.newFacts).toEqual({
    ratings: 3,
    seen: 4,
    stated: 0,
    watchlist: 1,
  })
  expect(report.newShowFacts).toEqual({ watchlist: 1 })
  expect(report.shows).toEqual({
    resolved: 3,
    unresolved: [{ name: 'Série Perdida', tvdb: '399999' }],
  })
  expect(report.episodes).toEqual({
    new: 5,
    rated: 3,
    unresolved: [
      { show: 'Vila Serena', tvdb: '390701', season: 4, number: 1 },
      { show: 'Série Perdida', tvdb: '399999', season: 1, number: 1 },
    ],
  })

  expect(await history(fixture)).toEqual([
    // Watched again in 2023: one Fato, at the first watch. "ok" is 6.
    ['tt9050711', '2021-02-04', 'TV Time de Vera', 6],
    ['tt9050712', '2021-02-05', 'TV Time de Vera', 8],
    // Its numbers only under season_number and episode_number.
    ['tt9050713', '2021-03-01', 'TV Time de Vera', 10],
    // The special, by season 0.
    ['tt9050716', '2021-12-25', 'TV Time de Vera', null],
    // Her own line and rating stay.
    ['tt9050731', '2026-10-02', 'conversa com o Dono', 7],
    ['tt9050732', '2026-10-03', 'conversa com o Dono', null],
    ['tt9050733', '2024-05-03', 'TV Time de Vera', null],
  ])
  // TV Time never rated a show: Vila Serena's Nota is the median of 6, 8
  // and 10, at the latest rating.
  expect(await showFacts(fixture)).toEqual([
    [[VILA, 4, '2021-03-01', 'TV Time de Vera', 'notas_de_episodios:']],
    [[VALE, '2024-02-10', 'TV Time de Vera']],
  ])
  expect(await progressOf(fixture)).toEqual({
    shows: [[VILA, 'T2E1', 'T2E2']],
    finished: [[ESTACAO, 'T2E1']],
  })
})

test('the same backup again adds no Fato, and a reload keeps the show watchlist', async () => {
  const fixture = useFixture()
  await tvtimeShowsImportZip(fixture, GDPR_ZIP)
  const episodes = await history(fixture)
  const facts = await showFacts(fixture)

  const again = await tvtimeShowsImportZip(fixture, GDPR_ZIP, 'outro.zip')
  expect(again.newFile).toBe(false)
  expect(again.newShowFacts).toEqual({ watchlist: 0 })
  expect(again.episodes).toMatchObject({ new: 0, rated: 0 })
  expect(await history(fixture)).toEqual(episodes)
  expect(await showFacts(fixture)).toEqual(facts)

  // Offline: the kept copy has the show's tconst.
  await fixture.ok(reloadData)
  expect(await showFacts(fixture)).toEqual(facts)
})

test('keeps the episode rows and the follows without the account', async () => {
  const fixture = useFixture()
  const report = await tvtimeShowsImportZip(fixture, GDPR_ZIP)

  const zip = new Zip(fixture.docs.bytes(report.file))
  expect(zip.names()).toEqual([
    'gdpr-data/ratings-live-votes.csv',
    'gdpr-data/tracking-prod-records-v2.csv',
    'gdpr-data/tracking-prod-records.csv',
  ])
  const text = (name: string) => zip.read(name).toString('utf8')
  const records = text('gdpr-data/tracking-prod-records-v2.csv')
  expect(records.split('\r\n').slice(0, 3)).toEqual([
    'kind,s_id,imdb,series_name,s_no,ep_no,ep_id,is_special,created_at,followed_at,is_for_later,is_followed,is_archived',
    'watch-episode,390701,tt9050701,Vila Serena,1,1,8701,,2021-02-04 22:11:37,,,,',
    'watch-episode,390701,tt9050701,Vila Serena,1,2,8702,,2021-02-05 21:00:00,,,,',
  ])
  expect(records).toContain(
    'user-series,390702,tt9050702,O Vale Calado,,,,,2024-02-10 09:00:00,2024-02-10 09:00:00,true,true,false',
  )
  expect(records).toContain(
    'watch-episode,399999,,Série Perdida,1,1,8991,,2022-01-01 20:00:00,,,,',
  )
  expect(text('gdpr-data/ratings-live-votes.csv')).toContain(
    '\r\n,8701,stars_wording_scalev2-28\r\n',
  )
  const all = zip.names().map(text).join('\n')
  for (const decoy of ['CONTA-NAO-LER', 'tracking-stats', 'user_id', '4242'])
    expect(all).not.toContain(decoy)
})

test('removing the import takes the show watchlist and keeps the history', async () => {
  const fixture = useFixture()
  const { file } = await tvtimeShowsImportZip(fixture, GDPR_ZIP)
  const episodes = await history(fixture)

  await fixture.ok(removeImport({ file, author: AUTHOR }))
  expect(await history(fixture)).toEqual(episodes)
  expect((await showFacts(fixture))[1]).toEqual([])
  // Films only on the imports page.
  expect((await fixture.ok(personImports('vera'))).tvtime).toEqual({
    ratings: 0,
    seen: 0,
    stated: 0,
    watchlist: 0,
  })
})

// importTvTime with Séries de TV, the Liberator export:
test('places the shows by IMDb id, P4835 and TMDB, and an episode with no day is sem data', async () => {
  const fixture = useFixture()
  const report = await tvtimeShowsImportZip(
    fixture,
    LIBERATOR_ZIP,
    'tv-time.zip',
  )

  expect(report.shows).toEqual({
    resolved: 3,
    unresolved: [{ name: 'Série Perdida', tvdb: '399999' }],
  })
  expect(report.episodes).toEqual({
    new: 3,
    rated: 3,
    unresolved: [
      { show: 'Série Perdida', tvdb: '399999', season: 1, number: 1 },
    ],
  })
  expect(await history(fixture)).toEqual([
    // By its own IMDb id.
    ['tt9050711', '2022-01-20', 'TV Time de Vera', 8],
    // No watched_at: the day of the import.
    ['tt9050712', '2026-11-20', 'TV Time de Vera', 6],
    ['tt9050731', '2026-10-02', 'conversa com o Dono', 7],
    ['tt9050732', '2026-10-03', 'conversa com o Dono', null],
    ['tt9050733', '2024-05-03', 'TV Time de Vera', 10],
  ])
  const file = fixture.docs.read('episodes/vera.md')
  expect(file).toContain(
    '- 2026-11-20 · TV Time de Vera · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data · nota 6\n',
  )
  // Not started yet: on her watchlist, from the day she followed it.
  expect((await showFacts(fixture))[1]).toEqual([
    [VALE, '2024-02-10', 'TV Time de Vera'],
  ])

  const kept = new Zip(fixture.docs.bytes(report.file))
  expect(kept.names()).toEqual(['movies.json', 'shows.json'])
  const shows = kept.read('shows.json').toString('utf8')
  expect(shows).not.toContain('CONTA-NAO-LER')
  expect((JSON.parse(shows) as unknown[])[2]).toEqual({
    imdb: VALE,
    id: { tvdb: 390702, imdb: '-1' },
    title: 'O Vale Calado',
    status: 'not_started_yet',
    created_at: '2024-02-10T09:00:00Z',
    seasons: [
      {
        number: 1,
        episodes: [
          {
            id: { tvdb: 8721, imdb: '-1' },
            number: 1,
            special: false,
            is_watched: false,
            watched_at: null,
            rating: null,
          },
        ],
      },
    ],
  })
})

test('shows.json alone is a backup', async () => {
  const fixture = useFixture()
  const report = await tvtimeShowsImportZip(
    fixture,
    zipOf([['shows.json', readFileSync(join(TVTIME, 'liberator/shows.json'))]]),
    'tv-time.zip',
  )
  expect(report.episodes.new).toBe(3)
  expect(report.newFacts).toEqual({
    ratings: 0,
    seen: 0,
    stated: 0,
    watchlist: 0,
  })
})

test('a shows.json that is not a list is invalid_file', async () => {
  const fixture = useFixture()
  expect(
    (
      await fixture.run(
        importTvTime({
          person: 'vera',
          original: 'backup.zip',
          content: zipOf([['shows.json', '{}']]),
          author: AUTHOR,
        }),
      )
    ).output,
  ).toEqual({
    error: {
      code: 'invalid_file',
      message: 'backup.zip: shows.json não é uma lista de séries',
    },
  })
})

// importTvTime with Séries de TV, rows the readers leave out or fall back on:
test('a Liberator show whose IMDb id is a film falls back to P4835, and an episode to its season and number', async () => {
  const fixture = useFixture()
  const shows = [
    // Not a show: no ids.
    42,
    {
      // A film's tconst: Vila Serena by P4835, its TheTVDB id as text.
      id: { tvdb: '390701', imdb: 'tt9000104' },
      title: '  ',
      seasons: [
        {
          number: 1,
          episodes: [
            // O Vale Calado's episode: by S1E2 under Vila Serena instead.
            {
              id: { imdb: 'tt9050721' },
              number: 2,
              is_watched: true,
              watched_at: '2022-01-20 21:00:00',
              rating: 11,
            },
            // Again with no day: the first day stays, and its rating counts.
            {
              id: {},
              number: 2,
              is_watched: true,
              watched_at: null,
              rating: 4,
            },
            {
              id: {},
              number: 'x',
              is_watched: true,
              watched_at: '2022-02-01',
              rating: 5,
            },
          ],
        },
      ],
    },
    // No seasons and no day it was added: neither episodes nor the list.
    { id: { imdb: 'tt9050703' }, title: 'Estação Norte', seasons: 'nada' },
    {
      id: { tvdb: 390702 },
      title: 'O Vale Calado',
      status: 'not_started_yet',
      created_at: 'ontem',
    },
    // A film's tconst and no TheTVDB id: nothing else to ask.
    {
      id: { imdb: 'tt9000104' },
      title: 'As Horas Lentas',
      seasons: [{ number: 1, episodes: [{ number: 1, is_watched: true }] }],
    },
  ]
  const report = await tvtimeShowsImportZip(
    fixture,
    zipOf([['shows.json', JSON.stringify(shows)]]),
    'tv-time.zip',
  )

  expect(report.shows).toEqual({
    resolved: 1,
    unresolved: [{ name: 'As Horas Lentas', tvdb: null }],
  })
  expect(report.episodes).toEqual({
    new: 1,
    rated: 1,
    unresolved: [
      { show: null, tvdb: '390701', season: 1, number: null },
      { show: 'As Horas Lentas', tvdb: null, season: 1, number: 1 },
    ],
  })
  expect(await history(fixture)).toContainEqual([
    'tt9050712',
    '2022-01-20',
    'TV Time de Vera',
    4,
  ])
  expect((await showFacts(fixture))[1]).toEqual([])
})

test('GDPR rows with no day, a bad season or no show id, in the kept columns', async () => {
  const fixture = useFixture()
  const v2 = [
    'kind,s_id,imdb,series_name,s_no,ep_no,ep_id,created_at,followed_at,is_for_later,is_followed,is_archived',
    // No day: left out.
    'watch-episode,390701,,Vila Serena,1,1,8701,nunca,,,,',
    // A season that is not a number: not placed.
    'watch-episode,390701,,Vila Serena,x,2,8702,2021-02-05 21:00:00,,,,',
    // No TheTVDB id, but the kept copy's tconst.
    'watch-episode,abc,tt9050703,Estação Norte,2,1,8733,2024-05-03 21:00:00,,,,',
    // No TheTVDB id and no tconst.
    'watch-episode,,,Sem Nome,1,1,8001,2024-05-04 21:00:00,,,,',
    // Nothing names the show.
    'watch-episode,,,,1,1,8002,2024-05-04 21:00:00,,,,',
    // Followed with no day, and archived: not on the list.
    'user-series,390702,,O Vale Calado,,,,,,true,true,false',
    'user-series,390702,,O Vale Calado,,,,2024-02-10 09:00:00,,false,true,true',
    'tracking-stats,,,,,,,2026-07-01 12:00:00,,,,',
  ].join('\n')
  // An older ratings file, films only, and a level TV Time does not have.
  const ratings = [
    'uuid,vote_key',
    'x,stars_wording_scalev2-99',
    'y,outra-coisa',
  ].join('\n')
  const report = await tvtimeShowsImportZip(
    fixture,
    zipOf([
      ['gdpr-data/ratings-live-votes.csv', ratings],
      ['gdpr-data/tracking-prod-records-v2.csv', v2],
    ]),
  )

  expect(report.shows).toEqual({
    resolved: 2,
    unresolved: [
      { name: 'Sem Nome', tvdb: null },
      { name: null, tvdb: null },
    ],
  })
  expect(report.episodes).toEqual({
    new: 1,
    rated: 0,
    unresolved: [
      { show: 'Vila Serena', tvdb: '390701', season: null, number: 2 },
      { show: 'Sem Nome', tvdb: null, season: 1, number: 1 },
      { show: null, tvdb: null, season: 1, number: 1 },
    ],
  })
  expect(await history(fixture)).toContainEqual([
    'tt9050733',
    '2024-05-03',
    'TV Time de Vera',
    null,
  ])
  expect((await showFacts(fixture))[1]).toEqual([])
})

test.each([
  [
    'no s_id',
    'tracking-prod-records-v2.csv',
    'key,created_at\nx,2021-01-01\n',
    'tracking-prod-records-v2.csv sem as colunas key e s_id',
  ],
  [
    'nothing',
    'tracking-prod-records-v2.csv',
    '',
    'tracking-prod-records-v2.csv sem as colunas key e s_id',
  ],
  [
    'nothing',
    'ratings-live-votes.csv',
    '',
    'ratings-live-votes.csv sem as colunas uuid e vote_key',
  ],
])('a GDPR file with %s is invalid_file', async (_, file, content, message) => {
  const fixture = useFixture()
  const members: [string, string][] = [[file, content]]
  if (file !== 'tracking-prod-records-v2.csv')
    members.push(['tracking-prod-records-v2.csv', 'key,s_id\n'])
  expect(
    (
      await fixture.run(
        importTvTime({
          person: 'vera',
          original: 'backup.zip',
          content: zipOf(members),
          author: AUTHOR,
        }),
      )
    ).output,
  ).toEqual({
    error: { code: 'invalid_file', message: `backup.zip: ${message}` },
  })
})

// Tvtime app export

// TV Time's own "export my data" (#796, research #508): `tvtime-movies.csv`,
// `tvtime-series.csv` and `tvtime-series-episodes.csv`, or the same data as
// JSON in the Liberator's shape, zipped or alone. The fixture's
// tests/fixture/tvtime/app-export holds the Liberator backup's films and
// shows (see the LEIAME), with no rating: the in-app export has none.

const files = (folder: string) =>
  readdirSync(join(TVTIME, folder))
    .sort()
    .map((file) => [file, readFileSync(join(TVTIME, folder, file))] as const)

const APP_ZIP = zipOf(files('app-export').map(([f, c]) => [`export/${f}`, c]))
const TVTIME_APP_EXPORT_LIBERATOR_ZIP = zipOf(files('liberator'))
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

// importTvTime, the app export:
test('gives what the Liberator backup of the same account gives, without ratings', async () => {
  const liberator = useFixture()
  const fromLiberator = await importFile(
    liberator,
    'tv-time-export.zip',
    TVTIME_APP_EXPORT_LIBERATOR_ZIP,
  )
  const app = useFixture()
  const report = await importFile(app, 'tvtime-export.zip', APP_ZIP)

  expect(await imported(app)).toEqual(withoutRatings(await imported(liberator)))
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

// importTvTime, the app export again and kept:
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

  const kept = new Zip(fixture.docs.bytes(report.file))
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

// importTvTime, the app export in other shapes:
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

// exportSource, the app export:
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

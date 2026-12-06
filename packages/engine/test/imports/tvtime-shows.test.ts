// The Séries de TV of a TV Time backup (#517): TV Time names a show by its
// TheTVDB id, so the import places it by the Liberator's IMDb id, Wikidata's
// P4835 (the fixture's metadados_wikidata.csv has Vila Serena and Estação
// Norte) or TMDB's /find (O Vale Calado, recorded); Série Perdida stays out.
// Episodes go into the episode history of #513 by show, season and number;
// a show followed and not started is on her watchlist. The backups are in
// tests/fixture/tvtime (see the LEIAME); Vera already has two episodes of
// Estação Norte by hand.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  importTvTime,
  personImports,
  progress,
  reloadData,
  removeImport,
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
const VILA = 'tt9050701'
const VALE = 'tt9050702'
const ESTACAO = 'tt9050703'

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

const importZip = (
  fixture: Fixture,
  content: Uint8Array,
  original = 'gdpr-data.zip',
) =>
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

describe('importTvTime with Séries de TV, the GDPR export', () => {
  test('gives the episode history, the derived Nota, the progress and the show watchlist', async () => {
    const fixture = useFixture()
    const report = await importZip(fixture, GDPR_ZIP)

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
    await importZip(fixture, GDPR_ZIP)
    const episodes = await history(fixture)
    const facts = await showFacts(fixture)

    const again = await importZip(fixture, GDPR_ZIP, 'outro.zip')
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
    const report = await importZip(fixture, GDPR_ZIP)

    const zip = new Zip(readFileSync(join(fixture.data, report.file)))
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
    const { file } = await importZip(fixture, GDPR_ZIP)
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
})

describe('importTvTime with Séries de TV, the Liberator export', () => {
  test('places the shows by IMDb id, P4835 and TMDB, and an episode with no day is sem data', async () => {
    const fixture = useFixture()
    const report = await importZip(fixture, LIBERATOR_ZIP, 'tv-time.zip')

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
    const file = readFileSync(join(fixture.data, 'episodes/vera.md'), 'utf8')
    expect(file).toContain(
      '- 2026-11-20 · TV Time de Vera · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data · nota 6\n',
    )
    // Not started yet: on her watchlist, from the day she followed it.
    expect((await showFacts(fixture))[1]).toEqual([
      [VALE, '2024-02-10', 'TV Time de Vera'],
    ])

    const kept = new Zip(readFileSync(join(fixture.data, report.file)))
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
    const report = await importZip(
      fixture,
      zipOf([
        ['shows.json', readFileSync(join(TVTIME, 'liberator/shows.json'))],
      ]),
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
})

describe('importTvTime with Séries de TV, rows the readers leave out or fall back on', () => {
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
    const report = await importZip(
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
    const report = await importZip(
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
  ])(
    'a GDPR file with %s is invalid_file',
    async (_, file, content, message) => {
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
    },
  )
})

// The Séries de TV of a Trakt export (#514): show Notas and the show
// watchlist load as Trakt Fatos, the episodes go into the episode history
// of #513. Teo's export is tests/fixture/trakt/ (see the LEIAME).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  importTrakt,
  markEpisodes,
  progress,
  reloadTrakt,
  removeImport,
  Sqlite,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from './zip.ts'

const TRAKT = join(ROOT, 'tests/fixture/trakt')
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const VILA = 'tt9050701'
const VALE = 'tt9050702'

const SHOW_FILES = [
  'ratings-movies.json',
  'watched-history-1.json',
  'watched-history-2.json',
  'ratings-shows.json',
  'ratings-episodes.json',
  'watchlist-shows.json',
]

const zipOfFiles = (names: readonly string[]) =>
  zipOf(
    names.map(
      (name) =>
        [`trakt-export/${name}`, readFileSync(join(TRAKT, name))] as const,
    ),
  )

const importZip = (content: Uint8Array) =>
  importTrakt({ person: 'teo', original: 'trakt.zip', content, author: AUTHOR })

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
  )

const showNotas = (fixture: Fixture) =>
  query(
    fixture,
    `SELECT filme_id, nota, data, fonte, substr(fato_id, 1, instr(fato_id, ':')) FROM notas
     WHERE pessoa = 'teo' AND filme_id LIKE 'tt90507%' ORDER BY filme_id`,
  )

const history = (fixture: Fixture) =>
  query(
    fixture,
    `SELECT episodio_id, data, fonte, nota FROM episodios_vistos
     WHERE pessoa = 'teo' ORDER BY episodio_id`,
  )

describe('importTrakt with Séries de TV', () => {
  test('gives the show Notas, the episode history and the show watchlist', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(importZip(zipOfFiles(SHOW_FILES)))

    // The films count as before, apart from the shows and the episodes.
    expect(report.newFacts).toEqual({ ratings: 2, seen: 1, watchlist: 0 })
    expect(report.newShowFacts).toEqual({ ratings: 1, watchlist: 1 })
    expect(report.shows).toEqual({
      resolved: 2,
      unresolved: [
        { name: 'Série Perdida', imdb: 'tt9999901', tmdb: '90599', trakt: 62 },
      ],
    })
    expect(report.episodes).toEqual({
      new: 5,
      rated: 4,
      unresolved: [
        {
          show: 'A Longa Série',
          showImdb: null,
          season: 1,
          number: 1,
          imdb: null,
        },
      ],
    })

    // Vila Serena's own Nota; O Vale Calado's is derived: the median of 8,
    // 6 and 10, at the latest rating.
    expect(await showNotas(fixture)).toEqual([
      [VILA, 4.5, '2025-03-10', 'Trakt de Teo', 'trakt:'],
      [VALE, 4, '2025-04-03', 'Trakt de Teo', 'notas_de_episodios:'],
    ])
    // T1E1 of Vila Serena, watched twice, is one Fato at the first watch.
    expect(await history(fixture)).toEqual([
      ['tt9050711', '2025-03-01', 'Trakt de Teo', 7],
      ['tt9050712', '2025-03-02', 'Trakt de Teo', null],
      ['tt9050721', '2025-04-01', 'Trakt de Teo', 8],
      ['tt9050722', '2025-04-02', 'Trakt de Teo', 6],
      ['tt9050723', '2025-04-03', 'Trakt de Teo', 10],
    ])
    expect(
      await query(
        fixture,
        "SELECT filme_id, data, fonte FROM watchlist WHERE pessoa = 'teo'",
      ),
    ).toEqual([['tt9050703', '2025-06-01', 'Trakt de Teo']])
    // O Vale Calado is over; Vila Serena goes on at T2E1.
    const shows = (await fixture.ok(progress({ person: 'teo' }))).shows
    expect(shows.map((s) => [s.show, s.last.code, s.next.code])).toEqual([
      [VILA, 'T1E2', 'T2E1'],
    ])
    const file = readFileSync(join(fixture.data, 'episodes/teo.md'), 'utf8')
    expect(file).toContain(
      '- 2025-03-02 · Trakt de Teo · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712)\n',
    )
  })

  test('importing the same ZIP again adds no Fato, and a rebuild keeps them', async () => {
    const fixture = useFixture()
    const zip = zipOfFiles(SHOW_FILES)
    await fixture.ok(importZip(zip))
    const notas = await showNotas(fixture)
    const episodes = await history(fixture)

    const again = await fixture.ok(importZip(zip))
    expect(again.newFile).toBe(false)
    expect(again.newShowFacts).toEqual({ ratings: 0, watchlist: 0 })
    expect(again.episodes).toMatchObject({ new: 0, rated: 0 })
    expect(await history(fixture)).toEqual(episodes)

    await fixture.ok(reloadTrakt)
    expect(await showNotas(fixture)).toEqual(notas)
  })

  test('a rating given by hand stays; removing the export keeps the history', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({
        person: 'teo',
        show: VILA,
        episodes: ['tt9050711'],
        date: '2025-01-01',
        rating: 3,
      }),
    )
    const report = await fixture.ok(importZip(zipOfFiles(SHOW_FILES)))
    expect(report.episodes).toMatchObject({ new: 4, rated: 3 })
    expect((await history(fixture))[0]).toEqual([
      'tt9050711',
      '2025-01-01',
      'conversa com o Dono',
      3,
    ])

    await fixture.ok(
      removeImport({ person: 'teo', file: report.file, author: AUTHOR }),
    )
    expect(await history(fixture)).toHaveLength(5)
    // Vila Serena's Trakt Nota left; its 1 rated episode gives no Nota.
    expect(await showNotas(fixture)).toEqual([
      [VALE, 4, '2025-04-03', 'Trakt de Teo', 'notas_de_episodios:'],
    ])
  })

  test('the watched-shows summary counts when there is no history', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(
      importZip(zipOfFiles(['watched-shows.json'])),
    )
    expect(report.episodes).toEqual({ new: 2, rated: 0, unresolved: [] })
    expect(await history(fixture)).toEqual([
      ['tt9050711', '2025-03-01', 'Trakt de Teo', null],
      ['tt9050712', '2025-03-02', 'Trakt de Teo', null],
    ])
  })

  test('a broken show or episode item is skipped, not refused', async () => {
    const fixture = useFixture()
    const show = { title: 'Vila Serena', ids: { imdb: VILA } }
    const episode = { season: 1, number: 1, ids: { imdb: 'tt9050711' } }
    const zip = zipOf([
      [
        'history.json',
        JSON.stringify([
          { watched_at: '2025-03-01T22:00:00Z', type: 'show', show },
          { watched_at: 'ontem', type: 'episode', episode, show },
          { watched_at: '2025-03-02T22:00:00Z', type: 'episode', show },
        ]),
      ],
      [
        'ratings.json',
        JSON.stringify([
          { rated_at: '2025-03-01T22:00:00Z', rating: 11, type: 'show', show },
          {
            rated_at: '2025-03-01T22:00:00Z',
            rating: 8,
            type: 'episode',
            episode,
          },
        ]),
      ],
      [
        'watchlist.json',
        JSON.stringify([
          { listed_at: '2025-03-01T22:00:00Z', type: 'episode', episode, show },
        ]),
      ],
    ])
    const report = await fixture.ok(importZip(zip))
    expect(report.shows.resolved).toBe(0)
    expect(report.episodes).toEqual({ new: 0, rated: 0, unresolved: [] })
  })
})

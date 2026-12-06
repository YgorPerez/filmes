// The Séries de TV of a Trakt profile read by the API (#515): the show
// Notas, the show watchlist and the episode history, kept in the
// `trakt-api` snapshot and loaded as the ZIP's (#514), so the same episode
// is one Fato. Trakt answers from tests/fixture/gravacoes/trakt: Teo's
// profile has the shows of his Raw Export (see the LEIAME).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  importTrakt,
  makeEngine,
  progress,
  reloadTrakt,
  Sqlite,
  syncTrakt,
  type Engine,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from './zip.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TRAKT = join(ROOT, 'tests/fixture/trakt')
const VILA = 'tt9050701'
const VALE = 'tt9050702'
const SHOWS_FAILED =
  'As séries do Trakt de Teo não vieram (o Trakt não respondeu: HTTP 503); ficou o que já estava.'

const withTrakt = (fixture: Fixture): Engine =>
  makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken: async () => null } },
  )

const sync = (fixture: Fixture, user: string) =>
  Effect.runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() => withTrakt(fixture)),
      (engine) =>
        Effect.promise(() =>
          engine.run(syncTrakt({ person: 'teo', user, author: AUTHOR })),
        ),
      (engine) => Effect.promise(() => engine.dispose()),
    ),
  )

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

const showWatchlist = (fixture: Fixture) =>
  query(
    fixture,
    "SELECT filme_id, data FROM watchlist WHERE pessoa = 'teo' AND filme_id LIKE 'tt90507%'",
  )

const EPISODES = [
  ['tt9050711', '2025-03-01', 'Trakt de Teo', 7],
  ['tt9050712', '2025-03-02', 'Trakt de Teo', null],
  ['tt9050721', '2025-04-01', 'Trakt de Teo', 8],
  ['tt9050722', '2025-04-02', 'Trakt de Teo', 6],
  ['tt9050723', '2025-04-03', 'Trakt de Teo', 10],
]

describe('syncTrakt with Séries de TV', () => {
  test('brings the show Notas, the show watchlist and the episode history', async () => {
    const fixture = useFixture()
    const synced = await sync(fixture, 'teo_trakt')
    expect(synced).toMatchObject({
      exitCode: 0,
      output: {
        newFacts: { ratings: 2, seen: 1, watchlist: 0 },
        newShowFacts: { ratings: 1, watchlist: 1 },
        shows: { resolved: 2 },
        episodes: { new: 5, rated: 4, unresolved: [] },
      },
    })
    expect(synced.output).not.toHaveProperty('warnings')
    expect(await showNotas(fixture)).toEqual([
      [VILA, 4.5, '2025-03-10', 'Trakt de Teo', 'trakt:'],
      [VALE, 4, '2025-04-03', 'Trakt de Teo', 'notas_de_episodios:'],
    ])
    expect(await history(fixture)).toEqual(EPISODES)
    expect(await showWatchlist(fixture)).toEqual([['tt9050703', '2025-06-01']])
    const shows = (await fixture.ok(progress({ person: 'teo' }))).shows
    expect(shows.map((s) => [s.show, s.next.code])).toEqual([[VILA, 'T2E1']])

    // Read again: nothing new; a rebuild keeps the show Notas.
    const again = await sync(fixture, 'teo_trakt')
    expect(again).toMatchObject({
      output: {
        newFile: false,
        newShowFacts: { ratings: 0, watchlist: 0 },
        episodes: { new: 0, rated: 0 },
      },
    })
    await fixture.ok(reloadTrakt)
    expect(await showNotas(fixture)).toHaveLength(2)
    expect(await showWatchlist(fixture)).toHaveLength(1)
  })

  test('a later ZIP with the same shows and episodes adds no Fato', async () => {
    const fixture = useFixture()
    await sync(fixture, 'teo_trakt')
    const notas = await showNotas(fixture)
    const zip = zipOf(
      [
        'ratings-movies.json',
        'watched-history-1.json',
        'watched-history-2.json',
        'ratings-shows.json',
        'ratings-episodes.json',
        'watchlist-shows.json',
      ].map(
        (name) =>
          [`trakt-export/${name}`, readFileSync(join(TRAKT, name))] as const,
      ),
    )
    const imported = await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zip,
        author: AUTHOR,
      }),
    )
    expect(imported.newShowFacts).toEqual({ ratings: 0, watchlist: 0 })
    expect(imported.episodes).toMatchObject({ new: 0, rated: 0 })
    expect(imported.newFacts).toEqual({ ratings: 0, seen: 0, watchlist: 0 })
    expect(await showNotas(fixture)).toEqual(notas)
    expect(await history(fixture)).toEqual(EPISODES)
  })

  test('a failing episode endpoint is a warning: the films load, the shows stay as they were', async () => {
    const fixture = useFixture()
    const failed = await sync(fixture, 'teo_sem_episodios')
    expect(failed).toMatchObject({
      exitCode: 0,
      output: {
        newFacts: { ratings: 2, seen: 1, watchlist: 0 },
        // The show lists that answered still come.
        newShowFacts: { ratings: 1, watchlist: 1 },
        episodes: { new: 4, rated: 4 },
        warnings: [SHOWS_FAILED],
      },
    })
    expect(failed.output).not.toHaveProperty('revoked')
    // Only the rated episodes came; T1E2 of Vila Serena, watched without
    // a rating, waits for the history.
    expect((await history(fixture)).map(([id]) => id)).toEqual([
      'tt9050711',
      'tt9050721',
      'tt9050722',
      'tt9050723',
    ])

    // Read again with the history back: it comes; a later failure keeps
    // the history the snapshot had, so nothing leaves.
    await sync(fixture, 'teo_trakt')
    expect(await history(fixture)).toEqual(EPISODES)
    const notas = await showNotas(fixture)
    const again = await sync(fixture, 'teo_sem_episodios')
    expect(again).toMatchObject({
      output: {
        newShowFacts: { ratings: 0, watchlist: 0 },
        episodes: { new: 0, rated: 0 },
        warnings: [SHOWS_FAILED],
      },
    })
    expect(await showNotas(fixture)).toEqual(notas)
    expect(await history(fixture)).toEqual(EPISODES)
  })
})

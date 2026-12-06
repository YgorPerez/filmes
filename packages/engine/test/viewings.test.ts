// Assistidas and Reprises (ticket #609, map #586): the Já vistos with a
// real watch date, one per Pessoa, film and day, read through `consult`
// from the `assistidas` view.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  consult,
  importLetterboxd,
  importSimkl,
  importTrakt,
  importTvTime,
  personCreate,
  recommendSession,
  recordFeedback,
  type Vars,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { RECORDINGS } from './sources/support.ts'
import { zipOf } from './imports/zip.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

const viewings = async (fixture: Fixture, person: string) =>
  (
    await fixture.ok(
      consult(
        `SELECT coalesce(f.titulo, a.filme_id), a.data, a.reprise
         FROM assistidas a LEFT JOIN filmes f ON f.id = a.filme_id
         WHERE a.pessoa = '${person}' ORDER BY a.data, a.filme_id`,
      ),
    )
  ).rows

const DIARY_HEADER =
  'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

/** Olga's export: a diary with Watched Dates, a Rewatch=Yes line, the same
 * film twice on a day, and films only in watched.csv. */
const olgaExport = () =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        '2024-01-10,O Farol de Areia,2012,https://boxd.it/w1\n' +
        '2024-03-12,Cidade de Vidro,2019,https://boxd.it/w2\n',
    ],
    [
      'diary.csv',
      DIARY_HEADER +
        '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
        '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
        '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n' +
        '2024-04-13,Rio Abaixo,2014,https://boxd.it/d4,,,,2024-04-13\n' +
        '2024-04-14,Rio Abaixo,2014,https://boxd.it/d5,4,,,2024-04-13\n',
    ],
  ])

describe('assistidas', () => {
  test('the Letterboxd diary gives one Assistida per film and day; watched.csv gives none', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: olgaExport(),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    expect(await viewings(fixture, 'olga')).toEqual([
      ['O Farol de Areia', '2024-01-10', 0],
      // Rewatch=Yes, the first viewing she logged of it.
      ['Maré Baixa', '2024-02-11', 1],
      // An earlier Assistida of the same film.
      ['O Farol de Areia', '2024-03-05', 1],
      // Two diary lines on the same day.
      ['Rio Abaixo', '2024-04-13', 0],
    ])
  })

  test("a Session's Filme escolhido is an Assistida on the Session's date", async () => {
    const fixture = useFixture()
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'] }),
      { FILMES_HOJE: '2026-11-20' },
    )
    await fixture.ok(
      recordFeedback({ session: session.id, film: 'tt9000302' }),
      { FILMES_HOJE: '2026-11-21' },
    )

    for (const person of ['bruno', 'teo'])
      expect(await viewings(fixture, person)).toContainEqual([
        'Vento Norte',
        '2026-11-20',
        0,
      ])
  })
  test('Trakt history is an Assistida on watched_at; a Trakt rating is not', async () => {
    const fixture = useFixture()
    const file = (name: string) =>
      readFileSync(join(ROOT, 'tests/fixture/trakt', name))
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zipOf([
          ['ratings-movies.json', file('ratings-movies.json')],
          ['watched-history-1.json', file('watched-history-1.json')],
        ]),
        author: AUTHOR,
      }),
    )

    const rows = await viewings(fixture, 'teo')
    expect(rows).toContainEqual(['O Farol de Areia', '2025-02-03', 0])
    expect(rows.filter(([, day]) => day === '2025-02-05')).toEqual([])
  })

  test('Simkl gives an Assistida only for a film with last_watched_at', async () => {
    const fixture = useFixture()
    const movies = [
      {
        status: 'completed',
        last_watched_at: '2025-03-08T20:00:00Z',
        movie: { title: 'Vento Norte', ids: { imdb: 'tt9000302' } },
      },
      {
        status: 'completed',
        user_rating: 8,
        last_watched_at: '2025-03-09T20:00:00Z',
        user_rated_at: '2025-03-10T20:00:00Z',
        movie: { title: 'O Farol de Areia', ids: { imdb: 'tt9000101' } },
      },
      {
        status: 'completed',
        user_rating: 6,
        user_rated_at: '2025-03-11T20:00:00Z',
        movie: { title: 'x', ids: { imdb: 'tt9000303' } },
      },
    ]
    await fixture.ok(
      importSimkl({
        person: 'vera',
        original: 'SimklBackup.json',
        content: new TextEncoder().encode(
          JSON.stringify({ movies, shows: [], anime: [] }),
        ),
        author: AUTHOR,
      }),
      { FILMES_TMDB_CHAVE: undefined },
    )

    expect(await viewings(fixture, 'vera')).toEqual([
      ['Vento Norte', '2025-03-08', 0],
      ['O Farol de Areia', '2025-03-09', 0],
    ])
  })
  test('TV Time gives an Assistida only for a watch with its watch date', async () => {
    const fixture = useFixture()
    const folder = join(ROOT, 'tests/fixture/tvtime/liberator')
    await fixture.ok(
      importTvTime({
        person: 'vera',
        original: 'tv-time-export.zip',
        content: zipOf(
          readdirSync(folder)
            .sort()
            .map((name) => [name, readFileSync(join(folder, name))] as const),
        ),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    // Pequenos Milagres is watched without watched_at: its day is created_at.
    expect(await viewings(fixture, 'vera')).toEqual([
      ['Rio Abaixo', '2023-06-19', 0],
      ['O Último Bonde', '2025-03-08', 0],
    ])
  })
})

// What the weekly update refuses to publish (#4079), on small SQLite files
// with the tables the checks read, and on the fixture's real database.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vite-plus/test'
import {
  addedFilms,
  checkBuilt,
  checksConfig,
  countsOf,
  vectorFilms,
} from './catalog-checks.ts'
import { ROOT, useFixture } from '../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

const SCHEMA = 76297224

const ids = (from: number, many: number) =>
  Array.from({ length: many }, (_, at) => `tt${from + at}`)
const FILMS = ids(1000, 200)
const SHOWS = ids(5000, 200)
const EPISODES = ids(9000, 400)
const VECTORS = FILMS.slice(0, 100)

type Content = {
  films?: string[]
  shows?: string[]
  episodes?: string[]
  vectors?: string[]
  schema?: number
}

/** A database with these titles, whole and with its foreign keys right. */
function aDatabase({
  films = FILMS,
  shows = SHOWS,
  episodes = EPISODES,
  vectors = VECTORS,
  schema = SCHEMA,
}: Content = {}) {
  const file = join(tempFolder('catalog-checks'), 'filmes.sqlite')
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
  db.exec(`
    PRAGMA user_version = ${schema};
    CREATE TABLE filmes (id TEXT PRIMARY KEY, kind TEXT NOT NULL);
    CREATE TABLE episodios (
      id TEXT PRIMARY KEY, serie_id TEXT NOT NULL REFERENCES filmes(id));
    CREATE TABLE vetores_do_enredo (
      filme_id TEXT PRIMARY KEY REFERENCES filmes(id)) WITHOUT ROWID;
    BEGIN`)
  const add = db.prepare('INSERT INTO filmes VALUES (?, ?)')
  for (const id of films) add.run(id, 'film')
  for (const id of shows) add.run(id, 'show')
  for (const id of episodes)
    db.prepare('INSERT INTO episodios VALUES (?, ?)').run(id, SHOWS[0]!)
  for (const id of vectors)
    db.prepare('INSERT INTO vetores_do_enredo VALUES (?)').run(id)
  db.exec('COMMIT')
  db.close()
  return file
}

const LIVE = { schema: SCHEMA, films: 200, shows: 200, episodes: 400 }

const problemsOf = (
  file: string,
  asked: Partial<Parameters<typeof checkBuilt>[0]> = {},
) =>
  checkBuilt({
    file,
    live: LIVE,
    largestFall: 0.01,
    vectors: VECTORS,
    added: [],
    ...asked,
  }).problems

describe('checkBuilt', () => {
  it('has nothing against a whole database, and gives its counts', () => {
    expect(
      checkBuilt({
        file: aDatabase(),
        live: LIVE,
        largestFall: 0.01,
        vectors: VECTORS,
        added: [FILMS[0]!, SHOWS[0]!],
      }),
    ).toMatchObject({ problems: [], counts: LIVE })
  })

  it('refuses a file with damaged pages, without quoting them', () => {
    const file = aDatabase()
    const bytes = readFileSync(file)
    bytes.fill(0x5a, 4096 * 3, 4096 * 5)
    writeFileSync(file, bytes)

    expect(problemsOf(file)).toEqual([
      'The integrity check of the database fails.',
    ])
  })

  it('refuses a row that points at nothing', () => {
    const file = aDatabase()
    const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
    db.exec("INSERT INTO episodios VALUES ('tt77', 'tt78')")
    db.close()

    expect(problemsOf(file)).toEqual([
      'The foreign keys of the database are broken in episodios.',
    ])
  })

  it("refuses a schema other than the live database's", () => {
    expect(problemsOf(aDatabase({ schema: 5 }))).toEqual([
      `The database has schema 5, and the live one ${SCHEMA}: a database release is pending.`,
    ])
  })

  it.each([
    [
      'films',
      { films: FILMS.slice(3), vectors: [] },
      { vectors: [] },
      197,
      200,
    ],
    ['shows', { shows: SHOWS.slice(0, -3) }, {}, 197, 200],
    ['episodes', { episodes: EPISODES.slice(5) }, {}, 395, 400],
  ] as const)(
    'refuses a fall in %s beyond the tolerance',
    (kind, content, asked, now, before) => {
      expect(
        problemsOf(aDatabase(content as Content), {
          ...asked,
          vectors: 'vectors' in asked ? [] : VECTORS,
        }),
      ).toContain(
        `The ${kind} fell from ${before} to ${now}, more than the 1% that may go.`,
      )
    },
  )

  it('takes a fall as big as the tolerance, and any growth', () => {
    const file = aDatabase({
      shows: SHOWS.slice(0, -2),
      episodes: [...EPISODES, 'tt99999'],
    })
    expect(problemsOf(file)).toEqual([])
  })

  it('refuses a database without the vector of a film it has', () => {
    expect(problemsOf(aDatabase({ vectors: VECTORS.slice(1) }))).toEqual([
      'The database has 99 plot vectors, and the pinned dump has 100 for its films.',
    ])
  })

  it('refuses vectors that lost their films beyond the tolerance', () => {
    const file = aDatabase({ vectors: VECTORS.slice(0, 98) })
    expect(
      problemsOf(file, { vectors: [...VECTORS.slice(0, 98), 'tt1', 'tt2'] }),
    ).toEqual([
      'Only 98 of the 100 plot vectors of the pinned dump have their film in the database.',
    ])
  })

  it('refuses a manifest with no vectors at all', () => {
    expect(problemsOf(aDatabase({ vectors: [] }), { vectors: [] })).toEqual([
      'The manifest pins no plot vectors.',
    ])
  })

  it('refuses a database without a Filme acrescentado, and does not say which', () => {
    expect(problemsOf(aDatabase(), { added: ['tt4242', FILMS[0]!] })).toEqual([
      '1 of the 2 Filmes acrescentados are not in the database.',
    ])
  })

  it('says the numbers of each check, passed or not', () => {
    const { lines } = checkBuilt({
      file: aDatabase({ shows: SHOWS.slice(0, -3) }),
      live: LIVE,
      largestFall: 0.01,
      vectors: VECTORS,
      added: ['tt4242', FILMS[0]!],
    })
    expect(lines).toEqual([
      'integrity: ok',
      'foreign keys: broken in 0 tables',
      `schema: ${SCHEMA}, and ${SCHEMA} live`,
      'films: 200, and 200 live; 1% may go',
      'shows: 197, and 200 live; 1% may go',
      'episodes: 400, and 400 live; 1% may go',
      'plot vectors: 100 in the database, 100 pinned, 100 of them with their film',
      'Filmes acrescentados: 1 of 2',
    ])
  })

  it('says every problem it finds', () => {
    expect(
      problemsOf(aDatabase({ schema: 5, shows: [] }), { added: ['tt4242'] }),
    ).toHaveLength(4)
  })

  it('reads the tables of a database the engine builds', () => {
    const { database } = useFixture()
    const db = new DatabaseSync(database, { readOnly: true })
    const live = countsOf(db)
    db.close()

    expect(live.films).toBeGreaterThan(0)
    expect(live.shows).toBeGreaterThan(0)
    expect(live.episodes).toBeGreaterThan(0)
    expect(
      checkBuilt({
        file: database,
        live,
        largestFall: 0,
        vectors: [],
        added: [],
      }),
    ).toMatchObject({
      problems: ['The manifest pins no plot vectors.'],
      counts: live,
    })
  })
})

describe('what the checks compare with', () => {
  it('reads the films of the vectors dump', () => {
    const file = join(tempFolder('vectors'), 'embeddings.jsonl.gz')
    writeFileSync(
      file,
      gzipSync(
        '{"model":"m","dims":1,"scales":[1],"date":"2026-12-11"}\n{"tconst":"tt1","vector":"AA=="}\n{"tconst":"tt2","vector":"AA=="}\n',
      ),
    )
    expect(vectorFilms(file)).toEqual(['tt1', 'tt2'])
  })

  it('reads the Filmes acrescentados of filmes-dados, or none', () => {
    const data = tempFolder('data')
    expect(addedFilms(data)).toEqual([])
    mkdirSync(join(data, 'catalog'))
    writeFileSync(
      join(data, 'catalog/additions.jsonl'),
      '{"tconst":"tt1","title":"A"}\n{"tconst":"tt2","title":"B"}\n',
    )
    expect(addedFilms(data)).toEqual(['tt1', 'tt2'])
  })

  it("has the tolerance in the repository's config, and refuses one that is no small share", () => {
    expect(checksConfig(join(ROOT, 'config'))).toEqual({ largestFall: 0.005 })
    const config = tempFolder('config')
    for (const wrong of ['{}', '{"largestFall":1}', '{"largestFall":"0.1"}']) {
      writeFileSync(join(config, 'catalog-checks.json'), wrong)
      expect(() => checksConfig(config)).toThrow('largestFall')
    }
  })
})

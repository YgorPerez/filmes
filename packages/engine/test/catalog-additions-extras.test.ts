import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { expect, test, vi } from 'vite-plus/test'
import {
  browseCatalog,
  consult,
  DataStore,
  ENGINE_AUTHOR,
  makeEngine,
  rebuild,
  searchCatalog,
  type Vars,
} from '../src/index.ts'
import { engineUsersDb, onSqlite, useFixture, type Fixture } from './fixture.ts'
import { OFFLINE, RECORDED, releasesOfTheDay } from './sources/support.ts'

// A Título acrescentado keeps its credits and its Brazilian rating with its
// entry on the list (#3808): `db:publish --build` has no TMDB key and a cache
// that never saw the film.

const GUARDIOES = 'tt9200601'
const LIA = { tmdbId: 640060, id: 'tmdb-person-640060', name: 'Lia Cruz' }

const listed = Effect.flatMap(DataStore, (store) => store.keptAdditions)

/** The Fatos of the film's credits and of its rating, as they are served. */
const facts = async (fixture: Fixture, vars: Vars = OFFLINE) =>
  (
    await fixture.ok(
      consult(
        `SELECT 'credit', fato_id, nome, data FROM creditos_tmdb WHERE filme_id = '${GUARDIOES}'
         UNION ALL SELECT 'rating', fato_id, idade, data FROM faixas_etarias WHERE filme_id = '${GUARDIOES}'
         ORDER BY 1, 3`,
      ),
      vars,
    )
  ).rows

/** The machine that builds what is published: the same list, and neither the
 * key nor the answers the app's cache has. */
const elsewhere = (fixture: Fixture): Vars => ({
  ...OFFLINE,
  FILMES_CACHE: `${fixture.root}/another-cache.sqlite`,
})

/** The list as a film of before the change left it. */
const withoutKeptExtras = async (fixture: Fixture) => {
  if (!onSqlite) {
    const path = 'catalog/additions.jsonl'
    const lines = fixture.docs.read(path).trim().split('\n')
    fixture.docs.write(
      path,
      lines
        .map((line) => {
          const entry = JSON.parse(line) as Record<string, unknown>
          return `${JSON.stringify({ ...entry, extras: undefined })}\n`
        })
        .join(''),
    )
    return
  }
  const db = new DatabaseSync(engineUsersDb(fixture))
  db.exec('UPDATE catalog_additions SET extras = NULL')
  db.close()
}

test('a rebuild with no TMDB key keeps the credits and the rating, with the same Fatos', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const joined = await facts(fixture)
  expect(joined).toEqual([
    ['credit', expect.any(String), LIA.name, '2026-11-20'],
    ['rating', expect.any(String), 12, '2026-11-20'],
  ])

  await fixture.ok(rebuild, {
    ...elsewhere(fixture),
    FILMES_HOJE: '2026-12-20',
  })

  expect(await facts(fixture)).toEqual(joined)
  const { people } = await fixture.ok(
    searchCatalog({ query: 'lia cruz', kinds: ['person'] }),
  )
  expect(people.map((person) => person.id)).toContain(LIA.id)
  const { films } = await fixture.ok(
    browseCatalog({ include: { people: [LIA.id] } }),
  )
  expect(films.map((film) => film.id)).toEqual([GUARDIOES])
})

test('a film added before its extras were kept has them once the engine is up', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const joined = await facts(fixture)
  await withoutKeptExtras(fixture)
  // What a rebuild made of it: a title with no credits and no rating.
  await fixture.ok(rebuild, elsewhere(fixture))
  expect(await facts(fixture)).toEqual([])

  const engine = makeEngine({ ...fixture.vars, ...RECORDED })
  try {
    await vi.waitFor(
      async () => {
        const { output } = await engine.run(listed)
        expect(output).toContainEqual(
          expect.objectContaining({
            tconst: GUARDIOES,
            extras: expect.objectContaining({ certificationBr: '12' }),
          }),
        )
      },
      { timeout: 10_000, interval: 50 },
    )
  } finally {
    await engine.dispose()
  }

  expect(await facts(fixture)).toEqual(joined)
  await fixture.ok(rebuild, elsewhere(fixture))
  expect(await facts(fixture)).toEqual(joined)
})

test('a database published without them gets them back from the list, with no TMDB', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const joined = await facts(fixture)
  const db = new DatabaseSync(fixture.database)
  for (const table of ['creditos_tmdb', 'faixas_etarias', 'classificacoes'])
    db.exec(`DELETE FROM ${table} WHERE filme_id = '${GUARDIOES}'`)
  db.close()

  expect(await facts(fixture, elsewhere(fixture))).toEqual(joined)
})

test.skipIf(!onSqlite)(
  'an older users.sqlite takes the columns and keeps every film on its list',
  async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const before = await fixture.ok(listed)
    const db = new DatabaseSync(engineUsersDb(fixture))
    const version = Number(
      db.prepare('PRAGMA user_version').get()?.['user_version'],
    )
    // The Pedidos da Chave do Finder (#4022) and the proven kinds of TV (#4028)
    // came after it, along with the title kind (#4082) and episodes (#4083).
    db.exec('DROP TABLE platform_key_requests; DROP TABLE proven_tv_kinds')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN extras')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN kind')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN episodes')
    db.prepare('DELETE FROM schema_migrations WHERE version >= ?').run(
      version - 4,
    )
    db.exec(`PRAGMA user_version = ${version - 5}`)
    const tables = () =>
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT IN ('schema_migrations') ORDER BY name",
        )
        .all()
        .map(({ name }) => [
          name,
          db.prepare(`SELECT count(*) AS n FROM "${String(name)}"`).get()?.[
            'n'
          ],
        ])
    const rows = tables()

    const after = await fixture.ok(listed, OFFLINE)

    expect(after).toEqual(
      before.map((film) => ({
        ...film,
        kind: 'film',
        extras: null,
        episodes: null,
      })),
    )
    expect(tables()).toEqual(expect.arrayContaining(rows))
    expect(db.prepare('PRAGMA user_version').get()?.['user_version']).toBe(
      version,
    )
    db.close()
  },
)

test.skipIf(!onSqlite)(
  'a users.sqlite already at the version before the shows gains their kind and Episódios',
  async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const before = await fixture.ok(listed)
    const db = new DatabaseSync(engineUsersDb(fixture))
    const version = Number(
      db.prepare('PRAGMA user_version').get()?.['user_version'],
    )
    const last = () =>
      db
        .prepare(
          'SELECT version FROM schema_migrations WHERE version > ? ORDER BY version',
        )
        .all(version - 2)
        .map((row) => Number(row['version']))
    // What `master` left: the Pedidos da Chave do Finder and the proven kinds
    // of TV applied, and no word of a show.
    db.exec('ALTER TABLE catalog_additions DROP COLUMN kind')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN episodes')
    db.prepare('DELETE FROM schema_migrations WHERE version > ?').run(
      version - 2,
    )
    db.exec(`PRAGMA user_version = ${version - 2}`)
    db.exec("INSERT INTO proven_tv_kinds VALUES ('tizen', '2026-11-20')")

    const after = await fixture.ok(listed, OFFLINE)

    expect(after).toEqual(
      before.map((film) => ({ ...film, kind: 'film', episodes: null })),
    )
    expect(last()).toEqual([version - 1, version])
    expect(db.prepare('SELECT kind FROM proven_tv_kinds').all()).toEqual([
      { kind: 'tizen' },
    ])
    db.close()
  },
)

test('an entry already on the list never loses the extras it keeps', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay({}), RECORDED)
  const before = await fixture.ok(listed)

  await fixture.ok(
    Effect.flatMap(DataStore, (store) =>
      store.transactionFiles(
        { author: ENGINE_AUTHOR, message: 'catalog add' },
        () =>
          store.addToCatalog(before.map((film) => ({ ...film, extras: null }))),
      ),
    ),
  )

  expect(await fixture.ok(listed)).toEqual(before)
})

// The cache of heavy read results (#890): one engine, as the app keeps it,
// gives the kept result while the data is the same and a fresh one after a
// write, another process's write, a reload or a file swapped in.
import { appendFileSync, copyFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseOptions,
  makeEngine,
  personSeen,
  reloadData,
  type Engine,
  type Outcome,
} from '../src/index.ts'
import { Sqlite } from '../src/sqlite/Sqlite.ts'
import { useFixture, type Fixture } from './fixture.ts'

/** An engine over the fixture for the whole test, as the app keeps one. */
const engineOf = (fixture: Fixture, vars = {}): Engine => {
  const engine = makeEngine({ ...fixture.vars, ...vars })
  onTestFinished(() => engine.dispose())
  return engine
}

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

/** A Clima the config gains after the engine started: only a computed
 * `browseOptions` lists it, as the config is not in the key. */
const addMood = (fixture: Fixture) =>
  appendFileSync(
    join(fixture.config, 'moods.toml'),
    '\n[novo]\npopularity = "known"\n',
  )

const moods = async (engine: Engine) =>
  valueOf(await engine.run(browseOptions)).moods

const unseenBy = async (engine: Engine, person: string) =>
  valueOf(
    await engine.run(browseCatalog({ person, seen: 'unseen', limit: 60 })),
  ).films.map((film) => film.id)

/** A copy of the database with one film less, at `path`. */
const withoutAFilm = (fixture: Fixture, path: string) => {
  const source = new DatabaseSync(fixture.database)
  source.exec(`VACUUM INTO '${path}'`)
  source.close()
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA foreign_keys = OFF')
    db.exec("DELETE FROM filmes WHERE id = 'tt9000601'")
  } finally {
    db.close()
  }
}

/** `path` renamed over the database, without the old file's WAL. */
const swapIn = (fixture: Fixture, path: string) => {
  for (const suffix of ['-wal', '-shm'])
    rmSync(`${fixture.database}${suffix}`, { force: true })
  renameSync(path, fixture.database)
}

const total = async (engine: Engine) =>
  valueOf(await engine.run(browseCatalog({}))).total

test('the same read on the same data is the kept result', async () => {
  const fixture = useFixture()

  const engine = engineOf(fixture)
  const before = await moods(engine)
  addMood(fixture)

  expect(await moods(engine)).toEqual(before)
  expect(before).not.toContain('novo')
})

test('a cache of 0 MB keeps nothing', async () => {
  const fixture = useFixture()
  const engine = engineOf(fixture, { FILMES_RESULT_CACHE_MB: '0' })

  await moods(engine)
  addMood(fixture)

  expect(await moods(engine)).toContain('novo')
})

test('a scoped write invalidates that person without flushing catalog or other people', async () => {
  const fixture = useFixture()

  const engine = engineOf(fixture)
  const beforeMoods = await moods(engine)
  const brunoUnseen = await unseenBy(engine, 'bruno')
  const teoUnseen = await unseenBy(engine, 'teo')
  const film = brunoUnseen[0]!
  addMood(fixture)

  valueOf(await engine.run(personSeen({ person: 'bruno', film })))

  // Bruno's person-scoped read is invalidated and reflects the write.
  expect(await unseenBy(engine, 'bruno')).not.toContain(film)
  // Catalog-scoped browseOptions and Teo's read stay warm.
  expect(await moods(engine)).toEqual(beforeMoods)
  expect(await unseenBy(engine, 'teo')).toEqual(teoUnseen)
})

test('a page of one Pessoa is not the page of another', async () => {
  const fixture = useFixture()

  const engine = engineOf(fixture)
  const bruno = await unseenBy(engine, 'bruno')
  const film = bruno[0]!
  valueOf(await engine.run(personSeen({ person: 'bruno', film })))

  expect(await unseenBy(engine, 'teo')).toContain(film)
})

test('a write of another process to the database shows on the next read', async () => {
  const fixture = useFixture()

  const engine = engineOf(fixture)
  const unseen = await unseenBy(engine, 'bruno')
  const film = unseen[0]!

  // Another engine, as the other container of a blue-green swap.
  await fixture.ok(personSeen({ person: 'bruno', film }))

  expect(await unseenBy(engine, 'bruno')).not.toContain(film)
})

test('the reload of the derived database shows what it loaded', async () => {
  const fixture = useFixture()
  const before = join(fixture.root, 'before.sqlite')
  copyFileSync(fixture.database, before)

  const engine = engineOf(fixture, { FILMES_BANCO: before })
  const film = (await unseenBy(engine, 'bruno'))[0]!
  // filmes-dados gets the Já visto; the old database does not.
  await fixture.ok(personSeen({ person: 'bruno', film }))
  expect(await unseenBy(engine, 'bruno')).toContain(film)

  valueOf(await engine.run(reloadData))

  expect(await unseenBy(engine, 'bruno')).not.toContain(film)
})

test('a database put in place by replace is the one the next read shows', async () => {
  const fixture = useFixture()
  const other = join(fixture.root, 'other.sqlite')

  const engine = engineOf(fixture)
  const before = await total(engine)
  withoutAFilm(fixture, other)

  valueOf(
    await engine.run(
      Effect.flatMap(Sqlite, (sqlite) =>
        sqlite.replace(Effect.sync(() => swapIn(fixture, other))),
      ),
    ),
  )

  expect(await total(engine)).toBe(before - 1)
})

test.skipIf(process.platform === 'win32')(
  // Windows refuses to rename over a file SQLite holds open.
  'a database renamed over the path by another process is the one the next read shows',
  async () => {
    const fixture = useFixture()
    const other = join(fixture.root, 'other.sqlite')

    const engine = engineOf(fixture)
    const before = await total(engine)
    withoutAFilm(fixture, other)
    swapIn(fixture, other)

    expect(await total(engine)).toBe(before - 1)
  },
)

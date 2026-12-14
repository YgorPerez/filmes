import { RECORDED } from './sources/support.ts'
import * as names from './python-names.ts'
import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  copyFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { describe, expect, test, onTestFinished } from 'vite-plus/test'
import {
  databasePath,
  Environment,
  type PathName,
  requestToday,
  Run,
  Today,
  ERROR_CODES,
  Sqlite,
  SqliteError,
  engineError,
  makeEngine,
  browseCatalog,
  browseCount,
  releases,
  watchlistAdd,
  personRate,
  browseOptions,
  personSeen,
  reloadData,
  type Engine,
  type Outcome,
  type Connection,
  type ReadOptions,
  consult,
  consultSchema,
} from '../src/index.ts'
import { useFixture, type Fixture, FIXTURE_TODAY } from './fixture.ts'
import { TestClock } from 'effect/testing'
import { DatabaseSync, constants } from 'node:sqlite'

// Environment

const environment = Effect.gen(function* () {
  const env = yield* Environment
  return env
})

const path = (name: PathName) =>
  Effect.gen(function* () {
    const env = yield* Environment
    return yield* env.path(name)
  })

const errorOf = async <A, E>(
  fixture: Fixture,
  effect: Effect.Effect<A, E, Environment>,
  vars?: Record<string, string | undefined>,
) => {
  const outcome = await fixture.run(effect, vars)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return outcome.output.error
}

/** The fixture's weights.toml with one line changed. */
const weightsWith = (fixture: Fixture, from: string, to: string): string => {
  const text = readFileSync(join(fixture.config, 'weights.toml'), 'utf8')
  expect(text).toContain(from)
  const file = join(fixture.root, 'other-weights.toml')
  writeFileSync(file, text.replace(from, to))
  return file
}

describe('weights', () => {
  test('come from the English weights.toml', async () => {
    const fixture = useFixture()

    const { weights } = await fixture.ok(environment)

    expect(weights.utility).toEqual({
      k: 1,
      decay: 0.8,
      same_link_weight: 0.25,
    })
    expect(weights.catalog).toEqual({ min_votes: 1000, min_imdb_rating: 7 })
    expect(weights.similar.weight.genome).toBe(0.35)
  })

  test('keep the order of the file in tables keyed by data', async () => {
    const fixture = useFixture()

    const { weights } = await fixture.ok(environment)

    expect(Object.keys(weights.path.weight)).toEqual([
      'director',
      'writer',
      'series',
      'cast',
      'genre',
      'cinematography',
      'producer',
      'creator',
    ])
  })

  test('FILMES_PESOS points to another file', async () => {
    const fixture = useFixture()
    const file = weightsWith(fixture, '\ndecay = 0.8\n', '\ndecay = 0.5\n')

    const { weights } = await fixture.ok(environment, { FILMES_PESOS: file })

    expect(weights.utility.decay).toBe(0.5)
  })

  test('a missing file is missing_config, naming it', async () => {
    const fixture = useFixture()
    const file = join(fixture.root, 'nothing.toml')

    const error = await errorOf(fixture, environment, { FILMES_PESOS: file })

    expect(error).toEqual({
      code: 'missing_config',
      message: `arquivo de config não encontrado: ${file}`,
    })
  })
})

describe('weights', () => {
  test('a file that is not TOML is invalid_config', async () => {
    const fixture = useFixture()
    const file = weightsWith(fixture, '[utility]', '[utility')

    const error = await errorOf(fixture, environment, { FILMES_PESOS: file })

    expect(error.code).toBe('invalid_config')
    expect(error.message.startsWith(`${file}: `)).toBe(true)
  })

  test('a value of the wrong type is invalid_config', async () => {
    const fixture = useFixture()
    const file = weightsWith(fixture, 'decay = 0.8', 'decay = "0.8"')

    const error = await errorOf(fixture, environment, { FILMES_PESOS: file })

    expect(error.code).toBe('invalid_config')
    expect(error.message).toContain(file)
  })
})

describe('config', () => {
  test('without FILMES_CONFIG nothing runs', async () => {
    const fixture = useFixture()

    const error = await errorOf(fixture, environment, {
      FILMES_CONFIG: undefined,
    })

    expect(error.code).toBe('missing_config')
    expect(error.message).toContain('FILMES_CONFIG')
  })

  test('the other config files are read and decoded on demand', async () => {
    const fixture = useFixture()
    const TagGroups = Schema.Record(
      Schema.String,
      Schema.Struct({ label: Schema.String }),
    )

    const groups = await fixture.ok(
      Effect.gen(function* () {
        const env = yield* Environment
        return yield* env.readConfig('tag_vetoes', TagGroups)
      }),
    )

    expect(groups.slow).toEqual({ label: 'lento' })
  })

  test('a config file that does not fit its schema is invalid_config', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      Effect.gen(function* () {
        const env = yield* Environment
        return yield* env.readConfig(
          'moods',
          Schema.Record(Schema.String, Schema.Finite),
        )
      }),
    )

    expect(error.code).toBe('invalid_config')
    expect(error.message).toContain('moods.toml')
  })
})

describe('paths', () => {
  test('come from the variables', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(path('data'))).toBe(fixture.data)
    expect(await fixture.ok(path('database'))).toBe(fixture.database)
  })

  test('an empty variable counts as unset', async () => {
    const fixture = useFixture()

    const error = await errorOf(fixture, path('data'), { FILMES_DADOS: '' })

    expect(error).toEqual({
      code: 'missing_config',
      message:
        "caminho 'data' não configurado: defina FILMES_DADOS ou [paths] data em config/local.toml",
    })
  })

  test('local.toml fills what the variables leave out, and a variable wins', async () => {
    const fixture = useFixture()
    const local = join(fixture.root, 'local.toml')
    writeFileSync(
      local,
      '[paths]\ndata = "/from/local/data"\nrecordings = "/from/local/recordings"\n',
    )

    const paths = await fixture.ok(
      Effect.map(environment, (env) => env.paths),
      { FILMES_LOCAL: local, FILMES_DADOS: undefined },
    )
    const overridden = await fixture.ok(path('recordings'), {
      FILMES_LOCAL: local,
      FILMES_GRAVACOES: '/from/variable',
    })

    expect(paths.data).toBe('/from/local/data')
    expect(paths.recordings).toBe('/from/local/recordings')
    expect(overridden).toBe('/from/variable')
  })

  test('the cache sits beside the database unless set', async () => {
    const fixture = useFixture()

    const beside = await fixture.ok(path('cache'))
    const set = await fixture.ok(path('cache'), { FILMES_CACHE: '/a/cache' })

    expect(beside).toBe(join(fixture.root, 'filmes-cache.sqlite'))
    expect(set).toBe('/a/cache')
  })
})

describe('paths', () => {
  test('the catalog and the database default to the user data folder', async () => {
    const fixture = useFixture()

    const paths = await fixture.ok(
      Effect.map(environment, (env) => env.paths),
      {
        FILMES_CATALOGO: undefined,
        FILMES_BANCO: undefined,
        XDG_DATA_HOME: '/xdg',
      },
    )

    expect(paths.catalog).toBe('/xdg/filmes/catalogo')
    expect(paths.database).toBe('/xdg/filmes/filmes.sqlite')
    expect(paths.versions).toBe(join(fixture.config, 'catalog-versions.json'))
  })

  test("db:pull's database path is the engine's: local.toml's, under the variable", async () => {
    const fixture = useFixture()
    const local = join(fixture.root, 'local.toml')
    writeFileSync(local, '[paths]\ndatabase = "/from/local/filmes.sqlite"\n')

    const fromLocal = await fixture.ok(databasePath, {
      FILMES_LOCAL: local,
      FILMES_BANCO: undefined,
    })
    const fromVariable = await fixture.ok(databasePath, {
      FILMES_LOCAL: local,
      FILMES_BANCO: '/from/variable.sqlite',
    })

    expect(fromLocal).toBe('/from/local/filmes.sqlite')
    expect(fromVariable).toBe('/from/variable.sqlite')
  })
})

// Today

/** Today's date at the instant `iso`, by a test clock. */
const todayAt = (iso: string) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(iso))
    const today = yield* Today
    return yield* today.date
  }).pipe(Effect.provide(TestClock.layer()))

describe('today', () => {
  test('FILMES_HOJE pins it', async () => {
    const fixture = useFixture()

    const today = await fixture.ok(
      Effect.gen(function* () {
        const run = yield* Run
        return run.today
      }),
    )

    expect(today).toBe(FIXTURE_TODAY)
  })

  test('requestToday gives the screens the same date', async () => {
    expect(await useFixture().ok(requestToday)).toBe(FIXTURE_TODAY)
  })

  test('otherwise it is the date in São Paulo, not in UTC', async () => {
    const fixture = useFixture()
    const unpinned = { FILMES_HOJE: undefined }

    const lateEvening = await fixture.ok(
      todayAt('2026-11-21T02:59:59Z'),
      unpinned,
    )
    const midnight = await fixture.ok(todayAt('2026-11-21T03:00:00Z'), unpinned)

    expect(lateEvening).toBe('2026-11-20')
    expect(midnight).toBe('2026-11-21')
  })

  test.each(['2026-02-30', '20261120', '2026-11-20T10:00', 'hoje'])(
    'FILMES_HOJE=%s is invalid_config',
    async (value) => {
      const fixture = useFixture()

      const outcome = await fixture.run(Effect.void, { FILMES_HOJE: value })

      expect(outcome).toEqual({
        exitCode: 1,
        output: {
          error: {
            code: 'invalid_config',
            message: `FILMES_HOJE inválido: '${value}'`,
          },
        },
      })
    },
  )
})

// Errors

// The error contract (once `tests/test_erros.py`), through the edge
// (`makeEngine`).

/** Codes of what Python never did: a Sessão excluída (map #369), a Casa that is not there (#485), a Conta
 * over a write limit or quota (#527), the store in maintenance (#483), a Pessoa not among the
 * Presentes of a Session or a public page that is not there (#579, #591), a Programa pessoal
 * (#634) and a film on no Lista do filmes (#564). */
const ENGINE_ONLY_CODES = [
  'deleted_session',
  'unknown_household',
  'rate_limited',
  'quota_exceeded',
  'maintenance',
  'not_found',
  'unknown_program',
  'unknown_watchlist',
]

const readDatabase = Effect.gen(function* () {
  const sqlite = yield* Sqlite
  return yield* sqlite.read((db) => db.all('SELECT 1'))
})

describe('the error contract', () => {
  test('an error comes out with a non-zero exit code and only {error: {code, message}}; invalid usage exits 2', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      Effect.fail(engineError('invalid_usage', 'comando desconhecido')),
    )

    expect(outcome).toEqual({
      exitCode: 2,
      output: {
        error: { code: 'invalid_usage', message: 'comando desconhecido' },
      },
    })
  })

  test('any other engine error exits 1', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      Effect.fail(engineError('unknown_person', 'Pessoa desconhecida: zé')),
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toEqual({
      error: { code: 'unknown_person', message: 'Pessoa desconhecida: zé' },
    })
  })

  test('what nobody foresaw still follows the contract, as internal', async () => {
    const fixture = useFixture()

    const defect = await fixture.run(Effect.die(new TypeError('boom')))
    const sqlite = await fixture.run(
      Effect.fail(
        new SqliteError({ message: 'no such table: x', cause: null }),
      ),
    )

    expect(defect).toEqual({
      exitCode: 1,
      output: { error: { code: 'internal', message: 'TypeError: boom' } },
    })
    expect(sqlite).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'internal',
          message: 'SqliteError: no such table: x',
        },
      },
    })
  })
})

describe('the error contract', () => {
  test('without a database, the error says how to build it', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(readDatabase, {
      FILMES_BANCO: join(fixture.root, 'nothing-here.sqlite'),
    })

    expect(outcome.exitCode).not.toBe(0)
    if (outcome.exitCode === 0) return
    expect(outcome.output.error.code).toBe('missing_database')
    expect(outcome.output.error.message).toContain('db:publish --build')
  })

  test('without the data repo configured, the error says what is missing', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      Effect.gen(function* () {
        const environment = yield* Environment
        return yield* environment.path('data')
      }),
      { FILMES_DADOS: undefined },
    )

    expect(outcome.exitCode).not.toBe(0)
    if (outcome.exitCode === 0) return
    expect(outcome.output.error.code).toBe('missing_config')
    expect(outcome.output.error.message).toContain('FILMES_DADOS')
  })

  test('the codes are the English names of Python’s codes, and the ones with no Python twin', () => {
    expect([...ERROR_CODES].sort()).toEqual(
      [
        ...new Set([...Object.values(names.ERROR_CODES), ...ENGINE_ONLY_CODES]),
      ].sort(),
    )
  })
})

// Run

// One engine serves many requests, as the server will: what a request
// records (warnings, a source switched off) must not reach the next one.

const warnAndDisable = Effect.gen(function* () {
  const run = yield* Run
  const before = yield* run.isSourceDisabled('omdb')
  yield* run.warn('OMDb fora do ar')
  yield* run.warn('TMDB sem chave')
  yield* run.disableSource('omdb')
  return {
    before,
    after: yield* run.isSourceDisabled('omdb'),
    other: yield* run.isSourceDisabled('tmdb'),
    warnings: yield* run.warnings,
  }
})

test('warnings and switched-off sources live for one request', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)

  try {
    const first = await engine.run(warnAndDisable)
    const second = await engine.run(warnAndDisable)

    const expected = {
      before: false,
      after: true,
      other: false,
      warnings: ['OMDb fora do ar', 'TMDB sem chave'],
    }
    expect(first).toEqual({ exitCode: 0, output: expected })
    expect(second).toEqual({ exitCode: 0, output: expected })
  } finally {
    await engine.dispose()
  }
})

// Result cache

// The cache of heavy read results (#890): one engine, as the app keeps it,
// gives the kept result while the data is the same and a fresh one after a
// write, another process's write, a reload or a file swapped in.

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

test.each([
  { person: 'Bruno', viewer: 'bruno' },
  { person: 'eu', viewer: 'eu' },
  { person: undefined, viewer: undefined },
])(
  'watchlist reads follow writes for person $person and viewer $viewer',
  async ({ person, viewer }) => {
    const engine = engineOf(useFixture(), RECORDED)
    const film = 'tt9000601'
    const filter = { person, onWatchlist: true }
    const read = async () => ({
      releases: valueOf(
        await engine.run(
          releases({
            viewer,
            onWatchlist: true,
          }),
        ),
      ).items.map((item) => item.filmId),
      gallery: valueOf(await engine.run(browseCatalog(filter))).films.map(
        (item) => item.id,
      ),
      count: valueOf(await engine.run(browseCount(filter))).total,
    })
    const empty = { releases: [], gallery: [], count: 0 }
    expect(await read()).toEqual(empty)
    valueOf(await engine.run(watchlistAdd({ person: 'bruno', film })))
    expect(await read()).toEqual({
      releases: [film],
      gallery: [film],
      count: 1,
    })
    valueOf(await engine.run(personSeen({ person: 'bruno', film })))
    expect(await read()).toEqual(empty)
  },
)

test('a rating updates cached seen filters for an alias', async () => {
  const engine = engineOf(useFixture(), RECORDED)
  const filter = { person: 'eu', seen: 'seen' as const }
  const read = async () => [
    valueOf(await engine.run(releases({ viewer: 'eu', seen: 'seen' }))).items
      .length,
    valueOf(await engine.run(browseCatalog(filter))).total,
    valueOf(await engine.run(browseCount(filter))).total,
  ]
  const before = await read()
  valueOf(
    await engine.run(
      personRate({
        person: 'bruno',
        ratings: [{ film: 'tt9000601', rating: 8 }],
      }),
    ),
  )
  expect(await read()).toEqual(before.map((n) => n + 1))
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

// Sqlite

const read = <A, E>(
  use: (db: Connection) => Effect.Effect<A, E>,
  options?: ReadOptions,
) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read(use, options)
  })

const write = <A, E>(use: (db: Connection) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.write(use)
  })

const scratchRows = read((db) => db.all('SELECT x FROM scratch ORDER BY rowid'))

const withScratchTable = write((db) => db.exec('CREATE TABLE scratch (x)'))

describe('read', () => {
  test('is read-only', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      read((db) => db.run("DELETE FROM filmes WHERE id = 'tt9000101'")),
    )

    expect(outcome).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'internal',
          message: 'SqliteError: attempt to write a readonly database',
        },
      },
    })
  })

  test('has the ln and ln1p functions, which fail where Python did', async () => {
    const fixture = useFixture()

    const row = await fixture.ok(
      read((db) => db.get('SELECT ln(1.0) AS a, ln1p(0) AS b, ln(4) AS c')),
    )
    const zero = await fixture.run(read((db) => db.get('SELECT ln(0)')))
    const minusOne = await fixture.run(read((db) => db.get('SELECT ln1p(-1)')))
    const nothing = await fixture.run(read((db) => db.get('SELECT ln(NULL)')))

    expect(row).toEqual({ a: 0, b: 0, c: Math.log(4) })
    for (const outcome of [zero, minusOne, nothing]) {
      expect(outcome.exitCode).toBe(1)
      expect(JSON.stringify(outcome.output)).toContain('SqliteError')
    }
  })
})

describe('read', () => {
  test('an authorizer can refuse actions', async () => {
    const fixture = useFixture()
    const denied: number[] = []
    const allowed = new Set([
      constants.SQLITE_SELECT,
      constants.SQLITE_READ,
      constants.SQLITE_FUNCTION,
    ])
    const authorizer = (action: number) => {
      if (allowed.has(action)) return constants.SQLITE_OK
      denied.push(action)
      return constants.SQLITE_DENY
    }

    const selected = await fixture.ok(
      read(
        (db) => db.get("SELECT count(*) AS n FROM filmes WHERE kind = 'film'"),
        { authorizer },
      ),
    )
    const refused = await fixture.run(
      read((db) => db.run('DELETE FROM filmes'), { authorizer }),
    )

    expect(selected).toEqual({ n: 120 })
    expect(refused.exitCode).toBe(1)
    expect(denied).toContain(constants.SQLITE_DELETE)
  })

  test('readBigInts gives integers above 2^53 exactly', async () => {
    const fixture = useFixture()

    const row = await fixture.ok(
      read((db) => db.get('SELECT 9007199254740993 AS n'), {
        readBigInts: true,
      }),
    )

    expect(row).toEqual({ n: 9007199254740993n })
  })

  test('names the result columns even with no row', async () => {
    const fixture = useFixture()

    const columns = await fixture.ok(
      read((db) =>
        db.columns('SELECT id, titulo AS title FROM filmes WHERE 0'),
      ),
    )

    expect(columns).toEqual(['id', 'title'])
  })
})

describe('write', () => {
  test('commits what the use did', async () => {
    const fixture = useFixture()
    await fixture.ok(withScratchTable)

    const changes = await fixture.ok(
      write((db) => db.run('INSERT INTO scratch VALUES (?), (?)', 1, 'two')),
    )

    expect(changes).toEqual({ changes: 2, lastInsertRowid: 2 })
    expect(await fixture.ok(scratchRows)).toEqual([{ x: 1 }, { x: 'two' }])
  })

  test('rolls back when the use fails, and the next write still runs', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)

    try {
      await engine.run(withScratchTable)
      const failed = await engine.run(
        write((db) =>
          db
            .run('INSERT INTO scratch VALUES (1)')
            .pipe(
              Effect.andThen(
                Effect.fail(engineError('unknown_person', 'ninguém')),
              ),
            ),
        ),
      )
      const next = await engine.run(
        write((db) => db.run('INSERT INTO scratch VALUES (2)')),
      )

      expect(failed.exitCode).toBe(1)
      expect(next.exitCode).toBe(0)
      expect(await engine.run(scratchRows)).toEqual({
        exitCode: 0,
        output: [{ x: 2 }],
      })
    } finally {
      await engine.dispose()
    }
  })
})

describe('write', () => {
  test('two writes at once run one after the other', async () => {
    const fixture = useFixture()
    await fixture.ok(withScratchTable)
    // Each write yields between its two inserts; without the lock, the other
    // would start inside the same moment and find the database locked.
    const pair = (a: number, b: number) =>
      write((db) =>
        db
          .run('INSERT INTO scratch VALUES (?)', a)
          .pipe(
            Effect.andThen(Effect.yieldNow),
            Effect.andThen(db.run('INSERT INTO scratch VALUES (?)', b)),
          ),
      )

    await fixture.ok(Effect.all([pair(1, 2), pair(3, 4)], { concurrency: 2 }))

    expect(await fixture.ok(scratchRows)).toEqual([
      { x: 1 },
      { x: 2 },
      { x: 3 },
      { x: 4 },
    ])
  })

  test('commits while a read transaction is open (WAL)', async () => {
    const fixture = useFixture()
    await fixture.ok(withScratchTable)

    const seen = await fixture.ok(
      Effect.gen(function* () {
        const sqlite = yield* Sqlite
        return yield* sqlite.read((db) =>
          Effect.gen(function* () {
            yield* db.exec('BEGIN')
            const before = yield* db.all('SELECT x FROM scratch')
            yield* sqlite.write((w) => w.run('INSERT INTO scratch VALUES (1)'))
            // The read keeps the state it began with.
            const after = yield* db.all('SELECT x FROM scratch')
            return { before, after }
          }),
        )
      }),
    )

    expect(seen).toEqual({ before: [], after: [] })
    expect(await fixture.ok(scratchRows)).toEqual([{ x: 1 }])
  })
})

describe('write', () => {
  test('switches a database built in rollback mode to WAL', async () => {
    const fixture = useFixture()
    const mode = () => {
      const db = new DatabaseSync(fixture.database)
      try {
        return db.prepare('PRAGMA journal_mode').get()?.['journal_mode']
      } finally {
        db.close()
      }
    }
    const old = new DatabaseSync(fixture.database)
    old.exec('PRAGMA journal_mode = DELETE')
    old.close()
    expect(mode()).toBe('delete')

    await fixture.ok(withScratchTable)

    expect(mode()).toBe('wal')
  })

  test('without a database it is missing_database too', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(withScratchTable, {
      FILMES_BANCO: `${fixture.root}/nothing.sqlite`,
    })

    expect(outcome.exitCode).toBe(1)
    if (outcome.exitCode === 0) return
    expect(outcome.output.error.code).toBe('missing_database')
  })
})

describe('a database built by another schema', () => {
  const stamp = (path: string, version: number) => {
    const db = new DatabaseSync(path)
    try {
      db.exec(`PRAGMA user_version = ${version}`)
    } finally {
      db.close()
    }
  }

  test.each([
    ['read', scratchRows],
    ['write', withScratchTable],
  ] as const)('%s refuses it as outdated_database', async (_, use) => {
    const fixture = useFixture()
    stamp(fixture.database, 0)

    const outcome = await fixture.run(use)

    expect(outcome.exitCode).toBe(1)
    if (outcome.exitCode === 0) return
    expect(outcome.output.error.code).toBe('outdated_database')
    expect(outcome.output.error.message).toContain('pnpm db:publish --build')
  })
})

describe('the connections', () => {
  const pragmas = read((db) =>
    Effect.all({
      queryOnly: db.get('PRAGMA query_only'),
      tempStore: db.get('PRAGMA temp_store'),
      mmap: db.get('PRAGMA mmap_size'),
      cache: db.get('PRAGMA cache_size'),
    }),
  )

  test('readers are query-only, with the cache, temp store and map tuned', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(pragmas)).toEqual({
      queryOnly: { query_only: 1 },
      tempStore: { temp_store: 2 },
      mmap: { mmap_size: 256 * 1024 * 1024 },
      cache: { cache_size: -32 * 1024 },
    })
  })

  test('FILMES_SQLITE_MMAP_MB sizes the map, and 0 turns it off', async () => {
    const fixture = useFixture()

    const off = await fixture.ok(pragmas, { FILMES_SQLITE_MMAP_MB: '0' })
    const bad = await fixture.run(pragmas, { FILMES_SQLITE_MMAP_MB: 'muito' })

    expect(off.mmap).toEqual({ mmap_size: 0 })
    expect(bad.exitCode).not.toBe(0)
    if (bad.exitCode === 0) return
    expect(bad.output.error.code).toBe('invalid_config')
  })

  test('a file put in place by replace is the one the next read and write open', async () => {
    const fixture = useFixture()
    const other = `${fixture.root}/other.sqlite`
    const engine = makeEngine(fixture.vars)

    try {
      // The pool holds a reader and the writer of the old file.
      await engine.run(withScratchTable)
      await engine.run(scratchRows)
      const source = new DatabaseSync(fixture.database)
      source.exec(`VACUUM INTO '${other}'`)
      source.close()
      const db = new DatabaseSync(other)
      db.exec("INSERT INTO scratch VALUES ('new file')")
      db.close()

      const replaced = await engine.run(
        Effect.gen(function* () {
          const sqlite = yield* Sqlite
          yield* sqlite.replace(
            Effect.sync(() => {
              for (const suffix of ['-wal', '-shm'])
                rmSync(`${fixture.database}${suffix}`, { force: true })
              renameSync(other, fixture.database)
            }),
          )
          const before = yield* sqlite.read((r) =>
            r.all('SELECT x FROM scratch'),
          )
          yield* sqlite.write((w) => w.run('INSERT INTO scratch VALUES (2)'))
          return before
        }),
      )

      expect(replaced).toEqual({
        exitCode: 0,
        output: [{ x: 'new file' }],
      })
      expect(await engine.run(scratchRows)).toEqual({
        exitCode: 0,
        output: [{ x: 'new file' }, { x: 2 }],
      })
    } finally {
      await engine.dispose()
    }
  })
})

// Consult

// `consultar` (tests/test_consultar.py): one read-only query, columns and
// rows; anything that writes is refused and the database stays as it was.

const consultErrorOf = (outcome: { exitCode: number; output: unknown }) => {
  expect(outcome.exitCode).toBe(1)
  return (outcome.output as { error: { code: string; message: string } }).error
}

test('returns the columns and the rows', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    consult("SELECT titulo, ano FROM filmes WHERE id = 'tt9000101'"),
  )

  expect(result).toEqual({
    columns: ['titulo', 'ano'],
    rows: [['O Farol de Areia', 2012]],
  })
})

describe.each([
  'DELETE FROM filmes',
  "UPDATE filmes SET titulo = 'x'",
  "INSERT INTO pessoas (slug, nome) VALUES ('x', 'X')",
  'DROP TABLE filmes',
  'CREATE TABLE intrusa (x)',
  "ATTACH DATABASE ':memory:' AS outro",
  'PRAGMA writable_schema = ON',
  'BEGIN',
  "SELECT * FROM pragma_table_info('filmes')",
])('%s', (sql) => {
  test('is refused as a write and the database stays intact', async () => {
    const fixture = useFixture()
    const count = consult('SELECT count(*) FROM filmes')
    const before = await fixture.ok(count)

    const outcome = await fixture.run(consult(sql))

    expect(consultErrorOf(outcome)).toEqual({
      code: 'read_only',
      message: 'consultar só aceita leitura (SELECT)',
    })
    expect(await fixture.ok(count)).toEqual(before)
  })
})

test('a broken query is an SQL error with SQLite’s message', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(consult('SELEC nada'))

  expect(consultErrorOf(outcome)).toEqual({
    code: 'invalid_sql',
    message: 'near "SELEC": syntax error',
  })
})

test('an error while running is an SQL error too', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(consult('SELECT abs(-9223372036854775808)'))

  expect(consultErrorOf(outcome)).toEqual({
    code: 'invalid_sql',
    message: 'integer overflow',
  })
})

describe('one statement, as Python’s sqlite3 runs it', () => {
  test.each([
    'SELECT 1; SELECT 2',
    'SELECT 1;;',
    "SELECT 'é'; DELETE FROM filmes",
    'SELECT 1; -',
  ])('%s is refused', async (sql) => {
    const fixture = useFixture()

    const outcome = await fixture.run(consult(sql))

    expect(consultErrorOf(outcome)).toEqual({
      code: 'invalid_sql',
      message: 'You can only execute one statement at a time.',
    })
  })

  test.each([
    'SELECT 1;  -- fim',
    'SELECT 1; /* sem fim',
    'SELECT 1; /* a */ -- b\n',
    ' ; SELECT 1',
  ])('%s ends in blanks and comments', async (sql) => {
    const fixture = useFixture()

    expect(await fixture.ok(consult(sql))).toEqual({
      columns: ['1'],
      rows: [[1]],
    })
  })

  test.each(['', '  ', ';', '-- só'])(
    '%j has no statement and no row',
    async (sql) => {
      const fixture = useFixture()

      expect(await fixture.ok(consult(sql))).toEqual({
        columns: [],
        rows: [],
      })
    },
  )
})

describe('parameters, which consultar never binds', () => {
  test.each([
    ['SELECT ?', 1],
    ['SELECT ?, ?', 2],
    ['SELECT ?3, :a, :a', 4],
    ['SELECT ?1, ?', 2],
    ['SELECT :a, ?1', 1],
    ['SELECT @x, $y, $y::z(1), :x', 4],
    ["SELECT '?' AS \"?\", 1 AS [?], 2 AS `?`, x'00' -- ?\n, ? /* ? */", 1],
    ["SELECT 'it''s ?', a$b FROM (SELECT 1 AS a$b) WHERE ? IS NULL", 1],
  ])('%s takes %i', async (sql, count) => {
    const fixture = useFixture()

    const outcome = await fixture.run(consult(sql))

    expect(consultErrorOf(outcome)).toEqual({
      code: 'invalid_sql',
      message: `Incorrect number of bindings supplied. The current statement uses ${count}, and there are 0 supplied.`,
    })
  })
})

test('values come out as JSON can carry them', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    consult(
      "SELECT 9007199254740991, 9007199254740993, -9223372036854775808, 2.5, x'0aff', NULL, 'texto', 1 AS a, 2 AS a",
    ),
  )

  expect(result.columns.slice(-2)).toEqual(['a', 'a'])
  expect(result.rows).toEqual([
    [
      9007199254740991,
      '9007199254740993',
      '-9223372036854775808',
      2.5,
      "X'0AFF'",
      null,
      'texto',
      1,
      2,
    ],
  ])
})

test('a recursive query reads', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    consult(
      'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3) SELECT x FROM c',
    ),
  )

  expect(result).toEqual({ columns: ['x'], rows: [[1], [2], [3]] })
})

test('lists the tables and views with their columns, for the console', async () => {
  const fixture = useFixture()

  const schema = await fixture.ok(consultSchema)

  expect(schema.find((t) => t.name === 'filmes')).toMatchObject({
    name: 'filmes',
    kind: 'table',
    columns: expect.arrayContaining(['id', 'titulo', 'ano']),
  })
  expect(schema.find((t) => t.name === 'filmes')?.columns[0]).toBe('id')
  expect(schema.find((t) => t.name === 'notas_vigentes')?.kind).toBe('view')
  expect(schema.some((t) => t.name.startsWith('sqlite_'))).toBe(false)
  const names = schema.map((t) => t.name)
  expect(names).toEqual([...names].sort())
})

test('reads the Catálogo search index, whose FTS5 reads a pragma (#469)', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    consult(
      'SELECT t.chave FROM titulos_busca_fts JOIN titulos_busca t ON t.rowid = titulos_busca_fts.rowid WHERE titulos_busca_fts MATCH \'"cheia"\' ORDER BY 1',
    ),
  )

  expect(result.rows).toEqual([['casa cheia'], ['mare cheia']])
})

import {
  RECORDED,
  cacheRows,
  withWarnings,
  recordingsCopy,
} from './sources/support.ts'
import { linkedFilms } from './recommendation/support.ts'
import * as names from './python-names.ts'
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
  cpSync,
  mkdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { Clock, Duration, Effect, Schema } from 'effect'
import { describe, expect, test, onTestFinished, vi } from 'vite-plus/test'
import {
  watchlistAdd,
  Environment,
  type PathName,
  requestToday,
  ERROR_CODES,
  Sqlite,
  makeEngine,
  browseCatalog,
  browseCount,
  releases,
  personRate,
  personSeen,
  reloadData,
  type Engine,
  type Outcome,
  type Connection,
  type ReadOptions,
  consult,
  casefold,
  compareTuple,
  factId,
  pyFixed,
  pyFloat,
  pyFormatG,
  pyInt,
  pyRepr,
  pyRound,
  pyStr,
  pySum,
  thousandsDot,
  truncate2,
  DoesTheDogDie,
  Fetch,
  Omdb,
  Tmdb,
  filmCard,
  evaluate,
  type EvaluateRequest,
  openSessions,
  progressTo,
  type EvaluationProgress,
  replaySessions,
  dumpReportYaml,
  type Vars,
  DataStore,
  reloadIfBehind,
  seedGrid,
  warmSeedGrids,
} from '../src/index.ts'
import { useFixture, type Fixture, FIXTURE_TODAY, ROOT } from './fixture.ts'
import { DatabaseSync } from 'node:sqlite'
import { withObserver } from '@filmes/engine/sqlite-observer'

describe('runtime', () => {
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
    test('FILMES_PESOS points to another file', async () => {
      const fixture = useFixture()
      const file = weightsWith(fixture, '\ndecay = 0.8\n', '\ndecay = 0.5\n')

      const { weights } = await fixture.ok(environment, { FILMES_PESOS: file })

      expect(weights.utility.decay).toBe(0.5)
    })

    test('a file that is not TOML is invalid_config', async () => {
      const fixture = useFixture()
      const file = weightsWith(fixture, '[utility]', '[utility')

      const error = await errorOf(fixture, environment, { FILMES_PESOS: file })

      expect(error.code).toBe('invalid_config')
      expect(error.message.startsWith(`${file}: `)).toBe(true)
    })
  })

  describe('config', () => {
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
  })

  describe('paths', () => {
    test('the cache sits beside the database unless set', async () => {
      const fixture = useFixture()

      const beside = await fixture.ok(path('cache'))
      const set = await fixture.ok(path('cache'), { FILMES_CACHE: '/a/cache' })

      expect(beside).toBe(join(fixture.root, 'filmes-cache.sqlite'))
      expect(set).toBe('/a/cache')
    })
  })

  describe('today', () => {
    test('requestToday gives the screens the same date', async () => {
      expect(await useFixture().ok(requestToday)).toBe(FIXTURE_TODAY)
    })
  })

  // Errors

  // The error contract (once `tests/test_erros.py`), through the edge
  // (`makeEngine`).

  /** Codes of what Python never did: a Sessão excluída (map #369), a Casa that is not there (#485), a Conta
   * over a write limit or quota (#527), the store in maintenance (#483), a Pessoa not among the
   * Presentes of a Session or a public page that is not there (#579, #591), a Programa pessoal
   * (#634) and a film on no Lista do Finder (#564). */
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

  describe('the error contract', () => {
    test('the codes are the English names of Python’s codes, and the ones with no Python twin', () => {
      expect([...ERROR_CODES].sort()).toEqual(
        [
          ...new Set([
            ...Object.values(names.ERROR_CODES),
            ...ENGINE_ONLY_CODES,
          ]),
        ].sort(),
      )
    })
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

  const unseenBy = async (engine: Engine, person: string) =>
    valueOf(
      await engine.run(browseCatalog({ person, seen: 'unseen', limit: 60 })),
    ).films.map((film) => film.id)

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

  const scratchRows = read((db) =>
    db.all('SELECT x FROM scratch ORDER BY rowid'),
  )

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
  })

  // Consult

  // `consultar` (tests/test_consultar.py): one read-only query, columns and
  // rows; anything that writes is refused and the database stays as it was.

  const consultErrorOf = (outcome: { exitCode: number; output: unknown }) => {
    expect(outcome.exitCode).toBe(1)
    return (outcome.output as { error: { code: string; message: string } })
      .error
  }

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
  })
})

describe('edges', () => {
  describe('stable identifiers and ranking arithmetic', () => {
    test('sum() compensates, reduce does not', () => {
      const tenths = Array.from({ length: 10 }, () => 0.1)
      expect(tenths.reduce((a, b) => a + b, 0)).toBe(0.9999999999999999)
      expect(pySum(tenths)).toBe(1)
      expect(pySum([])).toBe(0)
    })

    test('a fact id hashes str() of the Python type', () => {
      expect(pyStr(pyFloat(4))).toBe('4.0')
      expect(pyStr(pyFloat(1e-5))).toBe('1e-05')
      expect(pyStr(pyFloat(1e16))).toBe('1e+16')
      expect(pyStr(pyInt(4))).toBe('4')
      expect(pyStr(true)).toBe('True')
      expect(pyStr(null)).toBe('None')
      expect(factId('notas', 'ana', pyFloat(4))).not.toBe(
        factId('notas', 'ana', pyInt(4)),
      )
      expect(factId('letterboxd', 'Nome', null)).toBe(
        factId('letterboxd', 'Nome', ''),
      )
    })

    test('rounding is half to even on the exact value', () => {
      expect(pyRound(2.5)).toBe(2)
      expect(pyRound(-0.4)).toBe(0)
      expect(pyRound(0.125, 2)).toBe(0.12)
      expect(pyFixed(1.25, 1)).toBe('1.2')
      expect(pyFixed(-0.04, 1)).toBe('-0.0')
      expect(pyFormatG(4.5)).toBe('4.5')
      expect(pyFormatG(5)).toBe('5')
      expect(pyRepr(-0)).toBe('-0.0')
    })

    test('casefold folds what toLowerCase leaves', () => {
      expect(casefold('Straße')).toBe('strasse')
      expect(casefold('ΟΔΟΣ ς')).toBe('οδοσ σ')
    })

    test('strings order by code point, not UTF-16 unit', () => {
      const astral = String.fromCodePoint(0x1f600)
      const lastOfBmp = String.fromCodePoint(0xffff)
      expect([astral, lastOfBmp].sort()).toEqual([astral, lastOfBmp])
      expect(compareTuple([astral], [lastOfBmp])).toBe(1)
      expect(compareTuple([1, 'b'], [1n, 'a'])).toBe(1)
      expect(compareTuple([2 ** 53], [2n ** 53n + 1n])).toBe(-1)
    })

    test('thousands with dots, two decimals cut', () => {
      expect(thousandsDot(3104)).toBe('3.104')
      expect(thousandsDot(-1234567n)).toBe('-1.234.567')
      expect(truncate2(0.799)).toBe('0,79')
      expect(truncate2(-0.001)).toBe('-0,00')
    })
  })

  describe('invalid values', () => {
    test('a count that is not an integer', () => {
      expect(() => pyRound(1.5, 0.5)).toThrow(TypeError)
      expect(() => pyFixed(1.5, Number.NaN)).toThrow(TypeError)
      expect(() => thousandsDot(1.5)).toThrow(TypeError)
      expect(() => pyStr(pyInt(2 ** 60))).toThrow(TypeError)
    })

    test('a lone surrogate, which UTF-8 cannot encode', () => {
      expect(() => factId('notas', '\ud800')).toThrow(/^ValueError/)
    })

    test('None against a number', () => {
      expect(() => compareTuple([null], [1])).toThrow(/^TypeError/)
    })
  })
})

describe('on-demand sources', () => {
  const ageRating = (imdbId: string) =>
    Effect.flatMap(Effect.service(Omdb), (omdb) => omdb.ageRating(imdbId))

  // Live

  // The on-demand sources over the network, with a fake `fetch` in place of
  // the network (no test leaves the machine) and a `TestClock` for the pauses
  // between tries: what each API is asked, how its answers and failures are
  // read, the 2 s and 4 s backoff and the 10 s timeout.

  interface Call {
    readonly url: string
    readonly headers: Readonly<Record<string, string>>
    /** The test clock's time when it was made, in ms. */
    readonly at: number
  }

  type Answer = Response | Promise<Response>

  /** A `fetch` that answers with `answer` and keeps every call. */
  const fakeFetch = (
    answer: (url: string, call: number, signal: AbortSignal) => Answer,
    now: () => number = () => 0,
  ) => {
    const calls: Call[] = []
    const fetch = (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url
      calls.push({
        url,
        headers: { ...(init?.headers as Record<string, string>) },
        at: now(),
      })
      return Promise.resolve(
        answer(url, calls.length, init?.signal ?? new AbortController().signal),
      )
    }
    return { fetch: fetch as typeof globalThis.fetch, calls }
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status })

  const KEYS = {
    FILMES_OMDB_CHAVE: 'omdb-key',
    FILMES_DDD_CHAVE: 'ddd-key',
    FILMES_TMDB_CHAVE: 'tmdb-key',
  } as const

  const OMDB_OUT = (reason: string) =>
    `OMDb não respondeu (${reason}); filmes sem classificação local saem da Sessão com criança`

  /** Runs `effect` with `fetch` as the network. */
  const over =
    (fetch: typeof globalThis.fetch) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.provideService(effect, Fetch, fetch)

  describe('OMDb', () => {
    test.each(['Invalid API key!', 'Request limit reached!'])(
      '"%s" switches OMDb off at once, for every film',
      async (error) => {
        const fixture = useFixture()
        const net = fakeFetch(() => json({ Response: 'False', Error: error }))

        const answer = await fixture.ok(
          over(net.fetch)(
            withWarnings(Effect.all([ageRating('tt1'), ageRating('tt2')])),
          ),
          KEYS,
        )

        expect(answer).toEqual({
          value: [undefined, undefined],
          warnings: [OMDB_OUT(error)],
        })
        expect(net.calls).toHaveLength(1)
        expect(cacheRows(join(fixture.root, 'filmes-cache.sqlite'))).toEqual([])
      },
    )

    /** A clock that moves only by what is slept on it, short pauses only:
     * a request's time never runs out. */
    const pausingClock = () => {
      let at = 0
      return Object.create(Effect.runSync(Effect.service(Clock.Clock)), {
        currentTimeMillisUnsafe: { value: () => at },
        currentTimeMillis: { value: Effect.sync(() => at) },
        sleep: {
          value: (time: Duration.Duration) => {
            const ms = Duration.toMillis(time)
            if (ms >= 10_000) return Effect.never
            return Effect.sync(() => void (at += ms))
          },
        },
      }) as Clock.Clock
    }

    test.each([
      ['fails', [503, 503, 503], 'source omdb: HTTP 503, 3 tries, 6000ms'],
      ['is slow', [503, 200, 503, 200], 'source omdb: slow, 2 tries, 2000ms'],
    ])(
      'a source that %s is in the log once, with no film (#5582)',
      async (_, statuses, line) => {
        const said: string[] = []
        for (const method of ['log', 'warn'] as const)
          vi.spyOn(console, method).mockImplementation((...args) => {
            said.push(args.join(' '))
          })
        onTestFinished(() => void vi.restoreAllMocks())
        const net = fakeFetch((_url, call) =>
          json({ Response: 'True', Rated: 'PG' }, statuses[call - 1]),
        )

        await useFixture().ok(
          over(net.fetch)(
            Effect.all([ageRating('tt1'), ageRating('tt2')]).pipe(
              Effect.provideService(Clock.Clock, pausingClock()),
            ),
          ),
          KEYS,
        )

        expect(net.calls).toHaveLength(statuses.length)
        const about = said.filter((text) => text.includes('source '))
        expect(about).toEqual([expect.stringContaining(line)])
        expect(about.join()).not.toMatch(/tt1|tt2|omdb-key/)
      },
    )
  })

  describe('Does the Dog Die', () => {
    test.each([
      ['no item', () => json({ items: [] })],
      ['a 404', () => new Response('', { status: 404 })],
    ])('%s is a film without topics, cached as {}', async (_, answer) => {
      const fixture = useFixture()
      const net = fakeFetch(answer)

      const topics = await fixture.ok(
        over(net.fetch)(
          Effect.flatMap(Effect.service(DoesTheDogDie), (ddd) =>
            ddd.topics('tt1'),
          ),
        ),
        KEYS,
      )

      expect(topics).toBeUndefined()
      expect(net.calls).toHaveLength(1)
      expect(
        cacheRows(join(fixture.root, 'filmes-cache.sqlite')).map(
          (row) => row['corpo'],
        ),
      ).toEqual([{}])
    })
  })

  /** One page of a TMDB search, of `total`. */
  const tmdbPage = (n: number, total: number) =>
    json({
      page: n,
      total_pages: total,
      results: [{ id: n * 10 }, { id: n * 10 + 1 }],
    })

  describe('TMDB', () => {
    test('a search reads every page into one cached entry, with a v3 key in the query', async () => {
      const fixture = useFixture()
      const net = fakeFetch((url) =>
        tmdbPage(Number(new URL(url).searchParams.get('page') ?? 1), 3),
      )

      const films = await fixture.ok(
        over(net.fetch)(
          Effect.flatMap(Effect.service(Tmdb), (tmdb) =>
            tmdb.movies('Ação & Reação', 2020),
          ),
        ),
        KEYS,
      )

      expect(films).toEqual([10, 11, 20, 21, 30, 31].map((id) => ({ id })))
      const base =
        'https://api.themoviedb.org/3/search/movie?query=A%C3%A7%C3%A3o+%26+Rea%C3%A7%C3%A3o&primary_release_year=2020&include_adult=false&api_key=tmdb-key'
      expect(net.calls.map((call) => call.url)).toEqual([
        base,
        `${base}&page=2`,
        `${base}&page=3`,
      ])
      expect(net.calls[0]?.headers['Authorization']).toBeUndefined()
      const [row] = cacheRows(join(fixture.root, 'filmes-cache.sqlite'))
      expect(row?.['chave']).toMatch(/^filme-acao-reacao-2020-[0-9a-f]{12}$/)
      expect(row?.['expira_em']).toBe('2027-05-21')
    })
  })

  // Recorded

  // The on-demand sources over the recordings (`FILMES_GRAVACOES`), as the
  // tests run them: hits, misses, the cache and its
  // expiry, a missing key, and recorded failures with and without `vezes`.

  const OMDB_WITHOUT_KEY =
    'OMDb sem chave de API (defina FILMES_OMDB_CHAVE); filmes sem classificação local saem da Sessão com criança'

  describe('OMDb', () => {
    test('without its key it warns once and asks nothing', async () => {
      const fixture = useFixture()

      const answer = await fixture.ok(
        withWarnings(
          Effect.all([ageRating('tt9000302'), ageRating('tt9000203')]),
        ),
        {
          ...RECORDED,
          FILMES_OMDB_CHAVE: undefined,
        },
      )

      expect(answer).toEqual({
        value: [undefined, undefined],
        warnings: [OMDB_WITHOUT_KEY],
      })
      expect(cacheRows(join(fixture.root, 'filmes-cache.sqlite'))).toEqual([])
    })

    test('the cache is FILMES_CACHE when set, created with its folder', async () => {
      const fixture = useFixture()
      const cache = join(fixture.root, 'elsewhere', 'answers.sqlite')

      await fixture.ok(ageRating('tt9000302'), {
        ...RECORDED,
        FILMES_CACHE: cache,
      })

      expect(cacheRows(cache)).toHaveLength(1)
      expect(existsSync(join(fixture.root, 'filmes-cache.sqlite'))).toBe(false)
    })
  })

  const tmdb = Effect.service(Tmdb)

  describe('recorded failures', () => {
    const RIO = 'filme-rio-abaixo-2015-cb01025b85e0'

    const search = Effect.flatMap(tmdb, (source) =>
      source.movies('Rio Abaixo', 2015),
    )

    test('a broken failure recording is an internal error', async () => {
      const fixture = useFixture()
      const dir = recordingsCopy(fixture)
      writeFileSync(join(dir, 'tmdb', `${RIO}.falha.json`), '{"vezes": "duas"}')

      const outcome = await fixture.run(search, {
        ...RECORDED,
        FILMES_GRAVACOES: dir,
      })

      expect(outcome.exitCode).toBe(1)
      expect(outcome.output).toMatchObject({ error: { code: 'internal' } })
    })
  })

  test('a film’s card says it is a film, with no seasons', async () => {
    const card = await useFixture().ok(filmCard({ film: 'tt9000601' }))

    expect(card).toMatchObject({ kind: 'film', endYear: null, seasons: null })
  })
})

describe('evaluate', () => {
  const reports = (fixture: Fixture) => ({
    FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
  })

  describe('avaliar', () => {
    test('writes the results without opening a Session', async () => {
      const fixture = useFixture()
      const before = await fixture.ok(openSessions)
      const events: EvaluationProgress[] = []
      const result = await fixture.ok(
        evaluate({
          onProgress: progressTo((event) => void events.push(event)),
        }),
        reports(fixture),
      )

      expect(await fixture.ok(openSessions)).toEqual(before)
      expect(result.offline.people.people).toBe(4)
      expect(result.offline.people.heldOut4Plus).toBe(5)
      expect(result.offline.movielens.people).toBe(0)
      expect(result.online.sessions).toBe(0)
      expect(result.priority).toBe('offline')
      expect(result.file).toBe(
        join(fixture.root, 'avaliacoes', '2026-11-20.md'),
      )
      const text = readFileSync(result.file, 'utf8')
      for (const part of [
        'Recall@50',
        'Cobertura',
        'Pesos',
        'Versões dos dados',
        'notas.csv',
      ])
        expect(text).toContain(part)
      expect(result.warnings).toEqual([
        'A amostra offline do MovieLens exige ml-32m/ratings.csv e ml-32m/links.csv no Catálogo.',
      ])
      // Progress goes from 0 to 100, in order, with Python's messages.
      expect(events[0]).toEqual({
        progress: 0,
        total: 100,
        message: 'Lendo o Feedback e os diários',
      })
      expect(events.at(-1)).toEqual({
        progress: 100,
        total: 100,
        message: 'Relatório gravado',
      })
      const values = events.map((e) => e.progress)
      expect([...values].sort((a, b) => a - b)).toEqual(values)
    })
  })
})

describe('metrics', () => {
  // Metrics

  // The metrics `evaluate` gained in #171: the predicted rating's error, the
  // top 5's similarity, and satisfaction and disagreement.

  describe('evaluate --replay-sessions (#553)', () => {
    test('without Sessions, the summary has nothing to average', async () => {
      const fixture = useFixture()
      expect(await fixture.ok(replaySessions)).toEqual({
        date: '2026-11-20',
        sessions: [],
        summary: {
          sessions: 0,
          refusedTop5: null,
          meanVotesTop5: null,
          before1970Top5: null,
        },
      })
    })
  })
})
describe('movielens', () => {
  /** Fixture films, so the sample's training reaches real Candidates. */
  const FILMS = [
    '9000101',
    '9000102',
    '9000103',
    '9000104',
    '9000105',
    '9000106',
  ]

  /** A Catalog copy with `ml-32m/` holding `files`. */
  const catalogWith = (
    fixture: Fixture,
    files: Record<string, string>,
  ): string => {
    const catalog = join(fixture.root, 'catalogo')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    mkdirSync(join(catalog, 'ml-32m'), { recursive: true })
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(catalog, 'ml-32m', name), text)
    return catalog
  }

  const evaluateOutcome = async (fixture: Fixture, vars: Vars) => {
    return fixture.run(evaluate(), {
      ...vars,
      FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
    })
  }

  const ratings = (
    rows: string[],
    header = 'userId,movieId,rating,timestamp',
  ) => [header, ...rows].join('\n') + '\n'

  const links =
    '﻿movieId,imdbId,tmdbId\r\n' +
    FILMS.map((f, i) => `${i + 1},${f},${i}\r\n`).join('') +
    '7,,7\r\n'

  /** 1,100 users, so 100 stay out of the sample and feed the neighbours. */
  const manyRatings = (mappedUsers = 1100) => {
    const rows: string[] = []
    for (let user = 1; user <= mappedUsers; user++)
      for (let film = 1; film <= 6; film++)
        if ((user + film) % 3 !== 0)
          rows.push(
            `${user},${film},${((user * film) % 5) + 1}${film % 2 ? '.5' : ''},${1_600_000_000 + user * 1000 + film * 7}`,
          )
    // Keep the draw fixed. Users beyond the test population only rated
    // movie 7, which has no IMDb id and cannot enter the evaluation.
    for (let user = mappedUsers + 1; user <= 1100; user++)
      rows.push(`${user},7,3,1600000000`)
    // A repeated rating: the later one wins, an earlier one is ignored.
    rows.push('5,1,1,1600005000', '5,1,5,1500000000')
    return ratings(rows)
  }

  describe('avaliar on MovieLens files', () => {
    test('a manifest without the MovieLens dump is invalid_versions', async () => {
      const fixture = useFixture()
      const catalog = catalogWith(fixture, {
        'links.csv': links,
        'ratings.csv': manyRatings(),
      })
      const manifest = join(fixture.root, 'versoes.json')
      writeFileSync(manifest, JSON.stringify({ dumps: {} }))
      const engine = await evaluateOutcome(fixture, {
        FILMES_CATALOGO: catalog,
        FILMES_VERSOES: manifest,
      })
      expect(engine.output).toMatchObject({
        error: { code: 'invalid_versions' },
      })
      const missing = await fixture.run(evaluate(), {
        FILMES_CATALOGO: catalog,
        FILMES_VERSOES: join(fixture.root, 'none.json'),
        FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
      })
      expect(missing.output).toEqual({
        error: {
          code: 'invalid_versions',
          message: `${join(fixture.root, 'none.json')}: sem fonte e data de ml-32m.zip ([Errno 2] No such file or directory: '${join(fixture.root, 'none.json')}')`,
        },
      })
    })
  })

  test('another seed draws other users, and the report says which', async () => {
    const fixture = useFixture()
    const vars = {
      FILMES_CATALOGO: catalogWith(fixture, {
        'links.csv': links,
        'ratings.csv': manyRatings(150),
      }),
      FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
    }
    const usual = await fixture.ok(evaluate(), vars)
    const other = await fixture.ok(evaluate({ seed: 28 }), vars)

    expect(usual.movielensSample).toEqual({ seed: 27, users: 1000 })
    expect(other.movielensSample).toEqual({ seed: 28, users: 1000 })
    expect(other.offline.movielens).not.toEqual(usual.offline.movielens)
    expect(readFileSync(other.file, 'utf8')).toContain(
      'usou a semente 28 e sorteou 1000 usuários',
    )
  })

  describe('evaluate: each signal taken out (#3822)', () => {
    /** 5,000 users, 1,000 of them on films of the fixture, so about 200 of
     * the sample. Half dislike the films of one series. The others like them:
     * some then like its fifth, and some, with all five seen, Fronteira,
     * which is not in it and which those who dislike it dislike. The
     * last films of each are the ones held out. */
    const FRONTEIRA = 8
    const BARULHO = 9
    const tastes = () => {
      const rows: string[] = []
      for (let user = 1; user <= 5000; user++) {
        const kind = user % 10
        const rating = kind >= 5 ? 5 : 1
        const rated: ReadonlyArray<readonly [number, number]> =
          user > 1000
            ? [[7, 3]]
            : [
                ...[1, 2, 3, 4, 5].map((film) => [film, rating] as const),
                ...(kind >= 8
                  ? []
                  : [[BARULHO, 3] as const, [FRONTEIRA, rating] as const]),
              ]
        for (const [at, [film, value]] of rated.entries())
          rows.push(`${user},${film},${value},${1_600_000_000 + at * 7}`)
      }
      return ratings(rows)
    }

    const measured = async (
      fixture: Fixture,
      ratingsCsv = tastes(),
      signals: EvaluateRequest['signals'] = true,
    ) => {
      await linkedFilms(
        fixture,
        'serie',
        ['Q9382302', 'Série do Farol'],
        FILMS.slice(0, 5).map((id) => `tt${id}`),
      )
      const catalog = catalogWith(fixture, {
        'links.csv': `${links}${FRONTEIRA},9000401,8\r\n${BARULHO},9000501,9\r\n`,
        'ratings.csv': ratingsCsv,
      })
      return fixture.ok(evaluate({ signals }), {
        FILMES_CATALOGO: catalog,
        FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
      })
    }

    // Compare grouped signals against the same full evaluation used for
    // the repeatability check. A third identical run costs several seconds.
    const checkGroupedSignals = async (
      fixture: Fixture,
      alone: Awaited<ReturnType<typeof measured>>,
    ) => {
      const sets = await measured(fixture, tastes(), [
        ['neighbors'],
        ['neighbors', 'imdb_rating'],
      ])

      const [one, both] = sets.signals!.movielens
      expect(sets.signals!.movielens).toHaveLength(2)
      expect(one).toEqual(
        alone.signals!.movielens.find((s) => s.signal === 'neighbors'),
      )
      if (one?.status !== 'gain' || both?.status !== 'gain')
        throw new Error('the sets were not measured')
      expect(both.signal).toBe('neighbors + imdb_rating')
      expect(both.changes.place).not.toEqual(one.changes.place)
      expect(readFileSync(sets.file, 'utf8')).toContain(
        '| neighbors + imdb_rating |',
      )
    }

    test('measures signals consistently alone and in groups', async () => {
      const fixture = useFixture()
      const result = await measured(fixture)
      const report = readFileSync(result.file, 'utf8')
      const { movielens, people } = result.signals!

      const byName = new Map(movielens.map((s) => [s.signal, s]))
      const series = byName.get('series')
      if (series === undefined || series.status === 'not_measured')
        throw new Error('series was not measured')
      // Its fifth film falls without it.
      const { place } = series.changes
      expect(place.margin).toBeGreaterThan(0)
      expect(place.change).toBeGreaterThan(place.margin)
      expect(series).toMatchObject({ status: 'gain', worse: [] })
      // Only the neighbourhood knows who will like Fronteira.
      expect(byName.get('neighbors')).toMatchObject({
        status: 'gain',
        worse: [],
      })
      expect(Object.keys(series.changes)).toEqual([
        'place',
        'recall50',
        'coverageTop5',
        'strengthOrder',
        'similarityTop5',
      ])
      // Nobody of MovieLens states a taste, vetoes or keeps a watchlist, and
      // the critics are asked on demand: not measured, never "no gain".
      for (const name of ['stated', 'vetoes', 'watchlist', 'critics', 'moods'])
        expect(byName.get(name)?.status).toBe('not_measured')

      // Four Pessoas are too few: no number of theirs comes out.
      expect(people.length).toBe(movielens.length)
      for (const signal of people)
        expect(Object.keys(signal).sort()).toEqual([
          'reason',
          'signal',
          'status',
        ])
      const section = report.slice(
        report.indexOf('## Sinais'),
        report.indexOf('## Online'),
      )
      for (const { signal } of movielens)
        expect(section).toContain(`| ${signal} |`)
      expect(section).not.toMatch(/bruno|iara|rosa|teo/i)

      expect((await measured(fixture)).signals).toEqual(result.signals)
      expect(readFileSync(result.file, 'utf8')).toBe(report)
      await checkGroupedSignals(fixture, result)
    })

    test('a signal that moves no held-out film up is no gain, over the order the Recomendação gives', async () => {
      const result = await measured(useFixture(), manyRatings(150))
      const series = result.signals!.movielens.find(
        (s) => s.signal === 'series',
      )
      if (series === undefined || series.status === 'not_measured')
        throw new Error('series was not measured')
      expect(series).toMatchObject({
        status: 'no_gain',
        changes: { place: { change: 0 } },
      })
      // It makes the top 5 more alike by more than the margin: the number is
      // shown, and never counts against it (the Owner, 2026-12-26).
      const { similarityTop5 } = series.changes
      expect(similarityTop5.change).toBeGreaterThan(similarityTop5.margin)
      expect(series.worse).toEqual([])
      const { retrieved, filmsTop5, withEvidence } = result.offline.movielens
      expect(result.signals!.whole).toMatchObject({
        retrieved,
        filmsTop5,
        withEvidence,
      })
    })
  })

  describe('the report YAML, edges', () => {
    test('an empty mapping, a list and a scalar at the top', () => {
      expect(dumpReportYaml({})).toBe('{}\n')
      expect(dumpReportYaml([])).toBe('[]\n')
      expect(dumpReportYaml('x')).toBe('x\n...\n')
      expect(dumpReportYaml(null)).toBe('null\n...\n')
      expect(
        dumpReportYaml({ a: Number.NaN, b: Infinity, c: -Infinity, d: 1e-5 }),
      ).toBe('a: .nan\nb: .inf\nc: -.inf\nd: 1.0e-05\n')
    })

    test('a key PyYAML would not keep simple, or a line break, is refused', () => {
      expect(() => dumpReportYaml({ e: 'a\nb' })).toThrow(RangeError)
      expect(() => dumpReportYaml({ '': 1 })).toThrow(RangeError)
      expect(() => dumpReportYaml({ ['k'.repeat(128)]: 1 })).toThrow(RangeError)
    })
  })
})

// What outlives a restart of the app (#1800): the seed rankings of the Grade de sementes and the start-up reload's
// mark, in the cache file, kept only under the engine's code. Each `fixture.ok` is a fresh engine,
// as a restarted process is.

const BUILT = { FILMES_ENGINE_CODE: 'c0ffee1' }

/** Takes every source of the Parecença but the director out of the file,
 * in place: a ranking measured now differs from the one before. */
const dropSeedSimilarity = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec(
    'DELETE FROM genoma_relevancias; DELETE FROM tags_do_modelo; DELETE FROM tags_movielens; DELETE FROM vizinhos',
  )
  db.close()
}

describe('the seed rankings across a restart', () => {
  const group = { attendees: ['bruno', 'iara'] }

  test('a restart of the same code on the same file reads them back instead of measuring', async () => {
    const fixture = useFixture()
    const fresh = await fixture.ok(seedGrid(group), BUILT)
    expect(await fixture.ok(warmSeedGrids, BUILT)).toBeGreaterThan(1)

    dropSeedSimilarity(fixture.database)

    expect(await fixture.ok(seedGrid(group), BUILT)).toEqual(fresh)
  })

  test('another engine code measures them again', async () => {
    const fixture = useFixture()
    const fresh = await fixture.ok(seedGrid(group), BUILT)
    await fixture.ok(warmSeedGrids, BUILT)

    dropSeedSimilarity(fixture.database)

    expect(
      await fixture.ok(seedGrid(group), { FILMES_ENGINE_CODE: 'deadbee' }),
    ).not.toEqual(fresh)
  })

  test('another engine code that measures them the same way reads them back (#3429)', async () => {
    const fixture = useFixture()
    const same = { ...BUILT, FILMES_RANKING_CODE: 'ab1e' }
    const fresh = await fixture.ok(seedGrid(group), same)
    await fixture.ok(warmSeedGrids, same)

    dropSeedSimilarity(fixture.database)

    const next = { ...same, FILMES_ENGINE_CODE: 'deadbee' }
    expect(await fixture.ok(warmSeedGrids, next)).toBeGreaterThan(1)
    expect(await fixture.ok(seedGrid(group), next)).toEqual(fresh)
    expect(
      await fixture.ok(seedGrid(group), {
        ...BUILT,
        FILMES_RANKING_CODE: '0ther',
      }),
    ).not.toEqual(fresh)
  })

  test('without it nothing is kept', async () => {
    const fixture = useFixture()
    const fresh = await fixture.ok(seedGrid(group))
    await fixture.ok(warmSeedGrids)

    dropSeedSimilarity(fixture.database)

    expect(await fixture.ok(seedGrid(group), BUILT)).not.toEqual(fresh)
  })
})

describe.skipIf(process.env.FILMES_ENGINE_TEST_STORE !== 'sqlite')(
  'the start-up reload across a restart',
  () => {
    const skipped = async (fixture: Fixture, vars: Vars = BUILT) =>
      (await fixture.ok(reloadIfBehind, vars)).skipped

    const unseenBy = async (fixture: Fixture, person: string) =>
      (
        await fixture.ok(
          browseCatalog({ person, seen: 'unseen', limit: 60 }),
          BUILT,
        )
      ).films.map((film) => film.id)

    test('a restart after the app wrote through both files skips it, and the database has the write', async () => {
      const fixture = useFixture()
      expect(await skipped(fixture)).toBe(false)
      const film = (await unseenBy(fixture, 'bruno'))[0]!
      await fixture.ok(personSeen({ person: 'bruno', film }), BUILT)

      expect(await skipped(fixture)).toBe(true)
      expect(await unseenBy(fixture, 'bruno')).not.toContain(film)
    })

    test('a write that reached users.sqlite alone reloads at the next start', async () => {
      const fixture = useFixture()
      await fixture.ok(reloadIfBehind, BUILT)
      // As the daily Avisos claim their run: a write outside a transaction.
      await fixture.ok(
        Effect.flatMap(DataStore, (store) =>
          store.write('notifications/last-run.json', '{"day":"2026-11-20"}\n'),
        ),
        BUILT,
      )

      expect(await skipped(fixture)).toBe(false)
      expect(await skipped(fixture)).toBe(true)
    })

    test('an engine with a fix repairs the rows the one before wrote wrong, whatever else it keeps (#3429)', async () => {
      const fixture = useFixture()
      const before = { ...BUILT, FILMES_RANKING_CODE: 'ab1e' }
      const film = (await unseenBy(fixture, 'bruno'))[0]!
      await fixture.ok(personSeen({ person: 'bruno', film }), before)
      await fixture.ok(reloadIfBehind, before)
      // What a wrong write leaves: her file has the film, the row does not.
      const db = new DatabaseSync(fixture.database)
      db.prepare('DELETE FROM ja_visto WHERE pessoa = ? AND filme_id = ?').run(
        'bruno',
        film,
      )
      db.close()
      expect(await skipped(fixture, before)).toBe(true)
      expect(await unseenBy(fixture, 'bruno')).toContain(film)

      const fixed = { ...before, FILMES_ENGINE_CODE: 'deadbee' }
      expect(await skipped(fixture, fixed)).toBe(false)
      expect(await unseenBy(fixture, 'bruno')).not.toContain(film)
    })

    test('another engine code, or none, always reloads', async () => {
      const fixture = useFixture()
      await fixture.ok(reloadIfBehind, BUILT)

      expect(await skipped(fixture, { FILMES_ENGINE_CODE: 'deadbee' })).toBe(
        false,
      )
      expect(await skipped(fixture, {})).toBe(false)
    })
  },
)

// The next version's start-up reload holds the derived database's write lock for half a minute, on the file the version
// still live writes to (#3168).
test('a write waits for another process’s lock without holding the event loop', async () => {
  const fixture = useFixture()
  using other = new DatabaseSync(fixture.database)
  other.exec('BEGIN IMMEDIATE')
  let asked = 0
  const outcome = await withObserver(
    {
      gitFork() {},
      opened(_, db) {
        const exec = db.exec.bind(db)
        db.exec = (sql) => {
          if (sql === 'BEGIN IMMEDIATE') {
            asked += 1
            // The other process ends on a later turn: a wait that holds the
            // event loop never gets there.
            if (asked === 1) setImmediate(() => other.exec('COMMIT'))
          }
          exec(sql)
        }
      },
    },
    () =>
      fixture.run(
        watchlistAdd({ person: 'bruno', film: 'tt9000303', addedBy: 'bruno' }),
        {},
        { owner: 'bruno' },
      ),
  )
  expect(outcome).toMatchObject({ exitCode: 0 })
  expect(asked).toBeGreaterThan(1)
})

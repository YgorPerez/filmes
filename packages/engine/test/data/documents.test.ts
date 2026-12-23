import { join, relative } from 'node:path'
import { expect, test, describe } from 'vite-plus/test'
import {
  allDocuments,
  type StoredDocument,
  writeDocuments,
  DataStore,
  ENGINE_AUTHOR,
  type DataStoreShape,
  accountLimits,
  makeEngine,
  personCreate,
  importImdb,
  joinSession,
  recommendSession,
  signIn,
  storeAnswers,
  readRating,
  parseYaml,
  pyDate,
  pyIterate,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  importTrakt,
  personSeen,
  personState,
  rebuild,
  reloadData,
  removeImport,
  watchlistAdd,
  heart,
  history,
  socialCounts,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, onSqlite, ROOT, type Fixture } from '../fixture.ts'
import { Effect } from 'effect'
import { readdirSync, readFileSync, copyFileSync } from 'node:fs'
import { TestClock } from 'effect/testing'
import { AUTHOR, makeAdmin, signUp, quotas } from './accounts.ts'
import { DatabaseSync } from 'node:sqlite'
import { watch } from '../social/watch.ts'
import { zipOf } from '../imports/zip.ts'

describe('documents', () => {
  // Documents

  // Every document of a store, and a set of them into an empty users.sqlite
  // (#1005, `pnpm anon:copy`): the fixture's documents read through one
  // store come out the same through the other, and a store that already has
  // documents refuses them.

  test('the documents of one store go into an empty users.sqlite as they are', async () => {
    const fixture = useFixture()
    const documents = await fixture.ok(allDocuments)
    expect(documents.map((d) => d.path)).toContain('people/bruno.md')

    const copy = {
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: join(fixture.root, 'copy-users.sqlite'),
    }
    expect(await fixture.ok(writeDocuments(documents, 'a copy'), copy)).toBe(
      documents.length,
    )
    const copied: StoredDocument[] = await fixture.ok(allDocuments, copy)
    expect(copied.map((d) => [d.path, Buffer.from(d.body).toString()])).toEqual(
      documents.map((d) => [d.path, Buffer.from(d.body).toString()]),
    )

    const again = await fixture.run(writeDocuments(documents, 'again'), copy)
    expect(again.exitCode).toBe(2)
    const git = await fixture.run(writeDocuments(documents, 'git'), {
      FILMES_DATA_STORE: 'git',
    })
    expect(git.exitCode).toBe(2)
  })

  // Data store

  // The DataStore over the fixture's filmes-dados: documents by their
  // relative path, through the engine's own layer.

  const store = <A, E>(use: (s: DataStoreShape) => Effect.Effect<A, E>) =>
    Effect.flatMap(DataStore, use)

  describe('DataStore', () => {
    test('reads a Pessoa by her path in filmes-dados', async () => {
      const fixture = useFixture()
      const text = await fixture.ok(store((s) => s.read('people/bruno.md')))
      expect(text).toBe(fixture.docs.read('people/bruno.md'))
    })

    test('a path with no document reads as null', async () => {
      const fixture = useFixture()
      expect(await fixture.ok(store((s) => s.read('people/ninguem.md')))).toBe(
        null,
      )
    })

    test('lists the documents under a prefix, by relative path', async () => {
      const fixture = useFixture()
      const people = await fixture.ok(store((s) => s.list('people')))
      expect(people).toContain('people/bruno.md')
      expect(people.every((path) => path.startsWith('people/'))).toBe(true)
      expect(await fixture.ok(store((s) => s.list('nada-aqui')))).toEqual([])
    })

    test('writes text and bytes, creating the folder, and removes them', async () => {
      const fixture = useFixture()
      const bytes = new Uint8Array([0, 159, 146, 150])
      await fixture.ok(
        store((s) =>
          s.transaction({ author: ENGINE_AUTHOR, message: 'scratch' }, () =>
            Effect.gen(function* () {
              yield* s.write('scratch/a.md', 'olá\n')
              yield* s.write('imports/zed/b.bin', bytes)
            }),
          ),
        ),
      )
      expect(fixture.docs.read('scratch/a.md')).toBe('olá\n')
      expect(
        await fixture.ok(store((s) => s.readBytes('imports/zed/b.bin'))),
      ).toEqual(bytes)
      await fixture.ok(store((s) => s.remove('scratch/a.md')))
      expect(fixture.docs.exists('scratch/a.md')).toBe(false)
      await fixture.ok(store((s) => s.remove('scratch/a.md')))
    })

    test('a path that leaves filmes-dados is invalid_usage', async () => {
      const fixture = useFixture()
      for (const path of ['../fora.md', '/etc/passwd', 'people/../../x'])
        expect(await fixture.run(store((s) => s.read(path)))).toMatchObject({
          output: { error: { code: 'invalid_usage' } },
        })
    })

    test.skipIf(onSqlite)(
      'without FILMES_DADOS, a read is missing_config',
      async () => {
        const fixture = useFixture()
        const outcome = await fixture.run(
          store((s) => s.read('people/bruno.md')),
          { FILMES_DADOS: undefined },
        )
        expect(outcome).toMatchObject({
          output: { error: { code: 'missing_config' } },
        })
      },
    )
  })
})

describe('data folder guard', () => {
  const SOURCES = [
    'packages/engine/src',
    'packages/mcp-server/src',
    'frontend/src',
  ]

  const DATA = 'packages/engine/src/data/'

  const APP = 'frontend/src/'

  const sourceFiles = (folder: string): string[] =>
    readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          /\.tsx?$/.test(entry.name) &&
          !/\.test\.tsx?$/.test(entry.name),
      )
      .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)))

  /** Why a source file breaks the rule, or null. In the app, the folder's
   * variable beside `node:fs` is a read of it too. */
  const dataFolderAccess = (text: string, app = false): string | null => {
    if (/\.path\(\s*['"]data['"]\s*\)/.test(text))
      return "reads env.path('data')"
    const fs = /from 'node:fs(\/promises)?'/.test(text)
    if (fs && /\blocate\(/.test(text))
      return 'imports node:fs beside a DataStore location'
    if (app && fs && /\b(DATA_REPO_PATH|FILMES_DADOS)\b/.test(text))
      return 'imports node:fs beside the data folder variable'
    return null
  }

  describe('the data folder guard', () => {
    test('no source outside src/data/ touches filmes-dados', () => {
      const offenders = SOURCES.flatMap(sourceFiles)
        .filter((file) => !file.startsWith(DATA))
        .flatMap((file) => {
          const why = dataFolderAccess(
            readFileSync(join(ROOT, file), 'utf8'),
            file.startsWith(APP),
          )
          return why === null ? [] : [`${file}: ${why}`]
        })
      expect(offenders).toEqual([])
    })

    test('catches the folder read from the environment and fs beside a location', () => {
      expect(
        dataFolderAccess("const root = yield* env.path('data')"),
      ).not.toBeNull()
      expect(
        dataFolderAccess(
          "import { rmSync } from 'node:fs'\nconst f = yield* store.locate(p)",
        ),
      ).not.toBeNull()
      expect(
        dataFolderAccess(
          "import { readdirSync } from 'node:fs'\nreaddirSync(env.DATA_REPO_PATH)",
          true,
        ),
      ).not.toBeNull()
      expect(dataFolderAccess("const db = yield* env.path('database')")).toBe(
        null,
      )
    })
  })
})

describe('limits', () => {
  // Limits

  // Write limits per Conta (#527, map #458): a token bucket over the store's
  // transactions. Numbers in `config/limits.toml`; an admin is exempt. The
  // clock is the TestClock. The quotas are in quotas.test.ts.

  /** Creates Pessoa `n`, giving `ok` or the error's code; never fails. */
  const create = (n: number) =>
    personCreate({ name: `Pessoa ${n}`, author: AUTHOR }).pipe(
      Effect.as('ok'),
      Effect.catchTag('EngineError', (error) => Effect.succeed(error.code)),
    )

  describe('write limits', () => {
    test('config/limits.toml has the numbers of #527', async () => {
      const fixture = useFixture()
      expect(await fixture.ok(accountLimits)).toEqual({
        writes: { per_minute: 60, burst: 20 },
        quotas: { people: 200, open_sessions: 30, imports_per_day: 10 },
        sign_ups: { per_hour_per_ip: 20 },
        failure_reports: {
          new_failures_per_day: 50,
          nameless_failures_per_day: 15,
          nameless_pushes_per_day: 5,
          kept: 5000,
          images_kept: 200,
        },
      })
    })

    test('a burst of more than 20 writes is refused until the bucket refills', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      const codes = await fixture.ok(
        Effect.gen(function* () {
          const at0: string[] = []
          for (let n = 1; n <= 21; n++) at0.push(yield* create(n))
          // One write a second comes back.
          yield* TestClock.adjust('1 second')
          const after = yield* create(22)
          return { at0, after }
        }).pipe(Effect.provide(TestClock.layer())),
        {},
        ana.as,
      )
      expect(codes.at0.slice(0, 20)).toEqual(Array(20).fill('ok'))
      expect(codes.at0[20]).toBe('rate_limited')
      expect(codes.after).toBe('ok')
    })

    test('each Conta has her own bucket, and an admin has none', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      const beto = await signUp(fixture, 'beto', 'Beto')
      makeAdmin(fixture, beto.person)
      const engine = makeEngine(fixture.vars)
      try {
        const burst = (from: number) =>
          Effect.gen(function* () {
            const done: string[] = []
            for (let n = from; n < from + 25; n++) done.push(yield* create(n))
            return done
          }).pipe(Effect.provide(TestClock.layer()))
        const ofAna = await engine.run(burst(1), ana.as)
        const ofBeto = await engine.run(burst(100), beto.as)
        expect(ofAna.exitCode === 0 && ofAna.output.at(-1)).toBe('rate_limited')
        expect(ofBeto.exitCode === 0 && ofBeto.output).toEqual(
          Array(25).fill('ok'),
        )
      } finally {
        await engine.dispose()
      }
    })
  })

  // Quotas

  // Quotas per Conta (#527, map #458): the Pessoas a Conta keeps, the
  // Sessions she has open and the imports of a day, the store in maintenance
  // (#483) and the sign-ups. Numbers in `config/limits.toml`; an admin is
  // exempt.

  /** `ok`, or the error's code. */
  const codeOf = (exit: { exitCode: number; output: unknown }) =>
    exit.exitCode === 0
      ? 'ok'
      : (exit.output as { error: { code: string } }).error.code

  describe('maintenance (#483)', () => {
    test('FILMES_MAINTENANCE takes only 0 or 1', async () => {
      const fixture = useFixture()
      expect(
        codeOf(await fixture.run(storeAnswers, { FILMES_MAINTENANCE: 'sim' })),
      ).toBe('invalid_config')
    })
  })

  describe('quotas', () => {
    test('a guest of the Session link counts for the Session Dono', async () => {
      const fixture = useFixture()
      quotas(fixture, { people: 1 })
      const ana = await signUp(fixture, 'ana', 'Ana')
      await fixture.ok(
        personCreate({ name: 'Caio', author: AUTHOR }),
        {},
        ana.as,
      )
      const opened = await fixture.ok(
        recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
        {},
        ana.as,
      )
      const joined = await fixture.run(
        joinSession({ session: opened.session.id, name: 'Dora' }),
        {},
        { account: null },
      )
      expect(codeOf(joined)).toBe('quota_exceeded')
    })

    test('a Conta makes up to `imports_per_day` imports a day; the next is refused', async () => {
      const fixture = useFixture()
      quotas(fixture, { imports_per_day: 1 })
      const ana = await signUp(fixture, 'ana', 'Ana')
      const csv = readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))
      const importing = (content: Uint8Array, today = '2026-11-20') =>
        fixture.run(
          importImdb({
            person: ana.person,
            original: 'ratings.csv',
            content,
            author: AUTHOR,
          }),
          { FILMES_HOJE: today },
          ana.as,
        )
      expect(codeOf(await importing(csv))).toBe('ok')
      // The same file again stores nothing new: it does not count.
      expect(codeOf(await importing(csv))).toBe('ok')
      const other = Buffer.concat([csv, Buffer.from('\n')])
      const refused = await importing(other)
      expect(refused.output).toEqual({
        error: {
          code: 'quota_exceeded',
          reason: 'imports_quota',
          message:
            'Esta conta já fez 1 import hoje, o limite. Tente de novo amanhã.',
        },
      })
      expect(codeOf(await importing(other, '2026-11-21'))).toBe('ok')
    })
  })

  describe('sign-ups', () => {
    test('a login that would make a new account is refused when the caller allows none; an account that exists logs in', async () => {
      const fixture = useFixture()
      await signUp(fixture, 'ana', 'Ana')
      const closed = { newAccounts: false }
      expect(
        await fixture.ok(
          signIn(
            { sub: 'beto', email: 'beto@example.org', name: 'Beto' },
            closed,
          ),
        ),
      ).toEqual({
        kind: 'limited',
      })
      expect(fixture.docs.exists('people/beto.md')).toBe(false)
      const again = await fixture.ok(
        signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }, closed),
      )
      expect(again.kind).toBe('account')
    })
  })

  describe('a Nota as the Dono writes it', () => {
    test.each([
      ['4', 4, null],
      [' 4,5 ', 4.5, null],
      ['4.5', 4.5, null],
      ['0,5', 0.5, null],
      ['8/10', 4, '8/10'],
      ['9,5 / 10', 4.75, '9,5/10'],
      ['10/10', 5, '10/10'],
    ])('%j', async (text, rating, tenScale) => {
      const fixture = useFixture()

      expect(await fixture.ok(readRating(text))).toEqual({ rating, tenScale })
    })
  })

  describe('YAML as PyYAML reads it', () => {
    test.each([
      ['a: [unclosed\n', /sufficiently indented/],
      ['a: !!binary aGk=\n', /Unresolved tag/],
      ['a: <<\n', /no constructor|could not determine a constructor/],
      ['{<<: 1}\n', /mappings for merging/],
      ['? [a]\n: 1\n', /unhashable key/],
      ['a: 0b_\n', /invalid literal for int\(\) with base 2/],
      ['a: =\n', /tag:yaml.org,2002:value/],
      ['a: "\x7f"\n', /unacceptable character #x007f/],
    ])('refuses what PyYAML refuses: %j', (text, message) => {
      expect(() => parseYaml(text)).toThrow(message)
    })
  })

  describe('a date the engine writes', () => {
    test('is a date to Python', () => {
      const date = pyDate('2026-01-05')

      expect(pyTruthy(date)).toBe(true)
      expect(pyStrValue(date)).toBe('2026-01-05')
      expect(pyReprValue(date)).toBe('datetime.date(2026, 1, 5)')
      expect(yamlToJson(new Map([['d', date]]))).toEqual({ d: '2026-01-05' })
      expect(() => pyIterate(date)).toThrow(
        "TypeError: 'datetime.date' object is not iterable",
      )
    })
  })
})

describe('data reload', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const traktZip = () =>
    zipOf(
      ['ratings-movies.json', 'watched-history-1.json'].map(
        (name) =>
          [
            `trakt-export/${name}`,
            readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
          ] as const,
      ),
    )

  /** Every table, its rows as JSON in a stable order. */
  const tables = (database: string): Record<string, string[]> => {
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      const names = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all()
        .map((row) => String(row['name']))
      return Object.fromEntries(
        names.map((name) => [
          name,
          db
            .prepare(`SELECT * FROM "${name}"`)
            .all()
            .map((row) => JSON.stringify(Object.values(row)))
            .sort(),
        ]),
      )
    } finally {
      db.close()
    }
  }

  /** A fresh `rebuild` of the fixture's filmes-dados as it is now, into a
   * database of its own. */
  const freshRebuild = async (fixture: Fixture): Promise<string> => {
    const database = join(fixture.root, 'rebuild.sqlite')
    await fixture.ok(rebuild, { FILMES_BANCO: database })
    return database
  }

  describe('reloadData', () => {
    test('a database built before the writes, reloaded, equals a fresh rebuild', async () => {
      const fixture = useFixture()
      // Teo's Trakt export is in the database the VPS gets...
      const { file } = await fixture.ok(
        importTrakt({
          person: 'teo',
          original: 'trakt.zip',
          content: traktZip(),
          author: AUTHOR,
        }),
      )
      const before = join(fixture.root, 'before.sqlite')
      copyFileSync(fixture.database, before)
      // ...and these writes happen after it was built.
      await fixture.ok(removeImport({ file, person: 'teo', author: AUTHOR }))
      await fixture.ok(personCreate({ name: 'Olga', aliases: ['Olguinha'] }))
      await fixture.ok(
        personState({
          person: 'bruno',
          text: 'adora filme de farol',
          source: 'conversa',
          reaction: 'like',
          target: 'tt9000101',
        }),
      )
      await fixture.ok(
        personSeen({ person: 'olga', film: 'tt9000102', rating: '4' }),
      )
      await fixture.ok(
        watchlistAdd({ person: 'olga', film: 'tt9000301', addedBy: 'bruno' }),
      )
      const { session } = await fixture.ok(
        recommendSession({ attendees: ['dono', 'bruno'] }),
      )
      await fixture.ok(
        watch('bruno', { film: 'tt9000103', rating: 7, text: 'Vidro.' }),
        {},
        { owner: 'bruno' },
      )
      await fixture.ok(
        watch('bruno', { film: 'tt9000104' }),
        {},
        { owner: 'bruno' },
      )

      const reload = await fixture.ok(reloadData, { FILMES_BANCO: before })

      expect(reload.people).toContain('olga')
      expect(reload.sessions).toContain(session.id)
      expect(tables(before)).toEqual(tables(await freshRebuild(fixture)))
    })
  })

  test('a second reload leaves unchanged facts in place', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personSeen({ person: 'bruno', film: 'tt9000102', rating: '4' }),
    )
    expect((await fixture.ok(reloadData)).people).toContain('bruno')
    using db = new DatabaseSync(fixture.database)
    db.exec(`CREATE TRIGGER keep_ratings BEFORE DELETE ON notas BEGIN
    SELECT RAISE(ABORT, 'unchanged rating'); END`)
    expect((await fixture.ok(reloadData)).people).toContain('bruno')
  })

  // The Diário's entries move into the Histórico (#1744, map #1740): the start-up reload turns every `diary/<slug>/<id>.md`
  // into a `## Já vistos` line of hers with its day, Nota, Resenha, spoiler, "só eu" and Revisão, and the document goes. The
  // watch keeps the entry's id: its Fato and its target (`diary:<id>`) stay, so Curtidas and comments still find it.
  describe('the Diário entries move into the Histórico', () => {
    const entry = (
      fields: Record<string, string | number | boolean | null>,
      writeup = '',
    ) =>
      `---\n${Object.entries(fields)
        .map(([key, value]) => `${key}: ${value === null ? 'null' : value}\n`)
        .join('')}---\n${writeup}`

    /** Two entries of Bruno's, as the Diário wrote them. */
    const withEntries = (fixture: Fixture) => {
      fixture.docs.write(
        'diary/bruno/2026-11-15-1.md',
        entry(
          {
            film: 'tt9000401',
            title: 'Cais',
            watched: '2026-11-15',
            rating: 8,
            rewatched: true,
            spoiler: true,
            visibility: 'public',
            created: '2026-11-16',
          },
          'Lindo até o fim.\nO fim!\n',
        ),
      )
      fixture.docs.write(
        'diary/bruno/2026-11-18-1.md',
        entry({
          film: 'tt9000302',
          title: 'Outro',
          watched: null,
          rewatched: false,
          spoiler: false,
          visibility: 'private',
          created: '2026-11-18',
        }),
      )
    }

    const signUp = async (fixture: Fixture, sub: string, name: string) => {
      const result = await fixture.ok(
        signIn({ sub, email: `${sub}@example.org`, name }),
      )
      if (result.kind !== 'account') throw new Error('no account')
      const as: RunOptions = {
        account: result.account,
        owner: result.login.person,
      }
      return { person: result.login.person, as }
    }

    test('a second reload changes nothing: the entry is migrated once', async () => {
      const fixture = useFixture()
      withEntries(fixture)
      await fixture.ok(reloadData)
      const once = fixture.docs.read('people/bruno.md')
      await fixture.ok(reloadData)
      expect(fixture.docs.read('people/bruno.md')).toBe(once)
    })

    test('the migrated watch keeps its target: a Curtida on the entry still finds it', async () => {
      const fixture = useFixture()
      const olga = await signUp(fixture, 'olga', 'Olga')
      const ana = await signUp(fixture, 'ana', 'Ana')
      fixture.docs.write(
        `diary/${olga.person}/2026-11-15-1.md`,
        entry(
          {
            film: 'tt9000401',
            title: 'Cais',
            watched: '2026-11-15',
            rating: 8,
            rewatched: false,
            spoiler: false,
            visibility: 'public',
            created: '2026-11-16',
          },
          'Lindo.\n',
        ),
      )
      await fixture.ok(reloadData)
      await fixture.ok(heart({ target: 'diary:2026-11-15-1' }), {}, ana.as)
      const counts = await fixture.ok(
        socialCounts({ targets: ['diary:2026-11-15-1'], viewer: ana.person }),
      )
      expect(counts[0]).toMatchObject({
        target: 'diary:2026-11-15-1',
        hearts: 1,
        hearted: true,
      })
    })

    test('an entry that does not read stays, and the others still move', async () => {
      const fixture = useFixture()
      withEntries(fixture)
      const broken = 'diary/bruno/2026-11-19-1.md'
      fixture.docs.write(broken, entry({ film: 'tt9000401', rating: 'oito' }))

      await fixture.ok(reloadData)

      expect(fixture.docs.exists(broken)).toBe(true)
      expect(fixture.docs.exists('diary/bruno/2026-11-15-1.md')).toBe(false)
      expect(
        (
          await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))
        ).items.map((item) => item.target),
      ).toEqual(
        expect.arrayContaining(['diary:2026-11-15-1', 'diary:2026-11-18-1']),
      )
    })
  })
})

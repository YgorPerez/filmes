import {
  appendFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs'
import { basename, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  compareDatabases,
  consult,
  copyAndMigrateDatabase,
  findMigrationPath,
  inspectDatabaseSchema,
  importImdb,
  previewImport,
  rebuild,
  SCHEMA_MIGRATIONS,
  SCHEMA_VERSION,
  schemaHash,
  type Outcome,
  type SchemaMigration,
  validateMigrations,
  recommend,
  searchTitles,
  seasonPreviews,
  update,
  filmPage,
  filmDetails,
  namePage,
  filmReleases,
  DataStore,
  ENGINE_AUTHOR,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture, suiteFixture } from './fixture.ts'
import {
  RECORDED as recordedSources,
  recordingsCopy,
} from './sources/support.ts'
import { createHash } from 'node:crypto'
import { crc32, deflateRawSync, gzipSync, gunzipSync } from 'node:zlib'

describe('rebuild', () => {
  const CATALOG = join(ROOT, 'tests/fixture/catalogo')

  const errorOf = (outcome: Outcome<unknown>) => {
    expect(outcome.exitCode).not.toBe(0)
    return (outcome.output as { error: { code: string; message: string } })
      .error
  }

  /** A fixture with no database, as Python's `cli` (not `banco`). */
  function useEmptyFixture(): Fixture {
    const fixture = useFixture()
    rmSync(fixture.database)
    return fixture
  }

  const rows = async (fixture: Fixture, sql: string) =>
    (await fixture.ok(consult(sql))).rows

  /** Every table, its rows sorted. */
  async function content(fixture: Fixture) {
    const tables = await rows(
      fixture,
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
    const all: Record<string, string[]> = {}
    for (const [table] of tables)
      all[String(table)] = (
        await rows(fixture, `SELECT * FROM "${String(table)}"`)
      )
        .map((row) => JSON.stringify(row))
        .sort()
    return all
  }

  /** A writable copy of the fixture's catalog. */
  function catalogCopy(fixture: Fixture): string {
    const folder = join(fixture.root, 'catalogo')
    cpSync(CATALOG, folder, { recursive: true })
    return folder
  }

  test('loads the fixture catalog', async () => {
    const fixture = useEmptyFixture()

    await fixture.ok(rebuild)

    const lines = readFileSync(join(CATALOG, 'filmes.csv'), 'utf8').split('\n')
    const csvRows = lines.filter((line) => line !== '').length - 1
    expect(await rows(fixture, 'SELECT count(*) FROM filmes')).toEqual([
      [csvRows],
    ])
  })

  test('loads the Donos from filmes-dados', async () => {
    const fixture = useFixture()

    expect(
      await rows(
        fixture,
        'SELECT slug, nome FROM pessoas WHERE dono = 1 ORDER BY slug',
      ),
    ).toEqual([
      ['bruno', 'Bruno'],
      ['vera', 'Vera'],
    ])
  })

  test('the genome reads as loaded, from compact tables and no free pages (#891)', async () => {
    const fixture = useFixture()

    expect(
      await rows(
        fixture,
        "SELECT * FROM genoma WHERE filme_id = 'tt9001103' AND tag = 'feel-good'",
      ),
    ).toEqual([
      [
        'genoma:cd6879d4afbb',
        'tt9001103',
        'feel-good',
        0.85,
        'Tag Genome 2021',
        '2021-12-30',
      ],
    ])
    expect(
      await rows(
        fixture,
        "SELECT type FROM sqlite_master WHERE name = 'genoma'",
      ),
    ).toEqual([['view']])
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    try {
      expect(db.prepare('PRAGMA freelist_count').get()).toEqual({
        freelist_count: 0,
      })
    } finally {
      db.close()
    }
  })

  test('says where the database is and how many rows each table has', async () => {
    const fixture = useEmptyFixture()

    const result = await fixture.ok(rebuild)

    expect(result.database).toBe(fixture.database)
    const names = Object.keys(result.tables)
    expect(names).toEqual([...names].sort())
    expect(names).not.toContain('sqlite_sequence')
    expect(result.tables['filmes']).toBe(
      (await rows(fixture, 'SELECT count(*) FROM filmes'))[0]?.[0],
    )
    expect(result.tables['faixas_etarias']).toBeGreaterThan(0)
    expect(result.tables['normas_tags_movielens']).toBeGreaterThan(0)
    // No temporary file is left next to the database.
    expect(
      readdirSync(fixture.root).filter((f) => f.endsWith('.novo')),
    ).toEqual([])
  })

  test('leaves one file, in WAL mode, and drops what the old one left beside it', async () => {
    const fixture = useEmptyFixture()
    // A `-wal` of some other database: SQLite would replay it onto the new file.
    writeFileSync(`${fixture.database}-wal`, 'not this database')
    writeFileSync(`${fixture.database}-shm`, '')

    await fixture.ok(rebuild)

    const name = basename(fixture.database)
    expect(
      readdirSync(fixture.root).filter((file) => file.startsWith(name)),
    ).toEqual([name])
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    try {
      expect(db.prepare('PRAGMA journal_mode').get()).toEqual({
        journal_mode: 'wal',
      })
    } finally {
      db.close()
    }
  })

  test('twice gives the same database', async () => {
    const fixture = useEmptyFixture()
    await fixture.ok(rebuild)
    const first = await content(fixture)

    await fixture.ok(rebuild)

    expect(await content(fixture)).toEqual(first)
    expect(
      await rows(
        fixture,
        "SELECT fato_id FROM notas WHERE filme_id = 'tt9000101' ORDER BY fato_id",
      ),
    ).toEqual([['notas:42f3753649c9'], ['notas:baca9076ca89']])
    expect(first['filmes']?.length).toBeGreaterThan(0)
    expect(first['notas']?.length).toBeGreaterThan(0)
    expect(first['arestas']?.length).toBeGreaterThan(0)
  })

  test('a lenient CSV quote joins the field, as Python reads it', async () => {
    const fixture = useFixture()
    const catalog = catalogCopy(fixture)
    const file = join(catalog, 'filmes.csv')
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'tt9000101,O Farol de Areia,',
        'tt9000101,"O Farol" de Areia,',
      ),
    )

    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })

    expect(
      await rows(fixture, "SELECT titulo FROM filmes WHERE id = 'tt9000101'"),
    ).toEqual([['O Farol de Areia']])
  })

  describe('a catalog the schema does not take is refused and the database stays', () => {
    test.each<[string, (catalog: string) => void, string | RegExp]>([
      [
        'a CSV with no table of its name',
        (catalog) => writeFileSync(join(catalog, 'intrusa.csv'), 'a\n1\n'),
        "intrusa.csv: não há tabela 'intrusa' no esquema",
      ],
      [
        'columns outside the schema',
        (catalog) => {
          const file = join(catalog, 'generos_imdb.csv')
          const [header, ...rest] = readFileSync(file, 'utf8').split('\n')
          writeFileSync(file, [`${header},zeta,alfa`, ...rest].join('\n'))
        },
        "generos_imdb.csv: colunas fora do esquema: ['alfa', 'zeta']",
      ],
      [
        'a blank line, which binds no value',
        (catalog) => appendFileSync(join(catalog, 'generos_imdb.csv'), '\n'),
        `generos_imdb.csv, linha 57: Incorrect number of bindings supplied. The current statement uses 3, and there are 0 supplied.`,
      ],
      [
        'a row SQLite refuses',
        (catalog) =>
          appendFileSync(
            join(catalog, 'filmes.csv'),
            'tt9000101,Outro,2001,90,5000,7.5,film,\n',
          ),
        /^filmes\.csv, linha \d+: UNIQUE constraint failed: filmes\.id$/,
      ],
    ])('%s', async (_name, change, message) => {
      const fixture = useFixture()
      const catalog = catalogCopy(fixture)
      change(catalog)
      const before = readFileSync(fixture.database)

      const error = errorOf(
        await fixture.run(rebuild, { FILMES_CATALOGO: catalog }),
      )

      expect(error.code).toBe('invalid_catalog')
      expect(error.message).toMatch(message)
      expect(readFileSync(fixture.database).equals(before)).toBe(true)
      expect(
        readdirSync(fixture.root).filter((f) => f.endsWith('.novo')),
      ).toEqual([])
    })

    test('no catalog folder', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'nada')
      // With no filmes.csv the dumps are read (the database is outside the
      // repo here), and the config's manifest pins dumps the folder lacks.
      const error = errorOf(
        await fixture.run(rebuild, { FILMES_CATALOGO: missing }),
      )
      expect(error.code).toBe('invalid_versions')
      const prefix = `: dump fixado ausente: ${missing}${sep}`
      expect(error.message).toContain(prefix)
      expect(error.message.split(prefix)[1]?.split(sep)[0]).toMatch(
        /^[0-9a-f]{64}$/u,
      )
    })
  })

  test('an empty CSV loads nothing', async () => {
    const fixture = useFixture()
    const catalog = catalogCopy(fixture)
    writeFileSync(join(catalog, 'vizinhos.csv'), '')

    const result = await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })

    expect(result.tables['vizinhos']).toBe(0)
  })

  test('a database for the dumps must stay out of the code repository', async () => {
    const fixture = useFixture()

    const error = errorOf(
      await fixture.run(rebuild, {
        FILMES_CATALOGO: join(fixture.root, 'dumps'),
        FILMES_BANCO: join(
          ROOT,
          'node_modules/.cache/filmes-rebuild-test.sqlite',
        ),
      }),
    )

    expect(error).toEqual({
      code: 'invalid_config',
      message: 'ponha FILMES_BANCO fora do repositório de código',
    })
  })

  test('the schema version is the hash of the schema files', () => {
    const hash = schemaHash()
    expect(
      SCHEMA_VERSION,
      `schema/**/*.sql changed: put ${hash} in rebuild/schema-version.ts, and publish the database with the deploy`,
    ).toBe(hash)
  })

  test('stamps the schema version in the database', async () => {
    const fixture = useFixture()
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    try {
      expect(db.prepare('PRAGMA user_version').get()).toEqual({
        user_version: SCHEMA_VERSION,
      })
    } finally {
      db.close()
    }
  })
})

describe('catalog dumps', () => {
  const RECORDED = join(ROOT, 'tests/fixture/gravacoes')

  interface Pinned {
    readonly fixture: Fixture
    readonly catalog: string
    readonly manifest: string
    readonly vars: Record<string, string>
  }

  const sha256 = (bytes: Buffer) =>
    createHash('sha256').update(bytes).digest('hex')

  const SOURCES: Record<string, readonly [string, string]> = {
    'ml-32m.zip': ['MovieLens ml-32m', '2023-10-13'],
    'genome_2021.zip': ['Tag Genome 2021', '2021-12-30'],
    'ml-latest.zip': ['MovieLens ml-latest', '2023-07-20'],
  }

  /** The dump's bytes from a recording: gzip for TSV and JSON, as is for a
   * ZIP. */
  const dumpOf = (folder: string, file: string): [string, Buffer] => {
    const bytes = readFileSync(join(folder, file))
    return file.endsWith('.zip')
      ? [file, bytes]
      : [`${file}.gz`, gzipSync(bytes)]
  }

  /** Pins dumps under `<root>/dumps` and writes `<root>/versions.json`. */
  function pin(
    root: string,
    dumps: ReadonlyArray<readonly [string, Buffer]>,
  ): { catalog: string; manifest: string } {
    const catalog = join(root, 'dumps')
    const entries: Record<string, unknown> = {}
    for (const [name, bytes] of dumps) {
      const hash = sha256(bytes)
      mkdirSync(join(catalog, hash), { recursive: true })
      writeFileSync(join(catalog, hash, name), bytes)
      const [source, date] = SOURCES[name] ?? [
        name.startsWith('title.') ? 'IMDb' : 'QLever',
        '2026-11-20',
      ]
      entries[name] = {
        bytes: bytes.length,
        date,
        source,
        sha256: hash,
        url: 'https://example.org',
      }
    }
    const manifest = join(root, 'versions.json')
    writeFileSync(manifest, `${JSON.stringify({ dumps: entries }, null, 2)}\n`)
    return { catalog, manifest }
  }

  /** The recorded catalog dumps, pinned; `edit` changes the list first. */
  function usePinnedDumps(
    edit?: (
      dumps: Array<readonly [string, Buffer]>,
    ) => Array<readonly [string, Buffer]>,
  ): Pinned {
    const fixture = useFixture()
    rmSync(fixture.database)
    const folder = join(RECORDED, 'catalogo')
    const dumps = readdirSync(folder)
      .sort()
      .map((file) => dumpOf(folder, file))
    const { catalog, manifest } = pin(fixture.root, edit ? edit(dumps) : dumps)
    return {
      fixture,
      catalog,
      manifest,
      vars: {
        FILMES_CATALOGO: catalog,
        FILMES_VERSOES: manifest,
        FILMES_GRAVACOES: RECORDED,
      },
    }
  }

  const without =
    (...names: string[]) =>
    (dumps: Array<readonly [string, Buffer]>) =>
      dumps.filter(([name]) => !names.includes(name))

  async function rebuilt(pinned: Pinned) {
    await pinned.fixture.ok(rebuild, pinned.vars)
    return (sql: string) => rows(pinned, sql)
  }

  const rows = async (pinned: Pinned, sql: string) =>
    (await pinned.fixture.ok(consult(sql), pinned.vars)).rows

  const errorOf = (outcome: Outcome<unknown>) => {
    expect(outcome.exitCode).toBe(1)
    return (outcome.output as { error: { code: string; message: string } })
      .error
  }

  interface ZipOptions {
    /** 8 deflates the members; another number is written as is. */
    readonly method?: number
    readonly flags?: number
    /** Bytes before the archive (a self-extracting stub). */
    readonly prefix?: Buffer
    /** Sizes and offsets in ZIP64 fields, with the ZIP64 end records. */
    readonly zip64?: boolean
  }

  /** One member's sizes and place, as both of its headers write them. */
  type MemberHeader = {
    readonly method: number
    readonly flags: number
    readonly zip64: boolean
    readonly crc: number
    readonly raw: Buffer
    readonly data: Buffer
    readonly fileName: Buffer
    readonly offset: number
  }

  function localHeader(m: MemberHeader): Buffer {
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(m.flags, 6)
    local.writeUInt16LE(m.method, 8)
    local.writeUInt32LE(m.crc, 14)
    local.writeUInt32LE(m.data.length, 18)
    local.writeUInt32LE(m.raw.length, 22)
    local.writeUInt16LE(m.fileName.length, 26)
    return local
  }

  function zip64Extra(m: MemberHeader): Buffer {
    const extra = Buffer.alloc(m.zip64 ? 28 : 0)
    if (m.zip64) {
      extra.writeUInt16LE(0x0001, 0)
      extra.writeUInt16LE(24, 2)
      extra.writeBigUInt64LE(BigInt(m.raw.length), 4)
      extra.writeBigUInt64LE(BigInt(m.data.length), 12)
      extra.writeBigUInt64LE(BigInt(m.offset), 20)
    }
    return extra
  }

  function centralEntry(m: MemberHeader, extra: Buffer): Buffer {
    const { zip64 } = m
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(45, 4)
    entry.writeUInt16LE(45, 6)
    entry.writeUInt16LE(m.flags, 8)
    entry.writeUInt16LE(m.method, 10)
    entry.writeUInt32LE(m.crc, 16)
    entry.writeUInt32LE(zip64 ? 0xffffffff : m.data.length, 20)
    entry.writeUInt32LE(zip64 ? 0xffffffff : m.raw.length, 24)
    entry.writeUInt16LE(m.fileName.length, 28)
    entry.writeUInt16LE(extra.length, 30)
    entry.writeUInt32LE(zip64 ? 0xffffffff : m.offset, 42)
    return entry
  }

  /** The end records after the central directory, ZIP64's first if asked. */
  function endRecords(
    count: number,
    directory: Buffer,
    offset: number,
    { prefix, zip64 }: { readonly prefix: Buffer; readonly zip64: boolean },
  ): Buffer[] {
    const records: Buffer[] = []
    if (zip64) {
      const end64 = Buffer.alloc(56)
      end64.writeUInt32LE(0x06064b50, 0)
      end64.writeBigUInt64LE(44n, 4)
      end64.writeBigUInt64LE(BigInt(count), 24)
      end64.writeBigUInt64LE(BigInt(count), 32)
      end64.writeBigUInt64LE(BigInt(directory.length), 40)
      end64.writeBigUInt64LE(BigInt(offset), 48)
      const locator = Buffer.alloc(20)
      locator.writeUInt32LE(0x07064b50, 0)
      locator.writeBigUInt64LE(
        BigInt(prefix.length + offset + directory.length),
        8,
      )
      locator.writeUInt32LE(1, 16)
      records.push(end64, locator)
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(zip64 ? 0xffff : count, 8)
    end.writeUInt16LE(zip64 ? 0xffff : count, 10)
    end.writeUInt32LE(zip64 ? 0xffffffff : directory.length, 12)
    end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16)
    records.push(end)
    return records
  }

  /** A ZIP, as `ZipFile(..., "w").writestr` makes (stored by default). */
  function zip(
    members: Record<string, string>,
    options: ZipOptions = {},
  ): Buffer {
    const {
      method = 0,
      flags = 0,
      prefix = Buffer.alloc(0),
      zip64 = false,
    } = options
    const locals: Buffer[] = [prefix]
    const central: Buffer[] = []
    let offset = 0
    for (const [name, text] of Object.entries(members)) {
      const raw = Buffer.from(text)
      const data = method === 8 ? deflateRawSync(raw) : raw
      const fileName = Buffer.from(name)
      const header = {
        method,
        flags,
        zip64,
        crc: crc32(raw),
        raw,
        data,
        fileName,
        offset,
      }
      const extra = zip64Extra(header)
      locals.push(localHeader(header), fileName, data)
      central.push(centralEntry(header, extra), fileName, extra)
      offset += 30 + fileName.length + data.length
    }
    const directory = Buffer.concat(central)
    const count = Object.keys(members).length
    const records = endRecords(count, directory, offset, { prefix, zip64 })
    return Buffer.concat([...locals, directory, ...records])
  }

  test('preserves the original score text in genome facts and fills only missing films', async () => {
    const query = await rebuilt(usePinnedDumps())
    expect(await query('SELECT * FROM genoma ORDER BY filme_id, tag')).toEqual([
      [
        'genoma:a4c9fb1a0289',
        'tt0108052',
        'funny',
        0.599999999999999,
        'Tag Genome 2021',
        '2021-12-30',
      ],
      [
        'genoma:e7664c196702',
        'tt0114709',
        'funny',
        0.7250000000000001,
        'MovieLens ml-latest',
        '2023-07-20',
      ],
      [
        'genoma:70af2881ccc8',
        'tt0133093',
        'funny',
        0.876543210987654,
        'Tag Genome 2021',
        '2021-12-30',
      ],
    ])
  })

  test("title.akas's titles of other countries are searched, and the Brazilian title stays (#3816)", async () => {
    const pinned = usePinnedDumps((dumps) =>
      dumps.map(([file, bytes]) =>
        file === 'title.akas.tsv.gz'
          ? ([
              file,
              gzipSync(
                gunzipSync(bytes).toString() +
                  'tt0108052\t5\tSchindlers Liste\tDE\t\\N\timdbDisplay\t\\N\t0\n' +
                  'tt0108052\t6\tSchindlers Liste\tAT\tde\t\\N\t\\N\t0\n' +
                  'tt0108052\t7\tSchindlers Liste\t\\N\t\\N\t\\N\t\\N\t0\n' +
                  'tt0108052\t8\tシンドラーのリスト\t\\N\t\\N\t\\N\t\\N\t0\n' +
                  "tt0108052\t9\tSchindler's List\tUS\t\\N\timdbDisplay\t\\N\t0\n" +
                  "tt0108052\t10\tSchindler's List\tCA\ten\t\\N\t\\N\t0\n" +
                  "tt0108052\t11\tSchindler's List\tCA\tfr\t\\N\t\\N\t0\n" +
                  // Only Finland says Swedish, and Norway has it too.
                  'tt0108052\t12\tSchindlers liste\tFI\tsv\t\\N\t\\N\t0\n' +
                  'tt0108052\t13\tSchindlers liste\tNO\t\\N\t\\N\t\\N\t0\n' +
                  'tt0108052\t14\tDe lijst van Schindler\tBE\tqbn\t\\N\t\\N\t0\n' +
                  'tt0108052\t15\tDe lijst van Schindler\tNL\t\\N\t\\N\t\\N\t0\n' +
                  'tt0108052\t16\tLa liste de Schindler\tFR\tqal\t\\N\t\\N\t0\n' +
                  'tt0108052\t17\tSchindlerova listina\tXYU\t\\N\t\\N\t\\N\t0\n',
              ),
            ] as const)
          : ([file, bytes] as const),
      ),
    )
    const query = await rebuilt(pinned)

    expect(
      await query(
        "SELECT titulo, paises, idioma, chave IS NULL FROM titulos_de_paises WHERE filme_id = 'tt0108052' ORDER BY titulo",
      ),
    ).toEqual([
      ['De lijst van Schindler', 'BE,NL', 'nl', 0],
      ['La lista de Schindler', 'ES', 'es', 0],
      // A code of IMDb's own that nobody explains.
      ['La liste de Schindler', 'FR', null, 0],
      // The film's own title, already searched.
      ["Schindler's List", 'CA,US', null, 1],
      ['Schindlerova listina', 'XYU', null, 0],
      ['Schindlers Liste', 'AT,DE', 'de', 0],
      ['Schindlers liste', 'FI,NO', null, 0],
      ['シンドラーのリスト', '', null, 0],
    ])
    expect(
      await query("SELECT titulo_br FROM filmes WHERE id = 'tt0108052'"),
    ).toEqual([['A Lista de Schindler']])
    for (const words of ['schindlers liste', 'シンドラー']) {
      const { titles } = await pinned.fixture.ok(
        searchTitles({ query: words }),
        pinned.vars,
      )
      expect(titles.map((t) => [t.id, t.title])).toEqual([
        ['tt0108052', "Schindler's List"],
      ])
    }
  })

  const appended =
    (name: string, line: string) => (dumps: Array<readonly [string, Buffer]>) =>
      dumps.map(([file, bytes]) =>
        file === name
          ? ([
              file,
              gzipSync(`${gunzipSync(bytes).toString()}${line}\n`),
            ] as const)
          : ([file, bytes] as const),
      )

  test("a Título acrescentado under the floor takes the dump's data; one the dump lacks takes TMDB's (#2460)", async () => {
    const pinned = usePinnedDumps((dumps) =>
      appended(
        'title.ratings.tsv.gz',
        'tt9200601\t7.4\t37',
      )(
        appended(
          'title.basics.tsv.gz',
          'tt9200601\tmovie\tGuardians: Final Hour\tGuardians: Final Hour\t0\t2026\t\\N\t128\tAction,Sci-Fi',
        )(dumps),
      ),
    )
    await pinned.fixture.ok(
      Effect.flatMap(DataStore, (store) =>
        store.transactionFiles(
          { author: ENGINE_AUTHOR, message: 'catalog add' },
          () =>
            store.addToCatalog([
              {
                tconst: 'tt9200601',
                kind: 'film',
                tmdbId: 64006,
                addedOn: '2026-11-20',
                title: 'Guardiões: Hora Final',
                originalTitle: 'Guardians: Final Hour',
                year: 2026,
                poster: null,
              },
              {
                tconst: 'tt9200602',
                kind: 'film',
                tmdbId: 64005,
                addedOn: '2026-11-20',
                title: 'Longe Demais',
                originalTitle: 'Too Far Gone',
                year: 2026,
                poster: null,
              },
            ]),
        ),
      ),
      pinned.vars,
    )
    const vars = { ...pinned.vars, FILMES_TMDB_CHAVE: 'chave-de-teste' }
    await pinned.fixture.ok(rebuild, vars)
    const query = async (sql: string) =>
      (await pinned.fixture.ok(consult(sql), vars)).rows

    expect(
      await query(
        `SELECT id, titulo, titulo_br, ano, duracao_min, votos, nota_imdb FROM filmes
         WHERE id IN ('tt9200601', 'tt9200602') ORDER BY id`,
      ),
    ).toEqual([
      [
        'tt9200601',
        'Guardians: Final Hour',
        'Guardiões: Hora Final',
        2026,
        128,
        37,
        7.4,
      ],
      ['tt9200602', 'Too Far Gone', 'Longe Demais', 2027, 102, 0, null],
    ])
    expect(
      await query(
        "SELECT genero FROM generos_imdb WHERE filme_id = 'tt9200601' ORDER BY ordem",
      ),
    ).toEqual([['Action'], ['Sci-Fi']])
  })

  const BEFORE_IMPORT = [
    ['tt9418512', 'movie', 1, 'Drama', 9, null, null, null],
    ['tt9418513', 'tvSeries', 1, 'Drama', 9, null, null, null],
    ['tt9418514', 'video', 1, 'Drama', 9, null, null, null],
    ['tt9418515', 'movie', 0, 'Drama', 9, null, null, null],
    ['tt9418516', 'tvSeries', 0, 'Drama', 9, null, null, null],
  ] as const

  // The types an OVA, an ONA or a special has (#4185), with what Wikidata says
  // of each: [tconst, type, isAdult, genres, votes, language, country, director].
  const FORMATS = [
    [
      'tt9418501',
      'video',
      0,
      'Action,Animation',
      500,
      'Q5287',
      null,
      'Q9418591',
    ],
    ['tt9418502', 'tvSpecial', 0, 'Animation', 500, 'Q1860', 'Q30', 'Q9418592'],
    ['tt9418503', 'tvMovie', 0, 'Drama', 500, 'Q5287', 'Q17', 'Q9418593'],
    ['tt9418504', 'tvShort', 0, 'Animation', 500, null, 'Q148', 'Q9418594'],
    ['tt9418505', 'video', 1, 'Animation', 12, 'Q5287', 'Q17', null],
    ['tt9418506', 'tvMovie', 0, 'Animation', 500, null, null, null],
    ['tt9418507', 'tvSpecial', 0, 'Animation', 40, 'Q5287', 'Q17', null],
    ['tt9418508', 'tvSpecial', 0, 'Animation', 500, 'Q5287', 'Q17', null],
    // On the list of what an import brought.
    ['tt9418509', 'tvMovie', 0, 'Drama', 7, null, null, null],
    ['tt9418510', 'tvSeries', 0, 'Comedy', 9, null, null, null],
    ['tt9418511', 'video', 1, 'Animation', 9, null, null, null],
    ...BEFORE_IMPORT,
  ] as const

  /** The recorded dumps with the `FORMATS`. */
  const formatDumps = (dumps: Array<readonly [string, Buffer]>) => {
    const entity = (id: string) => ({
      type: 'uri',
      value: `http://www.wikidata.org/entity/${id}`,
    })
    const triple = (item: string, property: string, valor: object) => ({
      item: entity(item),
      p: {
        type: 'uri',
        value: `http://www.wikidata.org/prop/direct/${property}`,
      },
      valor,
    })
    const itemOf = (id: string) => `Q${id.slice(2)}`
    const lines: Record<string, string> = {
      'title.basics.tsv.gz':
        FORMATS.map(
          ([id, type, adult, genres]) =>
            `${id}\t${type}\tFarol ${id}\tFarol ${id}\t${adult}\t1999\t\\N\t30\t${genres}\n`,
        ).join('') +
        'tt9418521\ttvEpisode\tPiloto\tPiloto\t0\t1999\t\\N\t30\tComedy\n',
      'title.ratings.tsv.gz': FORMATS.map(
        ([id, , , , votes]) => `${id}\t8.1\t${votes}\n`,
      ).join(''),
      'title.episode.tsv.gz': 'tt9418521\ttt9418510\t1\t1\n',
    }
    const triples: Record<string, object[]> = {
      'wikidata-ids.json.gz': FORMATS.map(([id]) =>
        triple(itemOf(id), 'P345', { type: 'literal', value: id }),
      ),
      'wikidata-conteudo.json.gz': FORMATS.flatMap(
        ([id, , , , , language, country, director]) =>
          (
            [
              ['P364', language],
              ['P495', country],
              ['P57', director],
            ] as const
          ).flatMap(([property, value]) =>
            value === null ? [] : [triple(itemOf(id), property, entity(value))],
          ),
      ),
    }
    return dumps.map(([file, bytes]): readonly [string, Buffer] => {
      const line = lines[file]
      if (line !== undefined)
        return [file, gzipSync(gunzipSync(bytes).toString() + line)]
      const added = triples[file]
      if (added === undefined) return [file, bytes]
      const json = JSON.parse(gunzipSync(bytes).toString()) as {
        results: { bindings: object[] }
        meta: Record<string, unknown>
      }
      json.results.bindings.push(...added)
      json.meta['result-size-total'] = json.results.bindings.length
      return [file, gzipSync(JSON.stringify(json))]
    })
  }

  describe('the types an OVA, an ONA or a special has (#4185)', () => {
    const imported = (tconst: string, kind?: 'show') => ({
      tconst,
      tmdbId: Number(tconst.slice(2)),
      addedOn: '2026-11-20',
      title: `Farol ${tconst}`,
      originalTitle: `Farol ${tconst}`,
      year: 1999,
      poster: null,
      kind: kind ?? ('film' as const),
    })
    /** Rebuilds with three of them on the list of what an import brought. */
    const rebuiltFormats = async (pinned: Pinned) => {
      await pinned.fixture.ok(
        Effect.flatMap(DataStore, (store) =>
          store.transactionFiles(
            { author: ENGINE_AUTHOR, message: 'catalog add' },
            () =>
              store.addToCatalog([
                imported('tt9418509'),
                imported('tt9418510', 'show'),
                imported('tt9418511'),
              ]),
          ),
        ),
        pinned.vars,
      )
      return rebuilt(pinned)
    }

    test('the IMDb adult flag blocks preview and import below the vote floor even when TMDB disagrees', async () => {
      const pinned = usePinnedDumps(formatDumps)
      const query = await rebuilt(pinned)
      const recordings = recordingsCopy(pinned.fixture)
      const vars = {
        ...pinned.vars,
        ...recordedSources,
        FILMES_GRAVACOES: recordings,
      }
      for (const [id, type] of BEFORE_IMPORT) {
        const title = { id: Number(id.slice(2)), adult: false }
        const result =
          type === 'tvSeries'
            ? {
                movie_results: [],
                tv_results: [
                  { ...title, name: id, first_air_date: '1999-01-01' },
                ],
              }
            : {
                movie_results: [
                  { ...title, title: id, release_date: '1999-01-01' },
                ],
              }
        writeFileSync(
          join(recordings, 'tmdb', `find-${id}-pt-BR.json`),
          JSON.stringify(result),
        )
        writeFileSync(join(recordings, 'tmdb', `extras-${title.id}.json`), '{}')
      }
      const ratings = importImdb({
        person: 'bruno',
        original: 'ratings.csv',
        content: new TextEncoder().encode(
          'Const,Your Rating,Date Rated,Title,Title Type\n' +
            BEFORE_IMPORT.map(
              ([id, type]) => `${id},8,2025-03-08,${id},${type}\n`,
            ).join(''),
        ),
        author: { name: 'Bruno', email: 'bruno@example.org' },
      })
      const refused = ['tt9418512', 'tt9418513', 'tt9418514']
      const joined = () =>
        query(
          "SELECT id, kind FROM filmes WHERE id BETWEEN 'tt9418512' AND 'tt9418516' ORDER BY id",
        )
      const preview = await pinned.fixture.ok(previewImport(ratings), vars)
      expect(preview.outsideCatalog.map((row) => row.film)).toEqual(refused)
      expect(await joined()).toEqual([])
      const report = await pinned.fixture.ok(ratings, vars)
      expect(report.outsideCatalog.map((row) => row.film)).toEqual(refused)
      expect(await joined()).toEqual([
        ['tt9418515', 'film'],
        ['tt9418516', 'show'],
      ])
    })

    test('only an anime comes in, and whatever an import brought', async () => {
      const pinned = usePinnedDumps(formatDumps)
      const query = await rebuiltFormats(pinned)

      expect(
        await query(
          "SELECT id, kind, votos FROM filmes WHERE id LIKE 'tt94185%' ORDER BY id",
        ),
      ).toEqual([
        ['tt9418501', 'film', 500],
        ['tt9418504', 'film', 500],
        ['tt9418508', 'film', 500],
        ['tt9418509', 'film', 7],
        ['tt9418510', 'show', 9],
      ])
      // An adult one never does, imported or not.
      expect(
        await query(
          "SELECT filme_id, fonte FROM adultos WHERE filme_id LIKE 'tt94185%' ORDER BY 1",
        ),
      ).toEqual([
        ['tt9418505', 'IMDb'],
        ['tt9418511', 'IMDb'],
        ['tt9418512', 'IMDb'],
        ['tt9418513', 'IMDb'],
        ['tt9418514', 'IMDb'],
      ])
      expect(
        await query("SELECT id FROM episodios WHERE serie_id = 'tt9418510'"),
      ).toEqual([['tt9418521']])
      // Nothing of the ones left out stays, nor the people only they have.
      expect(
        await query(
          "SELECT id FROM entidades WHERE id LIKE 'Q94185%' ORDER BY id",
        ),
      ).toEqual([['Q9418591'], ['Q9418594']])
      const db = new DatabaseSync(pinned.fixture.database)
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      db.close()
    })

    test('an OVA has a page, is found by the search and is an Anime', async () => {
      const pinned = usePinnedDumps(formatDumps)
      await rebuiltFormats(pinned)
      const ova = 'tt9418501'

      const page = await pinned.fixture.ok(filmPage({ id: ova }), pinned.vars)
      expect(page).toMatchObject({
        kind: 'film',
        anime: true,
        title: `Farol ${ova}`,
        votes: 500,
      })
      const { titles } = await pinned.fixture.ok(
        searchTitles({ query: `farol ${ova}` }),
        pinned.vars,
      )
      expect(titles).toMatchObject([{ id: ova, kind: 'film', anime: true }])
    })

    test("a child's request leaves out the ones with no age rating", async () => {
      const pinned = usePinnedDumps(formatDumps)
      await rebuiltFormats(pinned)
      const db = new DatabaseSync(pinned.fixture.database)
      db.exec("UPDATE filmes SET votos = 90000 WHERE id LIKE 'tt94185%'")
      db.exec(
        `INSERT INTO classificacoes (fato_id, filme_id, propriedade, rotulo, fonte, data)
           VALUES ('c1', 'tt9418504', 'P3216', 'L', 'Wikidata', '2026-11-20');
         INSERT INTO faixas_etarias
           VALUES ('c1', 'tt9418504', 'L', 0, 'ClassInd', 'P3216', 'L', 0, 'Wikidata', '2026-11-20')`,
      )
      db.close()
      const recommended = async (child?: number) =>
        (
          await pinned.fixture.ok(
            recommend({
              attendees: ['dono'],
              count: 500,
              ...(child && { child }),
            }),
            pinned.vars,
          )
        ).films
          .map((film) => film.id)
          .filter((id) => id.startsWith('tt94185'))
          .sort()

      expect(await recommended()).toContain('tt9418501')
      expect(await recommended(10)).toEqual(['tt9418504'])
    })
  })

  test("an added show under the floor takes the dump's row and Episódios, with no rating yet (#4082)", async () => {
    const pinned = usePinnedDumps((dumps) =>
      appended(
        'title.basics.tsv.gz',
        'tt9408201\ttvSeries\tHarbour Lights\tHarbour Lights\t0\t2026\t\\N\t47\tDrama\n' +
          'tt9408211\ttvEpisode\tLow Tide\tMarée basse\t0\t2026\t\\N\t47\tDrama',
      )(
        appended(
          'title.episode.tsv.gz',
          'tt9408211\ttt9408201\t1\t1',
        )(appended('title.ratings.tsv.gz', 'tt9408211\t8.2\t37')(dumps)),
      ),
    )
    await pinned.fixture.ok(
      Effect.flatMap(DataStore, (store) =>
        store.transactionFiles(
          { author: ENGINE_AUTHOR, message: 'catalog add' },
          () =>
            store.addToCatalog([
              {
                tconst: 'tt9408201',
                kind: 'show',
                tmdbId: 65001,
                addedOn: '2026-11-20',
                title: 'Luzes do Porto',
                originalTitle: 'Harbour Lights',
                year: 2026,
                poster: null,
              },
            ]),
        ),
      ),
      pinned.vars,
    )

    const query = await rebuilt(pinned)

    expect(
      await query(
        "SELECT kind, titulo, titulo_br, duracao_min, votos, nota_imdb FROM filmes WHERE id = 'tt9408201'",
      ),
    ).toEqual([['show', 'Harbour Lights', 'Luzes do Porto', 47, 0, null]])
    expect(
      await query(
        "SELECT id, temporada, numero, titulo FROM episodios WHERE serie_id = 'tt9408201'",
      ),
    ).toEqual([['tt9408211', 1, 1, 'Low Tide']])
    const season = await pinned.fixture.ok(
      seasonPreviews('tt9408201', 1),
      pinned.vars,
    )
    expect(season.episodes).toMatchObject([
      { title: 'Marée basse', imdbRating: 8.2, runtime: 47 },
    ])
  })

  test('takes a manifest without the IMDb episodes (#507)', async () => {
    const query = await rebuilt(usePinnedDumps(without('title.episode.tsv.gz')))

    expect(
      await query("SELECT count(*) FROM filmes WHERE kind = 'show'"),
    ).toEqual([[2]])
    expect(await query('SELECT count(*) FROM episodios')).toEqual([[0]])
  })

  // #3811: Wikidata's P1040, P2515 and P2554. The content dump also has a
  // P915, the filming location, which used to come out as the editor.
  const SCHINDLER = 'tt0108052'

  test('the crew dump gives the editor, costume designer and production designer, never a filming location', async () => {
    const pinned = usePinnedDumps()
    await rebuilt(pinned)

    const [details] = await pinned.fixture.ok(
      filmDetails({ films: [SCHINDLER] }),
      pinned.vars,
    )

    expect(details!.crew).toMatchObject({
      editor: [{ id: 'Q692550', name: 'Michael Kahn' }],
      costumeDesigner: [{ id: 'Q585823', name: 'Anna B. Sheppard' }],
      productionDesigner: [{ id: 'Q513625', name: 'Ewa Braun' }],
    })
    expect(JSON.stringify(details)).not.toContain('Q31487')
  })

  test("Wikidata's TMDB numbers lead TMDB's address to the page, with no TMDB (#3819)", async () => {
    const pinned = usePinnedDumps()
    await rebuilt(pinned)

    const page = await pinned.fixture.ok(
      namePage({ id: 'tmdb-person-488' }),
      pinned.vars,
    )

    expect([page.id, page.name]).toEqual(['Q8877', 'Steven Spielberg'])
    expect(page.roles).toMatchObject([{ role: 'director' }])
  })

  test('takes a manifest without the crew dump', async () => {
    const pinned = usePinnedDumps(without('wikidata-equipe.json.gz'))
    await rebuilt(pinned)

    const [details] = await pinned.fixture.ok(
      filmDetails({ films: [SCHINDLER] }),
      pinned.vars,
    )

    expect(details!.crew).toMatchObject({
      director: [{ id: 'Q8877' }],
      editor: [],
      costumeDesigner: [],
      productionDesigner: [],
    })
  })

  test('the genres of a recommendation come from title.basics', async () => {
    const pinned = usePinnedDumps()
    await rebuilt(pinned)

    const output = await pinned.fixture.ok(
      recommend({ attendees: ['dono'] }),
      pinned.vars,
    )

    const genres = Object.fromEntries(
      output.films.map((film) => [film.id, film.genres]),
    )
    expect(genres['tt0133093']).toEqual(['Ação', 'Ficção científica'])
    expect(genres['tt0108052']).toEqual(['Biografia', 'Drama', 'História'])
  })

  /** A dump replaced by other bytes, pinned under its new hash. */
  const replacing =
    (name: string, bytes: Buffer) =>
    (dumps: Array<readonly [string, Buffer]>) =>
      dumps.map((dump) => (dump[0] === name ? ([name, bytes] as const) : dump))

  test('an ml-latest dump with no new films leaves only the original genome source at id zero', async () => {
    const latest = zip({
      'ml-latest/links.csv': 'movieId,imdbId,tmdbId\n1,0133093,603\n',
      'ml-latest/genome-tags.csv': 'tagId,tag\n1,funny\n',
      'ml-latest/genome-scores.csv': 'movieId,tagId,relevance\n1,1,0.99\n',
    })
    const query = await rebuilt(
      usePinnedDumps(replacing('ml-latest.zip', latest)),
    )
    expect(await query('SELECT * FROM genoma_fontes')).toEqual([
      [0, 'Tag Genome 2021', '2021-12-30'],
    ])
    expect(await query('SELECT count(*) FROM genoma')).toEqual([[2]])
  })

  const internalError = async (pinned: Pinned) => {
    const error = errorOf(await pinned.fixture.run(rebuild, pinned.vars))
    expect(error.code).toBe('internal')
    return error.message
  }

  test('a ZIP without a member the loading reads is an error', async () => {
    const pinned = usePinnedDumps(
      replacing('ml-32m.zip', zip({ 'ml-32m/links.csv': 'movieId,imdbId\n' })),
    )

    expect(await internalError(pinned)).toContain(
      "There is no item named 'ml-32m/ratings.csv' in the archive",
    )
  })

  test('a SPARQL result without results.bindings is an error', async () => {
    const pinned = usePinnedDumps(
      replacing(
        'wikidata-series.json.gz',
        gzipSync('{"results":{"other":[]}}'),
      ),
    )

    expect(await internalError(pinned)).toContain(
      'resultado SPARQL ausente ou incompleto',
    )
  })

  test.each([
    ['no dumps key', '{}', "'dumps'"],
    ['dumps that are a list', '{"dumps":[]}', 'dumps is not an object'],
  ])('refuses a manifest with %s', async (_, text, reason) => {
    const pinned = usePinnedDumps()
    writeFileSync(pinned.manifest, text)

    expect(errorOf(await pinned.fixture.run(rebuild, pinned.vars))).toEqual({
      code: 'invalid_versions',
      message: `${pinned.manifest}: ${reason}`,
    })
  })

  test('a GroupLens dump without its source in the manifest is an error', async () => {
    const pinned = usePinnedDumps()
    const manifest = JSON.parse(readFileSync(pinned.manifest, 'utf8')) as {
      dumps: Record<string, Record<string, unknown>>
    }
    delete manifest.dumps['ml-32m.zip']!['source']
    manifest.dumps['title.basics.tsv.gz']!['source'] = { name: 'IMDb' }
    writeFileSync(pinned.manifest, JSON.stringify(manifest))

    expect(await internalError(pinned)).toContain("KeyError: 'source'")
  })
})

describe('update', () => {
  const RECORDED = join(ROOT, 'tests/fixture/gravacoes')

  const RECORDED_DUMPS = join(RECORDED, 'catalogo')

  interface Catalog {
    readonly fixture: Fixture
    readonly catalog: string
    readonly manifest: string
    readonly vars: Record<string, string | undefined>
  }

  /** `catalogo_real`: an empty catalog and no manifest, the recordings as
   * the network (`'network'`: none, for a fake `fetch`). */
  function useCatalog(from: 'recordings' | 'network' = 'recordings'): Catalog {
    const fixture = useFixture()
    const catalog = join(fixture.root, 'dumps')
    const manifest = join(fixture.root, 'versions.json')
    return {
      fixture,
      catalog,
      manifest,
      vars: {
        FILMES_CATALOGO: catalog,
        FILMES_VERSOES: manifest,
        FILMES_GRAVACOES: from === 'recordings' ? RECORDED : undefined,
      },
    }
  }

  /** A copy of the recordings to change, in the test's folder. */
  function copyRecordings(fixture: Fixture): string {
    const recordings = join(fixture.root, 'recordings')
    cpSync(RECORDED_DUMPS, join(recordings, 'catalogo'), { recursive: true })
    return recordings
  }

  const errorOf = (outcome: Outcome<unknown>) => {
    expect(outcome.exitCode).toBe(1)
    return (outcome.output as { error: { code: string; message: string } })
      .error
  }

  const rows = async (catalog: Catalog, sql: string) =>
    (await catalog.fixture.ok(consult(sql), catalog.vars)).rows

  test('what it pins is what rebuild reads', async () => {
    const catalog = useCatalog()
    await catalog.fixture.ok(update(), catalog.vars)

    await catalog.fixture.ok(rebuild, catalog.vars)

    expect(
      await rows(catalog, 'SELECT id, kind FROM filmes ORDER BY id'),
    ).toEqual([
      ['tt0000009', 'film'],
      ['tt0017839', 'film'],
      ['tt0108052', 'film'],
      ['tt0133093', 'film'],
      ['tt0185906', 'show'],
      ['tt0944947', 'show'],
    ])
    expect(await rows(catalog, 'SELECT count(*) FROM episodios')).toEqual([[4]])
  })

  /** The update over the recordings with one of them replaced by `bytes`. */
  async function failWithRecording(
    catalog: Catalog,
    name: string,
    bytes: string | Buffer,
  ) {
    const recordings = copyRecordings(catalog.fixture)
    writeFileSync(join(recordings, 'catalogo', name), bytes)
    return errorOf(
      await catalog.fixture.run(update(), {
        ...catalog.vars,
        FILMES_GRAVACOES: recordings,
      }),
    )
  }

  test('an IMDb dump shorter than its header fails', async () => {
    expect(
      await failWithRecording(useCatalog(), 'title.basics.tsv', 'tcon'),
    ).toEqual({
      code: 'update_failed',
      message: 'title.basics.tsv.gz: cabeçalho inesperado',
    })
  })

  test.each([
    '{"editions":[{"festival":"Cannes"}]}',
    '{"editions":[null]}',
    '{"films":[]}',
  ])('a competitions dump of another shape fails (#411): %s', async (dump) => {
    expect(
      await failWithRecording(useCatalog(), 'wikipedia-competicoes.json', dump),
    ).toEqual({
      code: 'update_failed',
      message:
        'wikipedia-competicoes não foi baixado (wikipedia-competicoes.json.gz fora do formato), e o catálogo não tem a cópia anterior',
    })
  })

  // Tmdb extras

  // The TMDB extras of the Candidatos (#568): `update` prefetches them from
  // the `extras-<id>` lookup (the recordings here) into a pinned dump, and the
  // rebuild puts the BR certification in the child Restrição's chain, the BR
  // alternative titles in `titulos` and the cast and backdrop where the Ficha
  // técnica reads them. The same call brings the similarity data of #1403:
  // TMDB's keywords, its recommendations (as tconsts) and the collection,
  // each in a table of its own. The recordings go in a copy, so the shared
  // ones stay as they were.

  const DUMP = 'tmdb-extras.jsonl.gz'

  const SCHINDLER = 'tt0108052'

  const MATRIX = 'tt0133093'

  const MISS_JERRY = 'tt0000009'

  /** What #1403 adds to an `extras-<id>` answer. */
  interface Similarity {
    readonly keywords: ReadonlyArray<{ id: number; name: string }>
    /** TMDB ids. */
    readonly recommendations: ReadonlyArray<number>
    readonly collection: { id: number; name: string } | null
  }

  const NO_SIMILARITY: Similarity = {
    keywords: [],
    recommendations: [],
    collection: null,
  }

  /** Matrix's: the keywords, Schindler's List (424, which a Candidato's
   * /find names), a film with an IMDb id (64001), one without (64002), one
   * TMDB does not know (64999), and the trilogy's collection. */
  const MATRIX_SIMILARITY: Similarity = {
    keywords: [
      { id: 4565, name: 'dystopia' },
      { id: 310, name: 'artificial intelligence' },
    ],
    recommendations: [424, 64001, 64002, 64999],
    collection: { id: 2344, name: 'Matrix - Coleção' },
  }

  /** An `extras-<id>` answer with one actor, the BR certification `rating`
   * (none when empty), one backdrop and one BR alternative title; with
   * `similarity` null, the shape cached before #1403 (no keywords nor
   * recommendations asked). */
  const extras = (
    rating: string,
    title: string,
    similarity: Similarity | null = NO_SIMILARITY,
  ) =>
    JSON.stringify({
      ...(similarity === null
        ? {}
        : {
            belongs_to_collection: similarity.collection && {
              ...similarity.collection,
              poster_path: null,
              backdrop_path: null,
            },
            keywords: { keywords: similarity.keywords },
            recommendations: {
              page: 1,
              results: similarity.recommendations.map((id) => ({
                id,
                media_type: 'movie',
              })),
            },
          }),
      credits: {
        cast: [
          {
            id: 6384,
            name: 'Keanu Reeves',
            character: 'Neo',
            profile_path: '/keanu.jpg',
            order: 0,
          },
        ],
        crew: [
          { id: 9339, name: 'Zach Staenberg', job: 'Editor' },
          {
            id: 9340,
            name: 'Mali Finn',
            job: 'Casting',
            profile_path: '/mali.jpg',
          },
        ],
      },
      production_companies: [{ id: 79, name: 'Village Roadshow Pictures' }],
      release_dates: {
        results: [
          {
            iso_3166_1: 'BR',
            release_dates: [
              {
                type: 3,
                certification: rating,
                release_date: '1999-05-21T00:00:00.000Z',
              },
            ],
          },
        ],
      },
      images: {
        backdrops: [
          { iso_639_1: null, file_path: '/fundo.jpg', vote_average: 5 },
        ],
        logos: [{ iso_639_1: 'en', file_path: '/nome.png', vote_average: 5 }],
      },
      alternative_titles: {
        titles: [{ iso_3166_1: 'BR', title }],
      },
    })

  /** The recordings copied, with Schindler's List's TMDB 18 and the Matrix
   * trilogy's collection (#1408); the folder of the TMDB answers. */
  const writeRecordings = (root: string) => {
    const recordings = join(root, 'recordings')
    for (const folder of ['catalogo', 'tmdb'])
      cpSync(join(RECORDED, folder), join(recordings, folder), {
        recursive: true,
      })
    const tmdb = join(recordings, 'tmdb')
    writeFileSync(
      join(tmdb, `find-${SCHINDLER}-pt-BR.json`),
      JSON.stringify({
        movie_results: [
          { id: 424, title: 'A Lista', original_title: "Schindler's List" },
        ],
      }),
    )
    writeFileSync(join(tmdb, 'extras-424.json'), extras('18', 'Lista'))
    // The trilogy's films (#1408): Matrix, Miss Jerry (64003, in the Catálogo
    // but below the Candidato floor) and one TMDB has no IMDb id for (64002).
    writeFileSync(
      join(tmdb, 'colecao-2344.json'),
      JSON.stringify({
        id: 2344,
        name: 'Matrix - Coleção',
        parts: [{ id: 603 }, { id: 64003 }, { id: 64002 }],
      }),
    )
    writeFileSync(
      join(tmdb, 'externos-64003.json'),
      JSON.stringify({ id: 64003, imdb_id: MISS_JERRY }),
    )
    return tmdb
  }

  /** An empty catalog, the recordings copied, Matrix with the TMDB BR
   * certification `matrix` and Schindler's List (which has Wikidata's
   * ClassInd) with a TMDB 18. */
  function tmdbExtras(
    fixture: Fixture,
    matrix: string,
    similarity: Similarity | null = MATRIX_SIMILARITY,
  ) {
    const tmdb = writeRecordings(fixture.root)
    const recordings = join(fixture.root, 'recordings')
    const writeMatrix = (with_: Similarity | null) =>
      writeFileSync(
        join(tmdb, 'extras-603.json'),
        extras(matrix, 'Matrix: o filme', with_),
      )
    writeMatrix(similarity)
    const catalog = join(fixture.root, 'dumps')
    const manifest = join(fixture.root, 'versions.json')
    const vars = {
      FILMES_CATALOGO: catalog,
      FILMES_VERSOES: manifest,
      FILMES_GRAVACOES: recordings,
      FILMES_TMDB_CHAVE: 'x',
    }
    const built = async () => {
      await fixture.ok(update(), vars)
      await fixture.ok(rebuild, vars)
    }
    const query = async (sql: string) =>
      (await fixture.ok(consult(sql), vars)).rows
    const pinned = async () => {
      const { dumps } = JSON.parse(readFileSync(manifest, 'utf8')) as {
        dumps: Record<string, { sha256: string; source: string }>
      }
      const dump = dumps[DUMP]!
      return {
        source: dump.source,
        lines: gunzipSync(readFileSync(join(catalog, dump.sha256, DUMP)))
          .toString('utf8')
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => JSON.parse(line) as Record<string, unknown>),
      }
    }
    return {
      fixture,
      catalog,
      manifest,
      vars,
      built,
      query,
      pinned,
      writeMatrix,
    }
  }

  const matrixExtras = suiteFixture(async (fixture) => {
    const run = tmdbExtras(fixture, '16')
    await run.built()
    return run
  })

  test("an animation of an OVA's type is asked for too, as an anime may be (#4185)", async () => {
    const run = tmdbExtras(useFixture(), '16')
    const recordings = join(run.fixture.root, 'recordings')
    for (const [id, genres] of [
      ['tt9418501', 'Action,Animation'],
      ['tt9418502', 'Action'],
    ] as const) {
      appendFileSync(
        join(recordings, 'catalogo', 'title.basics.tsv'),
        `${id}\tvideo\tFarol\tFarol\t0\t1999\t\\N\t30\t${genres}\n`,
      )
      appendFileSync(
        join(recordings, 'catalogo', 'title.ratings.tsv'),
        `${id}\t8.1\t90000\n`,
      )
      writeFileSync(
        join(recordings, 'tmdb', `find-${id}-pt-BR.json`),
        JSON.stringify({ movie_results: [{ id: 603, title: 'Farol' }] }),
      )
    }

    await run.fixture.ok(update(), run.vars)

    const { lines } = await run.pinned()
    expect(
      lines
        .map((line) => String(line['tconst']))
        .filter((id) => id.startsWith('tt94185')),
    ).toEqual(['tt9418501'])
  })

  test('a film rated 16 only by TMDB is out for a child of 10', async () => {
    const run = matrixExtras()

    const output = await run.fixture.ok(
      recommend({ attendees: ['dono'], child: 10 }),
      run.vars,
    )

    expect(output.films.map((film) => film.id)).not.toContain(MATRIX)
  })

  test('the dates of every country come from the prefetched extras (#3812)', async () => {
    const run = matrixExtras()

    const { brazil } = await run.fixture.ok(filmReleases({ film: MATRIX }), {
      ...run.vars,
      FILMES_TMDB_CHAVE: undefined,
      FILMES_CACHE: join(run.fixture.root, 'empty-cache.sqlite'),
    })

    expect(brazil).toEqual({ cinema: '1999-05-21', digital: null })
  })

  test('the Ficha técnica reads the prefetched extras without asking TMDB', async () => {
    const run = matrixExtras()

    const [details] = await run.fixture.ok(filmDetails({ films: [MATRIX] }), {
      ...run.vars,
      FILMES_TMDB_CHAVE: undefined,
    })

    expect(details!.cast[0]).toMatchObject({
      name: 'Keanu Reeves',
      character: 'Neo',
      photo: 'https://image.tmdb.org/t/p/w185/keanu.jpg',
    })
    // Of the crew, what the dumps' Wikidata does not have (#3813).
    expect(details!.crew.casting).toEqual([
      { id: expect.stringMatching(/^tmdb-person-\d+$/), name: 'Mali Finn' },
    ])
    // Her photo is in the dump too (#4524).
    expect(details!.pictures!.people).toEqual({
      'tmdb-person-9340': 'https://image.tmdb.org/t/p/w185/mali.jpg',
    })
    expect(details!.backdrop).toBe('https://image.tmdb.org/t/p/w1280/fundo.jpg')
    expect(details!.logo).toBe('https://image.tmdb.org/t/p/w500/nome.png')
    expect(details!.ageRating).toBe('16')
    expect(details!.ageRatingSource).toBe('TMDB')
  })

  test("the collection holds every film of the Catálogo TMDB puts in it, a Candidato's or not (#1408)", async () => {
    const run = matrixExtras()

    expect(
      await run.query(
        'SELECT filme_id, colecao_id, nome FROM colecoes_tmdb ORDER BY filme_id',
      ),
    ).toEqual([
      [MISS_JERRY, 2344, 'Matrix - Coleção'],
      [MATRIX, 2344, 'Matrix - Coleção'],
    ])
    const page = await run.fixture.ok(filmPage({ id: MATRIX }), run.vars)
    expect(page.tmdbCollection?.films.map((film) => film.id)).toEqual([
      MISS_JERRY,
      MATRIX,
    ])
  })

  // Tmdb titles

  // The TMDB pt-BR titles of the Candidatos (#468): `update` prefetches them
  // from TMDB's /find (the recordings here) into a pinned dump, and the
  // rebuild makes them the Brazilian title, ahead of the Wikidata label. The
  // recordings go in a copy, so the shared ones stay as they were.

  const TMDB_TITLES_DUMP = 'tmdb-titulos-pt-br.jsonl.gz'

  /** A /find answer with one film. */
  const found = (title: string, original: string) =>
    JSON.stringify({
      movie_results: [{ id: 424, title, original_title: original }],
    })

  /** An empty catalog, the recordings copied (Schindler's List with the
   * pt-BR title `schindler` gives), and the TMDB key unless `key` is
   * false. */
  function useUpdate(schindler: string, key = true) {
    const fixture = useFixture()
    const recordings = join(fixture.root, 'recordings')
    for (const folder of ['catalogo', 'tmdb'])
      cpSync(join(RECORDED, folder), join(recordings, folder), {
        recursive: true,
      })
    writeFileSync(
      join(recordings, 'tmdb', 'find-tt0108052-pt-BR.json'),
      found(schindler, "Schindler's List"),
    )
    const catalog = join(fixture.root, 'dumps')
    const manifest = join(fixture.root, 'versions.json')
    const vars = {
      FILMES_CATALOGO: catalog,
      FILMES_VERSOES: manifest,
      FILMES_GRAVACOES: recordings,
      FILMES_TMDB_CHAVE: key ? 'x' : undefined,
    }
    const brTitles = async () => {
      await fixture.ok(rebuild, vars)
      const { rows } = await fixture.ok(
        consult('SELECT id, titulo_br FROM filmes ORDER BY id'),
        vars,
      )
      return Object.fromEntries(rows)
    }
    return { fixture, catalog, manifest, vars, brTitles }
  }

  test('without the TMDB key, update warns and the rebuild goes on without the dump', async () => {
    const run = useUpdate('A Lista de Schindler (TMDB)', false)

    const updated = await run.fixture.ok(update(), run.vars)

    expect(Object.keys(updated.dumps)).not.toContain(TMDB_TITLES_DUMP)
    expect(updated.warnings).toEqual([
      'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os títulos em português do TMDB não foram baixados',
    ])
    const titles = await run.brTitles()
    expect(titles['tt0108052']).toBe('A Lista de Schindler')
    // Matrix has no TMDB title here, so the next source (IMDb BR, #467) gives it.
    expect(titles['tt0133093']).toBe('Matrix')
  })
})

function createSampleDb(path: string, version: number, sql: string) {
  const db = new DatabaseSync(path)
  try {
    db.exec(sql)
    db.exec(`PRAGMA user_version = ${version}`)
  } finally {
    db.close()
  }
}

test('the registered SCHEMA_MIGRATIONS are valid', () => {
  expect(() => validateMigrations(SCHEMA_MIGRATIONS)).not.toThrow()
})

function sqlStep(from: number, to: number, sql = 'SELECT 1') {
  return { from, to, sql }
}

test.each([
  [[sqlStep(1, 2), sqlStep(1, 3)], /duplicate/i],
  [[sqlStep(1, 2), sqlStep(2, 1)], /cycle/i],
  [[sqlStep(1, 1)], /same/i],
  [[sqlStep(0, 2)], /version/i],
] as const)('validateMigrations rejects %j', (steps, reason) => {
  expect(() => validateMigrations(steps)).toThrow(reason)
})

test('findMigrationPath resolves empty, single-step, chained and missing paths', () => {
  const migrations = [sqlStep(10, 20), sqlStep(20, 30)]
  expect(findMigrationPath(30, 30, migrations)).toEqual([])
  expect(findMigrationPath(20, 30, migrations)).toEqual([migrations[1]])
  expect(findMigrationPath(10, 30, migrations)).toEqual(migrations)
  expect(findMigrationPath(99, 30, migrations)).toBeNull()
  expect(findMigrationPath(10, 40, migrations)).toBeNull()
})

function migrationExample(root: string) {
  const oldDb = join(root, 'old.sqlite')
  const migratedDb = join(root, 'migrated.sqlite')
  const freshDb = join(root, 'fresh.sqlite')

  createSampleDb(
    oldDb,
    100,
    `
      CREATE TABLE items (id TEXT PRIMARY KEY, title TEXT NOT NULL);
      INSERT INTO items VALUES ('a', 'O Poderoso Chefão'), ('b', 'Amélie');
      `,
  )
  createSampleDb(
    freshDb,
    300,
    `
      CREATE TABLE items (id TEXT PRIMARY KEY, title TEXT NOT NULL, title_key TEXT NOT NULL DEFAULT '');
      CREATE INDEX items_by_key ON items(title_key);
      CREATE TABLE item_tags (item_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (item_id, tag));
      INSERT INTO items VALUES ('a', 'O Poderoso Chefão', 'o poderoso chefao'), ('b', 'Amélie', 'amelie');
      INSERT INTO item_tags VALUES ('a', 'classic');
      `,
  )

  const migrations: SchemaMigration[] = [
    {
      from: 100,
      to: 200,
      sql: `
          ALTER TABLE items ADD COLUMN title_key TEXT NOT NULL DEFAULT '';
          CREATE INDEX items_by_key ON items(title_key);
        `,
    },
    {
      from: 200,
      to: 300,
      run: (db) =>
        Effect.gen(function* () {
          yield* db.run('UPDATE items SET title_key = search_key(title)')
          yield* db.exec(
            'CREATE TABLE item_tags (item_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (item_id, tag))',
          )
          yield* db.run("INSERT INTO item_tags VALUES ('a', 'classic')")
        }),
    },
  ]

  return { oldDb, migratedDb, freshDb, migrations }
}
test('copies and migrates with SQL and TS (with SQL functions) and matches a fresh DB table by table', async () => {
  const { oldDb, migratedDb, freshDb, migrations } = migrationExample(
    useFixture().root,
  )
  expect(inspectDatabaseSchema(oldDb, { target: 300, migrations })).toEqual({
    status: 'migratable',
    from: 100,
    to: 300,
    steps: 2,
  })

  const result = await copyAndMigrateDatabase({
    source: oldDb,
    destination: migratedDb,
    target: 300,
    migrations,
  })

  expect(result).toEqual({
    status: 'migrated',
    from: 100,
    to: 300,
    steps: 2,
  })
  expect(
    inspectDatabaseSchema(oldDb, { target: 300, migrations }),
  ).toMatchObject({ from: 100 })
  expect(
    inspectDatabaseSchema(migratedDb, { target: 300, migrations }),
  ).toEqual({
    status: 'up_to_date',
    from: 300,
    to: 300,
    steps: 0,
  })
  expect(await compareDatabases(migratedDb, freshDb)).toEqual({
    equal: true,
    differences: [],
  })
})

function liveWalDatabase(root: string) {
  const liveDb = join(root, 'live.sqlite')
  const migratedDb = join(root, 'migrated-wal.sqlite')

  const writer = new DatabaseSync(liveDb)
  writer.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA wal_autocheckpoint = 0;
      CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL);
      INSERT INTO notes VALUES (1, 'before');
      PRAGMA user_version = 10;
    `)
  // Hold an open read transaction so the WAL cannot checkpoint.
  const reader = new DatabaseSync(liveDb, { readOnly: true })
  reader.exec('BEGIN; SELECT * FROM notes;')
  writer.exec("INSERT INTO notes VALUES (2, 'in-wal-only');")

  return { writer, reader, liveDb, migratedDb }
}
test('makes a coherent SQLite copy including uncheckpointed WAL pages without touching the live DB', async () => {
  const { writer, reader, liveDb, migratedDb } = liveWalDatabase(
    useFixture().root,
  )
  try {
    expect(statSync(`${liveDb}-wal`).size).toBeGreaterThan(0)

    const migrations: SchemaMigration[] = [
      {
        from: 10,
        to: 20,
        sql: "ALTER TABLE notes ADD COLUMN tag TEXT NOT NULL DEFAULT 'migrated';",
      },
    ]

    const result = await copyAndMigrateDatabase({
      source: liveDb,
      destination: migratedDb,
      target: 20,
      migrations,
    })

    expect(result).toEqual({
      status: 'migrated',
      from: 10,
      to: 20,
      steps: 1,
    })

    const check = new DatabaseSync(migratedDb, { readOnly: true })
    try {
      expect(
        check.prepare('SELECT id, body, tag FROM notes ORDER BY id').all(),
      ).toEqual([
        { id: 1, body: 'before', tag: 'migrated' },
        { id: 2, body: 'in-wal-only', tag: 'migrated' },
      ])
    } finally {
      check.close()
    }

    // Live DB still has the old schema and version.
    expect(writer.prepare('PRAGMA user_version').get()).toEqual({
      user_version: 10,
    })
    expect(
      writer
        .prepare("PRAGMA table_info('notes')")
        .all()
        .map((r) => r['name']),
    ).toEqual(['id', 'body'])
  } finally {
    reader.exec('END;')
    reader.close()
    writer.close()
  }
})

function migrationFiles(root: string) {
  const source = join(root, 'fail-old.sqlite')
  const destination = join(root, 'fail-new.sqlite')
  createSampleDb(source, 10, 'CREATE TABLE t (id INTEGER PRIMARY KEY);')
  return { source, destination, target: 20 }
}

test('refuses to overwrite the source or an occupied destination or staging file', async () => {
  const files = migrationFiles(useFixture().root)
  const migrate = (destination: string) =>
    copyAndMigrateDatabase({
      ...files,
      destination,
      migrations: [sqlStep(10, 20)],
    })
  await expect(migrate(files.source)).rejects.toThrow(/same/i)
  for (const path of [`${files.destination}.part`, files.destination]) {
    writeFileSync(path, 'occupied')
    await expect(migrate(files.destination)).rejects.toThrow(/already exists/i)
    expect(readFileSync(path, 'utf8')).toBe('occupied')
    rmSync(path)
  }
})

test.each([
  [[], /no migration/i],
  [
    [sqlStep(10, 20, 'CREATE TABLE ok (x INT); THIS IS NOT VALID SQL;')],
    /syntax error/i,
  ],
] as const)('cleans up failed migration %j', async (migrations, reason) => {
  const files = migrationFiles(useFixture().root)
  await expect(
    copyAndMigrateDatabase({ ...files, migrations }),
  ).rejects.toThrow(reason)
  expect(existsSync(files.destination)).toBe(false)
  expect(existsSync(`${files.destination}.part`)).toBe(false)
  expect(
    inspectDatabaseSchema(files.source, { target: 20, migrations: [] }),
  ).toEqual({
    status: 'rebuild_required',
    from: 10,
    to: 20,
    steps: 0,
  })
})

test('compareDatabases reports schema, index, view and row differences', async () => {
  const fixture = useFixture()
  const a = join(fixture.root, 'cmp-a.sqlite')
  const b = join(fixture.root, 'cmp-b.sqlite')

  createSampleDb(
    a,
    10,
    `
      CREATE TABLE t (id INTEGER PRIMARY KEY, val TEXT, raw BLOB);
      CREATE INDEX t_val ON t(val);
      CREATE VIEW v AS SELECT id, val, raw FROM t;
      INSERT INTO t VALUES (1, 'one', X'0102');
      `,
  )
  createSampleDb(
    b,
    10,
    `
      CREATE TABLE t (id INTEGER PRIMARY KEY, val TEXT UNIQUE, raw BLOB);
      CREATE VIEW v AS SELECT id, val, raw FROM t;
      INSERT INTO t VALUES (1, 'one', X'0103');
      `,
  )

  const diff = await compareDatabases(a, b)
  expect(diff.equal).toBe(false)
  expect(diff.differences.join('\n')).toContain('index')
  expect(diff.differences.join('\n')).toContain('table schema')
  expect(diff.differences.join('\n')).toContain('view "v" row')
})

test('compareDatabases treats two fresh rebuilds of the real fixture as equal', async () => {
  const first = useFixture()
  const second = useFixture()

  expect(await compareDatabases(first.database, second.database)).toEqual({
    equal: true,
    differences: [],
  })
})

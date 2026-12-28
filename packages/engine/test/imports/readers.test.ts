import {
  readdirSync,
  readFileSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  confirmQueueItem,
  importLetterboxd,
  personCreate,
  Sqlite,
  type Vars,
  viewQueue,
  importLetterboxdRss,
  reprocessLetterboxd,
  EngineError,
  readLetterboxdExport,
  importMappedCsv,
  personImports,
  reloadData,
  type CsvMapping,
  exportSource,
  importImdb,
  importNetflix,
  exportMyData,
  setHouseholdLogin,
  personVeto,
  presets,
  programRemove,
  programSave,
  restoreMyData,
  titleNames,
  titleNamesSet,
  listCreate,
  signIn,
  type RunOptions,
  importTrakt,
  personSeen,
  personView,
  reloadTrakt,
  removeImport,
  makeEngine,
  syncTrakt,
  TRAKT_REVOKED,
  type Engine,
  type TraktConnection,
  history as readHistory,
  traktWatchEdit,
  traktWatchRemove,
  type HistoryItem,
  type Outcome,
  importTvTime,
  Zip,
  recommendSession,
  addToCollection,
  createHousehold,
  favoritesSet,
  markEpisodes,
  subscribePush,
  exportFilmList,
  exportRatings,
  sendAllToTrakt,
  IMDB_HEADER,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import {
  RECORDINGS,
  recordFailure,
  recordingsCopy,
} from '../sources/support.ts'
import { zipOf, type Member, unzipStored } from './zip.ts'
import { ORIGINAL, RELEASE, addReleases, pairTitles } from '../releases.ts'
import { titledCatalog } from '../titled-catalog.ts'
import { watch } from '../social/watch.ts'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { tempFolder } from '../temp-folder.ts'

describe('letterboxd', () => {
  const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  const olgaZip = () =>
    zipOf(
      readdirSync(OLGA)
        .filter((name) => name.endsWith('.csv'))
        .sort()
        .map((name) => [name, readFileSync(join(OLGA, name))] as const),
    )

  const addOlga = (fixture: Fixture) =>
    fixture.ok(personCreate({ name: 'Olga' }))

  // Letterboxd

  // The Letterboxd ZIP import (tickets #99, #100), the Vitest twin of
  // tests/test_letterboxd.py. Olga's ZIP comes from
  // tests/fixture/letterboxd/olga/ (CSVs in the real export's format);
  // Wikidata's P6127 is the fixture's `slugs_letterboxd` and TMDB answers from
  // tests/fixture/gravacoes/tmdb/. Where Python rebuilt the database, these
  // reload the Letterboxd Fatos (`reloadLetterboxd`, the loading step of a
  // rebuild); where Python changed the Catalog's CSV and rebuilt, these change
  // the `slugs_letterboxd` row.

  const importZip = (
    person: string,
    content: Uint8Array,
    original = 'letterboxd-olga-2026-11-20-utc.zip',
  ) => importLetterboxd({ person, original, content, author: AUTHOR })

  const query = (
    fixture: Fixture,
    sql: string,
    ...params: (string | number)[]
  ) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) => db.all(sql, ...params))
        return rows.map((row) => Object.values(row))
      }),
    )

  const ratings = (fixture: Fixture, person = 'olga') =>
    query(
      fixture,
      'SELECT filme_id, nota, data, fonte FROM notas WHERE pessoa = ? ORDER BY filme_id, data',
      person,
    )

  const queue = (fixture: Fixture, vars: Vars = TMDB_ON) =>
    fixture.ok(viewQueue, vars)

  describe('importLetterboxd', () => {
    test('the queue tells apart names with the same slug', async () => {
      const fixture = useFixture()
      const zip = zipOf([
        [
          'ratings.csv',
          'Date,Name,Year,Letterboxd URI,Rating\n2024-01-09,冬,2020,https://boxd.it/a,4\n2024-01-09,春,2020,https://boxd.it/b,2\n',
        ],
      ])
      const result = await fixture.ok(importZip('iara', zip, 'export.zip'))
      expect(result.queued).toBe(2)
      expect(result.warnings).toHaveLength(1)
      expect(new Set(result.queue.map((i) => i.id)).size).toBe(2)
      const winter = (await queue(fixture, {})).items.find(
        (i) => i.name === '冬',
      )
      await fixture.ok(
        confirmQueueItem({
          id: winter?.id ?? '',
          film: 'https://www.imdb.com/title/tt1112223/?ref_=abc',
          author: AUTHOR,
        }),
      )
      expect((await queue(fixture, {})).items.map((i) => i.name)).toEqual([
        '春',
      ])
      expect(await ratings(fixture, 'iara')).toContainEqual([
        'tt1112223',
        4,
        '2024-01-09',
        'Letterboxd de Iara',
      ])
    })
  })

  /** Creates Olga; the fixture's other Pessoas stay as they are. */

  const importRss = (fixture: Fixture, user = 'olga_farol', vars: Vars = {}) =>
    fixture.ok(importLetterboxdRss({ person: 'olga', user, author: AUTHOR }), {
      ...TMDB_ON,
      ...vars,
    })

  const letterboxdRssQuery = (fixture: Fixture, sql: string) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
        return rows.map((row) => Object.values(row))
      }),
    )

  describe('importLetterboxdRss', () => {
    test('an entry without a diary date takes the day it was published, in its offset', async () => {
      const fixture = useFixture()
      await addOlga(fixture)
      await importRss(fixture)
      // Vento Norte was published on 16/07/2024 at 21h (-03:00), already
      // 17/07 in UTC.
      expect(
        await letterboxdRssQuery(
          fixture,
          "SELECT data FROM ja_visto WHERE pessoa = 'olga' AND filme_id = 'tt9000302'",
        ),
      ).toEqual([['2024-07-16']])
    })
  })

  // Letterboxd queue

  // The Letterboxd queue (ticket #100): the Vitest twin of
  // tests/test_fila_reprocessar.py, and the Dono's decisions (`fila
  // confirmar`, `fila descartar`) beyond what tests/test_letterboxd.py
  // exercises. Rio Abaixo resolves only by TMDB (the recordings); the
  // fixture's LEIAME says each film's path.

  const RIO = 'Rio Abaixo'

  const RIO_SEARCH = 'filme-rio-abaixo-2014-cb01025b85e0'

  const RECORDED: Vars = { FILMES_GRAVACOES: RECORDINGS }

  const LETTERBOXD_QUEUE_TMDB_ON: Vars = {
    ...RECORDED,
    FILMES_TMDB_CHAVE: 'chave-de-teste',
  }

  const letterboxdQueueImportZip = (
    fixture: Fixture,
    person: string,
    content: Uint8Array,
    vars: Vars,
  ) =>
    fixture.ok(
      importLetterboxd({
        person,
        original: 'export.zip',
        content,
        author: AUTHOR,
      }),
      vars,
    )

  /** Creates Olga; the fixture's other Pessoas stay as they are. */

  const queued = async (fixture: Fixture) =>
    new Set((await fixture.ok(viewQueue, RECORDED)).items.map((i) => i.name))

  describe('viewQueue', () => {
    test('a queued film says the Nota her file gave it, 1 to 10, and where from (#932)', async () => {
      const fixture = useFixture()
      await addOlga(fixture)
      await letterboxdQueueImportZip(fixture, 'olga', olgaZip(), RECORDED) // no TMDB key
      const { items } = await fixture.ok(viewQueue, RECORDED)
      expect(items.find((item) => item.name === RIO)?.ratings).toEqual([
        { person: 'olga', rating: 8, source: 'Letterboxd' },
      ])
    })
  })

  describe('reprocessLetterboxd', () => {
    test("one Pessoa's reprocess does not ask for the others' queue", async () => {
      const fixture = useFixture()
      await addOlga(fixture)
      await fixture.ok(personCreate({ name: 'Bia' }))
      const bia = zipOf([
        [
          'watched.csv',
          'Date,Name,Year,Letterboxd URI\n2024-06-15,Gambito,2020,https://boxd.it/9a6\n',
        ],
      ])
      await letterboxdQueueImportZip(fixture, 'olga', olgaZip(), RECORDED)
      await letterboxdQueueImportZip(fixture, 'bia', bia, RECORDED)

      const result = await fixture.ok(
        reprocessLetterboxd({ person: 'bia', author: AUTHOR }),
        LETTERBOXD_QUEUE_TMDB_ON,
      )

      expect(result.people).toEqual(['bia'])
      expect(result.discarded.map((i) => i.name)).toEqual(['Gambito']) // a TMDB miniseries
      expect(await queued(fixture)).toContain(RIO)
    })

    test('TMDB out in the middle of the import leaves the queue to reprocess', async () => {
      const fixture = useFixture()
      await addOlga(fixture)
      const recordings = recordingsCopy(fixture)
      recordFailure(recordings, 'tmdb', RIO_SEARCH, {
        motivo: 'Connection reset by peer',
      })
      const vars = { ...LETTERBOXD_QUEUE_TMDB_ON, FILMES_GRAVACOES: recordings }

      const result = await letterboxdQueueImportZip(
        fixture,
        'olga',
        olgaZip(),
        vars,
      )

      const [warning] = result.warnings
      expect(result.warnings).toHaveLength(1)
      expect(warning).toContain('Connection reset by peer')
      expect(warning).toContain('Procurar de novo')
      expect(await queued(fixture)).toContain(RIO)

      rmSync(join(recordings, 'tmdb', `${RIO_SEARCH}.falha.json`))
      const again = await fixture.ok(
        reprocessLetterboxd({ person: 'olga', author: AUTHOR }),
        vars,
      )
      expect(again.resolved.map((i) => i.name)).toContain(RIO)
    })
  })

  describe("the Dono's decisions", () => {
    test('an old database without the import tables is outdated', async () => {
      const fixture = useFixture()
      await addOlga(fixture)
      await fixture.ok(
        Effect.flatMap(Sqlite, (sqlite) =>
          sqlite.write((db) => db.run('DROP TABLE itens_letterboxd')),
        ),
      )
      expect(
        await fixture.run(reprocessLetterboxd({ author: AUTHOR })),
      ).toMatchObject({
        exitCode: 1,
        output: { error: { code: 'outdated_database' } },
      })
    })
  })
})

describe('readers', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const bytes = (text: string) => new TextEncoder().encode(text)

  const query = (fixture: Fixture, sql: string) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
        return rows.map((row) => Object.values(row))
      }),
    )

  /** The message of the `EngineError` the reader throws. */
  const failure = (read: () => unknown): { code: string; message: string } => {
    try {
      read()
    } catch (error) {
      if (error instanceof EngineError)
        return { code: error.code, message: error.message }
      throw error
    }
    throw new Error('no error')
  }

  const exportError = (zip: Uint8Array) =>
    failure(() => readLetterboxdExport('x.zip', zip)).message

  const watched = (body: string, header = 'Date,Name,Year,Letterboxd URI') =>
    zipOf([['watched.csv', `${header}\n${body}`]])

  const exportErrors: Array<[string, Buffer, string]> = [
    ['not a ZIP', Buffer.from('PK nothing here'), 'x.zip: não é um ZIP'],
    [
      'no export CSV',
      zipOf([
        ['lists/watched.csv', 'x'],
        ['notes.txt', 'x'],
      ]),
      'x.zip: não parece um export do Letterboxd (sem watched.csv, ratings.csv, diary.csv, reviews.csv nem watchlist.csv)',
    ],
    [
      'missing columns',
      zipOf([['ratings.csv', 'Name\nx\n']]),
      'ratings.csv: faltam as colunas Date, Year',
    ],
    [
      'an empty CSV',
      zipOf([['ratings.csv', '']]),
      'ratings.csv: faltam as colunas Date, Name, Year',
    ],
    [
      'no name',
      watched('2024-01-01, ,2000,u\n'),
      'watched.csv, linha 2: filme sem nome',
    ],
    [
      'a bad year',
      watched('2024-01-01,F,20x0,u\n'),
      "watched.csv, linha 2: ano inválido: '20x0'",
    ],
    ['no date', watched(',F,2000,u\n'), 'watched.csv, linha 2: linha sem data'],
    [
      'a bad date',
      watched('2024-13-01,F,2000,u\n'),
      "watched.csv, linha 2: data inválida: '2024-13-01'",
    ],
    [
      'a bad Nota',
      watched(
        '2024-01-01,F,2000,u,dez\n',
        'Date,Name,Year,Letterboxd URI,Rating',
      ),
      "watched.csv, linha 2: nota inválida: 'dez'",
    ],
    [
      'a Nota out of range',
      watched(
        '2024-01-01,F,2000,u,5.5\n',
        'Date,Name,Year,Letterboxd URI,Rating',
      ),
      "watched.csv, linha 2: nota fora de 0,5 a 5: '5.5'",
    ],
    [
      'bad UTF-8',
      zipOf([['watched.csv', Buffer.from([0x44, 0xff])]]),
      "x.zip: 'utf-8' codec can't decode byte 0xff in position 1: invalid start byte",
    ],
    [
      'an encrypted member',
      zipOf([{ name: 'watched.csv', content: 'x', encrypted: true }]),
      "x.zip: File 'watched.csv' is encrypted, password required for extraction",
    ],
  ]

  describe('readLetterboxdExport', () => {
    test.each(exportErrors)('%s', (_, zip, message) => {
      expect(exportError(zip)).toBe(message)
    })
  })

  // Csv mapped

  // The generic CSV import (#645): a spreadsheet the Pessoa maps column by
  // column, as Notas, Já vistos or Watchlist. A film comes by its IMDb id, or
  // by title and year through the Catálogo's titles (Year ± 1, the exact year
  // wins), and the rest goes to the resolution queue Letterboxd's imports
  // share. Vera has no Nota in the fixture.

  const RATINGS: CsvMapping = {
    kind: 'ratings',
    title: 'Título',
    year: 'Ano',
    rating: 'Nota',
    scale: 10,
    date: 'Data',
  }

  describe('importMappedCsv by any title of the film (#1089)', () => {
    // O Farol de Areia (2012) is also "O Farol" (IMDb BR) and "The Sand
    // Lighthouse" (original); Maré Baixa (2015) also "Baixa-Mar".
    const titled = (fixture: Fixture) =>
      titledCatalog(fixture, {
        originals: { tt9000101: 'The Sand Lighthouse' },
        titles: [
          ['tt9000101', 'O Farol', 'IMDb BR'],
          ['tt9000102', 'Baixa-Mar', 'Wikidata pt'],
        ],
      })

    const preview = async (fixture: Fixture, text: string) => {
      const done = await fixture.ok(
        importMappedCsv({
          person: 'vera',
          original: 'notas.csv',
          content: bytes(text),
          mapping: RATINGS,
          author: AUTHOR,
          dryRun: true,
        }),
        await titled(fixture),
      )
      return done.dryRun
        ? done.preview.rows.map((r) => [r.title, r.film?.id])
        : []
    }

    test('the Brazilian and the original title find the film, Year ± 1, without the queue', async () => {
      const fixture = useFixture()

      expect(
        await preview(
          fixture,
          [
            'Título;Ano;Nota;Data',
            'O Farol;2013;8;2025-03-05',
            'the sand lighthouse;2012;7;2025-03-05',
            'Baixa Mar;2015;9;2025-03-06',
          ].join('\n'),
        ),
      ).toEqual([
        ['O Farol', 'tt9000101'],
        ['the sand lighthouse', 'tt9000101'],
        ['Baixa Mar', 'tt9000102'],
      ])
    })

    test('the exact year wins, and a title two films have in that year is left to the queue', async () => {
      const fixture = useFixture()
      // "Mar" is Rio Abaixo (2014), and Maré Baixa and Deserto Branco (2015);
      // "Mar Calmo" Rio Abaixo (2014) and Maré Baixa (2015).
      const vars = await titledCatalog(fixture, {
        titles: [
          ['tt9000303', 'Mar', 'IMDb BR'],
          ['tt9000102', 'Mar', 'IMDb BR'],
          ['tt9000701', 'Mar', 'IMDb BR'],
          ['tt9000303', 'Mar Calmo', 'IMDb BR'],
          ['tt9000102', 'Mar Calmo', 'IMDb BR'],
        ],
      })
      const done = await fixture.ok(
        importMappedCsv({
          person: 'vera',
          original: 'notas.csv',
          content: bytes(
            'Título;Ano;Nota;Data\nMar;2015;8;2025-03-05\nMar;2014;8;2025-03-05\nMar Calmo;2015;8;2025-03-05\n',
          ),
          mapping: RATINGS,
          author: AUTHOR,
          dryRun: true,
        }),
        vars,
      )
      expect(
        done.dryRun &&
          done.preview.rows.map((r) => [r.title, r.film?.id ?? null]),
      ).toEqual([
        ['Mar', null],
        ['Mar', 'tt9000303'],
        ['Mar Calmo', 'tt9000102'],
      ])
    })
  })

  describe('personImports', () => {
    test('an unknown Pessoa is refused', async () => {
      const fixture = useFixture()
      const outcome = await fixture.run(personImports('ninguem'))
      expect(outcome.exitCode).toBe(1)
      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_person' },
      })
    })
  })

  describe('exportSource', () => {
    test('bytes that are not a ZIP are neither', () => {
      expect(
        exportSource(new TextEncoder().encode('Date,Name,Year\n')),
      ).toBeNull()
    })
  })

  // Imdb

  // The IMDb ratings import (#285): the "Your Ratings" CSV, the same format
  // `exportRatings` writes. Vera has no Nota in the fixture; her CSV is
  // tests/fixture/imdb/vera.csv, three films of the Catálogo and a TV
  // episode outside it.

  const VERA_CSV = readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))

  const imdbImportCsv = (
    content: Uint8Array | string,
    person = 'vera',
    original = 'ratings.csv',
  ) =>
    importImdb({
      person,
      original,
      content:
        typeof content === 'string'
          ? new TextEncoder().encode(content)
          : content,
      author: AUTHOR,
    })

  describe('importImdb', () => {
    test('the same file again adds nothing, and the rebuild gives the same Fatos', async () => {
      const fixture = useFixture()
      await fixture.ok(imdbImportCsv(VERA_CSV))
      const facts = () =>
        query(
          fixture,
          "SELECT fato_id, filme_id, nota FROM notas WHERE pessoa = 'vera' ORDER BY fato_id",
        )
      const before = await facts()

      const again = await fixture.ok(
        imdbImportCsv(VERA_CSV, 'Vera', 'outro.csv'),
      )
      expect(again.newFile).toBe(false)
      expect(again.newFacts).toEqual({ ratings: 0, watchlist: 0 })
      expect(await facts()).toEqual(before)

      await fixture.ok(reloadData)
      expect(await facts()).toEqual(before)
    })
  })

  // Netflix

  // The Netflix import (#644): the profile's "Viewing activity" CSV, `Title,Date`
  // with the titles in the profile's language. Each film row is a Já visto of
  // its day, with no Nota; a series episode is left out and counted. A title
  // one film of the Catálogo has whole, folded, is that film; any other goes
  // to the queue Letterboxd's imports share. The fixture's file is in
  // tests/fixture/netflix (LEIAME.md says what each row is for); Vera has no
  // Nota in the fixture.

  const HISTORY = readFileSync(
    join(ROOT, 'tests/fixture/netflix/NetflixViewingHistory.csv'),
  )

  const netflixImportCsv = (
    fixture: Fixture,
    content: Uint8Array = HISTORY,
    original = 'NetflixViewingHistory.csv',
  ) =>
    fixture.ok(
      importNetflix({ person: 'vera', original, content, author: AUTHOR }),
    )

  const veraSeen = (fixture: Fixture) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) =>
          db.all(
            "SELECT filme_id, data, fonte FROM ja_visto WHERE pessoa = 'vera' ORDER BY filme_id, data",
          ),
        )
        return rows.map((row) => Object.values(row))
      }),
    )

  const netflixVeraRatings = (fixture: Fixture) =>
    fixture.ok(
      Effect.gen(function* () {
        const row = yield* (yield* Sqlite).read((db) =>
          db.get("SELECT count(*) AS n FROM notas WHERE pessoa = 'vera'"),
        )
        return Number(row?.n)
      }),
    )

  describe('importNetflix', () => {
    test('a film row is a Já visto of its day; an ambiguous title is queued; a series row is left out and counted', async () => {
      const fixture = useFixture()
      const done = await netflixImportCsv(fixture)

      expect(await veraSeen(fixture)).toEqual([
        ['tt9000101', '2024-04-20', 'Netflix de Vera'],
        ['tt9000101', '2025-03-05', 'Netflix de Vera'],
        // "Mare baixa": Maré Baixa, folded.
        ['tt9000102', '2025-03-07', 'Netflix de Vera'],
      ])
      expect(await netflixVeraRatings(fixture)).toBe(0)
      expect(done.series).toBe(2)
      expect(done.newFile).toBe(true)
      expect(done.newFacts.seen).toBe(3)
      expect(done.changes.newSeen).toBe(2)
      // Reprise is two films of the Catálogo; the other, none.
      expect(done.queue.map((item) => [item.name, item.year])).toEqual([
        ['Reprise', null],
        ['Um Filme Que Ninguém Fez', null],
      ])
    })

    test('a title that folds to nothing waits in the queue; a blank row is skipped', async () => {
      const fixture = useFixture()
      const done = await netflixImportCsv(
        fixture,
        bytes('Title,Date\n"!!!","01/02/2025"\n,\nFronteira,01/02/2025\n'),
      )
      expect(done.queue.map((item) => item.name)).toEqual(['!!!'])
      expect(await veraSeen(fixture)).toEqual([
        ['tt9000401', '2025-02-01', 'Netflix de Vera'],
      ])
    })
  })
})

describe('restore', () => {
  /** A new Conta and her own Pessoa, as the app runs her. */
  const signUp = async (fixture: Fixture, name: string) => {
    const result = await fixture.ok(
      signIn({
        sub: `sub-${name}`,
        email: `${name.toLowerCase()}@example.org`,
        name,
      }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const person = result.login.person
    const as: RunOptions = { account: result.account, owner: person }
    const author = { name, email: `${name.toLowerCase()}@example.org` }
    return { account: result.account, person, as, author }
  }

  type Conta = Awaited<ReturnType<typeof signUp>>

  const packageOf = async (fixture: Fixture, conta: Conta) =>
    (await fixture.ok(exportMyData({ account: conta.account }))).content

  describe('restoreMyData', () => {
    test('counts her own Listas apart from the other kinds (#926)', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'Ana')
      for (const film of ['tt9000101', 'tt9000102'])
        await fixture.ok(watch(ana.person, { film }), {}, ana.as)
      await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
      const zip = await packageOf(fixture, ana)

      const report = await fixture.ok(
        restoreMyData({ account: ana.account, zip, dryRun: true }),
        {},
        ana.as,
      )

      expect(report.ignored).toEqual({
        sessions: 0,
        people: 0,
        lists: 1,
        social: 0,
        households: 0,
        devices: 0,
        services: 0,
      })
    })

    test('a package from before #1818 restores without its Stremio add-on', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'Ana')
      await fixture.ok(watch(ana.person, { film: 'tt9000101' }), {}, ana.as)
      const members = unzipStored(await packageOf(fixture, ana))
      const manifest = JSON.parse(String(members.get('manifest.json'))) as {
        files: Array<{ path: string; kind: string }>
      }
      const stremio = `stremio/${ana.person}.json`
      manifest.files.push({ path: stremio, kind: 'stremio' })
      members.set('manifest.json', Buffer.from(JSON.stringify(manifest)))
      members.set(stremio, Buffer.from('{"hash":"x","opened":[]}\n'))
      const zip = zipOf([...members])

      const report = await fixture.ok(
        restoreMyData({ account: ana.account, zip }),
        {},
        ana.as,
      )

      expect(report.ignored.devices).toBe(1)
      expect(fixture.docs.exists('stremio')).toBe(false)
    })

    test('her version of a fixed Programa comes in, unless the one restoring hid it (#1154)', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'Ana')
      await fixture.ok(
        programSave({ name: 'Encontro', fields: { noSlow: true } }),
        {},
        ana.as,
      )
      await fixture.ok(
        programRemove({ name: 'Noite com as crianças' }),
        {},
        ana.as,
      )
      const zip = await packageOf(fixture, ana)
      const beto = await signUp(fixture, 'Beto')
      const caio = await signUp(fixture, 'Caio')
      await fixture.ok(programRemove({ name: 'Encontro' }), {}, caio.as)
      const restore = (conta: Conta) =>
        fixture.ok(
          restoreMyData({ account: conta.account, zip, author: conta.author }),
          {},
          conta.as,
        )

      const intoBeto = await restore(beto)
      const intoCaio = await restore(caio)

      expect(intoBeto.added.programs).toBe(1)
      expect(intoCaio.added.programs).toBe(0)
      // What Ana hid is not Beto's to lose.
      expect(await fixture.ok(presets(), {}, beto.as)).toMatchObject([
        { name: 'Noite com as crianças', own: false },
        { name: 'Encontro', fields: { noSlow: true }, overrides: true },
      ])
      expect(
        (await fixture.ok(presets(), {}, caio.as)).map((p) => p.name),
      ).toEqual(['Noite com as crianças'])
    })

    test('the names of a title come in for who chose none (#4187)', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'Ana')
      const beto = await signUp(fixture, 'Beto')
      const caio = await signUp(fixture, 'Caio')
      const hers = { main: 'english', second: 'romaji' }
      const his = { main: 'original', second: 'none' }
      const choose = (conta: Conta, names: object) =>
        fixture.ok(
          titleNamesSet({ person: conta.person, titleNames: names }),
          {},
          conta.as,
        )
      await choose(ana, hers)
      await choose(caio, his)
      const zip = await packageOf(fixture, ana)
      const restored = async (conta: Conta) => {
        await fixture.ok(
          restoreMyData({ account: conta.account, zip }),
          {},
          conta.as,
        )
        return fixture.ok(titleNames({ person: conta.person }), {}, conta.as)
      }

      expect(await restored(beto)).toMatchObject({ titleNames: hers })
      expect(await restored(caio)).toMatchObject({ titleNames: his })
    })

    test('her own package restores into her, and the Pessoas she kept stay out', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'Ana')
      await fixture.ok(
        personCreate({ name: 'Caio', author: ana.author }),
        {},
        ana.as,
      )
      const caio = fixture.docs.read('people/caio.md')
      const zip = await packageOf(fixture, ana)

      const report = await fixture.ok(
        restoreMyData({ account: ana.account, zip }),
        {},
        ana.as,
      )

      expect(report).toMatchObject({
        person: 'ana',
        from: 'ana',
        sameAccount: true,
        ignored: { people: 1 },
      })
      expect(fixture.docs.read('people/caio.md')).toBe(caio)
    })

    test('another Pessoa of the package never reaches another Pessoa here', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'Ana')
      await fixture.ok(
        personCreate({ name: 'Caio', author: ana.author }),
        {},
        ana.as,
      )
      await fixture.ok(
        personVeto({
          person: 'caio',
          text: 'nunca',
          target: 'tt9000101',
          author: ana.author,
        }),
        {},
        ana.as,
      )
      const zip = await packageOf(fixture, ana)
      const beto = await signUp(fixture, 'Beto')
      const others = fixture.docs
        .list('people')
        .filter((path) => path !== `people/${beto.person}.md`)
      const before = others.map((path) => fixture.docs.read(path))

      const report = await fixture.ok(
        restoreMyData({ account: beto.account, zip }),
        {},
        beto.as,
      )

      expect(report.added.vetoes).toBe(0)
      expect(others.map((path) => fixture.docs.read(path))).toEqual(before)
    })
  })
})

describe('trakt', () => {
  const TRAKT = join(ROOT, 'tests/fixture/trakt')

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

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

  const fixtureFile = (name: string) => readFileSync(join(TRAKT, name))

  /** Teo's export, the files in a `trakt-export/` folder, as Trakt sends it. */
  const traktZip = (
    names = ['ratings-movies.json', 'watched-history-1.json'],
    extra: Member[] = [],
  ) =>
    zipOf([
      ...names.map(
        (name) => [`trakt-export/${name}`, fixtureFile(name)] as const,
      ),
      ...extra,
    ])

  const importZip = (
    content: Uint8Array,
    person = 'teo',
    original = 'trakt.zip',
  ) => importTrakt({ person, original, content, author: AUTHOR })

  const traktQuery = (fixture: Fixture, sql: string, vars: Vars = {}) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
        return rows.map((row) => Object.values(row))
      }),
      vars,
    )

  describe('importTrakt', () => {
    test('a TMDB id two films share does not resolve', async () => {
      const fixture = useFixture()
      await fixture.ok(
        Effect.flatMap(Sqlite, (s) =>
          s.write((db) =>
            db.run(
              "INSERT INTO slugs_letterboxd (slug, item, imdb, tmdb) VALUES ('outro', 'Q1', 'tt9000101', '9003')",
            ),
          ),
        ),
      )
      const report = await fixture.ok(
        importZip(traktZip(['ratings-movies.json'])),
      )
      expect(report.resolved).toEqual({ imdb: 1, tmdb: 0 })
      expect(report.unresolved).toEqual([
        { name: 'Maré Baixa', imdb: null, tmdb: '9003', trakt: 25 },
      ])
    })
  })

  describe('removeImport', () => {
    test("removing Trakt's last import takes all its Fatos", async () => {
      const fixture = useFixture()
      const { file } = await fixture.ok(importZip(traktZip()))
      await fixture.ok(personSeen({ person: 'teo', film: 'tt9000601' }))

      const removed = await fixture.ok(
        removeImport({
          file: file.slice(file.lastIndexOf('/') + 1),
          person: 'teo',
          author: AUTHOR,
        }),
      )

      expect(removed.removedFacts).toEqual({
        ratings: 2,
        seen: 1,
        stated: 0,
        watchlist: 0,
      })
      expect((await fixture.ok(personView('teo'))).imports).toEqual([])
      expect(fixture.docs.exists(file)).toBe(false)
      expect(
        await traktQuery(
          fixture,
          "SELECT filme_id, fonte FROM ja_visto WHERE pessoa = 'teo' UNION ALL SELECT filme_id, fonte FROM notas WHERE pessoa = 'teo'",
        ),
      ).toEqual([['tt9000601', 'conversa com o Dono']])
    })

    test('an outdated database is refused before anything changes', async () => {
      const fixture = useFixture()
      const { file } = await fixture.ok(importZip(traktZip()))
      await fixture.ok(
        Effect.flatMap(Sqlite, (s) =>
          s.write((db) => db.exec('DROP TABLE itens_letterboxd')),
        ),
      )

      expect(
        (await fixture.run(removeImport({ file, author: AUTHOR }))).output,
      ).toEqual({
        error: {
          code: 'outdated_database',
          message:
            'o banco ainda não tem o import do Letterboxd. Rode `reconstruir`.',
        },
      })
      expect(fixture.docs.exists(file)).toBe(true)
      expect((await fixture.run(importZip(traktZip()))).exitCode).toBe(1)
    })
  })

  // Trakt shows

  // The Séries de TV of a Trakt export (#514): show Notas and the show
  // watchlist load as Trakt Fatos, the episodes go into the episode history
  // of #513. Teo's export is tests/fixture/trakt/ (see the LEIAME).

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

  const traktShowsImportZip = (content: Uint8Array) =>
    importTrakt({
      person: 'teo',
      original: 'trakt.zip',
      content,
      author: AUTHOR,
    })

  test('importing the same ZIP again adds no Fato, and a rebuild keeps them', async () => {
    const fixture = useFixture()
    const zip = zipOfFiles(SHOW_FILES)
    await fixture.ok(traktShowsImportZip(zip))
    const notas = await showNotas(fixture)
    const episodes = await history(fixture)

    const again = await fixture.ok(traktShowsImportZip(zip))
    expect(again.newFile).toBe(false)
    expect(again.newShowFacts).toEqual({ ratings: 0, watchlist: 0 })
    expect(again.episodes).toMatchObject({ new: 0, rated: 0 })
    expect(await history(fixture)).toEqual(episodes)

    await fixture.ok(reloadTrakt)
    expect(await showNotas(fixture)).toEqual(notas)
  })

  // Trakt sync

  // Reading a Pessoa's Trakt by the API (#269): a public username with the
  // client id alone, her connected account with its token, and the read a new
  // Session makes for its Presentes. Trakt answers from
  // tests/fixture/gravacoes/trakt (`get-<user>-<list>`), never the network:
  // Teo's profile is the same as his Raw Export in tests/fixture/trakt.

  const TRAKT_SYNC_RECORDINGS = join(ROOT, 'tests/fixture/gravacoes')

  /** An engine whose Trakt connection has a token for `connected` only. */
  const withTrakt = (
    fixture: Fixture,
    connected: readonly string[] = [],
  ): Engine => {
    const connection: TraktConnection = {
      clientId: 'fixture',
      accessToken: async (person) =>
        connected.includes(person) ? 'fixture-token' : null,
    }
    return makeEngine(
      { ...fixture.vars, FILMES_GRAVACOES: TRAKT_SYNC_RECORDINGS },
      { trakt: connection },
    )
  }

  const using = async <A>(engine: Engine, task: (e: Engine) => Promise<A>) => {
    try {
      return await task(engine)
    } finally {
      await engine.dispose()
    }
  }

  const sync = (person: string, user?: string) =>
    syncTrakt({ person, user, author: AUTHOR })

  describe('syncTrakt', () => {
    test('reads the connected account with its token, and keeps one snapshot', async () => {
      const fixture = useFixture()
      await using(withTrakt(fixture, ['teo']), async (engine) => {
        expect(await engine.run(sync('teo', 'teo_trakt'))).toMatchObject({
          exitCode: 0,
        })
        expect(await engine.run(sync('teo'))).toMatchObject({
          exitCode: 0,
          output: { user: 'me' },
        })
      })
      const page = await fixture.ok(personImports('teo'))
      expect(
        page.imports
          .filter((i) => i.kind === 'trakt-api')
          .map((i) => i.original),
      ).toEqual(['conta conectada'])
      expect(page.trakt).toEqual({ ratings: 2, seen: 1, watchlist: 0 })
    })
  })

  // Editing and deleting a watch her Trakt gave (#1745, map #1740): with her Trakt connected, the change is kept in her file
  // and goes to Trakt (a Nota to /sync/ratings, a day and a delete to /sync/history), so its next read does not bring the
  // watch back; when Trakt fails, the change stays. Trakt answers from recordings this test writes, never the network: a
  // POST with no recording of its exact body is a failure.
  describe('editing a watch her Trakt gave', () => {
    const AUTHOR = { name: 'Teo', email: 'teo@example.org' }

    /** Teo's Raw Export: O Farol de Areia seen on 2025-02-03 (play 1111111111) and rated 9, Maré Baixa rated 1. */
    const withTeo = async (fixture: Fixture) => {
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
    }

    type Post = { path: string; body: unknown; response: unknown }

    /** Recordings of Trakt's answers to exactly these POSTs. */
    const recordings = (posts: readonly Post[]) => {
      const dir = tempFolder('trakt-edit')
      mkdirSync(join(dir, 'trakt'))
      for (const { path, body, response } of posts) {
        const hash = createHash('sha256')
          .update(JSON.stringify(body))
          .digest('hex')
          .slice(0, 12)
        const kind = path.slice('/sync/'.length).replace('/', '-')
        writeFileSync(
          join(dir, 'trakt', `post-${kind}-${hash}.json`),
          JSON.stringify({ request: { path, body }, response }),
        )
      }
      return dir
    }

    const engineFor = (
      fixture: Fixture,
      dir: string,
      token: string | null | typeof TRAKT_REVOKED = 'fixture-token',
      connected = true,
    ): Engine => {
      const connection: TraktConnection = {
        clientId: 'fixture',
        accessToken: async () => token,
        connected: async (person) => connected && person === 'teo',
      }
      return makeEngine(
        { ...fixture.vars, FILMES_GRAVACOES: dir },
        { trakt: connection },
      )
    }

    const using = async <A>(
      engine: Engine,
      task: (e: Engine) => Promise<A>,
    ) => {
      try {
        return await task(engine)
      } finally {
        await engine.dispose()
      }
    }

    /** The output of a run that must succeed. */
    const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
      const done = await running
      if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
      return done.output
    }

    const traktItems = (engine: Engine) =>
      ok(engine.run(readHistory({ person: 'teo', viewer: 'teo' }))).then(
        ({ items }) => items.filter((item) => item.source.kind === 'trakt'),
      )

    const farol = (items: readonly HistoryItem[]) =>
      items.find((item) => item.title === 'O Farol de Areia')

    const NONE_MISSING = { not_found: { movies: [] } }

    test('a new day and Nota go to Trakt and stay in her Histórico', async () => {
      const fixture = useFixture()
      await withTeo(fixture)
      const dir = recordings([
        {
          path: '/sync/history/remove',
          body: { ids: [1111111111] },
          response: { deleted: { movies: 1 }, ...NONE_MISSING },
        },
        {
          path: '/sync/history',
          body: {
            movies: [
              {
                ids: { imdb: 'tt9000101' },
                watched_at: '2025-03-01T12:00:00.000Z',
              },
            ],
          },
          response: { added: { movies: 1 }, ...NONE_MISSING },
        },
        {
          path: '/sync/ratings',
          body: {
            movies: [
              {
                ids: { imdb: 'tt9000101' },
                rating: 7,
                rated_at: '2025-03-01T12:00:00.000Z',
              },
            ],
          },
          response: { added: { movies: 1 }, ...NONE_MISSING },
        },
      ])
      const { result, after } = await using(
        engineFor(fixture, dir),
        async (engine) => {
          const before = farol(await traktItems(engine))!
          expect(before).toMatchObject({ day: '2025-02-03', rating: 9 })
          const result = await ok(
            engine.run(
              traktWatchEdit({
                person: 'teo',
                id: before.id,
                watched: '2025-03-01',
                rating: 7,
                author: AUTHOR,
              }),
            ),
          )
          // Her Trakt Fatos loaded again from her exports, as the app's start
          // does: the edit is in her file and holds.
          await ok(engine.run(reloadTrakt))
          return { result, after: farol(await traktItems(engine)) }
        },
      )

      expect(result).toEqual({ person: 'teo', id: after!.id, sent: true })
      expect(after).toMatchObject({
        day: '2025-03-01',
        rating: 7,
        editable: true,
      })
    })

    // Her Trakt has the title under the id its entry shown does not have (#3377). The pair of films is of this test.
    describe('of a title the IMDb lists twice', () => {
      const FAROL = 'tt9000101'
      const OTHER = 'tt9000104'
      const withPairs = async (
        fixture: Fixture,
        file: string,
        original: string,
      ) => {
        addReleases(fixture)
        pairTitles(fixture, OTHER, FAROL)
        const rows = readFileSync(
          join(ROOT, 'tests/fixture/trakt', file),
          'utf8',
        ).replaceAll(ORIGINAL, RELEASE)
        await fixture.ok(
          importTrakt({
            person: 'teo',
            original: 'trakt.zip',
            content: zipOf([[file, rows]]),
            author: AUTHOR,
          }),
        )
        const watchIn = async (engine: Engine) =>
          (await traktItems(engine)).find((item) => item.film === original)
        return watchIn
      }
      const answer = { not_found: { movies: [], shows: [] } }

      test.each([
        ['shows', 'ratings-shows.json', ORIGINAL, RELEASE, '2025-03-10', []],
        [
          'movies',
          'watched-history-1.json',
          OTHER,
          FAROL,
          '2025-02-03',
          [
            {
              path: '/sync/history/remove',
              body: { ids: [1111111111] },
              response: answer,
            },
          ],
        ],
      ])(
        '%s: each edit and the delete send the id her Trakt has',
        async (kind, file, original, held, day, plays) => {
          const fixture = useFixture()
          const watchIn = await withPairs(fixture, file, original)
          const ids = { ids: { imdb: held } }
          const rated = (rating: number) => ({
            path: '/sync/ratings',
            body: {
              [kind]: [{ ...ids, rating, rated_at: `${day}T12:00:00.000Z` }],
            },
            response: answer,
          })
          const dir = recordings([
            rated(7),
            rated(8),
            ...plays,
            {
              path: '/sync/ratings/remove',
              body: { [kind]: [ids] },
              response: answer,
            },
          ])
          await using(engineFor(fixture, dir), async (engine) => {
            const by = async () => ({
              person: 'teo',
              id: (await watchIn(engine))!.id,
              author: AUTHOR,
            })
            for (const rating of [7, 8]) {
              const edit = traktWatchEdit({ ...(await by()), rating })
              const { sent, warnings } = await ok(engine.run(edit))
              expect({ sent, warnings }).toEqual({ sent: true })
              expect(await watchIn(engine)).toMatchObject({ rating })
            }
            const file = fixture.docs.read('people/teo.md')
            expect(file).toContain(`film: ${held}`)
            expect(file).not.toContain(original)
            const remove = traktWatchRemove(await by())
            expect(await ok(engine.run(remove))).toMatchObject({ sent: true })
            expect(await watchIn(engine)).toBeUndefined()
          })
        },
      )
    })

    test('a delete takes the play and the Nota out of Trakt', async () => {
      const fixture = useFixture()
      await withTeo(fixture)
      const dir = recordings([
        {
          path: '/sync/history/remove',
          body: { ids: [1111111111] },
          response: { deleted: { movies: 1 }, ...NONE_MISSING },
        },
        {
          path: '/sync/ratings/remove',
          body: { movies: [{ ids: { imdb: 'tt9000101' } }] },
          response: { deleted: { movies: 1 }, ...NONE_MISSING },
        },
      ])
      const { result, items } = await using(
        engineFor(fixture, dir),
        async (engine) => {
          const id = farol(await traktItems(engine))!.id
          const result = await ok(
            engine.run(traktWatchRemove({ person: 'teo', id, author: AUTHOR })),
          )
          return { result, items: await traktItems(engine) }
        },
      )

      expect(result.sent).toBe(true)
      expect(farol(items)).toBeUndefined()
      // Maré Baixa stays.
      expect(items.length).toBeGreaterThan(0)
    })

    // By its title every play of the film would go, one the Finder never read
    // among them.
    test.each([
      ['a new day', '2025-03-01'],
      ['a delete', null],
    ])('%s of a play with no number leaves the plays there', async (_, day) => {
      const fixture = useFixture()
      const file = 'watched-history-1.json'
      const rows = JSON.parse(
        readFileSync(join(ROOT, 'tests/fixture/trakt', file), 'utf8'),
      ) as { id?: number }[]
      for (const row of rows) delete row.id
      await fixture.ok(
        importTrakt({
          person: 'teo',
          original: 'trakt.zip',
          content: zipOf([[file, JSON.stringify(rows)]]),
          author: AUTHOR,
        }),
      )
      // Any post of the history would find no recording, and warn of it.
      const dir = recordings([
        {
          path: '/sync/ratings/remove',
          body: { movies: [{ ids: { imdb: 'tt9000101' } }] },
          response: { deleted: { movies: 0 }, ...NONE_MISSING },
        },
      ])
      const { result, after } = await using(
        engineFor(fixture, dir),
        async (engine) => {
          const { id } = farol(await traktItems(engine))!
          const by = { person: 'teo', id, author: AUTHOR }
          const result = await ok(
            engine.run(
              day === null
                ? traktWatchRemove(by)
                : traktWatchEdit({ ...by, watched: day }),
            ),
          )
          return { result, after: farol(await traktItems(engine)) }
        },
      )
      expect(result).toMatchObject({
        sent: false,
        warnings: [expect.stringContaining('não deu o número desta vez')],
      })
      expect(after?.day ?? null).toBe(day)
    })

    test('when Trakt fails, the change stays here with a warning', async () => {
      const fixture = useFixture()
      await withTeo(fixture)
      const { result, after } = await using(
        engineFor(fixture, recordings([])),
        async (engine) => {
          const id = farol(await traktItems(engine))!.id
          const result = await ok(
            engine.run(
              traktWatchEdit({ person: 'teo', id, rating: 5, author: AUTHOR }),
            ),
          )
          return { result, after: farol(await traktItems(engine)) }
        },
      )

      expect(result.sent).toBe(false)
      expect(result.warnings).toEqual([
        expect.stringContaining('o envio ao Trakt falhou'),
      ])
      expect(after).toMatchObject({ day: '2025-02-03', rating: 5 })
    })

    test('a refused grant asks her to reconnect and keeps the change', async () => {
      const fixture = useFixture()
      await withTeo(fixture)
      const { result, items } = await using(
        engineFor(fixture, recordings([]), TRAKT_REVOKED),
        async (engine) => {
          const id = farol(await traktItems(engine))!.id
          const result = await ok(
            engine.run(traktWatchRemove({ person: 'teo', id, author: AUTHOR })),
          )
          return { result, items: await traktItems(engine) }
        },
      )

      expect(result).toMatchObject({
        sent: false,
        warnings: [expect.stringContaining('reconecte o Trakt')],
      })
      expect(farol(items)).toBeUndefined()
    })

    test('without her Trakt connected, a Trakt watch is not hers to change', async () => {
      const fixture = useFixture()
      await withTeo(fixture)
      const done = await using(
        engineFor(fixture, recordings([]), null, false),
        async (engine) => {
          const id = farol(await traktItems(engine))!.id
          return engine.run(
            traktWatchEdit({ person: 'teo', id, rating: 5, author: AUTHOR }),
          )
        },
      )

      expect(done.exitCode).not.toBe(0)
      expect(done.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'trakt_not_linked' },
      })
    })
  })
})

describe('tvtime', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const TVTIME = join(ROOT, 'tests/fixture/tvtime')

  const TMDB_ON: Vars = {
    FILMES_GRAVACOES: RECORDINGS,
    FILMES_TMDB_CHAVE: 'chave-de-teste',
  }

  const zipFolder = (name: string, folder: string) =>
    zipOf(
      readdirSync(join(TVTIME, name))
        .sort()
        .map(
          (file) =>
            [
              `${folder}${file}`,
              readFileSync(join(TVTIME, name, file)),
            ] as const,
        ),
    )

  const GDPR_ZIP = zipFolder('gdpr-data', 'gdpr-data/')

  const LIBERATOR_ZIP = zipFolder('liberator', '')

  const query = (fixture: Fixture, sql: string) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
        return rows.map((row) => Object.values(row))
      }),
    )

  // Tvtime

  // The TV Time import (#300): the backups former users kept after TV Time
  // shut down. The GDPR export has no film ids, so its films go through the
  // Letterboxd resolution chain and queue; the Liberator export names the
  // tconst. The fixture's backups are in tests/fixture/tvtime (LEIAME.md says
  // what each film is for); Vera has no Nota in the fixture.

  /** A folder of the fixture as the ZIP the service gave, inside `folder`. */

  const importZip = (
    fixture: Fixture,
    content: Uint8Array,
    person = 'vera',
    original = 'gdpr-data.zip',
  ) =>
    fixture.ok(
      importTvTime({ person, original, content, author: AUTHOR }),
      TMDB_ON,
    )

  /** Her Fatos on films: tvtime-shows.test.ts has the Séries de TV. */
  const FILMS =
    "pessoa = 'vera' AND filme_id NOT IN (SELECT id FROM filmes WHERE kind = 'show')"

  const veraFacts = (fixture: Fixture) =>
    Promise.all([
      query(
        fixture,
        `SELECT filme_id, nota, data, fonte FROM notas WHERE ${FILMS} ORDER BY filme_id, data`,
      ),
      query(
        fixture,
        `SELECT filme_id, data, fonte FROM ja_visto WHERE ${FILMS} ORDER BY filme_id, data`,
      ),
      query(
        fixture,
        `SELECT filme_id, data, fonte FROM watchlist WHERE ${FILMS} ORDER BY filme_id`,
      ),
    ])

  /** The names inside a ZIP and the text of all its members. */
  const unzipped = (content: Uint8Array) => {
    const zip = new Zip(Buffer.from(content))
    return {
      names: zip.names(),
      text: zip
        .members()
        .map((m) => m.read().toString('utf8'))
        .join('\n'),
    }
  }

  describe('importTvTime, the GDPR export', () => {
    test("the Dono's decision is the one the Letterboxd queue shares", async () => {
      const fixture = useFixture()
      await fixture.ok(personCreate({ name: 'Olga' }))
      await fixture.ok(
        importLetterboxd({
          person: 'olga',
          original: 'letterboxd.zip',
          content: zipOf([
            [
              'watched.csv',
              'Date,Name,Year,Letterboxd URI\n2024-07-16,Vento Norte,2020,https://boxd.it/9a7\n',
            ],
          ]),
          author: AUTHOR,
        }),
        TMDB_ON,
      )
      await importZip(fixture, GDPR_ZIP)

      const queue = await fixture.ok(viewQueue, TMDB_ON)
      const vento = queue.items.find((i) => i.name === 'Vento Norte')
      expect(vento?.people).toEqual(['olga', 'vera'])

      await fixture.ok(
        confirmQueueItem({
          id: vento?.id ?? '',
          film: 'tt9000104',
          author: AUTHOR,
        }),
        TMDB_ON,
      )
      expect(
        await query(
          fixture,
          "SELECT pessoa, data, fonte FROM ja_visto WHERE filme_id = 'tt9000104' ORDER BY pessoa",
        ),
      ).toEqual([
        ['olga', '2024-07-16', 'Letterboxd de Olga'],
        ['vera', '2024-03-03', 'TV Time de Vera'],
      ])
    })
  })

  describe('importTvTime, the Liberator export', () => {
    test('films come by their tconst; one without it waits in the queue', async () => {
      const fixture = useFixture()
      const report = await importZip(
        fixture,
        LIBERATOR_ZIP,
        'vera',
        'tv-time-export.zip',
      )

      expect(report.outsideCatalog).toEqual([
        { film: 'tt9099999', title: 'Fora do Catálogo' },
      ])
      expect(report.queue.map((i) => [i.name, i.year])).toEqual([
        ['Filme Perdido', null],
      ])
      const [ratings, seen, watchlist] = await veraFacts(fixture)
      expect(ratings).toEqual([
        ['tt9000202', 4, '2025-03-08', 'TV Time de Vera'],
        ['tt9000303', 5, '2023-06-19', 'TV Time de Vera'],
      ])
      expect(seen).toEqual([
        ['tt9000202', '2025-03-08', 'TV Time de Vera'],
        ['tt9000303', '2023-06-19', 'TV Time de Vera'],
        // No watched_at: the day it was added.
        ['tt9000601', '2024-02-01', 'TV Time de Vera'],
      ])
      expect(watchlist).toEqual([
        ['tt9000301', '2024-10-05', 'TV Time de Vera'],
      ])

      const kept = unzipped(fixture.docs.bytes(report.file))
      expect(kept.names).toEqual(['movies.json', 'shows.json'])
      expect(kept.text).not.toContain('LISTA-NAO-LER')
      // Without TV Time's own ids: the IMDb id and what the reader takes.
      const movies = new Zip(fixture.docs.bytes(report.file))
        .read('movies.json')
        .toString('utf8')
      expect(movies).not.toContain('tvdb')
      expect(kept.text).not.toContain('uuid')
    })
  })

  describe('exportSource', () => {
    test('either TV Time backup is tvtime', () => {
      expect(exportSource(GDPR_ZIP)).toBe('tvtime')
      expect(exportSource(LIBERATOR_ZIP)).toBe('tvtime')
    })
  })

  const tvtimeShowsImportZip = (
    fixture: Fixture,
    content: Uint8Array,
    original = 'gdpr-data.zip',
  ) =>
    fixture.ok(
      importTvTime({ person: 'vera', original, content, author: AUTHOR }),
      TMDB_ON,
    )

  const history = (fixture: Fixture) =>
    query(
      fixture,
      `SELECT episodio_id, data, fonte, nota FROM episodios_vistos
     WHERE pessoa = 'vera' ORDER BY episodio_id`,
    )

  const showFacts = (fixture: Fixture) =>
    Promise.all([
      query(
        fixture,
        `SELECT filme_id, nota, data, fonte, substr(fato_id, 1, instr(fato_id, ':')) FROM notas
       WHERE pessoa = 'vera' AND filme_id LIKE 'tt90507%' ORDER BY filme_id`,
      ),
      query(
        fixture,
        `SELECT filme_id, data, fonte FROM watchlist
       WHERE pessoa = 'vera' AND filme_id LIKE 'tt90507%' ORDER BY filme_id`,
      ),
    ])

  test('removing the import takes the show watchlist and keeps the history', async () => {
    const fixture = useFixture()
    const { file } = await tvtimeShowsImportZip(fixture, GDPR_ZIP)
    const episodes = await history(fixture)

    await fixture.ok(removeImport({ file, author: AUTHOR }))
    expect(await history(fixture)).toEqual(episodes)
    expect((await showFacts(fixture))[1]).toEqual([])
    // Films only on the imports page.
    expect((await fixture.ok(personImports('vera'))).tvtime).toEqual({
      ratings: 0,
      seen: 0,
      stated: 0,
      watchlist: 0,
    })
  })

  const importFile = (
    fixture: Fixture,
    original: string,
    content: Uint8Array,
  ) =>
    fixture.ok(
      importTvTime({ person: 'vera', original, content, author: AUTHOR }),
      TMDB_ON,
    )

  test('a film with no IMDb id waits in the queue with its year', async () => {
    const fixture = useFixture()
    const movies = [
      'uuid,tvdb_id,imdb_id,title,year,created_at,watched_at,is_watched,rewatch_count',
      'x,900999,,Filme Perdido,2011,2022-12-25T18:00:00Z,2022-12-25T18:00:00Z,true,0',
    ].join('\n')
    const report = await importFile(
      fixture,
      'tvtime-export.zip',
      zipOf([['tvtime-movies.csv', movies]]),
    )
    expect(report.queue.map((i) => [i.name, i.year])).toEqual([
      ['Filme Perdido', 2011],
    ])
  })
})

describe('my data', () => {
  // My data

  // "Baixar meus dados" (#605, map #459, LGPD art. 18): a ZIP of everything a
  // Conta can call hers, from the registry of path prefixes per kind. Never
  // another Conta's documents, never a token or the Google `sub`.

  const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

  /** A new Conta, her own Pessoa, one Pessoa she keeps and their Session. */
  const signUpWith = async (
    fixture: Fixture,
    sub: string,
    name: string,
    kept: string,
  ) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${name.toLowerCase()}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const person = result.login.person
    const as: RunOptions = { account: result.account, owner: person }
    await fixture.ok(personCreate({ name: kept, author: AUTHOR }), {}, as)
    const opened = await fixture.ok(
      recommendSession({ attendees: [person, kept.toLowerCase()], count: 3 }),
      {},
      as,
    )
    return { account: result.account, person, session: opened.session.id }
  }

  const zipOf = async (fixture: Fixture, account: string) => {
    const result = await fixture.ok(exportMyData({ account }))
    return { result, members: unzipStored(result.content) }
  }

  test('a Pessoa another Conta also keeps stays out', async () => {
    const fixture = useFixture()
    const ana = await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')
    const beto = await signUpWith(fixture, 'sub-beto', 'Beto', 'Duda')
    // users.sqlite as the engine names it on either store.
    const db = new DatabaseSync(
      fixture.vars.FILMES_USERS_DB ?? join(fixture.root, 'filmes-users.sqlite'),
    )
    db.prepare("INSERT INTO person_access VALUES ('caio', ?, 'keeper')").run(
      beto.account,
    )
    db.close()

    const { members } = await zipOf(fixture, ana.account)

    expect(members.has('people/ana.md')).toBe(true)
    expect(members.has('people/caio.md')).toBe(false)
  })

  // My data kinds

  // "Baixar meus dados" takes every kind of document the DataStore keeps of
  // her (#928): her episode history, Favoritos, push subscriptions and the
  // Casas she is a member of, besides the kinds of #605. The
  // audit reads the engine's source for every folder a codec writes under,
  // so a new per-Pessoa folder without an export kind fails here.

  const VILA = 'tt9050701'

  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${name.toLowerCase()}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const person = result.login.person
    const as: RunOptions = { account: result.account, owner: person }
    return { account: result.account, person, as }
  }

  const exported = async (fixture: Fixture, account: string) => {
    const members = unzipStored(
      (await fixture.ok(exportMyData({ account }))).content,
    )
    const manifest = JSON.parse(String(members.get('manifest.json'))) as {
      files: Array<{ path: string; kind: string }>
    }
    return { members, manifest }
  }

  const addExportData = async (
    fixture: Fixture,
    { person, as }: Awaited<ReturnType<typeof signUp>>,
  ) => {
    await fixture.ok(
      markEpisodes({ person, show: VILA, upTo: 'tt9050712' }),
      {},
      as,
    )
    await fixture.ok(favoritesSet({ person, films: ['tt9000101'] }), {}, as)
    await fixture.ok(
      subscribePush(person, {
        endpoint: `https://push.example/${person}`,
        keys: { p256dh: `B${person}Key`, auth: `${person}Auth` },
        device: 'Chrome no Android',
      }),
      {},
      as,
    )
    const { household: slug } = await fixture.ok(
      createHousehold({ name: `Casa de ${person}` }),
      {},
      as,
    )
    await fixture.ok(
      addToCollection({ household: slug, film: 'tt9000101', format: 'disc' }),
      {},
      as,
    )
  }

  test('her episodes, Favoritos, devices and Casas are in her ZIP, not another Conta’s', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'sub-ana', 'Ana')
    const beto = await signUp(fixture, 'sub-beto', 'Beto')
    for (const conta of [ana, beto]) await addExportData(fixture, conta)
    await fixture.ok(
      setHouseholdLogin('casa-de-ana', 'casa-ana', 'uma senha privada'),
      {},
      ana.as,
    )
    fixture.docs.write('household-offers/casa-de-ana.json', '{}\n')

    const { members, manifest } = await exported(fixture, ana.account)

    const kinds = new Map(manifest.files.map((f) => [f.path, f.kind]))
    expect(Object.fromEntries(kinds)).toMatchObject({
      'episodes/ana.md': 'episodes',
      'favorites/ana.json': 'favorites',
      'push/ana.json': 'push',
      'households/casa-de-ana.md': 'households',
      'household-collections/casa-de-ana.json': 'household-collections',
    })
    for (const path of kinds.keys()) expect(members.has(path)).toBe(true)
    expect(
      [...kinds.keys()].filter((path) => /beto|household-offers/.test(path)),
    ).toEqual([])
    expect(String(members.get('episodes/ana.md'))).toContain('tt9050712')
    expect(String(members.get('households/casa-de-ana.md'))).not.toContain(
      'household_login',
    )
    const readme = String(members.get('LEIAME.txt'))
    for (const folder of ['episodes/', 'favorites/', 'push/', 'households/'])
      expect(readme).toContain(folder)
  })

  test('a Lista without numbers has no Position', async () => {
    const fixture = useFixture()
    const as = { owner: 'bruno' }
    const list = await fixture.ok(
      listCreate({ title: 'Ponte', items: [{ film: 'tt9000201' }] }),
      {},
      as,
    )
    const file = await fixture.ok(
      exportFilmList({ id: list.id, viewer: 'bruno' }),
      {},
      as,
    )
    expect(file.content.split('\r\n')).toEqual([
      'imdbID,Title,Year,Review',
      'tt9000201,Ponte Aérea,2016,',
      '',
    ])
  })

  test('a server without Trakt refuses', async () => {
    const fixture = useFixture()
    const out = await fixture.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.output).toMatchObject({
      error: { code: 'source_unavailable', reason: 'trakt_off' },
    })
  })

  test('the file is Python’s csv: quoted where needed, CRLF rows', async () => {
    const fixture = useFixture()
    const db = new DatabaseSync(fixture.database)
    db.prepare("UPDATE filmes SET titulo = ? WHERE id = 'tt9000101'").run(
      'Um "título", com\nquebra',
    )
    db.close()

    const { content } = await fixture.ok(exportRatings('bruno', 'imdb'))

    expect(content.startsWith(`${IMDB_HEADER.join(',')}\r\n`)).toBe(true)
    expect(content.endsWith('\r\n')).toBe(true)
    expect(content).toContain(',"Um ""título"", com\nquebra",')
  })
})

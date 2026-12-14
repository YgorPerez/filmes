import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  EngineError,
  importLetterboxd,
  LETTERBOXD_RSS_KIND,
  readLetterboxdExport,
  readLetterboxdRss,
  readUpload,
  resolvePerson,
  RSS_ORIGIN,
  Sqlite,
  storeImport,
  Zip,
  importMappedCsv,
  personImports,
  reloadData,
  removeImport,
  type CsvMapping,
  importTrakt,
  personCreate,
  type Vars,
  exportSource,
  exportRatings,
  importImdb,
  importNetflix,
  importSimkl,
  TMDB_ATTRIBUTION,
} from '../../src/index.ts'
import { type Fixture, ROOT, useFixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { zipOf } from './zip.ts'
import { titledCatalog } from '../titled-catalog.ts'
import { createHash } from 'node:crypto'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const bytes = (text: string) => new TextEncoder().encode(text)

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
  )

const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

// Readers

// What a Letterboxd export or RSS copy may hold, and what the import says
// of each problem: Python's messages, word for word (`zip_letterboxd.py`,
// `rss_letterboxd.py`, `arquivos.py`). Also the RSS copies another ticket
// (#100) keeps, as the ZIP import reloads them.

const RSS = join(ROOT, 'tests/fixture/gravacoes/letterboxd/rss-olga_farol.xml')
const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')
const READERS_AUTHOR = { name: 'Dono', email: '' }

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

describe('readLetterboxdExport', () => {
  test('reads each CSV, at the top or in one folder, deflated, with a BOM', () => {
    const rows = readLetterboxdExport(
      'x.zip',
      zipOf([
        { name: 'export/', content: '' },
        {
          name: 'export/diary.csv',
          content:
            '\u{FEFF}Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-01-11,  Farol ,2012,u,4.5,,"a, ,b",2024-01-10\n',
          deflate: true,
        },
        {
          name: 'deleted/watched.csv',
          content: 'Date,Name,Year\n2024-01-01,Apagado,2000\n',
        },
        {
          name: 'a/b/ratings.csv',
          content: 'Date,Name,Year\n2024-01-01,Fundo,2000\n',
        },
        {
          name: 'watched.csv',
          content: 'Date,Name,Year\n2024-01-02,Sem Ano,\n',
        },
        {
          name: 'export/watched.csv',
          content: 'Date,Name,Year\n2024-01-03,Pasta,2001\n',
        },
      ]),
    )
    expect(
      rows.map((r) => [
        r.file,
        r.name,
        r.year,
        r.date,
        r.watchedOn,
        r.rating,
        r.tags,
      ]),
    ).toEqual([
      ['watched', 'Sem Ano', null, '2024-01-02', null, null, []],
      ['diary', 'Farol', 2012, '2024-01-11', '2024-01-10', 4.5, ['a', 'b']],
    ])
  })
})

describe('readLetterboxdExport', () => {
  test('a review becomes one line of text', () => {
    const [row] = readLetterboxdExport(
      'x.zip',
      zipOf([
        [
          'reviews.csv',
          'Date,Name,Year,Review\n2024-01-01,F,2000,"<p>Bom ,  &amp; <b>belo</b> !</p>"\n2024-01-01,G,2000,"  "\n',
        ],
      ]),
    )
    expect(row?.review).toBe('Bom, & belo!')
  })
})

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

describe('readLetterboxdExport', () => {
  test('a damaged member is not a ZIP', () => {
    const zip = zipOf([['watched.csv', 'Date,Name,Year\n']])
    zip[30 + 'watched.csv'.length] = 0x58 // the content's first byte: the CRC no longer matches
    expect(exportError(zip)).toBe('x.zip: não é um ZIP')
    const header = zipOf([['watched.csv', 'Date,Name,Year\n']])
    header.write('ZZ', 30) // the local header's name differs from the directory's
    expect(exportError(header)).toBe('x.zip: não é um ZIP')
    const magic = zipOf([['watched.csv', 'Date,Name,Year\n']])
    magic.writeUInt32LE(0, 0)
    expect(exportError(magic)).toBe('x.zip: não é um ZIP')
  })

  test('a ZIP after other bytes, with a comment, still reads', () => {
    const zip = zipOf([['watched.csv', 'Date,Name,Year\n2024-01-01,F,2000\n']])
    const comment = Buffer.from('comentário')
    zip.writeUInt16LE(comment.length, zip.length - 2)
    const shifted = Buffer.concat([Buffer.from('prefix'), zip, comment])
    expect(readLetterboxdExport('x.zip', shifted).map((r) => r.name)).toEqual([
      'F',
    ])
    expect(() => new Zip(Buffer.from('PK')).names()).toThrow(
      'File is not a zip file',
    )
    expect(() => new Zip(zip).read('nada.csv')).toThrow(
      "There is no item named 'nada.csv' in the archive",
    )
  })
})

describe('readLetterboxdRss', () => {
  test('the diary entries and Notas of the feed, the day in its own offset', () => {
    const rows = readLetterboxdRss('rss.xml', readFileSync(RSS))
    expect(
      rows.map((r) => [
        r.name,
        r.year,
        r.date,
        r.watchedOn,
        r.rating,
        r.tmdb,
        r.origin,
      ]),
    ).toEqual([
      [
        'O Farol de Areia',
        2012,
        '2024-05-05',
        '2024-05-05',
        5,
        '9001',
        RSS_ORIGIN,
      ],
      ['Vento Norte', 2020, '2024-07-16', null, 3.5, '9102', RSS_ORIGIN],
      [
        'Maré Baixa',
        2014,
        '2024-03-01',
        '2024-03-01',
        null,
        '9002',
        RSS_ORIGIN,
      ],
      ['Maré Baixa', 2015, '2024-02-12', '2024-02-11', 2, '9003', RSS_ORIGIN],
      [
        'O Farol de Areia',
        2012,
        '2024-01-11',
        '2024-01-10',
        4.5,
        '9001',
        RSS_ORIGIN,
      ],
    ])
  })
})

describe('readLetterboxdRss', () => {
  const item = (fields: string) =>
    Buffer.from(
      `<rss xmlns:letterboxd="https://letterboxd.com"><channel><item><guid>g1</guid><pubDate>Thu, 11 Jan 2024 08:00:00 -0300</pubDate><letterboxd:filmTitle>F</letterboxd:filmTitle>${fields}</item></channel></rss>`,
    )

  test.each([
    [
      'a bad year',
      '<letterboxd:filmYear>12</letterboxd:filmYear>',
      "rss.xml, entrada g1: ano inválido: '12'",
    ],
    [
      'a bad watched date',
      '<letterboxd:watchedDate>ontem</letterboxd:watchedDate>',
      "rss.xml, entrada g1: data do diário inválida: 'ontem'",
    ],
    [
      'a bad Nota',
      '<letterboxd:memberRating>x</letterboxd:memberRating>',
      "rss.xml, entrada g1: nota inválida: 'x'",
    ],
    [
      'a Nota out of range',
      '<letterboxd:memberRating>0</letterboxd:memberRating>',
      "rss.xml, entrada g1: nota fora de 0,5 a 5: '0'",
    ],
  ])('%s', (_, fields, message) => {
    expect(
      failure(() => readLetterboxdRss('rss.xml', item(fields))).message,
    ).toBe(message)
  })

  test('a feed that is not one', () => {
    const read = (xml: string) =>
      failure(() => readLetterboxdRss('rss.xml', Buffer.from(xml))).message
    expect(read('<feed><channel/></feed>')).toBe(
      'rss.xml: não parece um RSS do Letterboxd',
    )
    expect(read('<rss/>')).toBe('rss.xml: não parece um RSS do Letterboxd')
    expect(read('<rss><channel>')).toMatch(
      /^rss\.xml: o RSS não é XML válido \(/,
    )
    expect(read('')).toMatch(/^rss\.xml: o RSS não é XML válido \(/)
    expect(
      read(
        '<rss><channel><item><guid>g</guid><pubDate>ontem</pubDate><f:filmTitle xmlns:f="https://letterboxd.com">F</f:filmTitle></item></channel></rss>',
      ),
    ).toBe("rss.xml, entrada g: data de publicação inválida: 'ontem'")
  })
})

describe('the import edges', () => {
  test('a missing file, an unknown Pessoa, an outdated database', async () => {
    const fixture = useFixture()
    expect(await fixture.run(readUpload('/nonexistent/x.zip'))).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'missing_file',
          message: 'arquivo não encontrado: /nonexistent/x.zip',
        },
      },
    })
    const zip = zipOf([['watched.csv', 'Date,Name,Year\n2024-01-01,F,2000\n']])
    const content = (await fixture.ok(readUpload(join(OLGA, 'watched.csv'))))
      .content
    expect(content).toEqual(readFileSync(join(OLGA, 'watched.csv')))
    const run = () =>
      fixture.run(
        importLetterboxd({
          person: 'ninguém',
          original: 'x.zip',
          content: zip,
          author: READERS_AUTHOR,
        }),
      )
    expect((await run()).output).toEqual({
      error: {
        code: 'unknown_person',
        message: "nenhuma Pessoa se chama 'ninguém'",
      },
    })
    await fixture.ok(
      Effect.flatMap(Sqlite, (s) =>
        s.write((db) => db.exec('DROP TABLE itens_letterboxd')),
      ),
    )
    expect((await run()).output).toEqual({
      error: {
        code: 'outdated_database',
        message:
          'o banco ainda não tem o import do Letterboxd. Rode `reconstruir`.',
      },
    })
  })
})

describe('the import edges', () => {
  test('a recorded import missing from filmes-dados is invalid data', async () => {
    const fixture = useFixture()
    const zip = zipOf([['watched.csv', 'Date,Name,Year\n2024-01-01,F,2000\n']])
    const imported = await fixture.ok(
      importLetterboxd({
        person: 'iara',
        original: 'x.zip',
        content: zip,
        author: READERS_AUTHOR,
      }),
    )
    fixture.docs.remove(imported.file)
    expect(
      (
        await fixture.run(
          importLetterboxd({
            person: 'iara',
            original: 'y.zip',
            content: zip,
            author: READERS_AUTHOR,
          }),
        )
      ).output,
    ).toEqual({
      error: {
        code: 'invalid_data',
        message: `people/iara.md registra o import ${imported.file}, que não está no repo de dados`,
      },
    })
  })
})

/** Stores the fixture's RSS as Iara's imported copy, as the RSS import does. */
async function storeIaraRss(fixture: Fixture): Promise<void> {
  const rssPath = join(fixture.root, 'rss.xml')
  writeFileSync(rssPath, readFileSync(RSS))
  await fixture.ok(
    Effect.gen(function* () {
      const person = yield* resolvePerson('iara')
      yield* storeImport(
        person,
        LETTERBOXD_RSS_KIND,
        'https://letterboxd.com/olga_farol/rss/',
        readFileSync(rssPath),
        'xml',
      )
    }),
  )
}

const olgaZip = () =>
  zipOf(
    [
      'diary.csv',
      'ratings.csv',
      'reviews.csv',
      'watched.csv',
      'watchlist.csv',
    ].map((n) => [n, readFileSync(join(OLGA, n))] as const),
  )

const iaraLetterboxdNotas = (fixture: Fixture) =>
  fixture.ok(
    Effect.flatMap(Sqlite, (s) =>
      s.read((db) =>
        db.all(
          "SELECT filme_id, nota, data, fonte FROM notas WHERE pessoa = 'iara' AND fato_id LIKE 'letterboxd:%' ORDER BY data, filme_id",
        ),
      ),
    ),
  )

const iaraSeen = (fixture: Fixture, source: string) =>
  fixture.ok(
    Effect.flatMap(Sqlite, (s) =>
      s.read((db) =>
        db.all(
          "SELECT filme_id, data FROM ja_visto WHERE pessoa = 'iara' AND fonte = ?",
          source,
        ),
      ),
    ),
  )

describe('the import edges', () => {
  test("the RSS copies reload with the ZIP's, and the ZIP's Fonte wins", async () => {
    const fixture = useFixture()
    const tmdb = {
      FILMES_TMDB_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: RECORDINGS,
    }
    await storeIaraRss(fixture)
    const result = await fixture.ok(
      importLetterboxd({
        person: 'iara',
        original: 'olga.zip',
        content: olgaZip(),
        author: READERS_AUTHOR,
      }),
      tmdb,
    )
    const notas = (await iaraLetterboxdNotas(fixture)).map((r) =>
      Object.values(r),
    )
    const rss = 'RSS do Letterboxd de Iara'
    const zipSource = 'Letterboxd de Iara'
    expect(notas.filter((n) => n[2] === '2024-01-10')).toEqual([
      ['tt9000101', 4.5, '2024-01-10', zipSource],
    ])
    expect(notas.filter((n) => n[2] === '2024-07-16')).toEqual([
      ['tt9000302', 3.5, '2024-07-16', zipSource],
    ])
    expect(notas).toContainEqual(['tt9000101', 5, '2024-05-05', rss])
    const seen = await iaraSeen(fixture, rss)
    // Maré Baixa (2014): the RSS's TMDB id 9002 is the 1980 namesake.
    expect(seen.map((r) => Object.values(r))).toContainEqual([
      'tt9023002',
      '2024-03-01',
    ])
    expect(result.queue.map((i) => i.name)).toEqual(['Filme Perdido'])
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

const NOTAS = [
  'Título;Ano;Nota;Data',
  'O Farol de Areia;2012;8;05/03/2025',
  // IMDb says 2015: Year ± 1.
  'Maré Baixa;2016;10;2025-03-06',
  'Um Filme Que Ninguém Fez;1999;7;2025-03-07',
].join('\n')

const importCsv = (
  fixture: Fixture,
  text: string,
  mapping: CsvMapping = RATINGS,
  original = 'notas.csv',
  dryRun = false,
) =>
  fixture.ok(
    importMappedCsv({
      person: 'vera',
      original,
      content: bytes(text),
      mapping,
      author: AUTHOR,
      dryRun,
    }),
  )

const veraRatings = (fixture: Fixture) =>
  query(
    fixture,
    "SELECT filme_id, nota, data, fonte FROM notas WHERE pessoa = 'vera' ORDER BY filme_id, data",
  )

describe('importMappedCsv', () => {
  test('a Notas file on 1 to 10 lands on the 0.5 to 5 of the Escala, by title and year', async () => {
    const fixture = useFixture()
    const done = await importCsv(fixture, NOTAS)

    expect(done.dryRun).toBe(false)
    expect(await veraRatings(fixture)).toEqual([
      ['tt9000101', 4, '2025-03-05', 'CSV notas.csv de Vera'],
      ['tt9000102', 5, '2025-03-06', 'CSV notas.csv de Vera'],
    ])
    if (done.dryRun) return
    expect(done.newFacts.ratings).toBe(2)
    expect(done.changes.newRatings).toBe(2)
    // The rest waits in the queue Letterboxd's imports share.
    expect(done.queue.map((item) => [item.name, item.year])).toEqual([
      ['Um Filme Que Ninguém Fez', 1999],
    ])
  })

  test('an IMDb id column needs no resolution; an id outside the Catálogo is reported', async () => {
    const fixture = useFixture()
    const done = await importCsv(
      fixture,
      'id,watched\ntt9000401,2024-01-02\ntt9099999,2024-01-03\n',
      { kind: 'seen', imdb: 'id', date: 'watched' },
      'vistos.csv',
    )
    expect(
      await query(
        fixture,
        "SELECT filme_id, data, fonte FROM ja_visto WHERE pessoa = 'vera' ORDER BY filme_id",
      ),
    ).toEqual([['tt9000401', '2024-01-02', 'CSV vistos.csv de Vera']])
    if (done.dryRun) return
    expect(done.outsideCatalog).toEqual([{ film: 'tt9099999', title: null }])
    const page = await fixture.ok(personImports('vera'))
    expect(page.films.csv).toEqual({ rated: 0, seen: 1, watchlist: 0 })
    expect(page.leftOut.csv).toEqual([
      { name: null, year: null, id: 'tt9099999' },
    ])
  })

  test('a Watchlist file goes to her watchlist, dated the import day without a date column', async () => {
    const fixture = useFixture()
    await importCsv(
      fixture,
      'Title,Year\nFronteira,2008\n',
      { kind: 'watchlist', title: 'Title', year: 'Year' },
      'quero-ver.csv',
    )
    expect(
      await query(
        fixture,
        "SELECT filme_id, data, fonte FROM watchlist WHERE pessoa = 'vera'",
      ),
    ).toEqual([['tt9000401', '2026-11-20', 'CSV quero-ver.csv de Vera']])
  })

  test('the newest import of the same file name replaces the earlier one', async () => {
    const fixture = useFixture()
    await importCsv(fixture, NOTAS)
    await importCsv(
      fixture,
      'Título,Ano,Nota\nFronteira,2008,6\n',
      { ...RATINGS, date: undefined },
      'outro.csv',
    )
    await importCsv(
      fixture,
      'Título;Ano;Nota;Data\nMaré Baixa;2015;4;2025-04-01',
    )

    const expected = [
      ['tt9000102', 2, '2025-04-01', 'CSV notas.csv de Vera'],
      ['tt9000401', 3, '2026-11-20', 'CSV outro.csv de Vera'],
    ]
    expect(await veraRatings(fixture)).toEqual(expected)
    await fixture.ok(reloadData)
    expect(await veraRatings(fixture)).toEqual(expected)

    const page = await fixture.ok(personImports('vera'))
    expect(page.imports.map((i) => [i.kind, i.original])).toEqual([
      ['csv', 'notas.csv'],
      ['csv', 'outro.csv'],
      ['csv', 'notas.csv'],
    ])
    expect(page.csv.ratings).toBe(2)

    await fixture.ok(
      removeImport({
        file: page.imports[1]?.file ?? '',
        person: 'vera',
        author: AUTHOR,
      }),
    )
    expect(await veraRatings(fixture)).toEqual([expected[0]])
  })

  test('dryRun shows the first 20 rows resolved and writes nothing', async () => {
    const fixture = useFixture()
    const filler = Array.from(
      { length: 22 },
      (_, i) => `Sem Nome ${i};2001;5;2025-01-01`,
    )
    const preview = await importCsv(
      fixture,
      [NOTAS, 'tt9000401;;9;2025-03-08', ...filler].join('\n'),
      { ...RATINGS, imdb: 'Título' },
      'notas.csv',
      true,
    )
    expect(preview.dryRun).toBe(true)
    expect(preview.preview.total).toBe(26)
    expect(preview.preview.rows).toHaveLength(20)
    expect(preview.preview.counts).toEqual({
      resolved: 3,
      queued: 23,
      outside: 0,
    })
    expect(
      preview.preview.rows
        .slice(0, 4)
        .map((r) => [
          r.line,
          r.title,
          r.year,
          r.rating,
          r.date,
          r.film?.id ?? null,
          r.status,
        ]),
    ).toEqual([
      [2, 'O Farol de Areia', 2012, 8, '2025-03-05', 'tt9000101', 'resolved'],
      [3, 'Maré Baixa', 2016, 10, '2025-03-06', 'tt9000102', 'resolved'],
      [4, 'Um Filme Que Ninguém Fez', 1999, 7, '2025-03-07', null, 'queued'],
      [5, null, null, 9, '2025-03-08', 'tt9000401', 'resolved'],
    ])
    expect(await veraRatings(fixture)).toEqual([])
    expect((await fixture.ok(personImports('vera'))).imports).toEqual([])
  })

  test('a mapping without the film, or a Nota off its scale, is refused', async () => {
    const fixture = useFixture()
    const refused = await fixture.run(
      importMappedCsv({
        person: 'vera',
        original: 'x.csv',
        content: bytes('a,b\n1,2\n'),
        mapping: { kind: 'seen', date: 'a' },
        author: AUTHOR,
      }),
    )
    expect(refused).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })

    const offScale = await fixture.run(
      importMappedCsv({
        person: 'vera',
        original: 'x.csv',
        content: bytes('Título;Ano;Nota;Data\nFronteira;2008;11;2025-01-01\n'),
        mapping: RATINGS,
        author: AUTHOR,
      }),
    )
    expect(offScale).toMatchObject({
      output: {
        error: {
          code: 'invalid_file',
          message: 'x.csv, linha 2: nota fora da escala de 1 a 10',
        },
      },
    })
  })
  test.each<[CsvMapping, string, string, string]>([
    [
      { ...RATINGS, title: 'Nome' },
      'Título;Ano;Nota;Data\n',
      'invalid_usage',
      'o CSV não tem a coluna Nome',
    ],
    [
      { kind: 'ratings', title: 'Título' },
      'Título;Ano;Nota;Data\n',
      'invalid_usage',
      'um CSV de Notas precisa da coluna da nota',
    ],
    [
      { kind: 'seen', title: 'Título', rating: 'Nota' },
      'Título;Ano;Nota;Data\n',
      'invalid_usage',
      'diga a escala da nota: 1 a 5, 1 a 10 ou 0 a 100',
    ],
    [
      RATINGS,
      '"Título"x;Ano;Nota;Data\n',
      'invalid_file',
      'x.csv: CSV inválido',
    ],
    [
      RATINGS,
      'Título;Ano;Nota;Data\n"Fronteira"x;2008;8;2025-01-01\n',
      'invalid_file',
      'x.csv: CSV inválido',
    ],
    [
      RATINGS,
      'Título;Ano;Nota;Data\nFronteira;2008;8;ontem\n',
      'invalid_file',
      'x.csv, linha 2: data inválida (ontem)',
    ],
    [
      RATINGS,
      'Título;Ano;Nota;Data\nFronteira;08;8;2025-01-01\n',
      'invalid_file',
      'x.csv, linha 2: ano inválido (08)',
    ],
    [
      { ...RATINGS, scale: 100 },
      'Título;Ano;Nota;Data\nFronteira;2008;101;2025-01-01\n',
      'invalid_file',
      'x.csv, linha 2: nota fora da escala de 0 a 100',
    ],
    [
      { kind: 'seen', imdb: 'ID' },
      // A row without an id is a blank line of the spreadsheet; one with
      // something else in the id column is refused.
      'ID;Data\n;2025-01-01\nFronteira;2025-01-01\n',
      'invalid_file',
      'x.csv, linha 3: Fronteira não é um ID do IMDb (tt…)',
    ],
  ])(
    'a mapping or a file that does not fit is refused: %j',
    async (mapping, text, code, message) => {
      const fixture = useFixture()
      const refused = await fixture.run(
        importMappedCsv({
          person: 'vera',
          original: 'x.csv',
          content: bytes(text),
          mapping,
          author: AUTHOR,
          dryRun: true,
        }),
      )
      expect(refused).toMatchObject({ output: { error: { code, message } } })
    },
  )

  test('a file saved in the Windows encoding is read as such', async () => {
    const fixture = useFixture()
    const latin1 = Uint8Array.from(
      'Título;Ano;Nota;Data\nMaré Baixa;2015;9;2025-03-06\n',
      (char) => char.charCodeAt(0),
    )
    const done = await fixture.ok(
      importMappedCsv({
        person: 'vera',
        original: 'x.csv',
        content: latin1,
        mapping: RATINGS,
        author: AUTHOR,
        dryRun: true,
      }),
    )
    expect(done.dryRun).toBe(true)
    expect(
      done.dryRun && done.preview.rows.map((r) => [r.title, r.film?.id]),
    ).toEqual([['Maré Baixa', 'tt9000102']])
  })
})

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

  test('the preview names the film by its Brazilian title, with the original apart', async () => {
    const fixture = useFixture()
    const done = await fixture.ok(
      importMappedCsv({
        person: 'vera',
        original: 'notas.csv',
        content: bytes(
          'Título;Ano;Nota;Data\nThe Sand Lighthouse;2012;7;2025-03-05',
        ),
        mapping: RATINGS,
        author: AUTHOR,
        dryRun: true,
      }),
      await titled(fixture),
    )

    expect(done.preview.rows[0]?.film).toEqual({
      id: 'tt9000101',
      title: 'O Farol',
      originalTitle: 'The Sand Lighthouse',
      year: 2012,
    })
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

// Report

// A Pessoa's imports as the web app's Imports screen reads them (#117):
// her records, the Letterboxd report and the Trakt and IMDb counts, after real
// imports of the fixture's files.

const folderZip = (folder: string, prefix = '') =>
  zipOf(
    readdirSync(folder)
      .sort()
      .map(
        (name) => [prefix + name, readFileSync(join(folder, name))] as const,
      ),
  )

describe('personImports', () => {
  test('a Pessoa with no imports: nothing recorded, every count 0', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(personImports('teo'))
    expect(report).toEqual({
      person: 'teo',
      name: 'Teo',
      imports: [],
      letterboxd: {
        person: 'teo',
        films: 0,
        resolved: { wikidata: 0, tmdb: 0, manual: 0 },
        discarded: { wikidata: 0, tmdb: 0, manual: 0 },
        queued: 0,
        queue: [],
        discardedItems: [],
      },
      trakt: { ratings: 0, seen: 0, watchlist: 0 },
      imdb: { ratings: 0, watchlist: 0 },
      simkl: { ratings: 0, seen: 0, watchlist: 0 },
      tvtime: { ratings: 0, seen: 0, stated: 0, watchlist: 0 },
      csv: { ratings: 0, seen: 0, stated: 0, watchlist: 0 },
      netflix: { ratings: 0, seen: 0, stated: 0, watchlist: 0, series: 0 },
      films: {
        trakt: { rated: 0, seen: 0, watchlist: 0 },
        imdb: { rated: 0, seen: 0, watchlist: 0 },
        simkl: { rated: 0, seen: 0, watchlist: 0 },
        tvtime: { rated: 0, seen: 0, watchlist: 0 },
        csv: { rated: 0, seen: 0, watchlist: 0 },
        netflix: { rated: 0, seen: 0, watchlist: 0 },
      },
      leftOut: {
        trakt: [],
        imdb: [],
        simkl: [],
        tvtime: [],
        csv: [],
        netflix: [],
      },
    })
  })
})

describe('personImports', () => {
  test('after a Letterboxd and a Trakt import: both records and their Fatos', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    const letterboxd = await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: folderZip(join(ROOT, 'tests/fixture/letterboxd/olga')),
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    const trakt = await fixture.ok(
      importTrakt({
        person: 'olga',
        original: 'trakt.zip',
        content: folderZip(join(ROOT, 'tests/fixture/trakt'), 'trakt-export/'),
        author: AUTHOR,
      }),
    )
    const report = await fixture.ok(personImports('Olga'))
    expect(report.imports).toEqual([
      {
        kind: 'letterboxd',
        file: letterboxd.file,
        date: '2026-11-20',
        original: 'letterboxd-olga.zip',
      },
      {
        kind: 'trakt',
        file: trakt.file,
        date: '2026-11-20',
        original: 'trakt.zip',
      },
    ])
    const {
      file: _f,
      newFile: _n,
      facts,
      newFacts: _nf,
      changes: _c,
      warnings: _w,
      attributions: _a,
      ...lbReport
    } = letterboxd
    expect(report.letterboxd).toEqual(lbReport)
    expect(report.trakt).toEqual(trakt.facts)
    // By film (#274): the history's one film has a Nota, so it is no Já
    // visto of its own.
    expect(report.trakt.seen).toBeGreaterThan(0)
    expect(report.films.trakt).toEqual({
      rated: report.trakt.ratings,
      seen: 0,
      watchlist: 0,
    })
    expect(facts.ratings).toBeGreaterThan(0)
  })

  test('an unknown Pessoa is refused', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(personImports('ninguem'))
    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_person' },
    })
  })
})

// Export source

// The import page's one file field: the server tells a Letterboxd ZIP from
// a Trakt one by what is inside (#163).

describe('exportSource', () => {
  test.each([
    [
      'Letterboxd, its CSVs at the top',
      [['ratings.csv', 'Date,Name,Year\n']],
      'letterboxd',
    ],
    [
      'Letterboxd, its CSVs in a folder',
      [['letterboxd-x/watched.csv', 'Date,Name,Year\n']],
      'letterboxd',
    ],
    [
      'Trakt, its JSONs in a folder',
      [['trakt/ratings-movies.json', '[]']],
      'trakt',
    ],
    ['Trakt, the history alone', [['watched-history-2.json', '[]']], 'trakt'],
    [
      'neither: other CSVs and JSONs',
      [
        ['notas.csv', 'x'],
        ['lists.json', '[]'],
      ],
      null,
    ],
    ['neither: an empty ZIP', [], null],
  ] as const)('%s', (_, members, source) => {
    expect(exportSource(zipOf(members))).toBe(source)
  })

  test('bytes that are not a ZIP are neither', () => {
    expect(
      exportSource(new TextEncoder().encode('Date,Name,Year\n')),
    ).toBeNull()
  })

  test('an IMDb Watchlist CSV, even an older one without the rating columns, is IMDb', () => {
    expect(
      exportSource(
        new TextEncoder().encode(
          'Position,Const,Created,Title\n1,tt9000301,2025-04-12,Jardim Suspenso\n',
        ),
      ),
    ).toBe('imdb')
  })
})

// Imdb

// The IMDb ratings import (#285): the "Your Ratings" CSV, the same format
// `exportRatings` writes. Vera has no Nota in the fixture; her CSV is
// tests/fixture/imdb/vera.csv, three films of the Catálogo and a TV
// episode outside it.

const VERA_CSV = readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))

const HEADER =
  'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors'

const imdbImportCsv = (
  content: Uint8Array | string,
  person = 'vera',
  original = 'ratings.csv',
) =>
  importImdb({
    person,
    original,
    content:
      typeof content === 'string' ? new TextEncoder().encode(content) : content,
    author: AUTHOR,
  })

const ratingsOf = (fixture: Fixture, person: string) =>
  query(
    fixture,
    `SELECT filme_id, nota, data FROM notas_vigentes WHERE pessoa = '${person}' ORDER BY filme_id`,
  )

describe('importImdb', () => {
  test('each film of the Catálogo becomes a Nota and a Já visto', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(imdbImportCsv(VERA_CSV))

    expect(report.person).toBe('vera')
    expect(report.newFile).toBe(true)
    const sha = createHash('sha256').update(VERA_CSV).digest('hex')
    expect(report.file).toBe(`imports/vera/imdb-${sha}.csv`)
    expect(fixture.docs.bytes(report.file)).toEqual(VERA_CSV)
    expect(report.facts).toEqual({ ratings: 3, watchlist: 0 })
    expect(report.newFacts).toEqual({ ratings: 3, watchlist: 0 })
    expect(report.outsideCatalog).toEqual([
      { film: 'tt9028501', title: 'Cais, Episódio 1' },
    ])
    expect(
      await query(
        fixture,
        "SELECT filme_id, nota, data, fonte, tipo FROM notas WHERE pessoa = 'vera' ORDER BY filme_id",
      ),
    ).toEqual([
      ['tt9000202', 4.5, '2025-03-08', 'IMDb de Vera', 'nota'],
      ['tt9000303', 3.5, '2024-11-30', 'IMDb de Vera', 'nota'],
      ['tt9000601', 1, '2025-06-17', 'IMDb de Vera', 'nota'],
    ])
    expect(
      await query(
        fixture,
        "SELECT filme_id FROM ja_vistos WHERE pessoa = 'vera' ORDER BY filme_id",
      ),
      // Estação Norte comes from her episode history in the fixture (#513).
    ).toEqual([['tt9000202'], ['tt9000303'], ['tt9000601'], ['tt9050703']])
  })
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

    const again = await fixture.ok(imdbImportCsv(VERA_CSV, 'Vera', 'outro.csv'))
    expect(again.newFile).toBe(false)
    expect(again.newFacts).toEqual({ ratings: 0, watchlist: 0 })
    expect(await facts()).toEqual(before)

    await fixture.ok(reloadData)
    expect(await facts()).toEqual(before)
  })
})

describe('importImdb', () => {
  test('exporting then importing gives back the same Notas', async () => {
    const fixture = useFixture()
    const exported = await fixture.ok(exportRatings('bruno', 'imdb'))
    expect(exported.ratings).toBeGreaterThan(5)
    await fixture.ok(personCreate({ name: 'Olga' }))

    const report = await fixture.ok(imdbImportCsv(exported.content, 'olga'))

    expect(report.newFacts).toEqual({
      ratings: exported.ratings,
      watchlist: 0,
    })
    expect(await ratingsOf(fixture, 'olga')).toEqual(
      await ratingsOf(fixture, 'bruno'),
    )
  })
})

describe('importImdb', () => {
  test('a byte order mark and an older export without every column still read', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(
      imdbImportCsv(
        '﻿Const,Your Rating,Date Rated,Title,URL\n' +
          'tt9000202,8,2025-03-08,O Último Bonde,https://www.imdb.com/title/tt9000202/\n',
      ),
    )
    expect(report.newFacts).toEqual({ ratings: 1, watchlist: 0 })
    expect(await ratingsOf(fixture, 'vera')).toEqual([
      ['tt9000202', 4, '2025-03-08'],
    ])
  })
})

describe('importImdb', () => {
  test.each([
    [
      'without the IMDb columns',
      'Date,Name,Year,Letterboxd URI,Rating\n2025-02-04,Filme,2012,x,2\n',
      'ratings.csv: CSV sem as colunas Const, Your Rating e Date Rated do IMDb',
    ],
    [
      'a rating outside 1 to 10',
      `${HEADER}\ntt9000202,11,2025-03-08\n`,
      'ratings.csv, linha 2: nota fora da escala inteira de 1 a 10',
    ],
    [
      'a Const that is not a tconst',
      `${HEADER}\nfilme,8,2025-03-08\n`,
      'ratings.csv, linha 2: Const não é um ID do IMDb (tt…)',
    ],
    [
      'a date that is not a day',
      `${HEADER}\ntt9000202,8,08/03/2025\n`,
      'ratings.csv, linha 2: data inválida em Date Rated',
    ],
    [
      'a broken quote',
      `${HEADER}\ntt9000202,8,"2025-03-08"x\n`,
      'ratings.csv: CSV inválido',
    ],
  ])('%s is invalid_file, and nothing is kept', async (_, csv, message) => {
    const fixture = useFixture()
    expect((await fixture.run(imdbImportCsv(csv))).output).toEqual({
      error: { code: 'invalid_file', message },
    })
    expect(fixture.docs.exists('imports/vera')).toBe(false)
  })

  test('bytes that are not UTF-8 are invalid_file', async () => {
    const fixture = useFixture()
    expect(
      (await fixture.run(imdbImportCsv(new Uint8Array([0xff, 0xfe, 0x00]))))
        .output,
    ).toEqual({
      error: {
        code: 'invalid_file',
        message: 'ratings.csv: o CSV do IMDb não está em UTF-8',
      },
    })
  })
})

describe('personImports', () => {
  test('counts the IMDb Notas, and removing the import takes them', async () => {
    const fixture = useFixture()
    const { file } = await fixture.ok(imdbImportCsv(VERA_CSV))
    const report = await fixture.ok(personImports('vera'))
    expect(report.imports).toEqual([
      { kind: 'imdb', file, date: '2026-11-20', original: 'ratings.csv' },
    ])
    expect(report.imdb).toEqual({ ratings: 3, watchlist: 0 })
    // What the notice said was left out stays on the page (#348).
    expect(report.leftOut.imdb).toEqual([
      { name: 'Cais, Episódio 1', year: null, id: 'tt9028501' },
    ])

    const removed = await fixture.ok(removeImport({ file, author: AUTHOR }))
    expect(removed.removedFacts).toEqual({
      ratings: 3,
      seen: 0,
      stated: 0,
      watchlist: 0,
    })
    expect(await ratingsOf(fixture, 'vera')).toEqual([])
    expect(fixture.docs.exists(file)).toBe(false)
  })
})

describe('exportSource', () => {
  test('an IMDb ratings CSV is imdb; another CSV is neither', () => {
    expect(exportSource(VERA_CSV)).toBe('imdb')
    expect(
      exportSource(new TextEncoder().encode('Date,Name,Year\n')),
    ).toBeNull()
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

const NOT_NETFLIX =
  'x.csv: não é o histórico da Netflix (um CSV com as colunas Title e Date)'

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

  test('the newest Netflix file replaces the earlier Já vistos', async () => {
    const fixture = useFixture()
    await netflixImportCsv(fixture)
    await netflixImportCsv(
      fixture,
      bytes('Title,Date\n"Fronteira","1/2/24"\n'),
      'NetflixViewingHistory (1).csv',
    )

    // US English: month/day/two-digit year.
    const expected = [['tt9000401', '2024-01-02', 'Netflix de Vera']]
    expect(await veraSeen(fixture)).toEqual(expected)
    await fixture.ok(reloadData)
    expect(await veraSeen(fixture)).toEqual(expected)

    const page = await fixture.ok(personImports('vera'))
    expect(page.imports.map((i) => i.kind)).toEqual(['netflix', 'netflix'])
    expect(page.netflix).toEqual({
      ratings: 0,
      seen: 1,
      stated: 0,
      watchlist: 0,
      series: 0,
    })
    expect(page.films.netflix).toEqual({ rated: 0, seen: 1, watchlist: 0 })

    // Taking the newest away brings the earlier file back.
    await fixture.ok(
      removeImport({
        file: page.imports[1]?.file ?? '',
        person: 'vera',
        author: AUTHOR,
      }),
    )
    expect((await veraSeen(fixture)).map(([film]) => film)).toEqual([
      'tt9000101',
      'tt9000101',
      'tt9000102',
    ])
    expect((await fixture.ok(personImports('vera'))).netflix.series).toBe(2)
  })

  test('the dates: month first when a second part passes 12, ISO as it is, day first with a four-digit year', async () => {
    const fixture = useFixture()
    await netflixImportCsv(
      fixture,
      bytes(
        'Title,Date\n"Fronteira","12/25/2024"\n"Fronteira","2023-3-4"\n"o farol de areia","3/4/2022"\n',
      ),
    )
    expect(await veraSeen(fixture)).toEqual([
      ['tt9000101', '2022-03-04', 'Netflix de Vera'],
      ['tt9000401', '2023-03-04', 'Netflix de Vera'],
      ['tt9000401', '2024-12-25', 'Netflix de Vera'],
    ])

    const other = useFixture()
    // Neither part passes 12 and the year has four digits: day/month.
    await netflixImportCsv(other, bytes('Title,Date\nFronteira,03/04/2025\n'))
    expect(await veraSeen(other)).toEqual([
      ['tt9000401', '2025-04-03', 'Netflix de Vera'],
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

  test.each([
    [
      'Title,Date\n"Fronteira","31/02/2025"\n',
      'x.csv, linha 2: data inválida (31/02/2025)',
    ],
    ['Title,Date\n,"01/02/2025"\n', 'x.csv, linha 2: linha sem título'],
    ['Title,Date\n"Fronteira"\n', 'x.csv, linha 2: data inválida ()'],
    ['Title,Date\n"Fronteira"x,"01/02/2025"\n', 'x.csv: CSV inválido'],
    ['Title,Date,Profile\nFronteira,01/02/2025,Vera\n', NOT_NETFLIX],
    ['"Title"x,Date\n', NOT_NETFLIX],
  ])('a malformed file is refused: %j', async (text, message) => {
    const fixture = useFixture()
    const failed = await fixture.run(
      importNetflix({
        person: 'vera',
        original: 'x.csv',
        content: bytes(text),
        author: AUTHOR,
      }),
    )
    expect(failed).toMatchObject({
      output: { error: { code: 'invalid_file', message } },
    })
  })

  test('bytes that are not UTF-8 are no Netflix history', async () => {
    const content = new Uint8Array([...bytes('Title,Date\n'), 0xff, 0xfe])
    expect(exportSource(content)).toBe(null)
    const fixture = useFixture()
    expect(
      await fixture.run(
        importNetflix({
          person: 'vera',
          original: 'x.csv',
          content,
          author: AUTHOR,
        }),
      ),
    ).toMatchObject({
      output: { error: { code: 'invalid_file', message: NOT_NETFLIX } },
    })
  })

  test('the upload is told apart by its header', () => {
    expect(exportSource(HISTORY)).toBe('netflix')
    expect(exportSource(bytes('Title,Year\nFronteira,2008\n'))).toBe(null)
  })

  test('a file that is no Netflix history is refused', async () => {
    const fixture = useFixture()
    const failed = await fixture.run(
      importNetflix({
        person: 'vera',
        original: 'x.csv',
        content: bytes('Title,Date\n"Fronteira","ontem"\n'),
        author: AUTHOR,
      }),
    )
    expect(failed).toMatchObject({
      output: {
        error: {
          code: 'invalid_file',
          message: 'x.csv, linha 2: data inválida (ontem)',
        },
      },
    })
    expect(await veraSeen(fixture)).toEqual([])
  })
})

// Simkl

// The Simkl backup import (#299): the `SimklBackup.json` Simkl's export
// gives, alone or in its ZIP. Vera has no Nota in the fixture; her backup
// is tests/fixture/simkl/SimklBackup.json (see the fixture's LEIAME).

const BACKUP = readFileSync(join(ROOT, 'tests/fixture/simkl/SimklBackup.json'))

const TMDB_OFF: Vars = { FILMES_TMDB_CHAVE: undefined }

const importBackup = (
  content: Uint8Array | string,
  original = 'SimklBackup.json',
  person = 'vera',
) =>
  importSimkl({
    person,
    original,
    content:
      typeof content === 'string' ? new TextEncoder().encode(content) : content,
    author: AUTHOR,
  })

/** Vera's Simkl Fatos, table by table. */
const factsOf = async (fixture: Fixture) => ({
  ratings: await query(
    fixture,
    "SELECT filme_id, nota, data, fonte FROM notas WHERE pessoa = 'vera' ORDER BY filme_id",
  ),
  seen: await query(
    fixture,
    "SELECT filme_id, tipo, data, fonte FROM ja_visto WHERE pessoa = 'vera' ORDER BY filme_id",
  ),
  watchlist: await query(
    fixture,
    "SELECT filme_id, data, fonte FROM watchlist WHERE pessoa = 'vera' ORDER BY filme_id",
  ),
})

/** What the fixture backup gives once Rio Abaixo is resolved by TMDB. */
const WITH_RIO_ABAIXO = {
  ratings: [
    ['tt9000102', 3, '2024-07-14', 'Simkl de Vera'],
    ['tt9000202', 4.5, '2025-03-08', 'Simkl de Vera'],
    ['tt9000701', 4, '2022-12-24', 'Simkl de Vera'],
  ],
  seen: [
    ['tt9000303', 'declarado', '2023-05-01', 'Simkl de Vera'],
    ['tt9000602', 'declarado', '2026-11-20', 'Simkl de Vera'],
  ],
  watchlist: [['tt9000601', '2026-10-02', 'Simkl de Vera']],
}

describe('importSimkl', () => {
  test('films and anime films become Notas, Já vistos and the watchlist; shows do not', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(importBackup(BACKUP), TMDB_OFF)

    expect(report.person).toBe('vera')
    expect(report.newFile).toBe(true)
    const sha = createHash('sha256').update(BACKUP).digest('hex')
    expect(report.file).toBe(`imports/vera/simkl-${sha}.json`)
    expect(fixture.docs.bytes(report.file)).toEqual(BACKUP)
    expect(report.resolved).toEqual({ imdb: 4, tmdb: 1 })
    expect(report.unresolved).toEqual([
      {
        name: 'Rio Abaixo',
        year: 2014,
        imdb: null,
        tmdb: '9101',
        simkl: 9100003,
      },
      {
        name: 'Filme Perdido',
        year: 1999,
        imdb: 'tt9999901',
        tmdb: null,
        simkl: 9100007,
      },
      {
        name: 'Filme Sem Ids',
        year: 2020,
        imdb: null,
        tmdb: null,
        simkl: 9100011,
      },
    ])
    expect(report.newFacts).toEqual({ ratings: 3, seen: 1, watchlist: 1 })
    expect(await factsOf(fixture)).toEqual({
      ...WITH_RIO_ABAIXO,
      seen: [['tt9000602', 'declarado', '2026-11-20', 'Simkl de Vera']],
    })
  })
})

describe('importSimkl', () => {
  test('TMDB gives the tconst the ids leave out, the record keeps it, and the rebuild reads it offline', async () => {
    const fixture = useFixture()
    const report = await fixture.ok(importBackup(BACKUP), TMDB_ON)

    expect(report.resolved).toEqual({ imdb: 4, tmdb: 2 })
    expect(report.unresolved.map((film) => film.name)).toEqual([
      'Filme Perdido',
      'Filme Sem Ids',
    ])
    expect(report.attributions).toEqual([TMDB_ATTRIBUTION])
    expect(await factsOf(fixture)).toEqual(WITH_RIO_ABAIXO)
    expect(fixture.docs.read('people/vera.md')).toContain(
      "tmdb: {'9101': tt9000303}",
    )

    await fixture.ok(reloadData, TMDB_OFF)
    expect(await factsOf(fixture)).toEqual(WITH_RIO_ABAIXO)
  })
})

describe('importSimkl', () => {
  test("Simkl's ZIP gives what the bare JSON gives, and the same file again adds nothing", async () => {
    const fixture = useFixture()
    const zip = zipOf([['SimklBackup.json', BACKUP]])
    const report = await fixture.ok(
      importBackup(zip, 'SimklBackup.zip'),
      TMDB_ON,
    )
    const sha = createHash('sha256').update(zip).digest('hex')
    expect(report.file).toBe(`imports/vera/simkl-${sha}.zip`)
    expect(await factsOf(fixture)).toEqual(WITH_RIO_ABAIXO)

    const again = await fixture.ok(
      importBackup(zip, 'outro.zip', 'Vera'),
      TMDB_OFF,
    )
    expect(again.newFile).toBe(false)
    expect(again.newFacts).toEqual({ ratings: 0, seen: 0, watchlist: 0 })
    expect(await factsOf(fixture)).toEqual(WITH_RIO_ABAIXO)
  })
})

describe('importSimkl', () => {
  test("a TMDB id resolves through Wikidata's P4947", async () => {
    const fixture = useFixture()
    await fixture.ok(
      Effect.flatMap(Sqlite, (s) =>
        s.write((db) =>
          Effect.gen(function* () {
            for (const [property, value] of [
              ['P4947', '9101'],
              ['P345', 'tt9000303'],
            ])
              yield* db.run(
                `INSERT INTO metadados_wikidata (item, propriedade, valor, fonte, data)
                 VALUES ('Q9029901', ?, ?, 'Wikidata', '2026-11-01')`,
                property,
                value,
              )
          }),
        ),
      ),
    )
    const report = await fixture.ok(importBackup(BACKUP), TMDB_OFF)
    expect(report.resolved).toEqual({ imdb: 4, tmdb: 2 })
    expect(report.attributions).toEqual([])
    expect(await factsOf(fixture)).toEqual(WITH_RIO_ABAIXO)
  })
})

const backupWith = (movie: object) =>
  JSON.stringify({ movies: [movie], shows: [], anime: [] })

const GODFATHER_IDS = { title: 'O Último Bonde', ids: { imdb: 'tt9000202' } }

describe('importSimkl', () => {
  test.each([
    ['not JSON', '{', 'SimklBackup.json: JSON do Simkl inválido'],
    [
      'JSON without the films',
      '{"user": {}}',
      'SimklBackup.json: JSON sem movies nem anime de um backup do Simkl',
    ],
    [
      'a rating outside 1 to 10',
      backupWith({
        user_rating: 11,
        status: 'completed',
        movie: GODFATHER_IDS,
      }),
      'SimklBackup.json, movies, item 1: nota fora da escala inteira de 1 a 10',
    ],
    [
      'a date that does not read',
      backupWith({
        user_rating: 8,
        last_watched_at: '08/03/2025',
        movie: GODFATHER_IDS,
      }),
      'SimklBackup.json, movies, item 1: data inválida em last_watched_at',
    ],
    [
      'a film that is not an object',
      JSON.stringify({ movies: [3] }),
      'SimklBackup.json, movies, item 1: era esperado um objeto',
    ],
  ])('%s is invalid_file, and nothing is kept', async (_, json, message) => {
    const fixture = useFixture()
    expect((await fixture.run(importBackup(json))).output).toEqual({
      error: { code: 'invalid_file', message },
    })
    expect(fixture.docs.exists('imports/vera')).toBe(false)
  })

  test('a ZIP without the backup is invalid_file', async () => {
    const fixture = useFixture()
    expect(
      (
        await fixture.run(
          importBackup(zipOf([['outro.json', '{}']]), 'SimklBackup.zip'),
        )
      ).output,
    ).toEqual({
      error: {
        code: 'invalid_file',
        message: 'SimklBackup.zip: ZIP sem o SimklBackup.json do Simkl',
      },
    })
  })
})

describe('personImports', () => {
  test('counts the Simkl Fatos, and removing the import takes them', async () => {
    const fixture = useFixture()
    const { file } = await fixture.ok(importBackup(BACKUP), TMDB_OFF)
    const report = await fixture.ok(personImports('vera'))
    expect(report.imports).toEqual([
      {
        kind: 'simkl',
        file,
        date: '2026-11-20',
        original: 'SimklBackup.json',
      },
    ])
    expect(report.simkl).toEqual({ ratings: 3, seen: 1, watchlist: 1 })
    expect(report.films.simkl).toEqual({ rated: 3, seen: 1, watchlist: 1 })
    // What the notice said was left out stays on the page (#348).
    expect(report.leftOut.simkl).toEqual([
      { name: 'Rio Abaixo', year: 2014, id: '9101' },
      { name: 'Filme Perdido', year: 1999, id: 'tt9999901' },
      { name: 'Filme Sem Ids', year: 2020, id: null },
    ])

    const removed = await fixture.ok(removeImport({ file, author: AUTHOR }))
    expect(removed.removedFacts).toEqual({
      ratings: 3,
      seen: 1,
      stated: 0,
      watchlist: 1,
    })
    expect(await factsOf(fixture)).toEqual({
      ratings: [],
      seen: [],
      watchlist: [],
    })
    expect(fixture.docs.exists(file)).toBe(false)
  })
})

describe('exportSource', () => {
  test("Simkl's backup is simkl, bare or in its ZIP; other JSON is neither", () => {
    expect(exportSource(BACKUP)).toBe('simkl')
    expect(exportSource(zipOf([['SimklBackup.json', BACKUP]]))).toBe('simkl')
    expect(exportSource(new TextEncoder().encode('{"user": {}}'))).toBeNull()
    expect(exportSource(new TextEncoder().encode('[]'))).toBeNull()
  })
})

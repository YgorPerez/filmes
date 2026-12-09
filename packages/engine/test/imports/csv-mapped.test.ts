// The generic CSV import (#645): a spreadsheet the Pessoa maps column by
// column, as Notas, Já vistos or Watchlist. A film comes by its IMDb id, or
// by title and year through the Catálogo's titles (Year ± 1, the exact year
// wins), and the rest goes to the resolution queue Letterboxd's imports
// share. Vera has no Nota in the fixture.
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  importMappedCsv,
  personImports,
  reloadData,
  removeImport,
  Sqlite,
  type CsvMapping,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { titledCatalog } from '../titled-catalog.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const bytes = (text: string) => new TextEncoder().encode(text)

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

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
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

// The Netflix import (#644): the profile's "Viewing activity" CSV, `Title,Date`
// with the titles in the profile's language. Each film row is a Já visto of
// its day, with no Nota; a series episode is left out and counted. A title
// one film of the Catálogo has whole, folded, is that film; any other goes
// to the queue Letterboxd's imports share. The fixture's file is in
// tests/fixture/netflix (LEIAME.md says what each row is for); Vera has no
// Nota in the fixture.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  exportSource,
  importNetflix,
  personImports,
  reloadData,
  removeImport,
  Sqlite,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const HISTORY = readFileSync(
  join(ROOT, 'tests/fixture/netflix/NetflixViewingHistory.csv'),
)

const NOT_NETFLIX =
  'x.csv: não é o histórico da Netflix (um CSV com as colunas Title e Date)'

const bytes = (text: string) => new TextEncoder().encode(text)

const importCsv = (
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

const veraRatings = (fixture: Fixture) =>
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
    const done = await importCsv(fixture)

    expect(await veraSeen(fixture)).toEqual([
      ['tt9000101', '2024-04-20', 'Netflix de Vera'],
      ['tt9000101', '2025-03-05', 'Netflix de Vera'],
      // "Mare baixa": Maré Baixa, folded.
      ['tt9000102', '2025-03-07', 'Netflix de Vera'],
    ])
    expect(await veraRatings(fixture)).toBe(0)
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
    await importCsv(fixture)
    await importCsv(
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
    await importCsv(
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
    await importCsv(other, bytes('Title,Date\nFronteira,03/04/2025\n'))
    expect(await veraSeen(other)).toEqual([
      ['tt9000401', '2025-04-03', 'Netflix de Vera'],
    ])
  })

  test('a title that folds to nothing waits in the queue; a blank row is skipped', async () => {
    const fixture = useFixture()
    const done = await importCsv(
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

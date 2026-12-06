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

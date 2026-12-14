import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { Effect, Fiber } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  confirmQueueItem,
  discardQueueItem,
  importLetterboxd,
  letterboxdReport,
  parseYaml,
  personCreate,
  personState,
  personView,
  reloadLetterboxd,
  reopenQueueItem,
  Sqlite,
  TMDB_ATTRIBUTION,
  type EngineServices,
  type Run,
  type Vars,
  viewQueue,
  fetchLetterboxdRss,
  Fetch,
  importLetterboxdRss,
  reprocessLetterboxd,
  viewQueueDetailed,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import {
  RECORDINGS,
  recordFailure,
  recordingsCopy,
} from '../sources/support.ts'
import { zipOf } from './zip.ts'
import { TestClock } from 'effect/testing'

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

const addOlga = (fixture: Fixture) => fixture.ok(personCreate({ name: 'Olga' }))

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

/** The fixture with TMDB on the recordings; `addOlga` creates Olga. */
const useOlga = () => {
  const fixture = useFixture()
  const ok = <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    vars: Vars = {},
  ) => fixture.ok(effect, { ...TMDB_ON, ...vars })
  return { fixture, ok }
}

const query = (fixture: Fixture, sql: string, ...params: (string | number)[]) =>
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

const report = (fixture: Fixture, person = 'olga') =>
  fixture.ok(
    Effect.gen(function* () {
      return yield* (yield* Sqlite).read((db) => letterboxdReport(db, person))
    }),
  )

const queue = (fixture: Fixture, vars: Vars = TMDB_ON) =>
  fixture.ok(viewQueue, vars)

const resolutionsText = (fixture: Fixture) =>
  fixture.docs.read('imports/letterboxd.md')

/** Each film's `status` in imports/letterboxd.md, by name. */
const statuses = (fixture: Fixture) => {
  const text = resolutionsText(fixture)
  const front = parseYaml(text.slice(4, text.indexOf('\n---', 4))) as Map<
    string,
    Map<string, unknown>[]
  >
  return Object.fromEntries(
    (front.get('films') ?? []).map((f) => [f.get('name'), f.get('status')]),
  )
}

const seen = async (fixture: Fixture) =>
  new Set(
    (
      await query(
        fixture,
        "SELECT filme_id FROM ja_visto WHERE pessoa = 'olga'",
      )
    ).map(([id]) => id),
  )

const watchedZip = (rows: [string, number][]) =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        rows
          .map(
            ([name, year], i) =>
              `2024-05-0${i + 1},${name},${year},https://boxd.it/s${i + 1}\n`,
          )
          .join(''),
    ],
  ])

describe('importLetterboxd', () => {
  test('a candidate brings its poster and synopsis, and a decision can be taken back', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    await ok(importZip('Olga', olgaZip()))
    const vento = (await queue(fixture)).items.find(
      (i) => i.name === 'Vento Norte',
    )
    expect(vento?.candidates[0]).toMatchObject({
      poster: 'https://image.tmdb.org/t/p/w185/vEnToNoRtE9102.jpg',
      overview: expect.stringContaining('faroleiro'),
    })
    expect(vento?.candidates[1]?.poster).toBeNull()

    await ok(
      confirmQueueItem({
        id: vento?.id ?? '',
        film: vento?.candidates[0]?.link ?? '',
        author: AUTHOR,
      }),
    )
    expect((await queue(fixture)).items.map((i) => i.name)).toEqual([
      'Filme Perdido',
    ])
    const reopened = await ok(
      reopenQueueItem({ id: vento?.id ?? '', author: AUTHOR }),
    )
    expect(reopened).toEqual({
      id: vento?.id,
      name: 'Vento Norte',
      year: 2020,
    })
    expect(new Set((await queue(fixture)).items.map((i) => i.name))).toEqual(
      new Set(['Filme Perdido', 'Vento Norte']),
    )
    expect(statuses(fixture)['Vento Norte']).toBeUndefined()

    const again = await fixture.run(
      reopenQueueItem({ id: vento?.id ?? '', author: AUTHOR }),
      TMDB_ON,
    )
    expect(again.exitCode).toBe(1)
  })

  test("Notas resolved by Wikidata become the Pessoa's Notas", async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const result = await ok(importZip('olga', olgaZip()))

    expect(result.person).toBe('olga')
    const notas = await ratings(fixture)
    expect(notas).toContainEqual([
      'tt9000101',
      4.5,
      '2024-01-10',
      'Letterboxd de Olga',
    ]) // slug of the name
    expect(notas).toContainEqual([
      'tt9000102',
      2,
      '2024-02-11',
      'Letterboxd de Olga',
    ]) // slug with -2015
    expect(notas).toContainEqual([
      'tt9000203',
      5,
      '2024-09-18',
      'Letterboxd de Olga',
    ]) // the apostrophe goes
  })
})

describe('importLetterboxd', () => {
  test('the same ZIP twice, and a reload, keep the Fatos', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const zip = olgaZip()
    const first = await ok(importZip('olga', zip))
    expect(fixture.docs.bytes(first.file)).toEqual(zip)
    const view = await ok(personView('olga'))
    expect(view.imports).toEqual([
      {
        kind: 'letterboxd',
        file: first.file,
        date: '2026-11-20',
        original: 'letterboxd-olga-2026-11-20-utc.zip',
        sha256: first.file.slice(
          'imports/olga/letterboxd-'.length,
          -'.zip'.length,
        ),
      },
    ])
    const facts = () =>
      query(
        fixture,
        `SELECT fato_id, data, fonte FROM notas WHERE pessoa = 'olga'
         UNION ALL SELECT fato_id, data, fonte FROM declarados WHERE pessoa = 'olga'
         UNION ALL SELECT fato_id, data, fonte FROM ja_visto WHERE pessoa = 'olga'
         UNION ALL SELECT fato_id, data, fonte FROM watchlist WHERE pessoa = 'olga'
         ORDER BY fato_id`,
      )

    const second = await ok(importZip('olga', zip))
    expect(second.newFile).toBe(false)
    expect(Object.values(second.newFacts).every((n) => n === 0)).toBe(true)
    const before = await facts()
    expect(before).toHaveLength(14)
    const cache = join(fixture.root, 'filmes-cache.sqlite')
    rmSync(cache)
    await fixture.ok(reloadLetterboxd, { FILMES_TMDB_CHAVE: undefined })
    expect(await facts()).toEqual(before)
    expect(existsSync(cache)).toBe(false)
  })
})

describe('importLetterboxd', () => {
  test("the report counts each path; the Dono's decisions resolve and discard", async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const result = await ok(importZip('Olga', olgaZip()))
    expect(result.resolved).toEqual({ wikidata: 5, tmdb: 1, manual: 0 })
    expect(result.discarded).toEqual({ wikidata: 1, tmdb: 1, manual: 0 })
    expect(result.queued).toBe(2)
    expect(result.attributions).toEqual([TMDB_ATTRIBUTION])
    expect(new Set(result.queue.map((i) => i.name))).toEqual(
      new Set(['Filme Perdido', 'Vento Norte']),
    )
    expect(new Set(result.discardedItems.map((i) => i.resolvedBy))).toEqual(
      new Set(['tmdb', 'wikidata']),
    )

    const items = (await queue(fixture)).items
    const vento = items.find((i) => i.name === 'Vento Norte')
    const perdido = items.find((i) => i.name === 'Filme Perdido')
    expect(vento?.candidates.map((c) => c.tmdb)).toEqual([9102, 9103])
    expect(vento?.people).toEqual(['olga'])
    await ok(
      confirmQueueItem({
        id: vento?.id ?? '',
        film: vento?.candidates[0]?.link ?? '',
        author: AUTHOR,
      }),
    )
    await ok(
      discardQueueItem({
        id: perdido?.id ?? '',
        reason: 'ignorar',
        author: AUTHOR,
      }),
    )
    expect((await queue(fixture)).items).toEqual([])
    const after = await report(fixture)
    expect(after.resolved.manual).toBe(1)
    expect(after.discardedItems).toContainEqual({
      id: perdido?.id,
      name: 'Filme Perdido',
      year: perdido?.year,
      resolvedBy: 'manual',
      reason: 'ignorar',
    })
    const rating = ['tt9000302', 3.5, '2024-07-16', 'Letterboxd de Olga']
    expect(await ratings(fixture)).toContainEqual(rating)
    await fixture.ok(reloadLetterboxd)
    expect((await queue(fixture)).items).toEqual([])
    expect(await ratings(fixture)).toContainEqual(rating)
  })
})

describe('importLetterboxd', () => {
  test('reviews and tags stay with the Pessoa after a Declarado', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    await ok(importZip('olga', olgaZip()))
    await fixture.ok(personState({ person: 'olga', text: 'Adoro musicais' }))
    const stated = (await fixture.ok(personView('olga'))).stated
    const imported = stated.filter((s) => s.source === 'Letterboxd de Olga')
    expect(new Set(imported.map((s) => s.text))).toEqual(
      new Set([
        'Lindo, triste e lento. Vi duas vezes, "de novo".',
        'Não gostei. Arrastado & frio, sem graça.',
        'tag: cinema',
        'tag: chuva',
      ]),
    )
    expect(new Set(imported.map((s) => s.date))).toEqual(
      new Set(['2024-01-10', '2024-02-11']),
    )
    expect(imported.every((s) => s.specific && s.kind === 'stated')).toBe(true)
    expect(
      await query(
        fixture,
        "SELECT filme_id, data FROM watchlist WHERE pessoa = 'olga'",
      ),
    ).toEqual([['tt9000301', '2024-10-01']])
  })

  test('a Wikidata miniseries with a tconst is discarded too', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    await fixture.ok(
      Effect.flatMap(Sqlite, (sqlite) =>
        sqlite.write((db) =>
          db.run(
            "UPDATE slugs_letterboxd SET imdb = 'tt9023006' WHERE item = 'Q9023006'",
          ),
        ),
      ),
    )
    const result = await ok(importZip('olga', olgaZip()))
    expect(result.discarded.wikidata).toBe(1)
    expect(
      await query(
        fixture,
        "SELECT filme_id FROM ja_visto WHERE filme_id = 'tt9023006'",
      ),
    ).toEqual([])
  })
})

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
    const winter = (await queue(fixture, {})).items.find((i) => i.name === '冬')
    await fixture.ok(
      confirmQueueItem({
        id: winter?.id ?? '',
        film: 'https://www.imdb.com/title/tt1112223/?ref_=abc',
        author: AUTHOR,
      }),
    )
    expect((await queue(fixture, {})).items.map((i) => i.name)).toEqual(['春'])
    expect(await ratings(fixture, 'iara')).toContainEqual([
      'tt1112223',
      4,
      '2024-01-09',
      'Letterboxd de Iara',
    ])
  })
})

describe('importLetterboxd', () => {
  test("TMDB's answers expire and are asked again", async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    await ok(importZip('olga', olgaZip()))
    expect(resolutionsText(fixture)).not.toContain('Nordwind')
    const recordings = join(fixture.root, 'recordings')
    mkdirSync(join(recordings, 'tmdb'), { recursive: true })
    writeFileSync(
      join(recordings, 'tmdb/filme-vento-norte-2020-30b34b9227c5.json'),
      '{"results":[{"id":9102,"title":"Vento Norte","release_date":"2020-02-01"}]}',
    )
    writeFileSync(
      join(recordings, 'tmdb/externos-9102.json'),
      '{"imdb_id":"tt9000302"}',
    )
    const vars = { FILMES_GRAVACOES: recordings }
    // 181 days: the cache still answers.
    expect(
      (
        await ok(importZip('olga', olgaZip()), {
          ...vars,
          FILMES_HOJE: '2027-05-20',
        })
      ).queued,
    ).toBe(2)
    // 182 days: the queue shows no candidate, and the import asks again
    // (Rio Abaixo recorded, Vento Norte asked again).
    const expired = await queue(fixture, {
      ...TMDB_ON,
      ...vars,
      FILMES_HOJE: '2027-05-21',
    })
    expect(
      expired.items.find((i) => i.name === 'Vento Norte')?.candidates,
    ).toEqual([])
    const later = await ok(importZip('olga', olgaZip()), {
      ...vars,
      FILMES_HOJE: '2027-05-21',
    })
    expect(later.resolved.tmdb).toBe(2)
  })
})

describe('importLetterboxd', () => {
  test('a slug with a TMDB film id resolves even without P345', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    await fixture.ok(
      Effect.flatMap(Sqlite, (sqlite) =>
        sqlite.write((db) =>
          db.run(
            "UPDATE slugs_letterboxd SET imdb = NULL, tmdb = '9101' WHERE imdb = 'tt9000101'",
          ),
        ),
      ),
    )
    await ok(importZip('olga', olgaZip()))
    expect(await ratings(fixture)).toContainEqual([
      'tt9000303',
      4.5,
      '2024-01-10',
      'Letterboxd de Olga',
    ])
  })

  test('an invalid CSV keeps no ZIP', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const zip = zipOf([
      [
        'export/reviews.csv',
        'Date,Name,Year,Review\n2024-01-09,Filme,2020,"aspas abertas\n',
      ],
    ])
    const outcome = await fixture.run(
      importZip('olga', zip, 'export.zip'),
      TMDB_ON,
    )
    expect(outcome).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'invalid_file',
          message: 'export.zip: unexpected end of data',
        },
      },
    })
    expect(fixture.docs.exists('imports')).toBe(false)
    expect((await ok(personView('olga'))).imports).toEqual([])
  })
})

describe('importLetterboxd', () => {
  test("TMDB's cache still resolves after an item with no answer", async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const header = 'Date,Name,Year,Letterboxd URI\n'
    const rio = '2024-04-13,Rio Abaixo,2014,https://boxd.it/9a4\n'
    expect(
      (
        await ok(
          importZip('olga', zipOf([['watched.csv', header + rio]]), 'rio.zip'),
        )
      ).resolved.tmdb,
    ).toBe(1)
    fixture.docs.remove('imports/letterboxd.md')
    await fixture.ok(reloadLetterboxd)

    const zip = zipOf([
      [
        'watched.csv',
        `${header}2024-01-01,Sem Resposta,2020,https://boxd.it/z\n${rio}`,
      ],
    ])
    const result = await ok(importZip('olga', zip, 'export.zip'), {
      FILMES_TMDB_CHAVE: undefined,
    })
    expect(result.warnings).toHaveLength(1)
    expect(result.queued).toBe(1)
    expect(result.resolved.tmdb).toBe(1)
  })

  test('a series with more votes beats the film of the same name', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const result = await ok(
      importZip(
        'olga',
        watchedZip([
          ['Dama do Lago', 2017],
          ['Porto Seguro', 2019],
        ]),
      ),
    )
    expect(result.resolved.tmdb).toBe(1)
    expect(statuses(fixture)).toMatchObject({
      'Dama do Lago': 'miniseries',
      'Porto Seguro': 'tmdb',
    })
    const ids = await seen(fixture)
    expect(ids.has('tt9009311')).toBe(true)
    expect(ids.has('tt9009301')).toBe(false)
  })
})

describe('importLetterboxd', () => {
  test('a short with no votes leaves the candidates when there is a feature', async () => {
    const { fixture, ok } = useOlga()
    await addOlga(fixture)
    const result = await ok(
      importZip(
        'olga',
        watchedZip([
          ['Eco', 2021],
          ['Duas Margens', 2022],
        ]),
      ),
    )
    expect(result.resolved.tmdb).toBe(1)
    expect(statuses(fixture)).toMatchObject({
      Eco: 'tmdb',
      'Duas Margens': 'pending',
    })
    expect((await seen(fixture)).has('tt9009322')).toBe(true)
    expect(result.queue.map((i) => [i.name, i.reason])).toEqual([
      ['Duas Margens', 'o TMDB achou mais de um filme com esse título'],
    ])
    const [margens] = (await queue(fixture)).items
    expect(margens?.candidates).toHaveLength(2)
  })
})

// Letterboxd rss

// The Letterboxd RSS import (ticket #100), the Vitest twin of
// tests/test_letterboxd_rss.py, plus the fetch over a fake `fetch` (no test
// leaves the machine). Olga's recorded feed is
// tests/fixture/gravacoes/letterboxd/rss-olga_farol.xml; the fixture's
// LEIAME says what each entry exercises. Where Python rebuilt the database,
// these reload the Letterboxd Fatos (`reloadLetterboxd`).

const RSS = join(RECORDINGS, 'letterboxd/rss-olga_farol.xml')

const SOURCE = 'RSS do Letterboxd de Olga'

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

const letterboxdRssRatings = (fixture: Fixture) =>
  letterboxdRssQuery(
    fixture,
    "SELECT filme_id, nota, data, fonte FROM notas WHERE pessoa = 'olga' ORDER BY data",
  )

const letterboxdRssSeen = (fixture: Fixture) =>
  letterboxdRssQuery(
    fixture,
    "SELECT filme_id, data, fonte FROM ja_visto WHERE pessoa = 'olga' ORDER BY data",
  )

const letterboxdRssImportZip = (fixture: Fixture) =>
  fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: olgaZip(),
      author: AUTHOR,
    }),
    TMDB_ON,
  )

describe('importLetterboxdRss', () => {
  test('the RSS becomes diary and Notas, and its copy stays in filmes-dados', async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    const result = await importRss(fixture)

    expect(fixture.docs.bytes(result.file)).toEqual(readFileSync(RSS))
    const [record] = (await fixture.ok(personView('olga'))).imports
    expect(record).toMatchObject({
      kind: 'letterboxd-rss',
      original: 'https://letterboxd.com/olga_farol/rss/',
    })
    expect(await letterboxdRssRatings(fixture)).toEqual([
      ['tt9000101', 4.5, '2024-01-10', SOURCE],
      ['tt9000102', 2, '2024-02-11', SOURCE],
      ['tt9000101', 5, '2024-05-05', SOURCE], // the rewatch is a Nota too
      ['tt9000302', 3.5, '2024-07-16', SOURCE],
    ])
    expect(await letterboxdRssSeen(fixture)).toHaveLength(5) // the list stays out
  })

  test("the RSS's TMDB id beats the slug", async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    await importRss(fixture)

    // Maré Baixa (2014): the slug with -2015 would give tt9000102; the RSS's
    // id 9002 is the 1980 namesake.
    const facts = await letterboxdRssSeen(fixture)
    expect(facts).toContainEqual(['tt9023002', '2024-03-01', SOURCE])
    // Vento Norte: the title has two TMDB candidates, but id 9102 has a
    // tconst.
    expect(facts).toContainEqual(['tt9000302', '2024-07-16', SOURCE])
    expect((await fixture.ok(viewQueue, TMDB_ON)).items).toEqual([])

    rmSync(join(fixture.root, 'filmes-cache.sqlite'))
    await fixture.ok(reloadLetterboxd)
    expect(await letterboxdRssRatings(fixture)).toContainEqual([
      'tt9000302',
      3.5,
      '2024-07-16',
      SOURCE,
    ])
  })
})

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

  test('importing the RSS again, and the ZIP after it, repeat no Fato', async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    const first = await importRss(fixture)
    expect(first.newFacts).toEqual({
      ratings: 4,
      seen: 5,
      stated: 0,
      watchlist: 0,
    })
    const second = await importRss(fixture)
    expect(second.newFile).toBe(false)
    expect(Object.values(second.newFacts).every((n) => n === 0)).toBe(true)

    const zip = await letterboxdRssImportZip(fixture)
    // The ZIP repeats Farol (10/01), Maré Baixa (11/02) and Vento Norte
    // (16/07): those Notas and Já vistos existed and take the ZIP's Fonte.
    const notas = await letterboxdRssRatings(fixture)
    expect(notas.filter((n) => n[2] === '2024-01-10')).toEqual([
      ['tt9000101', 4.5, '2024-01-10', 'Letterboxd de Olga'],
    ])
    expect(notas.filter((n) => n[2] === '2024-07-16')).toEqual([
      ['tt9000302', 3.5, '2024-07-16', 'Letterboxd de Olga'],
    ])
    expect(notas).toContainEqual(['tt9000101', 5, '2024-05-05', SOURCE]) // only the RSS has the rewatch
    expect(zip.newFacts.ratings).toBe(2) // Rio Abaixo and Noite d'Estreia
    const facts = await letterboxdRssSeen(fixture)
    expect(
      new Set(facts.map(([f, d]) => `${String(f)} ${String(d)}`)).size,
    ).toBe(facts.length)
  })
})

describe('importLetterboxdRss', () => {
  test("the Dono's decision comes before the TMDB id", async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    await letterboxdRssImportZip(fixture)
    const vento = (await fixture.ok(viewQueue, TMDB_ON)).items.find(
      (i) => i.name === 'Vento Norte',
    )
    await fixture.ok(
      discardQueueItem({
        id: vento?.id ?? '',
        reason: 'não lembro de ter visto',
        author: AUTHOR,
      }),
    )

    await importRss(fixture)
    expect(
      await letterboxdRssQuery(
        fixture,
        "SELECT count(*) FROM ja_visto WHERE pessoa = 'olga' AND filme_id = 'tt9000302'",
      ),
    ).toEqual([[0]])
  })

  test('a user with no RSS records nothing', async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    const op = (user: string) =>
      fixture.run(
        importLetterboxdRss({ person: 'olga', user, author: AUTHOR }),
        TMDB_ON,
      )
    expect(await op('ninguem_aqui')).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'missing_rss',
          message:
            'o Letterboxd não tem o usuário ninguem_aqui (ou o perfil é privado)',
        },
      },
    })
    expect(await op('../olga')).toEqual({
      exitCode: 2,
      output: {
        error: {
          code: 'invalid_usage',
          message: "usuário do Letterboxd inválido: '../olga'",
        },
      },
    })
    expect((await fixture.ok(personView('olga'))).imports).toEqual([])
    expect(fixture.docs.exists('imports/olga')).toBe(false)
  })
})

/** A `fetch` that answers with `answer` and keeps each call. */
const fakeFetch = (answer: () => Promise<Response>) => {
  const calls: { url: string; headers: unknown }[] = []
  const fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url
    calls.push({ url, headers: init?.headers })
    return answer()
  }
  return { fetch: fetch as typeof globalThis.fetch, calls }
}

const NETWORK: Vars = { FILMES_GRAVACOES: undefined }

describe('fetchLetterboxdRss', () => {
  const fetchWith = (fixture: Fixture, answer: () => Promise<Response>) => {
    const net = fakeFetch(answer)
    return {
      net,
      outcome: fixture.run(
        Effect.provideService(
          fetchLetterboxdRss('olga_farol'),
          Fetch,
          net.fetch,
        ),
        NETWORK,
      ),
    }
  }

  test("asks the user's feed and answers its bytes", async () => {
    const fixture = useFixture()
    const { net, outcome } = fetchWith(fixture, () =>
      Promise.resolve(new Response(readFileSync(RSS))),
    )
    const result = await outcome
    expect(result.exitCode).toBe(0)
    expect(Buffer.from(result.output as Uint8Array)).toEqual(readFileSync(RSS))
    expect(net.calls).toEqual([
      {
        url: 'https://letterboxd.com/olga_farol/rss/',
        headers: { 'User-Agent': 'filmes' },
      },
    ])
  })
})

describe('fetchLetterboxdRss', () => {
  const fetchWith = (fixture: Fixture, answer: () => Promise<Response>) => {
    const net = fakeFetch(answer)
    return {
      net,
      outcome: fixture.run(
        Effect.provideService(
          fetchLetterboxdRss('olga_farol'),
          Fetch,
          net.fetch,
        ),
        NETWORK,
      ),
    }
  }

  test.each([
    [
      () => Promise.resolve(new Response('', { status: 404 })),
      'missing_rss',
      'o Letterboxd não tem o usuário olga_farol (ou o perfil é privado)',
    ],
    [
      () => Promise.resolve(new Response('', { status: 503 })),
      'source_unavailable',
      'o Letterboxd respondeu HTTP 503 ao RSS de olga_farol',
    ],
    [
      () =>
        Promise.reject(
          new TypeError('fetch failed', {
            cause: new Error('getaddrinfo ENOTFOUND letterboxd.com'),
          }),
        ),
      'source_unavailable',
      'não deu para baixar o RSS de olga_farol: getaddrinfo ENOTFOUND letterboxd.com',
    ],
  ])('a failure is an error: %#', async (answer, code, message) => {
    const fixture = useFixture()
    expect(await fetchWith(fixture, answer).outcome).toEqual({
      exitCode: 1,
      output: { error: { code, message } },
    })
  })
})

describe('fetchLetterboxdRss', () => {
  test('gives up after 20 seconds', async () => {
    const fixture = useFixture()
    const net = fakeFetch(() => new Promise<Response>(() => {}))
    const error = await fixture.ok(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          Effect.flip(
            Effect.provideService(
              fetchLetterboxdRss('olga_farol'),
              Fetch,
              net.fetch,
            ),
          ),
        )
        yield* TestClock.adjust('20 seconds')
        return yield* Fiber.join(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
      NETWORK,
    )
    expect(error.message).toBe(
      'não deu para baixar o RSS de olga_farol: timed out',
    )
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

const ratedFilms = async (fixture: Fixture) =>
  new Set(
    (
      await fixture.ok(
        Effect.flatMap(Sqlite, (sqlite) =>
          sqlite.read((db) =>
            db.all("SELECT filme_id FROM notas WHERE pessoa = 'olga'"),
          ),
        ),
      )
    ).map((row) => row.filme_id),
  )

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
  test('resolves what TMDB was not asked in the import', async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    await letterboxdQueueImportZip(fixture, 'olga', olgaZip(), RECORDED) // no TMDB key
    expect(await queued(fixture)).toContain(RIO)

    const result = await fixture.ok(
      reprocessLetterboxd({ author: AUTHOR }),
      LETTERBOXD_QUEUE_TMDB_ON,
    )

    expect(result.resolved.map((i) => i.name)).toContain(RIO)
    expect(result.resolved.find((i) => i.name === RIO)).toMatchObject({
      status: 'resolved',
      resolvedBy: 'tmdb',
      filmId: 'tt9000303',
      people: ['olga'],
    })
    expect(await queued(fixture)).not.toContain(RIO)
    expect(await ratedFilms(fixture)).toContain('tt9000303')
    expect(result.attributions).toEqual([TMDB_ATTRIBUTION])
  })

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
})

describe('reprocessLetterboxd', () => {
  test('a transient TMDB failure in the middle of the import is tried again', async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    const recordings = recordingsCopy(fixture)
    recordFailure(recordings, 'tmdb', RIO_SEARCH, {
      motivo: 'Connection reset by peer',
      vezes: 2,
    })

    const result = await letterboxdQueueImportZip(fixture, 'olga', olgaZip(), {
      ...LETTERBOXD_QUEUE_TMDB_ON,
      FILMES_GRAVACOES: recordings,
    })

    expect(result.warnings).toEqual([])
    expect(await queued(fixture)).not.toContain(RIO)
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

describe('viewQueueDetailed', () => {
  test('gives each candidate what tells it from its twin (#274)', async () => {
    const fixture = useFixture()
    await addOlga(fixture)
    await letterboxdQueueImportZip(
      fixture,
      'olga',
      olgaZip(),
      LETTERBOXD_QUEUE_TMDB_ON,
    )

    const view = await fixture.ok(viewQueueDetailed, LETTERBOXD_QUEUE_TMDB_ON)
    const vento = view.items.find((item) => item.name === 'Vento Norte')
    expect(vento?.candidates.map((c) => [c.tmdb, c.details])).toEqual([
      [
        9102,
        {
          directors: ['Helena Prado'],
          runtime: 104,
          countries: ['BR'],
          language: 'pt',
          overviewPt:
            'Um faroleiro e a filha esperam o vento que traz o barco do irmão, que não volta há dez anos.',
        },
      ],
      [
        9103,
        {
          directors: ['Jonas Weber'],
          runtime: 88,
          countries: ['DE', 'DK'],
          language: 'de',
          overviewPt: null,
        },
      ],
    ])
    // Cached like any TMDB answer: the next view asks nothing.
    const again = await fixture.ok(viewQueueDetailed, RECORDED)
    expect(
      again.items
        .find((item) => item.name === 'Vento Norte')
        ?.candidates.map((c) => c.details?.runtime),
    ).toEqual([104, 88])
  })
})

describe("the Dono's decisions", () => {
  /** Olga's ZIP imported with TMDB on: Vento Norte and Filme Perdido wait. */
  const imported = async (fixture: Fixture) => {
    await addOlga(fixture)
    await letterboxdQueueImportZip(
      fixture,
      'olga',
      olgaZip(),
      LETTERBOXD_QUEUE_TMDB_ON,
    )
    const { items } = await fixture.ok(viewQueue, RECORDED)
    const id = (name: string) => items.find((i) => i.name === name)?.id ?? ''
    return { fixture, vento: id('Vento Norte'), perdido: id('Filme Perdido') }
  }

  test('a decision is recorded with who and when, and the same again is not new', async () => {
    const { fixture, perdido } = await imported(useFixture())
    const discard = (reason: string) =>
      fixture.ok(discardQueueItem({ id: perdido, reason, author: AUTHOR }))

    expect(await discard('  não é filme ')).toEqual({
      id: perdido,
      name: 'Filme Perdido',
      year: 2001,
      date: '2026-11-20',
      source: 'Dono',
      kind: 'stated',
      status: 'discarded',
      discardReason: 'não é filme',
      new: true,
      attributions: [],
    })
    expect(fixture.docs.read('imports/letterboxd.md')).toContain(
      'discard_reason: não é filme',
    )
    expect(await discard('não é filme')).toMatchObject({
      status: 'discarded',
      new: false,
    })
    expect(
      await fixture.run(
        discardQueueItem({ id: perdido, reason: 'outra', author: AUTHOR }),
      ),
    ).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'item_not_queued',
          message: `'${perdido}' não está na fila; consulte \`fila ver\``,
        },
      },
    })
  })
})

describe("the Dono's decisions", () => {
  /** Olga's ZIP imported with TMDB on: Vento Norte and Filme Perdido wait. */
  const imported = async (fixture: Fixture) => {
    await addOlga(fixture)
    await letterboxdQueueImportZip(
      fixture,
      'olga',
      olgaZip(),
      LETTERBOXD_QUEUE_TMDB_ON,
    )
    const { items } = await fixture.ok(viewQueue, RECORDED)
    const id = (name: string) => items.find((i) => i.name === name)?.id ?? ''
    return { fixture, vento: id('Vento Norte'), perdido: id('Filme Perdido') }
  }

  test('a confirmation by tconst, again, answers what was recorded', async () => {
    const { fixture, vento } = await imported(useFixture())
    const confirm = () =>
      fixture.ok(
        confirmQueueItem({ id: vento, film: 'tt9000302', author: AUTHOR }),
      )
    expect(await confirm()).toMatchObject({
      status: 'confirmed',
      film: 'tt9000302',
      input: 'tt9000302',
      new: true,
    })
    expect(await confirm()).toMatchObject({ film: 'tt9000302', new: false })
  })

  test('a TMDB link the Catalog does not know asks TMDB for the tconst', async () => {
    const { fixture, vento } = await imported(useFixture())
    const result = await fixture.ok(
      confirmQueueItem({
        id: vento,
        film: 'https://www.themoviedb.org/movie/9102-vento-norte',
        author: AUTHOR,
      }),
      LETTERBOXD_QUEUE_TMDB_ON,
    )
    expect(result).toMatchObject({
      film: 'tt9000302',
      attributions: [TMDB_ATTRIBUTION],
    })
  })

  test('a TMDB link the Catalog knows needs no TMDB', async () => {
    const { fixture, vento } = await imported(useFixture())
    const result = await fixture.ok(
      confirmQueueItem({
        id: vento,
        film: 'https://themoviedb.org/movie/9001/',
        author: AUTHOR,
      }),
    )
    expect(result).toMatchObject({ film: 'tt9000101', attributions: [] })
  })
})

describe("the Dono's decisions", () => {
  /** Olga's ZIP imported with TMDB on: Vento Norte and Filme Perdido wait. */
  const imported = async (fixture: Fixture) => {
    await addOlga(fixture)
    await letterboxdQueueImportZip(
      fixture,
      'olga',
      olgaZip(),
      LETTERBOXD_QUEUE_TMDB_ON,
    )
    const { items } = await fixture.ok(viewQueue, RECORDED)
    const id = (name: string) => items.find((i) => i.name === name)?.id ?? ''
    return { fixture, vento: id('Vento Norte'), perdido: id('Filme Perdido') }
  }

  test('what cannot be decided is an error', async () => {
    const { fixture, vento } = await imported(useFixture())
    const error = async (
      op: ReturnType<typeof confirmQueueItem | typeof discardQueueItem>,
    ) => ((await fixture.run(op)).output as { error: unknown }).error
    expect(
      await error(
        discardQueueItem({ id: vento, reason: '  ', author: AUTHOR }),
      ),
    ).toEqual({
      code: 'invalid_usage',
      message: 'informe a razão do descarte',
    })
    expect(
      await error(
        confirmQueueItem({ id: vento, film: 'Vento Norte', author: AUTHOR }),
      ),
    ).toEqual({
      code: 'invalid_usage',
      message: 'use um tconst (tt...) ou um link de filme do IMDb ou do TMDB',
    })
    expect(
      await error(
        confirmQueueItem({
          id: vento,
          film: 'https://www.themoviedb.org/movie/77',
          author: AUTHOR,
        }),
      ),
    ).toEqual({
      code: 'film_without_imdb',
      message:
        'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); o que o Wikidata não resolveu fica na fila; Procurar de novo, no fim dela, pergunta ao TMDB outra vez. Use o tconst ou o link do IMDb para confirmar.',
    })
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

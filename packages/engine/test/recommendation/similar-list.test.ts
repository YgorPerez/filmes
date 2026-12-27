import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  type BrowseRequest,
  browseTags,
  findTags,
  personVeto,
  similarTitles,
} from '../../src/index.ts'
import { type Fixture, suiteFixture, useFixture } from '../fixture.ts'

// The Parecidos of a title past the 24 its page opens with (#3841): Explorar's reads narrowed to the 100 most like it.

const WRITING_LETTERS = 'tt9006701'
const WITHIN = { kind: 'similar', id: WRITING_LETTERS } as const
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const BRUNO = { owner: 'bruno' }

/** 130 films like Escrever Cartas, the first the closest and the least voted: one in ten is of 1995, and every
 * second one is for 18. */
const crowd = (fixture: Fixture) => {
  const db = new DatabaseSync(fixture.database)
  const add = (sql: string) => {
    const statement = db.prepare(sql)
    return (...values: Array<string | number>) => void statement.run(...values)
  }
  const film = add(
    `INSERT INTO filmes (id, titulo, ano, duracao_min, votos, nota_imdb, kind)
     VALUES (?, ?, ?, 100, ?, 7, 'film')`,
  )
  const genre = add(
    'INSERT INTO generos_imdb (filme_id, ordem, genero) VALUES (?, ?, ?)',
  )
  const neighbour = add(
    `INSERT INTO vizinhos (filme_id, vizinho_id, base, ambos, fonte, data, fato_id)
     VALUES ('${WRITING_LETTERS}', ?, 500, ?, 'MovieLens ml-32m', '2023-10-13', ?)`,
  )
  const rating = add(
    `INSERT INTO faixas_etarias (filme_id, faixa, idade, sistema, propriedade, rotulo, convertida, fonte, data, fato_id)
     VALUES (?, ?, ?, 'ClassInd', 'P3216', '', 0, 'Wikidata', '2026-11-20', ?)`,
  )
  // An age goes by its label's row, which these have none of.
  db.exec('PRAGMA foreign_keys = OFF')
  db.exec('BEGIN')
  for (let n = 1; n <= 130; n++) {
    const id = `tt93841${String(n).padStart(3, '0')}`
    film(id, `Carta ${n}`, n % 10 === 0 ? 1995 : 2015, 2000 + n)
    genre(id, 1, 'Drama')
    genre(id, 2, 'Family')
    const age = n % 2 === 0 ? 18 : 10
    rating(id, String(age), age, `idade-${n}`)
    neighbour(id, 450 - n, `carta-${n}`)
  }
  db.exec('COMMIT')
  db.close()
  return fixture
}

const crowded = suiteFixture(crowd)

const pageOf = (fixture: Fixture, request: BrowseRequest = {}) =>
  fixture.ok(
    browseCatalog({ kind: 'all', within: WITHIN, ...request }),
    {},
    BRUNO,
  )

/** Every page, one after the other. */
async function listOf(fixture: Fixture, request: BrowseRequest = {}) {
  const ids: string[] = []
  let cursor: string | undefined
  do {
    const page = await pageOf(fixture, { ...request, cursor })
    ids.push(...page.films.map(({ id }) => id))
    cursor = page.next ?? undefined
  } while (cursor)
  return ids
}

const opening = async (fixture: Fixture) =>
  (
    await fixture.ok(similarTitles({ film: WRITING_LETTERS, viewer: 'bruno' }))
  ).map(({ id }) => id)

test('the list opens with the titles of the page, and reads on to 100', async () => {
  const fixture = crowded()
  const all = await listOf(fixture)
  expect(all.slice(0, 24)).toEqual(await opening(fixture))
  expect(all).toHaveLength(100)
  expect(new Set(all).size).toBe(100)
  expect((await pageOf(fixture)).total).toBe(100)
})

// Tinta e Papel and Mesa de Domingo are as close as the first ones, so 98 of
// them are among the 100, and 22 on the first page.
const letter = (n: number) => `tt93841${String(n).padStart(3, '0')}`
const every = (step: number) =>
  Array.from({ length: Math.floor(98 / step) }, (_, i) =>
    letter((i + 1) * step),
  )

test('its order is the Parecido’s, whatever order is asked', async () => {
  const fixture = crowded()
  expect(await listOf(fixture, { sort: 'rating' })).toEqual(
    await listOf(fixture),
  )
})

test('a filter narrows the 100, and does not reach past them', async () => {
  const fixture = crowded()
  const older = { until: 1999 }
  expect(await listOf(fixture, older)).toEqual(every(10))
  const none = { include: { genres: ['Western'] } }
  expect(await pageOf(fixture, none)).toMatchObject({
    films: [],
    next: null,
    total: 0,
  })
})

test('the count and the tags are of the 100', async () => {
  const fixture = crowd(useFixture())
  const db = new DatabaseSync(fixture.database)
  const tag = db.prepare(
    "INSERT INTO tags_do_modelo (filme_id, tag, confianca) VALUES (?, 'writers', 1)",
  )
  for (const n of [1, 101, 102]) tag.run(letter(n))
  db.close()
  const request = { kind: 'all', within: WITHIN } as const
  expect(await fixture.ok(browseCount(request), {}, BRUNO)).toEqual({
    total: 100,
  })
  expect(
    (await fixture.ok(browseTags(request), {}, BRUNO)).groups
      .flatMap(({ tags }) => tags)
      .find(({ name }) => name === 'writers'),
  ).toMatchObject({ films: 2 })
  expect(
    await fixture.ok(findTags({ ...request, query: 'writers' }), {}, BRUNO),
  ).toMatchObject([{ name: 'writers' }])
})

test('what she vetoed is on no page, with a filter on or not, and is there for whoever did not', async () => {
  const fixture = crowd(useFixture())
  const first = await pageOf(fixture)
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca mais',
      target: letter(50),
      author: AUTHOR,
    }),
  )
  const all = await listOf(fixture)
  expect(all).not.toContain(letter(50))
  // The next one of the Parecido's takes its place.
  expect(all).toHaveLength(100)
  expect(all.at(-1)).toBe(letter(99))
  const older = { until: 1999 }
  expect(await listOf(fixture, older)).not.toContain(letter(50))
  const visitor = await fixture.ok(
    browseCatalog({ kind: 'all', within: WITHIN, ...older }),
  )
  expect(visitor.films.map(({ id }) => id)).toContain(letter(50))
  // The page she had open goes on where it stopped.
  const next = await pageOf(fixture, { cursor: first.next! })
  expect(next.films[0]!.id).toBe(letter(23))
})

test('a Veto of the last title she read repeats and skips none', async () => {
  const fixture = crowd(useFixture())
  const first = await pageOf(fixture)
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca mais',
      target: letter(22),
      author: AUTHOR,
    }),
  )
  const next = await pageOf(fixture, { cursor: first.next! })
  expect(next.films[0]!.id).toBe(letter(23))
})

test('the limit of a child narrows every page of it', async () => {
  const child = await listOf(crowded(), { maxAgeRating: '12' })
  expect(child).toHaveLength(49)
  expect(child.slice(0, 2)).toEqual([letter(1), letter(3)])
  expect(child.at(-1)).toBe(letter(97))
})

test('a title like none has an empty list, and one out of the Catálogo is unknown', async () => {
  const fixture = crowded()
  expect(
    await pageOf(fixture, { within: { kind: 'similar', id: 'tt9006721' } }),
  ).toMatchObject({ films: [], total: 0 })
  expect(
    await fixture.run(
      browseCatalog({ within: { kind: 'similar', id: 'tt0000000' } }),
    ),
  ).toMatchObject({ output: { error: { code: 'unknown_target' } } })
})

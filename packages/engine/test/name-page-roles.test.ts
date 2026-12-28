import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { namePage } from '../src/index.ts'
import { type Fixture, useFixture } from './fixture.ts'

// The Música role of the name page (#3913). Joana Brito (Q9055805) composed Ficha Completa (tt9055801, 2019) and has
// no other role in the fixture.

const COMPOSER = 'Q9055805'

/** Puts Joana in more films, as the Wikidata's edges would. */
const alsoIn = (
  fixture: Fixture,
  edges: ReadonlyArray<readonly [film: string, predicate: string]>,
) => {
  const db = new DatabaseSync(fixture.database)
  for (const [film, predicate] of edges)
    db.prepare(
      `INSERT INTO arestas (filme_id, predicado, entidade_id, fonte, data, fato_id)
       VALUES (?, ?, ?, 'Wikidata', '2026-11-20', ?)`,
    ).run(film, predicate, COMPOSER, `test-3913-${film}-${predicate}`)
  db.close()
}

const rolesOf = async (fixture: Fixture) => {
  const { roles } = await fixture.ok(namePage({ id: COMPOSER }))
  return roles.map(({ role, films }) => [role, films.map((film) => film.id)])
}

test('a composer with no other role has a page, the newest title first', async () => {
  const fixture = useFixture()
  alsoIn(fixture, [
    ['tt9000101', 'musica'], // 2012
    ['tt9000102', 'musica'], // 2015
  ])

  expect(await rolesOf(fixture)).toEqual([
    ['music', ['tt9055801', 'tt9000102', 'tt9000101']],
  ])
})

test('someone who directed, composed and more has every role, Música last', async () => {
  const fixture = useFixture()
  alsoIn(fixture, [
    ['tt9055801', 'diretor'],
    ['tt9055801', 'figurinista'],
  ])

  expect(await rolesOf(fixture)).toEqual([
    ['director', ['tt9055801']],
    ['costumeDesigner', ['tt9055801']],
    ['music', ['tt9055801']],
  ])
})

test('a studio, a distributor and a genre have no page', async () => {
  const fixture = useFixture()
  for (const id of ['Q9055807', 'Q9055808', 'Q959790'])
    expect((await fixture.run(namePage({ id }))).output).toMatchObject({
      error: { code: 'unknown_target' },
    })
})

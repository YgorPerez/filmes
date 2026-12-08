// At most 2 films per director (#1115, map #1070): in a Session's list, a
// third film by a director already there twice goes below the list, and the
// next film takes its place. It only reorders: a short list still fills.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { nominateFilm, recommendSession } from '../../src/index.ts'
import { ROOT, useFixture } from '../fixture.ts'

const directorsOf = (() => {
  const byFilm = new Map<string, string[]>()
  const rows = readFileSync(
    join(ROOT, 'tests/fixture/catalogo/arestas.csv'),
    'utf8',
  )
    .trim()
    .split('\n')
    .slice(1)
  for (const row of rows) {
    const [film, predicate, entity] = row.split(',')
    if (predicate !== 'diretor' || film === undefined || entity === undefined)
      continue
    byFilm.set(film, [...(byFilm.get(film) ?? []), entity])
  }
  return (film: string) => byFilm.get(film) ?? []
})()

const perDirector = (films: ReadonlyArray<{ id: string }>) => {
  const counts = new Map<string, number>()
  for (const { id } of films)
    for (const director of directorsOf(id))
      counts.set(director, (counts.get(director) ?? 0) + 1)
  return counts
}

const HELENA = 'Q9000001'
const helenaIn = (films: ReadonlyArray<{ id: string }>) =>
  films.filter(({ id }) => directorsOf(id).includes(HELENA)).map((f) => f.id)

test('a third film by the same director goes below the list, and the next film takes its place', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    recommendSession({ attendees: ['iara'], count: 10 }),
  )
  const ids = out.films.map((film) => film.id)

  expect(ids).toHaveLength(10)
  expect(Math.max(...perDirector(out.films).values())).toBeLessThanOrEqual(2)
  // Without the cap, Helena Prado's Maré Baixa (102) came 9th, after her
  // 104 and 103.
  expect(helenaIn(out.films)).toEqual(['tt9000104', 'tt9000103'])
  expect(ids).not.toContain('tt9000102')
  expect(ids.slice(0, 8)).toEqual([
    'tt9000402',
    'tt9000403',
    'tt9001903',
    'tt9001005',
    'tt9001004',
    'tt9001107',
    'tt9000104',
    'tt9000103',
  ])
})

test('the cap never shortens a list: with only one director left, her films fill it', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    recommendSession({ attendees: ['iara'], withPeople: [HELENA], count: 4 }),
  )

  expect(out.films).toHaveLength(4)
  expect(helenaIn(out.films)).toHaveLength(4)
  expect(out.shortfall).toBeUndefined()
})

test('the Mantidos keep their number and count toward the cap', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['iara'], count: 10 }),
  )
  const redone = await fixture.ok(
    recommendSession({
      attendees: ['iara'],
      session: opened.session.id,
      keep: ['tt9000104,tt9000103'],
      count: 10,
    }),
  )

  expect(redone.films).toHaveLength(10)
  expect(redone.films.find((f) => f.id === 'tt9000104')?.position).toBe(7)
  expect(redone.films.find((f) => f.id === 'tt9000103')?.position).toBe(8)
  expect(helenaIn(redone.films)).toEqual(['tt9000104', 'tt9000103'])
})

test('an Indicação is never removed by the cap', async () => {
  const fixture = useFixture()
  const owner = { owner: 'vera' }
  const opened = await fixture.ok(
    recommendSession({ attendees: ['vera'], count: 10 }),
    undefined,
    owner,
  )
  expect(helenaIn(opened.films)).toHaveLength(2)
  const third = [
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000104',
    'tt9000105',
  ].find((id) => !opened.films.some((f) => f.id === id))!

  const redone = await fixture.ok(
    nominateFilm({ session: opened.session.id, person: 'vera', film: third }),
    undefined,
    owner,
  )

  expect(redone.films.map((f) => f.id)).toContain(third)
  expect(helenaIn(redone.films)).toHaveLength(3)
})

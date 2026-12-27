// The names of the people and the studios TMDB credits, where a search looks
// for them (#3820, ADR 0022).

import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  consult,
  makeEngine,
  personIds,
  releases,
  searchCatalog,
  searchFilterItems,
} from '../src/index.ts'
import { measureQueries } from './measure-queries.ts'
import {
  HELENA,
  NILO,
  useCredits,
  useTmdb,
  wikidataSays,
} from './tmdb-support.ts'

describe('a piece of a name', () => {
  test('means the one the Catálogo has, however many only TMDB has', async () => {
    const tmdb = useTmdb()
    const { rows } = await tmdb.ok(
      consult('SELECT id FROM filmes ORDER BY id LIMIT 20'),
    )
    const films = rows.map(([id]) => String(id))
    await tmdb.rebuildWith(
      'creditos_tmdb',
      'filme_id,tipo,tmdb_id,papel,nome,fonte,data',
      ...Array.from({ length: 12 }, (_, n) =>
        films.map(
          (film) =>
            `${film},person,${1000 + n},cast,Helena Prates ${n},TMDB,2026-11-20`,
        ),
      ).flat(),
    )

    expect(await tmdb.ok(personIds(['Helena Pra']))).toEqual([HELENA])
  })
})

describe('after Wikidata says who he is', () => {
  test('he is found once by his name, for what the Catálogo does not have him in too', async () => {
    const tmdb = await useCredits()
    // Q9000001 only directs, and Q9381111 only edits.
    await wikidataSays(
      tmdb,
      `person,901,${HELENA}`,
      'person,900,Q9381111',
      `person,902,${HELENA}`,
    )

    const people = async (query: string) =>
      (await tmdb.ok(searchCatalog({ query, kinds: ['person'] }))).people.map(
        ({ id }) => id,
      )
    const composers = await tmdb.ok(searchFilterItems('composers', 'Bia Moura'))

    expect(await people('Helena Prado')).toEqual([HELENA])
    expect(await people('nilo')).toEqual([NILO])
    expect(composers.map(({ id }) => id).toSorted()).toEqual([
      'tmdb-person-902',
      'tmdb-person-903',
    ])
    // What the name gives is a choice that has the title.
    const { films } = await tmdb.ok(
      browseCatalog({ include: { composers: ['tmdb-person-902'] } }),
    )
    expect(films.map(({ id }) => id)).toContain('tt9000202')
  })
})

describe('someone of a Lançamento', () => {
  test('is named without a read of every credit there is', async () => {
    const tmdb = useTmdb()
    const engine = makeEngine({ ...tmdb.fixture.vars, ...tmdb.vars })
    const plans: string[][] = []
    await measureQueries(
      () => engine.run(searchCatalog({ query: 'farol' })),
      () => engine.run(releases({})),
      (sql, explain) => {
        if (sql.includes('INSERT INTO nomes_tmdb')) plans.push(explain())
      },
    ).finally(engine.dispose)

    expect(plans.length).toBeGreaterThan(0)
    const scans = plans
      .flat()
      .filter((step) => /^SCAN (c|creditos_tmdb)\b/.test(step))
    expect(scans).toEqual([])
  })
})

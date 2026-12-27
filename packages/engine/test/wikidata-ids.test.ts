// What finds a Catálogo title by another service's id in Wikidata's table starts at that id (#4103). Starting at the
// IMDb ids, it reads every one of them: 120 MB for each name page of the real Catálogo, which took the site down.
// Neither database has SQLite's statistics, so the plan here is the one the real Catálogo gets.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  type EngineServices,
  importLetterboxdRss,
  importTrakt,
  importTvTime,
  makeEngine,
  namePage,
  personCreate,
  type Run,
  searchCatalog,
} from '../src/index.ts'
import { zipOf } from './imports/zip.ts'
import { measureQueries } from './measure-queries.ts'
import { ROOT } from './fixture.ts'
import { RITA, type Tmdb, useTmdb } from './tmdb-support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

/** A step that reads a whole property: found by its name, with no value. */
const readsItAll = (step: string) =>
  /^SCAN [ti]\b/.test(step) || step.endsWith('_por_valor (propriedade=?)')

/** How `action` reads Wikidata's table by an id: whether it did, and the
 * steps of its plans that read a whole property. */
const readsOf = async <A, E>(
  tmdb: Tmdb,
  action: Effect.Effect<A, E, EngineServices | Run>,
) => {
  const engine = makeEngine({ ...tmdb.fixture.vars, ...tmdb.vars })
  const steps: string[] = []
  let exitCode: number | undefined
  await measureQueries(
    () => engine.run(searchCatalog({ query: 'farol' })),
    async () => {
      exitCode = (await engine.run(action)).exitCode
    },
    (sql, explain) => {
      if (/FROM metadados_wikidata t\b/.test(sql)) steps.push(...explain())
    },
  ).finally(engine.dispose)
  return { exitCode, asked: steps.length > 0, all: steps.filter(readsItAll) }
}

const BY_THE_ID = { exitCode: 0, asked: true, all: [] }

test('the titles TMDB lists on a name page', async () => {
  const tmdb = useTmdb({
    'find-nm9001902-pt-BR': { person_results: [{ id: 77001 }] },
    'pessoa-77001-pt-BR': {
      id: 77001,
      name: 'Rita Lobo',
      external_ids: {},
      combined_credits: {
        cast: [],
        crew: [{ media_type: 'movie', id: 70001, title: 'X', job: 'Editor' }],
      },
    },
  })
  await tmdb.rebuildWith(
    'metadados_wikidata',
    'item,propriedade,valor,fonte,data',
    'Q9000901,P345,tt9000101,Wikidata,2026-11-20',
    'Q9000901,P4947,70001,Wikidata,2026-11-20',
  )

  expect(await readsOf(tmdb, namePage({ id: RITA }))).toEqual(BY_THE_ID)

  const { roles } = await tmdb.ok(namePage({ id: RITA }))
  const edited = roles.find(({ role }) => role === 'editor')
  expect(edited?.films.map(({ id }) => id)).toEqual(['tt9000101'])
})

test('the shows of a TV Time backup', async () => {
  const folder = join(ROOT, 'tests/fixture/tvtime/liberator')
  const content = zipOf(
    ['lists.json', 'movies.json', 'shows.json'].map(
      (name) => [name, readFileSync(join(folder, name))] as const,
    ),
  )

  expect(
    await readsOf(
      useTmdb(),
      importTvTime({
        person: 'vera',
        original: 'liberator.zip',
        content,
        author: AUTHOR,
      }),
    ),
  ).toEqual(BY_THE_ID)
})

test('the films of a Trakt export', async () => {
  const file = join(ROOT, 'tests/fixture/trakt/ratings-movies.json')

  expect(
    await readsOf(
      useTmdb(),
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zipOf([['ratings-movies.json', readFileSync(file)]]),
        author: AUTHOR,
      }),
    ),
  ).toEqual(BY_THE_ID)
})

test("the films of a Letterboxd profile's feed", async () => {
  const tmdb = useTmdb()
  await tmdb.ok(personCreate({ name: 'Olga' }))

  expect(
    await readsOf(
      tmdb,
      importLetterboxdRss({
        person: 'olga',
        user: 'olga_farol',
        author: AUTHOR,
      }),
    ),
  ).toEqual(BY_THE_ID)
})

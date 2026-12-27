import type { Effect } from 'effect'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  type EngineServices,
  makeEngine,
  personVeto,
  refreshFollowedShows,
  type Run,
  tvShelves,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { measureQueries } from '../measure-queries.ts'
import { RECORDED } from '../sources/support.ts'
import { asBruno, viewingFixture } from './support.ts'

// What the TV's home reads of the Catálogo (#3963). The fixture is too small for a slow plan to take any time, so
// these look at the plans: on the real database, a badge that walked what an entity or a tag has in the whole Catálogo
// read half a gigabyte for the 75 titles of a home, and the server answered nobody else meanwhile (as in #4103).

/** The indexes that give what an entity or a tag has in the whole Catálogo. */
const WHOLE = /INDEX (arestas_por_entidade|\w+_por_tag)\b/

test("the badges of a group start from the home's titles, not from all an entity or a tag has", async () => {
  const { f, token } = await viewingFixture(useFixture())
  const veto = { person: 'iara', text: 'nunca' }
  await asBruno(f, personVeto({ ...veto, target: 'Q157443' }))
  await asBruno(f, personVeto({ ...veto, target: 'silly_comedy', group: true }))
  const engine = makeEngine(f.vars)
  onTestFinished(() => engine.dispose())
  const home = async (...attendees: string[]) => {
    const { exitCode } = await engine.run(
      tvShelves(token, 'bruno', undefined, ['bruno', ...attendees]),
    )
    expect(exitCode).toBe(0)
  }
  const read = new Set<string>()
  const walks = new Set<string>()
  await measureQueries(
    // His rows are kept from here on: only the group's badges are read after.
    () => home('teo'),
    () => home('iara', 'teo'),
    (sql, explain) => {
      read.add(sql)
      // Her own few Declarados and Relatos do start from what they speak of.
      if (/FROM (declarados|relatos)\b/.test(sql)) return
      if (WHOLE.test(explain().join('\n'))) walks.add(sql)
    },
  )
  // The links, the Vetos by entity and by tag, and the awards were read.
  for (const table of ['arestas c', 'genoma', 'tags_movielens', 'arestas\n'])
    expect([...read].some((sql) => sql.includes(`FROM ${table}`))).toBe(true)
  expect([...walks]).toEqual([])
})

test("the day's read of the dates starts from what people follow, not from every title", async () => {
  const f = useFixture()
  const engine = makeEngine({ ...f.vars, ...RECORDED })
  onTestFinished(() => engine.dispose())
  const run = async <A, E>(effect: Effect.Effect<A, E, EngineServices | Run>) =>
    expect((await engine.run(effect)).exitCode).toBe(0)
  const plans: string[] = []
  await measureQueries(
    () => run(refreshFollowedShows),
    () => run(refreshFollowedShows),
    (sql, explain) => {
      if (sql.includes('film_list_items')) plans.push(...explain())
    },
  )
  expect(plans).toContainEqual(expect.stringMatching(/^SEARCH f USING/))
  expect(plans).not.toContainEqual(expect.stringMatching(/^SCAN f\b/))
})

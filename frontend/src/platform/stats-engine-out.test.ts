// The Estatísticas' and the Retrospectiva's pages (#620–#629, map #586)
// when the engine cannot run: each is null, for the page's notice, and
// the failure is logged; none is mistaken for the 404.
import { makeEngine, type Engine } from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { groupStatsPage } from './group-stats'
import { groupYearInReviewPage } from './group-year-in-review'
import { householdStats } from './household-stats'
import { comparePage, statsPage } from './stats'
import { yearInReviewPage } from './year-in-review'

/** An engine over a database that is not there. */
async function withoutDatabase<A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
) {
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_BANCO: `${fixture.root}/none.sqlite`,
  })
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

it('is null for each page, and logs why', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const pages = await withoutDatabase(useFixture(), (engine) =>
      Promise.all([
        statsPage(engine, 'bruno', 2025),
        comparePage(engine, 'bruno', 'iara'),
        yearInReviewPage(engine, 'bruno', 2025),
        groupStatsPage(engine, ['bruno', 'iara'], 'bruno'),
        groupYearInReviewPage(engine, { people: ['bruno'] }, 2025, 'bruno'),
        householdStats(engine, 'casa-do-bruno', 'bruno'),
      ]),
    )
    expect(pages).toEqual(Array.from({ length: 6 }, () => null))
    expect(log).toHaveBeenCalled()
  } finally {
    log.mockRestore()
  }
})

it('is the 404 for a group of no one', async () => {
  await withoutDatabase(useFixture(), async (engine) => {
    expect(await groupStatsPage(engine, [], 'bruno')).toBe('unknown')
  })
})

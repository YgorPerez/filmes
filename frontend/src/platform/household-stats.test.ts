import {
  createHousehold,
  makeEngine,
  recommendSession,
  recordFeedback,
} from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { householdStats } from './household-stats'

// householdStats:
it('gives the Casa’s members by name and the stats of its Sessions only', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  try {
    const { household } = await fixture.ok(
      createHousehold({ name: 'Casa do Vôlei', members: ['quim'] }),
      undefined,
      { owner: 'bruno' },
    )
    const opened = await fixture.ok(
      recommendSession({ attendees: [], household, count: 3 }),
      undefined,
      { owner: 'bruno' },
    )
    const film = opened.films[0]!.id
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film }),
      undefined,
      { owner: 'bruno' },
    )
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'quim'], count: 3 }),
      undefined,
      { owner: 'bruno' },
    )

    const stats = await householdStats(engine, household, 'bruno')

    expect(stats?.people).toEqual([
      { slug: 'bruno', name: 'Bruno' },
      { slug: 'quim', name: 'Quim' },
    ])
    expect(stats?.stats.sessions).toBe(1)
    expect(Object.keys(stats?.covers ?? {})).toContain(film)
    // Vera is not in it: to her the Casa does not exist.
    expect(await householdStats(engine, household, 'vera')).toBeNull()
  } finally {
    await engine.dispose()
  }
})

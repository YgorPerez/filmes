import { makeEngine, recommendSession, recordFeedback } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { groupStatsPage } from './group-stats'

// groupStatsPage:
it('names the group and gives its stats, with the chosen film’s poster', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  try {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      { owner: 'bruno' },
    )
    const film = opened.films[0]!.id
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film }),
      undefined,
      { owner: 'bruno' },
    )
    const page = await groupStatsPage(engine, ['iara', 'bruno'], 'bruno')
    if (page === null || page === 'unknown') throw new Error(String(page))
    expect(page.people).toEqual([
      { slug: 'iara', name: 'Iara' },
      { slug: 'bruno', name: 'Bruno' },
    ])
    expect(page.stats.sessions).toBe(1)
    expect(page.stats.chosen.map((c) => c.film)).toEqual([film])
    expect(Object.keys(page.covers)).toContain(film)
  } finally {
    await engine.dispose()
  }
})

it('names a Presente outside the group who reacted, so no slug shows (#1233)', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  try {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara', 'teo'], count: 3 }),
      undefined,
      { owner: 'bruno' },
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: opened.films[0]!.id,
        ratings: ['teo=4'],
      }),
      undefined,
      { owner: 'bruno' },
    )
    const page = await groupStatsPage(engine, ['bruno', 'iara'], 'bruno')
    if (page === null || page === 'unknown') throw new Error(String(page))
    expect(page.stats.chosen[0]?.reactions.map((r) => r.person)).toContain(
      'teo',
    )
    expect(page.names).toMatchObject({
      bruno: 'Bruno',
      iara: 'Iara',
      teo: 'Teo',
    })
  } finally {
    await engine.dispose()
  }
})

it('says unknown for a name of no one or no name at all', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  try {
    expect(await groupStatsPage(engine, ['bruno', 'ninguem'], 'bruno')).toBe(
      'unknown',
    )
    expect(await groupStatsPage(engine, [], 'bruno')).toBe('unknown')
  } finally {
    await engine.dispose()
  }
})

// The years a Casa's and a group's Retrospectiva offers (#3325, spec #3290): only the open ones with a Session of
// theirs, and nothing at all for who is not in it.
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  makeEngine,
  recommendSession,
  type GroupReviewWho,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { groupYearInReviewPage } from './stats'

const CASA = { household: 'casa-do-bruno' }
const GROUP = { people: ['bruno', 'iara'] }

/** The Casa's Sessions: Bruno and Iara in 2025, and in 2026, still closed on
 * 2026-11-20; in 2024 Bruno and Teo alone. */
async function withSessions({ vars }: ReturnType<typeof useFixture>) {
  for (const [day, other] of [
    ['2024-05-04', 'teo'],
    ['2025-06-07', 'iara'],
    ['2026-02-03', 'iara'],
  ] as const) {
    const engine = makeEngine({ ...vars, FILMES_HOJE: day })
    const made = await engine.run(
      recommendSession({ ...CASA, attendees: ['bruno', other], count: 1 }),
      { owner: 'bruno' },
    )
    expect(made.exitCode).toBe(0)
    await engine.dispose()
  }
  const engine = makeEngine(vars)
  onTestFinished(engine.dispose)
  return (who: GroupReviewWho, year: number, viewer = 'bruno') =>
    groupYearInReviewPage(engine, who, year, viewer)
}

test('the open years of the Casa and of the group, and no other', async () => {
  const read = await withSessions(useFixture())

  expect(await read(CASA, 2025)).toMatchObject({
    review: { sessions: 1 },
    reviewYears: [2025, 2024],
  })
  // The one she goes to is there, with its own Sessions.
  expect(await read(CASA, 2024)).toMatchObject({
    review: { year: 2024, sessions: 1 },
    reviewYears: [2025, 2024],
  })
  // The group's are the years of the Sessions all of them shared; another's year is as empty as any other.
  for (const viewer of GROUP.people) {
    expect(await read(GROUP, 2025, viewer)).toMatchObject({
      review: { sessions: 1 },
      reviewYears: [2025],
    })
    expect(await read(GROUP, 2024, viewer)).toMatchObject({
      review: { sessions: 0, chosen: [] },
      reviewYears: [2025],
    })
  }
  // A year not open yet says when it opens, and offers no other.
  expect(await read(CASA, 2026)).toMatchObject({ soon: true })
})

test('who is not in it reads nothing, whatever the year of the address', async () => {
  const read = await withSessions(useFixture())

  for (const year of [2025, 2024, 2026, 1901]) {
    expect(await read(CASA, year, 'vera')).toBe('unknown')
    expect(await read(GROUP, year, 'vera')).toBe('unknown')
  }
})

import { expect, test } from 'vite-plus/test'
import {
  castVotes,
  createHousehold,
  recommendSession,
  watchlistAdd,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import { BUILT, jobsAfterRestart, startedHome } from './home-engine.ts'

// Which writes between two starts of the app make a kept home (#3429) be computed again.

/** In an app just started, bruno's home is an old one: a new one is made behind
 * the answer (#5151). */
const madeBehind = async (f: Fixture) => {
  const home = await startedHome(f)
  await home.load('bruno')
  await expect.poll(home.made, { timeout: 10_000 }).toBe(1)
}

// Only this store tells one change from another.
const keepsNone = process.env.FILMES_ENGINE_TEST_STORE !== 'sqlite'

test.skipIf(keepsNone)(
  'a change in what she likes computes it again, one in what others like does not',
  async () => {
    const f = useFixture()
    await jobsAfterRestart(f)
    const list = (person: string) =>
      f.ok(
        watchlistAdd({ person, film: 'tt9000303', addedBy: person }),
        BUILT,
        { owner: person },
      )
    await list('iara')
    expect(await jobsAfterRestart(f)).toBe(0)
    await list('bruno')
    await madeBehind(f)
  },
)

test.skipIf(keepsNone)(
  'a Session of others leaves it kept, and a Voto in hers does not',
  async () => {
    const f = useFixture()
    const open = (attendees: string[]) =>
      f.ok(recommendSession({ attendees }), BUILT, { owner: attendees[0]! })
    const hers = await open(['bruno', 'teo'])
    await jobsAfterRestart(f)
    await open(['iara', 'teo'])
    expect(await jobsAfterRestart(f)).toBe(0)
    await f.ok(
      castVotes({
        session: hers.session.id,
        person: 'bruno',
        version: 1,
        votes: [{ film: hers.films[0]!.id, vote: 'no' }],
      }),
      BUILT,
      { owner: 'bruno' },
    )
    await madeBehind(f)
  },
)

test.skipIf(keepsNone)('a change to a Casa leaves it kept', async () => {
  const f = useFixture()
  await jobsAfterRestart(f)
  await f.ok(createHousehold({ name: 'Nova' }), BUILT, { owner: 'bruno' })
  expect(await jobsAfterRestart(f)).toBe(0)
})

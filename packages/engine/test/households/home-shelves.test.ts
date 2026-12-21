import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  accountShelves,
  castVotes,
  choiceSettingsSet,
  makeEngine,
  recommendSession,
  tvPosition,
  watchlistAdd,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { viewingFixture } from './support.ts'

// The home's shelves (#2632): one computation per Pessoa while her taste
// data stays the same, shared by the loads that ask meanwhile.

const homeEngine = (vars: ReturnType<typeof useFixture>['vars']) => {
  const engine = makeEngine(vars)
  onTestFinished(() => engine.dispose())
  let computed = 0
  const load = async (person: string) => {
    const outcome = await engine.run(accountShelves(person), {
      owner: person,
      onTiming: (name) => {
        if (name === 'finderFilms') computed += 1
      },
    })
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return outcome.output
  }
  return { engine, load, computed: () => computed }
}

test('two home loads at once for one Pessoa run one computation', async () => {
  const f = useFixture()
  const home = homeEngine(f.vars)
  const [first, second] = await Promise.all([
    home.load('bruno'),
    home.load('bruno'),
  ])
  expect(second).toEqual(first)
  expect(home.computed()).toBe(1)
})

test('a reload costs no computation, a playback position neither, and a new watchlist film does', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const home = homeEngine(f.vars)
  const before = await home.load('bruno')
  await home.load('bruno')
  expect(home.computed()).toBe(1)
  const played = await home.engine.run(
    tvPosition(token, ['bruno'], film, 500, [0]),
  )
  expect(played.exitCode).toBe(0)
  expect(await home.load('bruno')).toEqual(before)
  expect(home.computed()).toBe(1)
  const added = await home.engine.run(
    watchlistAdd({ person: 'bruno', film: 'tt9000303', addedBy: 'bruno' }),
    { owner: 'bruno' },
  )
  expect(added.exitCode).toBe(0)
  await home.load('bruno')
  expect(home.computed()).toBe(2)
})

test('a Session of others costs no computation, and each change in hers does', async () => {
  const home = homeEngine(useFixture().vars)
  const open = async (attendees: string[]) => {
    const [owner = ''] = attendees
    const outcome = await home.engine.run(recommendSession({ attendees }), {
      owner,
    })
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    const { session, films } = outcome.output
    return { owner, session: session.id, film: films[0]!.id }
  }
  const swipeNo = async (on: Awaited<ReturnType<typeof open>>) => {
    const voted = await home.engine.run(
      castVotes({
        session: on.session,
        person: on.owner,
        version: 1,
        votes: [{ film: on.film, vote: 'no' }],
      }),
      { owner: on.owner },
    )
    expect(voted.exitCode).toBe(0)
  }
  await home.load('bruno')
  await swipeNo(await open(['iara', 'teo']))
  await home.load('bruno')
  expect(home.computed()).toBe(1)
  const hers = await open(['bruno', 'teo'])
  await home.load('bruno')
  expect(home.computed()).toBe(2)
  await swipeNo(hers)
  await home.load('bruno')
  expect(home.computed()).toBe(3)
})

test('new settings show at once, even when they land while the old shelves are computed', async () => {
  const f = useFixture()
  const home = homeEngine(f.vars)
  const [before, saved] = await Promise.all([
    home.load('bruno'),
    home.engine.run(
      choiceSettingsSet({
        person: 'bruno',
        settings: { film: { min_rating: 9 } },
      }),
      { owner: 'bruno' },
    ),
  ])
  expect(saved.exitCode).toBe(0)
  const after = await home.load('bruno')
  expect(after).not.toEqual(before)
  expect(after).toEqual(await homeEngine(f.vars).load('bruno'))
})

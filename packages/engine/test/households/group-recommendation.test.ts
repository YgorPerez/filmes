import { expect, test } from 'vite-plus/test'
import {
  groupRecommendation,
  type GroupRecommendationRequest,
  makeEngine,
  personVeto,
  tvPosition,
  watchlistAdd,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { viewingFixture } from './support.ts'

// What a group's Explorar lists (Falha 134): the VPS took some 4 s to make it, and made it again for each opening. A
// list made again is another object, so the same one says nothing was computed.

const GROUP = {
  attendees: ['bruno', 'iara'],
  kind: 'film',
  unseen: true,
} as const

const groupOf = (vars: Parameters<typeof makeEngine>[0]) => {
  const engine = makeEngine(vars)
  const list = async (request: GroupRecommendationRequest = GROUP) => {
    const outcome = await engine.run(groupRecommendation(request))
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return outcome.output
  }
  return { engine, list }
}

test('two who ask at once share one computation, and the next opening takes it', async () => {
  const { engine, list } = groupOf(useFixture().vars)
  const [first, second] = await Promise.all([list(), list()])
  expect(first.films.length).toBeGreaterThan(0)
  expect(second).toBe(first)
  expect(await list()).toBe(first)
  await engine.dispose()
})

test('a playback position leaves the list, and other filters or another group have their own', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const { engine, list } = groupOf(f.vars)
  const first = await list()
  const played = await engine.run(tvPosition(token, ['bruno'], film, 500, [0]))
  expect(played.exitCode).toBe(0)
  expect(await list()).toBe(first)
  expect(await list({ ...GROUP, unseen: false })).not.toBe(first)
  expect(await list({ ...GROUP, attendees: ['bruno', 'teo'] })).not.toBe(first)
  await engine.dispose()
})

test('a Veto of any of them takes the film off at once, and a change of a list makes it again', async () => {
  const { engine, list } = groupOf(useFixture().vars)
  const first = await list()
  const film = first.films[0]!.id
  const vetoed = await engine.run(
    personVeto({ person: 'iara', target: film, text: 'não vejo este' }),
    { owner: 'iara' },
  )
  expect(vetoed.exitCode).toBe(0)
  const after = await list()
  expect(after.films.map(({ id }) => id)).not.toContain(film)
  const added = await engine.run(
    watchlistAdd({ person: 'bruno', film: 'tt9000303', addedBy: 'bruno' }),
    { owner: 'bruno' },
  )
  expect(added.exitCode).toBe(0)
  expect(await list()).not.toBe(after)
  await engine.dispose()
})

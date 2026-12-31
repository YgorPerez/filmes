import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type AdminJobs,
  groupRecommendation,
  type GroupRecommendationRequest,
  makeAdminJobs,
  makeEngine,
  personVeto,
  prepareGroupRecommendation,
  tvPosition,
  tvSession,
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

const groupOf = (
  vars: Parameters<typeof makeEngine>[0],
  options?: Pick<AdminJobs, 'group'>,
) => {
  const engine = makeEngine(vars, options)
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

/** A group whose lists made ahead come from the worker thread, as in the app,
 * each waiting for `gate`. */
const workerGroup = (vars: Parameters<typeof makeEngine>[0]) => {
  const jobs = makeAdminJobs(vars)
  const state = { gate: Promise.resolve(), asked: 0, ended: 0 }
  const group = groupOf(vars, {
    group: async (request) => {
      state.asked += 1
      await state.gate
      const made = await jobs.group(request)
      state.ended += 1
      return made
    },
  })
  onTestFinished(async () => {
    await group.engine.dispose()
    await jobs.dispose()
  })
  return {
    ...group,
    state,
    prepare: async () => {
      const outcome = await group.engine.run(prepareGroupRecommendation(GROUP))
      expect(outcome.exitCode).toBe(0)
    },
  }
}

test('the list made ahead answers the first opening, whoever is named first', async () => {
  const { vars } = useFixture()
  const { list, prepare, state } = workerGroup(vars)
  await prepare()
  await vi.waitFor(() => expect(state.ended).toBe(1), 20_000)
  const first = await list({ ...GROUP, attendees: ['iara', 'bruno'] })
  expect(await list()).toBe(first)
  // One is there already.
  await prepare()
  expect(state.asked).toBe(1)
  // What the worker made is what the call makes.
  const alone = groupOf(vars)
  expect(first).toEqual(await alone.list())
  await alone.engine.dispose()
})

test('the Sessão just opened leaves the list, which is made again behind', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const { engine, list, prepare, state } = workerGroup(f.vars)
  await prepare()
  await vi.waitFor(() => expect(state.ended).toBe(1), 20_000)
  const first = await list()
  const opened = await engine.run(tvSession(token, GROUP.attendees))
  expect(opened.exitCode).toBe(0)

  const { promise, resolve } = Promise.withResolvers<void>()
  state.gate = promise
  expect(await list()).toBe(first)
  expect(await list()).toBe(first)
  await vi.waitFor(() => expect(state.asked).toBe(2))
  resolve()
  await vi.waitFor(async () => expect(await list()).not.toBe(first), 20_000)
  // The new one knows of the Sessão.
  await list()
  expect(state.asked).toBe(2)
})

test('who opens Explorar before the list made ahead is ready does not wait for it', async () => {
  const { list, prepare, state } = workerGroup(useFixture().vars)
  const { promise, resolve } = Promise.withResolvers<void>()
  state.gate = promise
  await prepare()
  await vi.waitFor(() => expect(state.asked).toBe(1))
  expect((await list()).films.length).toBeGreaterThan(0)
  expect(state.ended).toBe(0)
  resolve()
})

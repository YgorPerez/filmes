import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  groupJob,
  type GroupRecommendationRequest,
  makeEngine,
} from '@filmes/engine'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { pairedDevice } from '../../test/finder'

// A group's Explorar, made before anyone opens it (Falha 134). What the engine keeps and until when:
// `packages/engine/test/households/group-recommendation.test.ts`.

/** A TV whose lists made ahead have one film only, so the answer tells
 * whether it was one of those. */
async function aheadDevice(f: Fixture) {
  const worker = makeEngine(f.vars)
  onTestFinished(() => worker.dispose())
  /** The lists made. */
  const made: GroupRecommendationRequest[] = []
  const device = await pairedDevice(f, {
    group: async (request) => {
      const job = await worker.run(groupJob(request))
      made.push(request)
      if (job.exitCode !== 0) return job
      const { recommendation } = job.output
      return {
        ...job,
        output: {
          ...job.output,
          recommendation: {
            ...recommendation,
            films: recommendation.films.slice(0, 1),
          },
        },
      }
    },
  })
  const listed = async (filters: object) => {
    const response = await device.explore(filters)
    expect(response.status).toBe(200)
    return ((await response.json()) as { films: unknown[] }).films.length
  }
  return { ...device, made, listed }
}

test('the first Explorar of a group takes the list made while the TV asked who watches', async () => {
  const { api, deviceToken, made, listed } = await aheadDevice(useFixture())
  const attendees = ['bruno', 'iara']
  const prepare = { attendees, chooser: 'bruno' }
  expect((await api('sessao', deviceToken, { prepare })).status).toBe(200)
  await vi.waitFor(() => expect(made).toHaveLength(1), 20_000)
  const opened = await api('sessao', deviceToken, {
    attendees,
    chooser: 'bruno',
  })
  expect(opened.status).toBe(200)
  // Asked once: a list made by the call would have them all.
  expect(await listed({ grupo: 'iara' })).toBe(1)
  // Other filters are not made ahead.
  expect(await listed({ grupo: 'iara', visto: 'todos' })).toBeGreaterThan(1)
})

test('a group opened without a picker has the list made then', async () => {
  const { api, deviceToken, made, listed } = await aheadDevice(useFixture())
  await api('sessao', deviceToken, { attendees: ['iara', 'bruno'] })
  await vi.waitFor(() => expect(made).toHaveLength(1), 20_000)
  await vi.waitFor(
    async () => expect(await listed({ grupo: 'iara' })).toBe(1),
    20_000,
  )
})

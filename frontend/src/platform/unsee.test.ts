import { expect, onTestFinished, test } from 'vite-plus/test'
import { filmPage, makeEngine, personSeen } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { makeUnseenSends, type Schedule } from './unsee'

// Não vi's "Desfazer" (#2029): the engine holds what left her file in the DataStore until its due time, so any process
// undoes it, and the app's timer sends it to Trakt once due. The rules of what leaves and what goes to Trakt are the
// engine's (packages/engine/test/people/unsee.test.ts). The time is a hand-run schedule here, never a timer.

const bruno = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.com',
  admin: false,
}
/** A Volta do Mar: a film Bruno never saw. */
const FILM = 'tt9000403'

/** A process of the app: its engine over the fixture and the sends its schedule holds. */
function processOver(fixture: Fixture, undoMs: number) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const due: number[] = []
  const sends: Array<() => void> = []
  const schedule: Schedule = (send, ms) => {
    due.push(ms)
    sends.push(send)
    return () => undefined
  }
  const seen = async () => {
    const page = await engine.run(filmPage({ id: FILM, viewer: 'bruno' }))
    if (page.exitCode !== 0) throw new Error(JSON.stringify(page.output))
    return page.output.viewer?.seen !== null
  }
  return {
    holds: makeUnseenSends(engine, { undoMs, schedule }),
    due,
    seen,
  }
}

/** Bruno, who rated the film in the app. */
const rated = (fixture: Fixture) =>
  fixture.ok(
    personSeen({ person: 'bruno', film: FILM, rating: '6/10', source: 'x' }),
  )

test('Desfazer within the time brings the film back as seen', async () => {
  const fixture = useFixture()
  await rated(fixture)
  const { holds, seen } = processOver(fixture, 60_000)

  expect((await holds.unsee(bruno, FILM)).exitCode).toBe(0)
  expect(await seen()).toBe(false)
  expect(await holds.restore(bruno, FILM)).toBe('restored')
  expect(await seen()).toBe(true)
})

test('once the time ran out, Desfazer is too late and the film stays not seen', async () => {
  const fixture = useFixture()
  await rated(fixture)
  const { holds, seen } = processOver(fixture, 0)

  await holds.unsee(bruno, FILM)

  expect(await holds.restore(bruno, FILM)).toBe('expired')
  expect(await seen()).toBe(false)
})

test('the other container of a blue-green switch can undo it', async () => {
  const fixture = useFixture()
  await rated(fixture)
  const blue = processOver(fixture, 60_000)
  const green = processOver(fixture, 60_000)

  await blue.holds.unsee(bruno, FILM)

  expect(await green.holds.restore(bruno, FILM)).toBe('restored')
  expect(await green.seen()).toBe(true)
})

test('a Não vi schedules its send for its due time, and a new process picks up a waiting one', async () => {
  const fixture = useFixture()
  await rated(fixture)
  const blue = processOver(fixture, 60_000)
  const green = processOver(fixture, 60_000)

  await blue.holds.unsee(bruno, FILM)
  await green.holds.start()

  for (const { due } of [blue, green]) {
    expect(due).toHaveLength(1)
    expect(due[0]).toBeGreaterThan(50_000)
    expect(due[0]).toBeLessThanOrEqual(60_000)
  }
})

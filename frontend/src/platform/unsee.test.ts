import { expect, onTestFinished, test } from 'vite-plus/test'
import { filmPage, makeEngine, personSeen } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { makeUnseer, type Schedule } from './unsee'

// Não vi's "Desfazer" (#2029) holds what left her file until its time runs out; the rules of what leaves are the
// engine's (packages/engine/test/people/unsee.test.ts). The time is a hand-run schedule here, never a timer.

const bruno = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.com',
  admin: false,
}
/** A Volta do Mar: a film Bruno never saw. */
const FILM = 'tt9000403'

/** Bruno, who rated the film in the app; the schedule's sends run only when the test runs them. */
async function unseerOver(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  await fixture.ok(
    personSeen({ person: 'bruno', film: FILM, rating: '6/10', source: 'x' }),
  )
  const due = new Set<() => void>()
  const schedule: Schedule = (send) => {
    due.add(send)
    return () => due.delete(send)
  }
  const seen = async () => {
    const page = await engine.run(filmPage({ id: FILM, viewer: 'bruno' }))
    if (page.exitCode !== 0) throw new Error(JSON.stringify(page.output))
    return page.output.viewer?.seen !== null
  }
  return { unseer: makeUnseer(engine, schedule), due, seen }
}

test('Desfazer within the time brings the film back as seen', async () => {
  const { unseer, seen } = await unseerOver(useFixture())

  expect((await unseer.unsee(bruno, FILM)).exitCode).toBe(0)
  expect(await seen()).toBe(false)
  expect(await unseer.restore(bruno, FILM)).toBe('restored')
  expect(await seen()).toBe(true)
})

test('once the time ran out, Desfazer is too late and the film stays not seen', async () => {
  const { unseer, due, seen } = await unseerOver(useFixture())

  await unseer.unsee(bruno, FILM)
  for (const send of due) send()

  expect(await unseer.restore(bruno, FILM)).toBe('expired')
  expect(await seen()).toBe(false)
})

import { expect, test } from 'vite-plus/test'
import {
  votingReport,
  castVotesNow,
  confirmTonight,
  personCreate,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { open } from './shared-device.ts'
async function attendees(fixture: ReturnType<typeof useFixture>) {
  return [
    'bruno',
    'iara',
    'teo',
    (await fixture.ok(personCreate({ name: 'Lia' }))).person,
    (await fixture.ok(personCreate({ name: 'Bia' }))).person,
  ]
}
test('shared voting counts starts once, including interruptions, until they age out', async () => {
  const fixture = useFixture()
  const group = await attendees(fixture)
  await (await open(fixture)).send('bruno', 'start')
  const mixed = await open(fixture, group)
  await mixed.send('bruno', 'start')
  await mixed.send('iara', undefined, mixed.ids[0], 'yes')
  const { send, ids } = await open(fixture, group)
  await send('bruno', 'start')
  await send('bruno', 'answer', ids[0], 'yes')
  expect(await fixture.ok(votingReport)).toEqual({
    through: '2026-11-20',
    days: 30,
    starts: 1,
    firstPassMatches: 0,
    firstPassPercent: 0,
    matches: 0,
    pending: 1,
    abandoned: 0,
    completed: 0,
    exhausted: 0,
    exhaustionByTurn: {},
    automaticRepeats: 0,
    explicitRetries: 0,
    meanChoiceMs: null,
  })
  expect(
    await fixture.ok(votingReport, { FILMES_HOJE: '2026-11-22' }),
  ).toMatchObject({ abandoned: 1, pending: 0 })
  expect(
    await fixture.ok(votingReport, { FILMES_HOJE: '2026-12-20' }),
  ).toMatchObject({ starts: 0, firstPassPercent: null })
})

test('eight first-pass matches among ten starts include a pending choice', async () => {
  const fixture = useFixture()
  const group = await attendees(fixture)
  const interrupted = await open(fixture, group)
  await fixture.ok(
    castVotesNow({
      session: interrupted.session,
      person: 'bruno',
      shared: 'start',
      votes: [],
    }),
    { FILMES_HOJE: '2026-11-18' },
  )
  async function handoff(size: number) {
    const voting = await open(fixture, group)
    const { send, ids } = voting
    await send('bruno', 'start')
    for (const film of ids.slice(0, size))
      await send('bruno', 'answer', film, 'yes')
    await send('bruno', 'pass', ids[size])
    return voting
  }
  async function lastTurn(size: number) {
    const voting = await handoff(size)
    const { send, ids } = voting
    for (const person of group.slice(1, -1)) {
      await send(person, 'begin', ids[0])
      for (const film of ids.slice(0, size))
        await send(person, 'answer', film, 'yes')
    }
    await send(group[4]!, 'begin', ids[0])
    await send(group[4]!, 'answer', ids[0], 'yes')
    return voting
  }
  for (let i = 0; i < 7; i++) await lastTurn(1)
  const { send, session, ids } = await lastTurn(2)
  expect(await fixture.ok(votingReport)).toMatchObject({
    firstPassMatches: 8,
    matches: 8,
    pending: 1,
  })
  await send(group[4]!, 'answer', ids[1], 'yes')
  const lost = await handoff(1)
  await lost.send('iara', 'begin', lost.ids[0])
  await lost.send('iara', 'answer', lost.ids[0], 'no')
  expect(await fixture.ok(votingReport)).toEqual({
    through: '2026-11-20',
    days: 30,
    starts: 10,
    firstPassMatches: 8,
    firstPassPercent: 80,
    matches: 9,
    pending: 1,
    abandoned: 1,
    completed: 7,
    exhausted: 1,
    exhaustionByTurn: { 2: 1 },
    automaticRepeats: 0,
    explicitRetries: 0,
    meanChoiceMs: expect.any(Number),
  })

  await fixture.ok(confirmTonight({ session, film: ids[0]! }), undefined, {
    owner: 'bruno',
  })
  expect(await fixture.ok(votingReport)).toMatchObject({
    completed: 8,
    pending: 0,
    firstPassPercent: 80,
  })
})

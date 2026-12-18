import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  castVotes,
  pairTv,
  recommendSession,
  tvSession,
  tvSessionRead,
  tvSessions,
  type EngineServices,
  type Run,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The Sessões of a Casa on its TV and phone (#2156, map #2146): the device
// reads any open Sessão of its Casa, whoever opened it, and never another.

const CASA = 'casa-do-bruno'
const asBruno = <A, E>(
  fixture: Fixture,
  action: Effect.Effect<A, E, EngineServices | Run>,
) => fixture.ok(action, undefined, { owner: 'bruno' })
const refuses = async (outcome: Promise<{ exitCode: number }>) =>
  expect((await outcome).exitCode).not.toBe(0)

test('Finder TV: reads its own Sessão and one the web opened for the Casa, and only its own is its to confirm', async () => {
  const f = useFixture()
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const own = await f.ok(tvSession(token, ['iara', 'teo']))
  const web = await asBruno(
    f,
    recommendSession({ attendees: ['bruno', 'iara'], household: CASA }),
  )
  const read = await f.ok(tvSessionRead(token, own.session))
  expect(read.mine).toBe(true)
  expect(read.billboard.session).toBe(own.session)
  expect(read.billboard.films.map((film) => film.id)).toEqual(
    own.films.map((film) => film.id),
  )
  const other = await f.ok(tvSessionRead(token, web.session.id))
  expect(other.mine).toBe(false)
  // Bruno looks at the web Sessão as its Dono: the TV names nobody "Você".
  expect(other.billboard.attendees.map((p) => p.label)).toEqual([
    'Bruno',
    'Iara',
  ])
  const { sessions } = await f.ok(tvSessions(token))
  expect(sessions.map((s) => s.id).toSorted()).toEqual(
    [own.session, web.session.id].toSorted(),
  )
})

test('Finder TV: a Sessão outside its Casa is not its to read, nor to list', async () => {
  const f = useFixture()
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const elsewhere = await asBruno(
    f,
    recommendSession({ attendees: ['bruno', 'iara'] }),
  )
  await refuses(f.run(tvSessionRead(token, elsewhere.session.id)))
  await refuses(
    f.run(tvSessionRead('casa-do-bruno.nope', elsewhere.session.id)),
  )
  const { sessions } = await f.ok(tvSessions(token))
  expect(sessions.map((s) => s.id)).not.toContain(elsewhere.session.id)
})

test('Finder TV: the Sessão it reads follows the Votos, with who still has to vote', async () => {
  const f = useFixture()
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const { session, films } = await f.ok(tvSession(token, ['iara', 'teo']))
  const first = films[0]!.id
  await asBruno(
    f,
    castVotes({
      session,
      person: 'iara',
      version: 1,
      votes: [{ film: first, vote: 'no' }],
    }),
  )
  const read = await f.ok(tvSessionRead(token, session))
  expect(read.waiting).toEqual(['teo'])
})

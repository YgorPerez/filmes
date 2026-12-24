import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  castVotes,
  castVotesNow,
  sessionVotesOf,
  tvVote,
  pairTv,
  recommendSession,
  tvSeeds,
  tvSession,
  tvSessionRead,
  tvSessions,
  tvTonight,
  type EngineServices,
  type Run,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { watch } from '../social/watch.ts'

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
  expect(sessions).toHaveLength(2)
  // Each says who is in it, and its film only once confirmed (#2822).
  const lines = (list: typeof sessions) =>
    new Map(list.map((s) => [s.id, [s.people, s.filmTitle]]))
  expect(lines(sessions)).toEqual(
    new Map([
      [own.session, [['Iara', 'Teo'], undefined]],
      [web.session.id, [['Bruno', 'Iara'], undefined]],
    ]),
  )
  const film = own.films[0]!.id
  await f.ok(tvTonight(token, own.session, film))
  const after = lines((await f.ok(tvSessions(token))).sessions)
  const { billboard } = await f.ok(tvSessionRead(token, own.session))
  expect(after.get(own.session)).toEqual([
    ['Iara', 'Teo'],
    billboard.tonight?.title,
  ])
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
  const recent = await f.ok(tvSessions(token, true))
  expect(recent.sessions.map((s) => s.id)).not.toContain(elsewhere.session.id)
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

test('Finder TV: votes for a Presente of its Casa on the current list, and reads her standing Votos (#2172)', async () => {
  const f = useFixture()
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const { session, films } = await f.ok(tvSession(token, ['iara', 'teo']))
  const [first, second] = films.map((film) => film.id)
  const cast = await f.ok(
    tvVote(token, session, 'iara', [{ film: second!, vote: 'yes' }]),
  )
  expect(cast.match).toBeNull()
  const read = await f.ok(tvSessionRead(token, session, 'iara'))
  expect(read.waiting).toEqual(['teo'])
  expect(read.votes).toEqual({ [second!]: 'yes' })
  expect(read.canVote).toBe(true)
  expect((await f.ok(tvSessionRead(token, session))).canVote).toBe(false)
  // Bruno is a member, but not a Presente: not his to vote here.
  await refuses(
    f.run(tvVote(token, session, 'bruno', [{ film: first!, vote: 'yes' }])),
  )
  expect((await f.ok(tvSessionRead(token, session, 'bruno'))).canVote).toBe(
    false,
  )
})

test('Her Conta votes in a Sessão she is in, on its current list (#2172)', async () => {
  const f = useFixture()
  const opened = await asBruno(
    f,
    recommendSession({ attendees: ['bruno', 'iara'] }),
  )
  const film = opened.films[0]!.id
  await asBruno(
    f,
    castVotesNow({
      session: opened.session.id,
      person: 'bruno',
      votes: [{ film, vote: 'yes' }],
    }),
  )
  expect(await asBruno(f, sessionVotesOf(opened.session.id, 'bruno'))).toEqual({
    [film]: 'yes',
  })
})

test('the tiles of Parecido com read only what the Casa may see of each one', async () => {
  const f = useFixture()
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const film = 'tt9000102'
  const tiles = async (more: { film?: string; attendees?: string[] } = {}) =>
    (await f.ok(tvSeeds(token, { attendees: ['iara'], ...more }))).tiles
  const before = await tiles()
  const like = await tiles({ film: 'tt9000101' })

  await f.ok(
    watch('iara', { film, watched: '2026-11-01', rating: 10, private: true }),
  )
  expect(await tiles()).toEqual(before)
  expect(await tiles({ film: 'tt9000101' })).toEqual(like)

  await f.ok(watch('bruno', { film, watched: '2026-11-02', rating: 10 }))
  const theirs = await tiles({ attendees: ['iara', 'bruno'] })
  expect(theirs.find(({ id }) => id === film)).toMatchObject({
    newToThem: false,
  })
})

// Everything watched on the public side (#1677, map #1676): the Perfil's
// "Já viu", with the Sessão picks, through the visibility rule and her
// switch. The Feed reads the Histórico since #1746 (feed.test.ts).

import { expect, test } from 'vite-plus/test'
import {
  block,
  confirmTonight,
  feed,
  follow,
  personCreate,
  personRate,
  profileWatched,
  publicProfile,
  recommendSession,
  recordFeedback,
  setProfilePublic,
  setShowHistory,
  signIn,
  watchedMark,
  type RunOptions,
} from '../../src/index.ts'
import { watch } from './watch.ts'
import { useFixture, type Fixture } from '../fixture.ts'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

const on = (day: string) => ({ FILMES_HOJE: day })

/** Ana follows Beto, who rated two films on Dar notas, saw a third without
 * a Nota, and gave one public and one "só eu" Nota on the film page (once
 * Diário entries, #1744: in the Já viu like any watch). */
const setUp = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [{ film: 'tt9000101', rating: 9 }],
    }),
    on('2026-11-10'),
    beto.as,
  )
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [{ film: 'tt9000201', rating: 6 }],
      seen: ['tt9000301'],
    }),
    on('2026-11-12'),
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000401', rating: 8 }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000501', rating: 2, private: true }),
    {},
    beto.as,
  )
  return { ana, beto }
}

const films = (marks: readonly { film: string }[]) => marks.map((m) => m.film)

test('the Perfil shows the same Já viu, counts it, and one film of it opens', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  const profile = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'ana' }),
  )

  expect(films(page.films)).toEqual([
    'tt9000401',
    'tt9000201',
    'tt9000301',
    'tt9000101',
  ])
  expect(page.total).toBe(4)
  expect(profile.counts.watched).toBe(4)
  expect(profile.showHistory).toBeUndefined()
  expect(
    await fixture.ok(
      watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
    ),
  ).toMatchObject({ film: 'tt9000101', rating: 9, nights: [] })
  expect(
    await codeOf(
      fixture.run(
        watchedMark({ handle: 'beto', film: 'tt9000501', viewer: 'ana' }),
      ),
    ),
  ).toBe('not_found')
})

test('the Perfil pages by the next key without repeating a film', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const first = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: null, limit: 2 }),
  )
  const second = await fixture.ok(
    profileWatched({
      handle: 'beto',
      viewer: null,
      limit: 2,
      ...(first.next !== null && { after: first.next }),
    }),
  )

  expect(films(first.films)).toEqual(['tt9000401', 'tt9000201'])
  expect(films(second.films)).toEqual(['tt9000301', 'tt9000101'])
  expect(second.next).toBeNull()
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: null, limit: 0 })),
    ),
  ).toBe('invalid_usage')
})

test("a told Sessão's film is in her Já viu with the night", async () => {
  const fixture = useFixture()
  await setUp(fixture)
  await signUp(fixture, 'caio', 'Caio')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto', 'caio'], count: 3 }),
    on('2026-11-15'),
    { owner: 'beto', account: null },
  )
  const film = opened.films[0]!.id
  await fixture.ok(
    recordFeedback({ session: opened.session.id, film, ratings: ['beto=4'] }),
    on('2026-11-16'),
    { owner: 'beto', account: null },
  )

  const perfil = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )

  expect(perfil.films.find((f) => f.film === film)).toMatchObject({
    nights: ['2026-11-15'],
    recorded: null,
  })
})

test('the confirmed Hoje é este of an open Sessão is in her Já viu too', async () => {
  const fixture = useFixture()
  await setUp(fixture)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto'], count: 3 }),
    on('2026-11-18'),
    { owner: 'beto', account: null },
  )
  const film = opened.films[1]!.id
  await fixture.ok(
    confirmTonight({ session: opened.session.id, film }),
    on('2026-11-18'),
    { owner: 'beto', account: null },
  )

  const perfil = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )

  expect(perfil.films.find((f) => f.film === film)).toMatchObject({
    nights: ['2026-11-18'],
    rating: null,
  })
})

test('her switch off hides her whole Histórico, the Diário too; only her Conta turns it', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto'], count: 3 }),
    {},
    { owner: 'beto', account: null },
  )
  await fixture.ok(
    recordFeedback({ session: opened.session.id, film: opened.films[0]!.id }),
    {},
    { owner: 'beto', account: null },
  )

  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
  expect(
    await fixture.run(
      setShowHistory({ person: 'lia', show: false }),
      {},
      ana.as,
    ),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage', reason: 'not_self' } },
  })
  const off = await fixture.ok(
    setShowHistory({ person: 'beto', show: false }),
    {},
    beto.as,
  )

  expect(off).toEqual({ person: 'beto', show: false, new: true })
  expect(
    (await fixture.ok(feed({ viewer: 'ana' }))).items.map((item) => item.kind),
  ).toEqual([])
  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  expect(page).toEqual({ films: [], total: 0, next: null })
  const own = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'beto' }),
  )
  expect(own.showHistory).toBe(false)
  expect(own.counts.watched).toBe(0)
  expect(own.counts.history).toBeGreaterThan(0)
  expect(
    (await fixture.ok(publicProfile({ handle: 'beto', viewer: 'ana' }))).counts
      .history,
  ).toBe(0)

  await fixture.ok(setShowHistory({ person: 'beto', show: true }), {}, beto.as)
  expect(
    (await fixture.ok(feed({ viewer: 'ana' }))).items.length,
  ).toBeGreaterThan(1)
})

test('a closed Perfil and a Bloqueio keep her marks out', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  expect((await fixture.ok(feed({ viewer: 'ana' }))).items).toEqual([])
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: 'ana' })),
    ),
  ).toBe('not_found')

  await fixture.ok(
    setProfilePublic({ person: 'beto', public: true }),
    {},
    beto.as,
  )
  await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
  expect((await fixture.ok(feed({ viewer: 'ana' }))).items).toEqual([])
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: 'ana' })),
    ),
  ).toBe('not_found')
})

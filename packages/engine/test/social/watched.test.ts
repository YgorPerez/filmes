// Everything watched on the public side (#1677, map #1676): the Sessão picks
// on the Feed's timeline, the undated marks in "Também viram" and the
// Perfil's "Já viu", each through the visibility rule and her switch.

import { expect, test } from 'vite-plus/test'
import {
  block,
  confirmTonight,
  diaryAdd,
  feed,
  feedWatched,
  follow,
  personCreate,
  personRate,
  profileWatched,
  publicProfile,
  recommendSession,
  recordFeedback,
  setProfilePublic,
  setShowWatched,
  signIn,
  watchedMark,
  type RunOptions,
} from '../../src/index.ts'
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
 * a Nota, wrote one public and one private Diário entry. */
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
  await fixture.ok(diaryAdd({ film: 'tt9000401', rating: 8 }), {}, beto.as)
  await fixture.ok(
    diaryAdd({ film: 'tt9000501', rating: 2, visibility: 'private' }),
    {},
    beto.as,
  )
  return { ana, beto }
}

const films = (marks: readonly { film: string }[]) => marks.map((m) => m.film)

test('Também viram has her undated marks, newest first, with her Nota, and not her Diário', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const page = await fixture.ok(feedWatched({ viewer: 'ana' }))

  expect(page.next).toBeNull()
  expect(page.rows).toHaveLength(1)
  const row = page.rows[0]!
  expect(row.person).toEqual({ handle: 'beto', name: 'Beto' })
  expect(row.total).toBe(3)
  expect(row.films.map((f) => [f.film, f.rating, f.recorded])).toEqual([
    ['tt9000201', 6, '2026-11-12'],
    ['tt9000301', null, '2026-11-12'],
    ['tt9000101', 9, '2026-11-10'],
  ])
  expect(row.films[0]).toMatchObject({ kind: 'film', nights: [] })
})

test('the Perfil shows the same Já viu, counts it, and one film of it opens', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  const profile = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'ana' }),
  )

  expect(films(page.films)).toEqual(['tt9000201', 'tt9000301', 'tt9000101'])
  expect(page.total).toBe(3)
  expect(profile.counts.watched).toBe(3)
  expect(profile.showWatched).toBeUndefined()
  expect(
    await fixture.ok(
      watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
    ),
  ).toMatchObject({ film: 'tt9000101', rating: 9, nights: [] })
  for (const film of ['tt9000401', 'tt9000501'])
    expect(
      await codeOf(
        fixture.run(watchedMark({ handle: 'beto', film, viewer: 'ana' })),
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

  expect(films(first.films)).toEqual(['tt9000201', 'tt9000301'])
  expect(films(second.films)).toEqual(['tt9000101'])
  expect(second.next).toBeNull()
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: null, limit: 0 })),
    ),
  ).toBe('invalid_usage')
})

test('a told Sessão is a pick on its day, with her Nota that night, naming no other Presente', async () => {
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

  const page = await fixture.ok(feed({ viewer: 'ana' }))
  const watched = await fixture.ok(feedWatched({ viewer: 'ana' }))
  const perfil = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )

  const picks = page.items.filter((item) => item.kind === 'session')
  expect(picks).toEqual([
    {
      kind: 'session',
      at: '2026-11-15',
      person: { handle: 'beto', name: 'Beto' },
      pick: {
        id: expect.stringMatching(/^[0-9a-f]{16}$/),
        film,
        title: expect.any(String),
        year: expect.any(Number),
        kind: 'film',
        day: '2026-11-15',
        rating: 8,
      },
    },
  ])
  expect(JSON.stringify(picks)).not.toContain('caio')
  expect(films(watched.rows[0]!.films)).not.toContain(film)
  expect(perfil.films.find((f) => f.film === film)).toMatchObject({
    nights: ['2026-11-15'],
    recorded: null,
  })
})

test('the confirmed Hoje é este of an open Sessão is a pick too', async () => {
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

  const page = await fixture.ok(feed({ viewer: 'ana' }))

  expect(
    page.items.flatMap((item) =>
      item.kind === 'session'
        ? [[item.pick.film, item.at, item.pick.rating]]
        : [],
    ),
  ).toEqual([[film, '2026-11-18', null]])
})

test('her switch off leaves only the Diário and Listas; only her Conta turns it', async () => {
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
      setShowWatched({ person: 'lia', show: false }),
      {},
      ana.as,
    ),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage', reason: 'not_self' } },
  })
  const off = await fixture.ok(
    setShowWatched({ person: 'beto', show: false }),
    {},
    beto.as,
  )

  expect(off).toEqual({ person: 'beto', show: false, new: true })
  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toEqual([])
  expect(
    (await fixture.ok(feed({ viewer: 'ana' }))).items.map((item) => item.kind),
  ).toEqual(['diary'])
  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  expect(page).toEqual({ films: [], total: 0, next: null })
  const own = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'beto' }),
  )
  expect(own.showWatched).toBe(false)
  expect(own.counts.watched).toBe(0)

  await fixture.ok(setShowWatched({ person: 'beto', show: true }), {}, beto.as)
  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toHaveLength(
    1,
  )
})

test('a closed Perfil and a Bloqueio keep her marks out', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toEqual([])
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
  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toEqual([])
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: 'ana' })),
    ),
  ).toBe('not_found')
})

test('nobody logged in has no Também viram, and a bad page size is invalid usage', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  expect(await fixture.ok(feedWatched({ viewer: null }))).toEqual({
    rows: [],
    next: null,
  })
  expect(
    await codeOf(fixture.run(feedWatched({ viewer: 'ana', limit: 0 }))),
  ).toBe('invalid_usage')
})

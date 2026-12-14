// Curtidas and comments on a watched mark (#1678, map #1676): one target
// per Pessoa and film, `seen:<slug>.<film>`, valid while the film is in her
// Perfil's "Já viu". A new Nota keeps the reactions; the switch off hides
// them and they come back with it. Denúncia and Oculto, the account
// deletion and "Baixar meus dados" take the new target like a Diário
// entry's.

import { expect, test } from 'vite-plus/test'
import {
  comment,
  commentRemove,
  deleteMyAccount,
  diaryAdd,
  exportMyData,
  flag,
  follow,
  heart,
  hide,
  personRate,
  publicComments,
  setShowHistory,
  signIn,
  socialCounts,
  socialTarget,
  watchedMark,
  watchedTarget,
  type RunOptions,
} from '../../src/index.ts'
import { unzipStored } from '../imports/zip.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, account: result.account, as }
}

/** `ok`, or the error's code and, when it has one, its reason. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  if (done.exitCode === 0) return 'ok'
  const { code, reason } = done.output.error
  return reason === undefined ? code : `${code}/${reason}`
}

/** Beto rated tt9000101 and tt9000201 on Dar notas and wrote a public
 * Diário entry of tt9000401; Ana follows him, Carla is an admin. */
const setUp = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  const path = `people/${carla.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [
        { film: 'tt9000101', rating: 9 },
        { film: 'tt9000201', rating: 6 },
      ],
    }),
    {},
    beto.as,
  )
  await fixture.ok(diaryAdd({ film: 'tt9000401', rating: 8 }), {}, beto.as)
  return { ana, beto, carla }
}

const MARK = watchedTarget('beto', 'tt9000101')

test('the target names the Pessoa and the film', () => {
  expect(MARK).toBe('seen:beto.tt9000101')
})

test('a watched mark takes Curtidas and comments, and its page counts them', async () => {
  const fixture = useFixture()
  const { ana, beto, carla } = await setUp(fixture)

  await fixture.ok(heart({ target: MARK }), {}, ana.as)
  await fixture.ok(heart({ target: MARK }), {}, carla.as)
  await fixture.ok(comment({ target: MARK, text: 'Que nota!' }), {}, ana.as)
  const answer = await fixture.ok(
    comment({ target: MARK, text: 'Merecia mais' }),
    {},
    beto.as,
  )

  expect(await codeOf(fixture.run(heart({ target: MARK }), {}, beto.as))).toBe(
    'invalid_usage/self_heart',
  )
  const page = await fixture.ok(
    watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
  )
  expect(page).toMatchObject({
    handle: 'beto',
    name: 'Beto',
    film: 'tt9000101',
    rating: 9,
    nights: [],
    target: MARK,
    hearts: 2,
    comments: 2,
    hearted: true,
  })
  expect(page.hidden).toBeUndefined()
  const comments = await fixture.ok(
    publicComments({ target: MARK, viewer: null }),
  )
  expect(comments.comments.map((c) => c.text)).toEqual([
    'Que nota!',
    'Merecia mais',
  ])
  // Many at once, for the Feed's posters.
  const other = watchedTarget('beto', 'tt9000201')
  expect(
    await fixture.ok(socialCounts({ targets: [MARK, other], viewer: 'ana' })),
  ).toEqual([
    { target: MARK, hearts: 2, comments: 2, hearted: true },
    { target: other, hearts: 0, comments: 0, hearted: false },
  ])
  // Beto takes a comment of Ana's out, as the author of the mark.
  const [anas] = comments.comments
  await fixture.ok(commentRemove({ id: anas!.id }), {}, beto.as)
  await fixture.ok(commentRemove({ id: answer.id }), {}, beto.as)
  expect(
    (await fixture.ok(publicComments({ target: MARK, viewer: 'ana' }))).total,
  ).toBe(0)
})

test('a film outside her Já viu takes no reaction', async () => {
  const fixture = useFixture()
  const { ana } = await setUp(fixture)

  // Her Diário's film has the entry's own reactions; a film she never saw
  // and a Pessoa nobody is have no mark.
  for (const target of [
    watchedTarget('beto', 'tt9000401'),
    watchedTarget('beto', 'tt9000301'),
    watchedTarget('ninguem', 'tt9000101'),
  ])
    expect(await codeOf(fixture.run(heart({ target }), {}, ana.as))).toBe(
      'not_found',
    )
  for (const target of ['seen:beto', 'seen:beto.tt1.x', 'seen:Beto.tt1'])
    expect(await codeOf(fixture.run(heart({ target }), {}, ana.as))).toMatch(
      /^(not_found|invalid_usage\/invalid_target)$/,
    )
  expect(
    await codeOf(
      fixture.run(
        watchedMark({ handle: 'beto', film: 'tt9000301', viewer: 'ana' }),
      ),
    ),
  ).toBe('not_found')
  expect(await fixture.ok(socialTarget('seen:ninguem.tt9000101'))).toBeNull()
})

test('a new Nota keeps the reactions; the switch off hides them until it is back', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  await fixture.ok(heart({ target: MARK }), {}, ana.as)
  await fixture.ok(comment({ target: MARK, text: 'Boa' }), {}, ana.as)

  await fixture.ok(
    personRate({ person: 'beto', ratings: [{ film: 'tt9000101', rating: 4 }] }),
    { FILMES_HOJE: '2026-11-25' },
    beto.as,
  )
  expect(
    await fixture.ok(
      watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
    ),
  ).toMatchObject({ rating: 4, hearts: 1, comments: 1 })

  await fixture.ok(setShowHistory({ person: 'beto', show: false }), {}, beto.as)
  const hidden = [
    () =>
      fixture.run(
        heart({ target: watchedTarget('beto', 'tt9000201') }),
        {},
        ana.as,
      ),
    () => fixture.run(comment({ target: MARK, text: 'De novo' }), {}, ana.as),
    () => fixture.run(socialCounts({ targets: [MARK], viewer: 'ana' })),
    () => fixture.run(publicComments({ target: MARK, viewer: 'ana' })),
    () =>
      fixture.run(
        watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
      ),
  ]
  for (const outcome of hidden)
    expect(await codeOf(outcome())).toBe('not_found')
  // Stored, for his eyes only.
  expect(
    await fixture.ok(socialCounts({ targets: [MARK], viewer: 'beto' })),
  ).toEqual([{ target: MARK, hearts: 1, comments: 1, hearted: false }])

  await fixture.ok(setShowHistory({ person: 'beto', show: true }), {}, beto.as)
  expect(
    await fixture.ok(socialCounts({ targets: [MARK], viewer: 'ana' })),
  ).toEqual([{ target: MARK, hearts: 1, comments: 1, hearted: true }])
})

test('a Denúncia reaches the admins, and an Oculto mark is gone for others', async () => {
  const fixture = useFixture()
  const { ana, beto, carla } = await setUp(fixture)

  expect(
    await codeOf(
      fixture.run(flag({ target: MARK, reason: 'spam' }), {}, beto.as),
    ),
  ).toBe('invalid_usage/self_flag')
  const flagged = await fixture.ok(
    flag({ target: MARK, reason: 'spoiler' }),
    {},
    ana.as,
  )
  expect(flagged.new).toBe(true)
  await fixture.ok(hide({ target: MARK, reason: 'Spoiler' }), {}, carla.as)

  for (const viewer of ['ana', null])
    expect(
      await codeOf(
        fixture.run(watchedMark({ handle: 'beto', film: 'tt9000101', viewer })),
      ),
    ).toBe('not_found')
  expect(await codeOf(fixture.run(heart({ target: MARK }), {}, ana.as))).toBe(
    'not_found',
  )
  for (const viewer of ['beto', 'carla'])
    expect(
      await fixture.ok(
        watchedMark({ handle: 'beto', film: 'tt9000101', viewer }),
      ),
    ).toMatchObject({ hidden: { reason: 'Spoiler' } })
})

test('her Curtidas and comments on a watched mark go in her ZIP', async () => {
  const fixture = useFixture()
  const { ana } = await setUp(fixture)
  const said = await fixture.ok(
    comment({ target: MARK, text: 'Boa' }),
    {},
    ana.as,
  )
  await fixture.ok(heart({ target: MARK }), {}, ana.as)

  const result = await fixture.ok(exportMyData({ account: ana.account }))
  const members = unzipStored(result.content)

  expect(members.has(`comments/seen/beto.tt9000101/${said.id}.md`)).toBe(true)
  expect(new TextDecoder().decode(members.get('hearts/ana.md'))).toContain(MARK)
})

test.skipIf(!onSqlite)(
  'deleting his account takes the reactions on his marks, and hers',
  async () => {
    const fixture = useFixture()
    const { ana, beto } = await setUp(fixture)
    await fixture.ok(heart({ target: MARK }), {}, ana.as)
    await fixture.ok(comment({ target: MARK, text: 'Boa' }), {}, ana.as)
    await fixture.ok(flag({ target: MARK, reason: 'spam' }), {}, ana.as)

    await fixture.ok(deleteMyAccount({ confirm: 'beto' }), {}, beto.as)

    expect(fixture.docs.read('hearts/ana.md')).not.toContain(MARK)
    expect(fixture.docs.list('comments')).toEqual([])
    expect(fixture.docs.exists('moderation/flags/000001.md')).toBe(false)
  },
)

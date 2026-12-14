import { AUTHOR, signUp } from '../data/accounts.ts'
import { describe, expect, test } from 'vite-plus/test'
import {
  block,
  blocking,
  canSee,
  comment,
  commentEdit,
  commentRemove,
  dismissFlag,
  flag,
  flagQueue,
  flags,
  follow,
  followers,
  following,
  heart,
  hide,
  history,
  historyWatch,
  listClone,
  listCreate,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  personCreate,
  personEdit,
  profileHide,
  publicComments,
  publicProfile,
  type PublicWriteup,
  publicWriteups,
  rebuild,
  reloadData,
  setProfilePublic,
  socialCounts,
  socialTarget,
  unblock,
  unheart,
  unhide,
} from '../../src/index.ts'
import { legacyEntry, watch } from './watch.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  if (done.exitCode === 0) return 'ok'
  const { code, reason } = done.output.error
  return reason === undefined ? code : `${code}/${reason}`
}

// Moderation

// Moderação (#603, map #459): a Bloqueio works both ways and drops the
// follows between the two; a Denúncia goes to the admins; an admin hides
// an item (Oculto), which then shows to its author, with a notice, and to
// the admins only.

/** A new Conta and her own Pessoa. */

/** A Conta whose Pessoa is an admin (`admin: true` in her file). */
const signUpAdmin = async (fixture: Fixture, sub: string, name: string) => {
  const user = await signUp(fixture, sub, name)
  const path = `people/${user.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  return user
}

/** `ok`, or the error's code and reason. */

const handles = (page: { people: readonly { handle: string }[] }) =>
  page.people.map((p) => p.handle)

describe('block', () => {
  test('a block hides both ways and drops the follows between the two', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'ana' }), {}, beto.as)
    await fixture.ok(follow({ handle: 'carla' }), {}, beto.as)

    const blocked = await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

    expect(blocked).toEqual({ handle: 'beto', blocked: true, new: true })
    expect(fixture.docs.read('blocks/ana.md')).toContain('beto')
    // Neither sees the other.
    for (const [viewer, handle] of [
      ['ana', 'beto'],
      ['beto', 'ana'],
    ] as const)
      expect(await codeOf(fixture.run(publicProfile({ handle, viewer })))).toBe(
        'not_found',
      )
    const item = { visibility: 'public', hidden: false } as const
    expect(await fixture.ok(canSee('beto', { ...item, owner: 'ana' }))).toBe(
      false,
    )
    expect(await fixture.ok(canSee('ana', { ...item, owner: 'beto' }))).toBe(
      false,
    )
    // The follows both ways are gone; Beto's other follow stays.
    expect(fixture.docs.read('follows/ana.md')).not.toContain('beto')
    expect(fixture.docs.read('follows/beto.md')).not.toContain('ana')
    expect(
      handles(await fixture.ok(following({ handle: 'beto', viewer: 'beto' }))),
    ).toEqual(['carla'])
    // Neither follows the other again.
    expect(
      await codeOf(fixture.run(follow({ handle: 'ana' }), {}, beto.as)),
    ).toBe('not_found')
    expect(
      await codeOf(fixture.run(follow({ handle: 'beto' }), {}, ana.as)),
    ).toBe('not_found')
    // Nor shows in the other's lists of a third Perfil.
    await fixture.ok(follow({ handle: 'carla' }), {}, ana.as)
    expect(
      handles(await fixture.ok(followers({ handle: 'carla', viewer: 'ana' }))),
    ).toEqual(['ana'])
    expect(
      handles(await fixture.ok(followers({ handle: 'carla', viewer: 'beto' }))),
    ).toEqual(['beto'])
    expect(
      handles(await fixture.ok(followers({ handle: 'carla', viewer: null }))),
    ).toEqual(['ana', 'beto'])
    // Others see both.
    expect(
      (await fixture.ok(publicProfile({ handle: 'beto', viewer: 'carla' })))
        .handle,
    ).toBe('beto')
  })

  test('unblock lets them see each other again, without the old follows', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

    const again = await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
    const undone = await fixture.ok(unblock({ handle: 'beto' }), {}, ana.as)
    const twice = await fixture.ok(unblock({ handle: 'beto' }), {}, ana.as)

    expect(again.new).toBe(false)
    expect(undone).toEqual({ handle: 'beto', blocked: false, new: true })
    expect(twice.new).toBe(false)
    expect(
      (await fixture.ok(publicProfile({ handle: 'ana', viewer: 'beto' })))
        .counts,
    ).toMatchObject({ followers: 0, following: 0 })
  })

  test('blocking yourself, with no Conta or an unknown Perfil fails', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    expect(
      await codeOf(fixture.run(block({ handle: 'ana' }), {}, ana.as)),
    ).toBe('invalid_usage/self_block')
    expect(await codeOf(fixture.run(block({ handle: 'ana' })))).toBe(
      'invalid_usage/no_account',
    )
    for (const handle of ['bruno', 'ninguem'])
      expect(await codeOf(fixture.run(block({ handle }), {}, ana.as))).toBe(
        'not_found',
      )
    expect(fixture.docs.exists('blocks/ana.md')).toBe(false)
  })
})

// flag:
test('a Denúncia waits for the admins, who dismiss it', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  const vera = await signUpAdmin(fixture, 'vera', 'Vera')

  const sent = await fixture.ok(
    flag({ target: 'profile:beto', reason: 'spam', text: 'só links' }),
    {},
    ana.as,
  )
  const again = await fixture.ok(
    flag({ target: 'profile:beto', reason: 'spam' }),
    {},
    ana.as,
  )

  expect(sent).toEqual({ id: '000001', new: true })
  expect(again).toEqual({ id: '000001', new: false })
  const open = await fixture.ok(flags({}), {}, vera.as)
  expect(open).toEqual([
    {
      id: '000001',
      reporter: 'ana',
      target: 'profile:beto',
      owner: 'beto',
      reason: 'spam',
      text: 'só links',
      on: FIXTURE_TODAY,
      status: 'open',
    },
  ])

  await fixture.ok(dismissFlag({ id: '000001' }), {}, vera.as)

  expect(await fixture.ok(flags({}), {}, vera.as)).toEqual([])
  expect(
    await fixture.ok(flags({ status: 'dismissed' }), {}, vera.as),
  ).toMatchObject([{ id: '000001', status: 'dismissed' }])
})

test('a non-admin cannot list or decide the Denúncias', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  expect(await codeOf(fixture.run(flags({}), {}, ana.as))).toBe(
    'invalid_usage/not_admin',
  )
  expect(await codeOf(fixture.run(flags({})))).toBe('invalid_usage/no_account')
  expect(
    await codeOf(fixture.run(dismissFlag({ id: '000001' }), {}, ana.as)),
  ).toBe('invalid_usage/not_admin')
  expect(
    await codeOf(
      fixture.run(profileHide({ handle: 'ana', reason: 'x' }), {}, ana.as),
    ),
  ).toBe('invalid_usage/not_admin')
})

test('a Denúncia needs a target she sees and a reason from the list', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

  expect(
    await codeOf(
      fixture.run(flag({ target: 'profile:beto', reason: 'spam' }), {}, ana.as),
    ),
  ).toBe('not_found')
  expect(
    await codeOf(
      fixture.run(flag({ target: 'profile:ana', reason: 'spam' }), {}, ana.as),
    ),
  ).toBe('invalid_usage/self_flag')
  for (const target of ['film:1', 'profile', 'beto'])
    expect(
      await codeOf(fixture.run(flag({ target, reason: 'spam' }), {}, ana.as)),
    ).toBe('invalid_usage/invalid_target')
  await signUp(fixture, 'carla', 'Carla')
  expect(
    await codeOf(
      fixture.run(
        flag({ target: 'profile:carla', reason: 'chato' as 'spam' }),
        {},
        ana.as,
      ),
    ),
  ).toBe('invalid_usage/invalid_reason')
  expect(
    await codeOf(
      fixture.run(
        flag({ target: 'profile:carla', reason: 'other' }),
        {},
        ana.as,
      ),
    ),
  ).toBe('invalid_usage/text_required')
  expect(fixture.docs.list('moderation/flags')).toEqual([])
})

// hide:
test('a hidden Perfil is gone for others, still seen by her with the notice and by admins', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  const vera = await signUpAdmin(fixture, 'vera', 'Vera')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    flag({ target: 'profile:beto', reason: 'harassment', text: 'ofensas' }),
    {},
    ana.as,
  )

  const hidden = await fixture.ok(
    profileHide({ handle: 'beto', reason: 'ofensas' }),
    {},
    vera.as,
  )

  expect(hidden).toEqual({ target: 'profile:beto', hidden: true, new: true })
  // Hiding resolves the open Denúncias on it.
  expect(await fixture.ok(flags({}), {}, vera.as)).toEqual([])
  expect(
    await fixture.ok(flags({ status: 'resolved' }), {}, vera.as),
  ).toMatchObject([{ id: '000001', status: 'resolved' }])
  for (const viewer of [null, 'ana'])
    expect(
      await codeOf(fixture.run(publicProfile({ handle: 'beto', viewer }))),
    ).toBe('not_found')
  expect(
    (await fixture.ok(following({ handle: 'ana', viewer: 'ana' }))).total,
  ).toBe(0)
  const notice = { on: FIXTURE_TODAY, reason: 'ofensas' }
  expect(
    await fixture.ok(publicProfile({ handle: 'beto', viewer: 'beto' })),
  ).toMatchObject({ handle: 'beto', hidden: notice })
  expect(
    await fixture.ok(publicProfile({ handle: 'beto', viewer: 'vera' })),
  ).toMatchObject({ handle: 'beto', hidden: notice })
  expect(
    handles(await fixture.ok(following({ handle: 'ana', viewer: 'vera' }))),
  ).toEqual(['beto'])
  // Her items go with it, but she and the admins still see them.
  const item = { owner: 'beto', visibility: 'public', hidden: false } as const
  expect(await fixture.ok(canSee('ana', item))).toBe(false)
  expect(await fixture.ok(canSee('beto', item))).toBe(true)
  expect(await fixture.ok(canSee('vera', item))).toBe(true)

  const shown = await fixture.ok(
    unhide({ target: 'profile:beto' }),
    {},
    vera.as,
  )
  const twice = await fixture.ok(
    unhide({ target: 'profile:beto' }),
    {},
    vera.as,
  )

  expect(shown).toEqual({ target: 'profile:beto', hidden: false, new: true })
  expect(twice.new).toBe(false)
  const back = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'ana' }),
  )
  expect(back).not.toHaveProperty('hidden')
})

test('an admin sees an Oculto item, but not a private one', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  await signUpAdmin(fixture, 'vera', 'Vera')
  const item = { owner: 'ana', visibility: 'public', hidden: true } as const

  expect(await fixture.ok(canSee('vera', item))).toBe(true)
  expect(await fixture.ok(canSee('beto', item))).toBe(false)
  expect(
    await fixture.ok(canSee('vera', { ...item, visibility: 'private' })),
  ).toBe(false)
})

test('hide takes a known target, once', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  const vera = await signUpAdmin(fixture, 'vera', 'Vera')

  await fixture.ok(hide({ target: 'profile:ana', reason: 'spam' }), {}, vera.as)
  const again = await fixture.ok(
    hide({ target: 'profile:ana', reason: 'spam' }),
    {},
    vera.as,
  )

  expect(again.new).toBe(false)
  for (const target of ['profile:ninguem', 'list:1', 'film:tt9000101'])
    expect(
      await codeOf(fixture.run(hide({ target, reason: 'x' }), {}, vera.as)),
    ).toBe(
      target.startsWith('film:') ? 'invalid_usage/invalid_target' : 'not_found',
    )
})

test('a watch in the Histórico, a Lista and a comment are reported and hidden', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  const vera = await signUpAdmin(fixture, 'vera', 'Vera')
  const entry = await fixture.ok(
    watch(ana.person, { film: 'tt9000101', rating: 9, text: 'O farol.' }),
    {},
    ana.as,
  )
  const list = await fixture.ok(
    listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
    {},
    ana.as,
  )
  const review = entry.target
  const said = await fixture.ok(
    comment({ target: review, text: 'Spam' }),
    {},
    beto.as,
  )
  const targets = [review, `list:${list.id}`, `comment:${said.id}`]
  for (const target of targets)
    await fixture.ok(flag({ target, reason: 'spam' }), {}, carla.as)
  expect(
    (await fixture.ok(flags({}), {}, vera.as)).map((f) => [f.target, f.owner]),
  ).toEqual([
    [review, 'ana'],
    [`list:${list.id}`, 'ana'],
    [`comment:${said.id}`, 'beto'],
  ])

  for (const target of targets)
    await fixture.ok(hide({ target, reason: 'spam' }), {}, vera.as)

  expect(await fixture.ok(flags({}), {}, vera.as)).toEqual([])
  const notice = { on: FIXTURE_TODAY, reason: 'spam' }
  // Gone for the others.
  expect(
    await codeOf(
      fixture.run(
        historyWatch({ person: 'ana', id: entry.id, viewer: 'carla' }),
      ),
    ),
  ).toBe('not_found')
  expect(
    (await fixture.ok(history({ person: 'ana', viewer: 'carla' }))).total,
  ).toBe(0)
  expect(
    await codeOf(fixture.run(listGet({ id: list.id, viewer: 'carla' }))),
  ).toBe('not_found')
  expect(
    (await fixture.ok(listsOf({ handle: 'ana', viewer: 'carla' }))).lists,
  ).toEqual([])
  expect(
    (await fixture.ok(publicComments({ target: review, viewer: 'ana' })))
      .comments,
  ).toEqual([])
  // Its author and the admins still see it, with the notice.
  for (const viewer of ['ana', 'vera']) {
    expect(
      await fixture.ok(historyWatch({ person: 'ana', id: entry.id, viewer })),
    ).toMatchObject({ id: entry.id, hidden: notice })
    expect(await fixture.ok(listGet({ id: list.id, viewer }))).toMatchObject({
      id: list.id,
      hidden: notice,
    })
  }
  // Shown again, the entry has no notice; the comment on it is still
  // hidden from the others.
  await fixture.ok(unhide({ target: review }), {}, vera.as)
  expect(
    await fixture.ok(
      historyWatch({ person: 'ana', id: entry.id, viewer: 'carla' }),
    ),
  ).not.toHaveProperty('hidden')
  expect(
    (await fixture.ok(publicComments({ target: review, viewer: 'carla' })))
      .comments,
  ).toEqual([])
  for (const viewer of ['beto', 'vera'])
    expect(
      (await fixture.ok(publicComments({ target: review, viewer }))).comments,
    ).toMatchObject([{ id: said.id, hidden: notice }])
  // Her own item is not hers to report.
  expect(
    await codeOf(
      fixture.run(flag({ target: review, reason: 'spam' }), {}, ana.as),
    ),
  ).toBe('invalid_usage/self_flag')
})

describe('the documents', () => {
  test('a Denúncia text is at most 1.000 letters; an unknown or closed one is not dismissed again', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    const vera = await signUpAdmin(fixture, 'vera', 'Vera')

    expect(
      await codeOf(
        fixture.run(
          flag({
            target: 'profile:beto',
            reason: 'spam',
            text: 'x'.repeat(1001),
          }),
          {},
          ana.as,
        ),
      ),
    ).toBe('invalid_usage/text_too_long')
    await fixture.ok(
      flag({ target: 'profile:beto', reason: 'other', text: 'texto' }),
      {},
      ana.as,
    )
    await fixture.ok(dismissFlag({ id: '000001' }), {}, vera.as)
    await fixture.ok(
      flag({ target: 'profile:beto', reason: 'spam' }),
      {},
      ana.as,
    )

    expect(
      await fixture.ok(dismissFlag({ id: '000001' }), {}, vera.as),
    ).toEqual({ id: '000001', status: 'dismissed', new: false })
    expect(
      await codeOf(fixture.run(dismissFlag({ id: '000009' }), {}, vera.as)),
    ).toBe('not_found')
    expect(await fixture.ok(flags({}), {}, vera.as)).toMatchObject([
      { id: '000002', reason: 'spam', text: '' },
    ])
  })

  test('a broken moderation document is invalid data', async () => {
    const broken = [
      ['blocks/ana.md', '---\nblocking: beto\n---\n'],
      ['blocks/ana.md', '---\nblocking:\n- {person: beto}\n---\n'],
      ['moderation/hidden.md', '---\nhidden:\n- {target: profile:ana}\n---\n'],
    ] as const
    for (const [path, content] of broken) {
      const fixture = useFixture()
      await signUp(fixture, 'ana', 'Ana')
      fixture.docs.write(path, content)

      expect(
        await codeOf(
          fixture.run(publicProfile({ handle: 'ana', viewer: null })),
        ),
      ).toBe('invalid_data')
    }
    const fixture = useFixture()
    const vera = await signUpAdmin(fixture, 'vera', 'Vera')
    fixture.docs.write(
      'moderation/flags/000001.md',
      '---\nreporter: ana\n---\n',
    )

    expect(await codeOf(fixture.run(flags({}), {}, vera.as))).toBe(
      'invalid_data',
    )
  })
})

// Moderation views

// What the Moderação screens read (#604, map #459): her Bloqueios, with the
// name of each Pessoa, for Meu gosto; the Denúncias with the names of who
// reported and whose the target is, for the admins' queue.

const makeAdmin = (fixture: Fixture, slug: string) => {
  const path = `people/${slug}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
}

describe('blocking', () => {
  test('gives the Pessoas she blocks, by name, since when', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')
    expect(await fixture.ok(blocking, {}, ana.as)).toEqual([])

    await fixture.ok(block({ handle: 'carla' }), {}, ana.as)
    await fixture.ok(block({ handle: 'beto' }), {}, ana.as)

    expect(await fixture.ok(blocking, {}, ana.as)).toEqual([
      { handle: 'beto', name: 'Beto', since: FIXTURE_TODAY },
      { handle: 'carla', name: 'Carla', since: FIXTURE_TODAY },
    ])
    expect(await codeOf(fixture.run(blocking))).toBe('invalid_usage/no_account')
  })
})

describe('flagQueue', () => {
  test('gives the admins the Denúncias with the names, and no one else', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    const dora = await signUp(fixture, 'dora', 'Dora')
    makeAdmin(fixture, dora.person)
    await fixture.ok(
      flag({ target: 'profile:beto', reason: 'spam', text: 'só links' }),
      {},
      ana.as,
    )

    const open = await fixture.ok(flagQueue({}), {}, dora.as)

    expect(open).toEqual([
      {
        id: '000001',
        reporter: 'ana',
        reporterName: 'Ana',
        target: 'profile:beto',
        owner: 'beto',
        ownerName: 'Beto',
        reason: 'spam',
        text: 'só links',
        on: FIXTURE_TODAY,
        status: 'open',
      },
    ])
    expect(await codeOf(fixture.run(flagQueue({}), {}, ana.as))).toBe(
      'invalid_usage/not_admin',
    )

    await fixture.ok(
      hide({ target: 'profile:beto', reason: 'spam' }),
      {},
      dora.as,
    )
    expect(await fixture.ok(flagQueue({}), {}, dora.as)).toEqual([])
    expect(
      (await fixture.ok(flagQueue({ status: 'resolved' }), {}, dora.as)).map(
        (f) => [f.id, f.resolvedBy],
      ),
    ).toEqual([['000001', dora.person]])
  })
})

// Hearts comments

// Curtidas and Comentários públicos (#601, map #459): a Pessoa with her own
// Conta hearts and comments on a public entry of the Diário or a public
// Lista she sees. Hearting twice is one Curtida; what is private, gone or
// unseen is `not_found`; the comment's author or the item's author takes a
// comment out; the counts go through the Visibilidade, and the derived
// tables follow each write, the reload and the rebuild.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code and, when it has one, its reason. */
const failure = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  if (done.exitCode === 0) return 'ok'
  const { code, reason } = done.output.error
  return reason === undefined ? code : `${code}/${reason}`
}

/** users.sqlite as the fixture's engine finds it: beside the database on
 * the git store. */
const users = (fixture: Fixture) =>
  fixture.vars['FILMES_USERS_DB'] ?? join(fixture.root, 'filmes-users.sqlite')

const rows = (database: string, sql: string) => {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    return db
      .prepare(sql)
      .all()
      .map((row) => ({ ...row }))
  } finally {
    db.close()
  }
}

/** Ana's public watch that was a Diário entry (#1744: it keeps the
 * entry's target), her public Lista, and Beto and Carla to react. */
const scene = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  legacyEntry(fixture.docs, ana.person, '2026-11-20-1', {
    film: 'tt9000101',
    watched: '2026-11-20',
    rating: 9,
    writeup: 'O farol no fim.',
  })
  legacyEntry(fixture.docs, ana.person, '2026-11-20-2', {
    film: 'tt9000102',
    watched: '2026-11-20',
    private: true,
  })
  await fixture.ok(reloadData)
  const entry = { id: '2026-11-20-1' }
  const list = await fixture.ok(
    listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
    {},
    ana.as,
  )
  return {
    ana,
    beto,
    carla,
    review: `diary:${entry.id}`,
    entryId: entry.id,
    list: `list:${list.id}`,
  }
}

// hearts:
test('a heart is idempotent, counted, and undone', async () => {
  const fixture = useFixture()
  const { beto, carla, review, list } = await scene(fixture)

  const first = await fixture.ok(heart({ target: review }), {}, beto.as)
  const again = await fixture.ok(heart({ target: review }), {}, beto.as)
  await fixture.ok(heart({ target: review }), {}, carla.as)
  await fixture.ok(heart({ target: list }), {}, beto.as)

  expect(first).toEqual({ target: review, hearted: true, new: true })
  expect(again).toEqual({ target: review, hearted: true, new: false })
  expect(fixture.docs.read('hearts/beto.md')).toContain(review)
  expect(
    await fixture.ok(socialCounts({ targets: [review, list], viewer: 'beto' })),
  ).toEqual([
    { target: review, hearts: 2, comments: 0, hearted: true },
    { target: list, hearts: 1, comments: 0, hearted: true },
  ])
  expect(
    await fixture.ok(socialCounts({ targets: [review], viewer: null })),
  ).toEqual([{ target: review, hearts: 2, comments: 0, hearted: false }])

  const undone = await fixture.ok(unheart({ target: review }), {}, beto.as)
  const twice = await fixture.ok(unheart({ target: review }), {}, beto.as)

  expect(undone).toEqual({ target: review, hearted: false, new: true })
  expect(twice.new).toBe(false)
  expect(
    rows(
      fixture.database,
      'SELECT person, target, since FROM hearts ORDER BY person, target',
    ),
  ).toEqual([
    { person: 'beto', target: list, since: FIXTURE_TODAY },
    { person: 'carla', target: review, since: FIXTURE_TODAY },
  ])
})

test('only a public item she sees takes a heart, never her own', async () => {
  const fixture = useFixture()
  const { ana, beto, review } = await scene(fixture)
  const hidden = { id: '2026-11-20-2' }

  for (const target of [
    `diary:${hidden.id}`,
    'diary:2026-01-01-9',
    'list:0123456789',
  ])
    expect(await failure(fixture.run(heart({ target }), {}, beto.as))).toBe(
      'not_found',
    )
  // Her own private entry is no target either.
  expect(
    await failure(
      fixture.run(heart({ target: `diary:${hidden.id}` }), {}, ana.as),
    ),
  ).toBe('not_found')
  for (const target of ['profile:ana', 'diary', 'review:x'])
    expect(await failure(fixture.run(heart({ target }), {}, beto.as))).toBe(
      'invalid_usage/invalid_target',
    )
  expect(
    await failure(fixture.run(heart({ target: review }), {}, ana.as)),
  ).toBe('invalid_usage/self_heart')
  expect(await failure(fixture.run(heart({ target: review })))).toBe(
    'invalid_usage/no_account',
  )

  // An entry made private takes no more hearts; the one it had stays.
  await fixture.ok(heart({ target: review }), {}, beto.as)
  await fixture.ok(
    personEdit({
      person: ana.person,
      kind: 'seen',
      id: 'tt9000101',
      private: true,
    }),
    {},
    ana.as,
  )
  expect(
    await failure(
      fixture.run(socialCounts({ targets: [review], viewer: 'beto' })),
    ),
  ).toBe('not_found')
  expect(
    await fixture.ok(socialCounts({ targets: [review], viewer: 'ana' })),
  ).toEqual([{ target: review, hearts: 1, comments: 0, hearted: false }])
})

test('a closed Perfil’s hearts count only for her', async () => {
  const fixture = useFixture()
  const { beto, carla, review } = await scene(fixture)
  await fixture.ok(heart({ target: review }), {}, beto.as)
  await fixture.ok(heart({ target: review }), {}, carla.as)

  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  const count = async (viewer: string | null) =>
    (await fixture.ok(socialCounts({ targets: [review], viewer })))[0]
  expect(await count(null)).toMatchObject({ hearts: 1 })
  expect(await count('beto')).toMatchObject({ hearts: 2, hearted: true })
})

// public comments:
test('a comment is a document, listed oldest first, edited by its author', async () => {
  const fixture = useFixture()
  const { ana, beto, carla, review, entryId } = await scene(fixture)

  const first = await fixture.ok(
    comment({ target: review, text: '  Que   final! ' }),
    {},
    beto.as,
  )
  const second = await fixture.ok(
    comment({ target: review, text: 'Concordo.' }),
    {},
    carla.as,
  )
  const reply = await fixture.ok(
    comment({ target: review, text: 'Obrigada!' }),
    {},
    ana.as,
  )

  expect(first).toEqual({
    id: `${FIXTURE_TODAY}-1`,
    target: review,
    author: 'beto',
    name: 'Beto',
    text: 'Que   final!',
    written: FIXTURE_TODAY,
    edited: null,
  })
  expect(
    fixture.docs.read(`comments/diary/${entryId}/${FIXTURE_TODAY}-1.md`),
  ).toContain('Que   final!')

  const edited = await fixture.ok(
    commentEdit({ id: first.id, text: 'Que final.' }),
    {},
    beto.as,
  )
  expect(edited).toMatchObject({ text: 'Que final.', edited: FIXTURE_TODAY })
  expect(
    await failure(
      fixture.run(commentEdit({ id: first.id, text: 'x' }), {}, ana.as),
    ),
  ).toBe('not_found')

  const page = await fixture.ok(
    publicComments({ target: review, viewer: null }),
  )
  expect(page).toMatchObject({ target: review, page: 1, total: 3 })
  expect(page.more).toBe(false)
  expect(page.comments.map((c) => c.id)).toEqual([
    first.id,
    second.id,
    reply.id,
  ])
  expect(page.comments[0]?.text).toBe('Que final.')
  expect(
    await fixture.ok(socialCounts({ targets: [review], viewer: null })),
  ).toEqual([{ target: review, hearts: 0, comments: 3, hearted: false }])
})

test('a comment on a private item is not found', async () => {
  const fixture = useFixture()
  const { ana, beto } = await scene(fixture)
  const hidden = await fixture.ok(
    listCreate({ title: 'Só minha', visibility: 'private' }),
    {},
    ana.as,
  )
  const target = `list:${hidden.id}`

  expect(
    await failure(fixture.run(comment({ target, text: 'Oi' }), {}, beto.as)),
  ).toBe('not_found')
  expect(
    await failure(fixture.run(comment({ target, text: 'Oi' }), {}, ana.as)),
  ).toBe('not_found')
  expect(
    await failure(fixture.run(publicComments({ target, viewer: 'beto' }))),
  ).toBe('not_found')
  expect(fixture.docs.exists('comments')).toBe(false)
})

test('the text is required and up to 2,000 letters', async () => {
  const fixture = useFixture()
  const { beto, review } = await scene(fixture)

  expect(
    await failure(
      fixture.run(comment({ target: review, text: '  ' }), {}, beto.as),
    ),
  ).toBe('invalid_usage/text_required')
  expect(
    await failure(
      fixture.run(
        comment({ target: review, text: 'a'.repeat(2001) }),
        {},
        beto.as,
      ),
    ),
  ).toBe('invalid_usage/text_too_long')
  expect(
    await failure(
      fixture.run(publicComments({ target: review, viewer: null, page: 0 })),
    ),
  ).toBe('invalid_usage')
  expect(
    await failure(
      fixture.run(
        comment({ target: review, text: 'a'.repeat(2000) }),
        {},
        beto.as,
      ),
    ),
  ).toBe('ok')
})

test('the item’s author removes anyone’s comment; others only their own', async () => {
  const fixture = useFixture()
  const { ana, beto, carla, list } = await scene(fixture)
  const betos = await fixture.ok(
    comment({ target: list, text: 'Boa lista' }),
    {},
    beto.as,
  )
  const carlas = await fixture.ok(
    comment({ target: list, text: 'Falta um' }),
    {},
    carla.as,
  )

  expect(
    await failure(fixture.run(commentRemove({ id: betos.id }), {}, carla.as)),
  ).toBe('not_found')
  expect(await fixture.ok(commentRemove({ id: betos.id }), {}, ana.as)).toEqual(
    { id: betos.id, removed: true },
  )
  expect(
    await fixture.ok(commentRemove({ id: carlas.id }), {}, carla.as),
  ).toEqual({ id: carlas.id, removed: true })
  expect(
    await failure(fixture.run(commentRemove({ id: carlas.id }), {}, carla.as)),
  ).toBe('not_found')
  expect(
    (await fixture.ok(publicComments({ target: list, viewer: null }))).total,
  ).toBe(0)
  expect(rows(fixture.database, 'SELECT id FROM public_comments')).toEqual([])
})

test('a closed Perfil’s comments show only to her', async () => {
  const fixture = useFixture()
  const { beto, carla, review } = await scene(fixture)
  await fixture.ok(comment({ target: review, text: 'Um' }), {}, beto.as)
  await fixture.ok(comment({ target: review, text: 'Dois' }), {}, carla.as)
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  const authors = async (viewer: string | null) =>
    (await fixture.ok(publicComments({ target: review, viewer }))).comments.map(
      (c) => c.author,
    )
  expect(await authors(null)).toEqual(['carla'])
  expect(await authors('beto')).toEqual(['beto', 'carla'])
})

test('a comment is a target of its own for moderation', async () => {
  const fixture = useFixture()
  const { beto, review } = await scene(fixture)
  const said = await fixture.ok(
    comment({ target: review, text: 'Um' }),
    {},
    beto.as,
  )

  expect(await fixture.ok(socialTarget(`comment:${said.id}`))).toEqual({
    owner: 'beto',
    visibility: 'public',
    hidden: false,
    target: `comment:${said.id}`,
  })
  expect(await fixture.ok(socialTarget(review))).toMatchObject({
    owner: 'ana',
    target: review,
  })
  expect(await fixture.ok(socialTarget('comment:2026-01-01-1'))).toBeNull()
  expect(await fixture.ok(socialTarget('perfil:ana'))).toBeNull()
})

test('a kid or a guest has no Conta to comment with', async () => {
  const fixture = useFixture()
  const { ana, review } = await scene(fixture)
  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)

  expect(
    await failure(fixture.run(comment({ target: review, text: 'Oi' }))),
  ).toBe('invalid_usage/no_account')
})

describe('the derived tables', () => {
  test('the counts are right after the reload and the rebuild', async () => {
    const fixture = useFixture()
    const { beto, carla, review, list } = await scene(fixture)
    await fixture.ok(heart({ target: review }), {}, beto.as)
    await fixture.ok(heart({ target: list }), {}, carla.as)
    await fixture.ok(comment({ target: list, text: 'Um' }), {}, beto.as)

    const db = new DatabaseSync(fixture.database)
    db.exec('DELETE FROM hearts; DELETE FROM public_comments')
    db.close()
    expect(
      await fixture.ok(socialCounts({ targets: [review, list], viewer: null })),
    ).toEqual([
      { target: review, hearts: 0, comments: 0, hearted: false },
      { target: list, hearts: 0, comments: 0, hearted: false },
    ])

    await fixture.ok(reloadData)
    const fresh = {
      FILMES_BANCO: join(fixture.root, 'fresh.sqlite'),
      FILMES_USERS_DB: users(fixture),
    }
    await fixture.ok(rebuild, fresh)

    const expected = [
      { target: review, hearts: 1, comments: 0, hearted: false },
      { target: list, hearts: 1, comments: 1, hearted: false },
    ]
    expect(
      await fixture.ok(socialCounts({ targets: [review, list], viewer: null })),
    ).toEqual(expected)
    expect(
      await fixture.ok(
        socialCounts({ targets: [review, list], viewer: null }),
        fresh,
      ),
    ).toEqual(expected)
  })

  test('a broken document is invalid data', async () => {
    const fixture = useFixture()
    const { review, entryId } = await scene(fixture)
    for (const [path, text] of [
      ['hearts/beto.md', 'hearts: diary'],
      ['hearts/beto.md', `hearts: [{target: '${review}'}]`],
      [`comments/diary/${entryId}/2026-11-20-1.md`, 'author: beto'],
    ] as const) {
      fixture.docs.write(path, `---\n${text}\n---\n`)
      expect(await failure(fixture.run(reloadData))).toBe('invalid_data')
      fixture.docs.remove(path)
    }
    fixture.docs.write('hearts/beto.md', '---\nnote: nada\n---\n')
    expect(await failure(fixture.run(reloadData))).toBe('ok')
  })
})
// Public writeups

// Resenhas (#1679, map #1676): the public entries of the Diário with a
// Resenha, from anyone whose Perfil the viewer sees, "Populares da semana"
// first (Curtidas and comments of the last 7 days), then the newest, a
// page at a time, each entry through the visibility rule.

/** A new Conta and her own Pessoa. */

const on = (day: string) => ({ FILMES_HOJE: day })

/** Who wrote each item, and about which film. */
const what = (items: readonly PublicWriteup[]) =>
  items.map((item) => `${item.person.handle}:${item.entry.film}`)

test('has the public entries with a Resenha of anyone she sees, newest first', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')

  const older = await fixture.ok(
    watch(beto.person, {
      film: 'tt9000101',
      watched: '2026-11-01',
      rating: 8,
      text: 'O farol no fim.',
      spoiler: true,
    }),
    on('2026-11-02'),
    beto.as,
  )
  await fixture.ok(
    watch(caio.person, { film: 'tt9000102', text: 'Do Caio.' }),
    on('2026-11-05'),
    caio.as,
  )
  await fixture.ok(
    watch(ana.person, { film: 'tt9000103', text: 'Minha.' }),
    {},
    ana.as,
  )
  // Out: private, no Resenha, a blank one, and a closed Perfil.
  await fixture.ok(
    watch(beto.person, {
      film: 'tt9000104',
      text: 'Só minha.',
      private: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000105', rating: 7 }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000102', text: '   ' }),
    {},
    beto.as,
  )
  const dora = await signUp(fixture, 'dora', 'Dora')
  await fixture.ok(
    watch(dora.person, { film: 'tt9000101', text: 'Da Dora.' }),
    {},
    dora.as,
  )
  await fixture.ok(
    setProfilePublic({ person: 'dora', public: false }),
    {},
    dora.as,
  )

  const page = await fixture.ok(publicWriteups({ viewer: 'ana' }))

  expect(what(page.items)).toEqual([
    'ana:tt9000103',
    'caio:tt9000102',
    'beto:tt9000101',
  ])
  expect(page.next).toBeNull()
  expect(page.items[2]).toEqual({
    at: '2026-11-02',
    person: { handle: 'beto', name: 'Beto' },
    entry: {
      id: older.id,
      film: 'tt9000101',
      title: older.title,
      year: expect.any(Number),
      kind: 'film',
      watched: '2026-11-01',
      rating: 8,
      rewatched: false,
      writeup: 'O farol no fim.',
      spoiler: true,
      target: 'seen:beto.tt9000101',
    },
    popular: false,
    hearts: 0,
    comments: 0,
    hearted: false,
  })
  // Her own closed Perfil keeps her entry out for her too.
  expect(
    what((await fixture.ok(publicWriteups({ viewer: 'dora' }))).items),
  ).not.toContain('dora:tt9000101')
  expect(await fixture.ok(publicWriteups({ viewer: null }))).toEqual({
    items: [],
    next: null,
  })
})

test('puts the popular of the week first, by Curtidas and comments of the last 7 days', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')

  const write = (film: string, day: string) =>
    fixture.ok(
      watch(beto.person, { film, text: `Sobre ${film}.` }),
      on(day),
      beto.as,
    )
  const old = await write('tt9000101', '2026-10-01')
  const quiet = await write('tt9000102', '2026-11-19')
  const liked = await write('tt9000103', '2026-11-01')
  const talked = await write('tt9000104', '2026-11-03')
  const stale = await write('tt9000105', '2026-11-10')

  // Two reactions this week on two entries: a tie, the newer first.
  await fixture.ok(heart({ target: liked.target }), on('2026-11-14'), ana.as)
  await fixture.ok(heart({ target: liked.target }), {}, caio.as)
  await fixture.ok(
    comment({ target: talked.target, text: 'Bom!', author: AUTHOR }),
    {},
    ana.as,
  )
  await fixture.ok(
    comment({
      target: talked.target,
      text: 'Concordo.',
      author: AUTHOR,
    }),
    on('2026-11-17'),
    caio.as,
  )
  // Three on the oldest, one of them this week: it leads with one.
  await fixture.ok(heart({ target: old.target }), on('2026-11-20'), ana.as)
  // Older than the week: counted, not popular.
  await fixture.ok(heart({ target: stale.target }), on('2026-11-13'), ana.as)
  await fixture.ok(heart({ target: old.target }), on('2026-11-13'), caio.as)

  const { items } = await fixture.ok(publicWriteups({ viewer: 'ana' }))

  expect(items.map((item) => item.entry.id)).toEqual([
    talked.id,
    liked.id,
    old.id,
    quiet.id,
    stale.id,
  ])
  expect(items.map((item) => item.popular)).toEqual([
    true,
    true,
    true,
    false,
    false,
  ])
  expect(items[1]).toMatchObject({ hearts: 2, comments: 0, hearted: true })
  expect(items[2]).toMatchObject({ hearts: 2, hearted: true })
  expect(items[4]).toMatchObject({ hearts: 1, popular: false })

  // A week later, nothing is popular: the newest first.
  const later = await fixture.ok(
    publicWriteups({ viewer: 'ana' }),
    on('2026-11-27'),
  )
  expect(later.items.map((item) => item.entry.id)).toEqual([
    quiet.id,
    stale.id,
    talked.id,
    liked.id,
    old.id,
  ])
})

test('a Bloqueio and an Oculto keep entries and reactions out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const vera = await signUp(fixture, 'vera', 'Vera')
  fixture.docs.write(
    'people/vera.md',
    fixture.docs.read('people/vera.md').replace(/^---\n/, '---\nadmin: true\n'),
  )

  const betos = await fixture.ok(
    watch(beto.person, { film: 'tt9000101', text: 'Do Beto.' }),
    {},
    beto.as,
  )
  await fixture.ok(heart({ target: betos.target }), {}, caio.as)
  const caios = await fixture.ok(
    watch(caio.person, { film: 'tt9000102', text: 'Do Caio.' }),
    {},
    caio.as,
  )
  await fixture.ok(block({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(hide({ target: caios.target, reason: 'spam' }), {}, vera.as)

  const forAna = await fixture.ok(publicWriteups({ viewer: 'ana' }))
  expect(what(forAna.items)).toEqual(['beto:tt9000101'])
  // Caio's Curtida does not count for whom he is blocked from.
  expect(forAna.items[0]).toMatchObject({ hearts: 0, popular: false })

  const forBeto = await fixture.ok(publicWriteups({ viewer: 'beto' }))
  expect(what(forBeto.items)).toEqual(['beto:tt9000101'])
  expect(forBeto.items[0]).toMatchObject({ hearts: 1, popular: true })
  // The admin passes the Oculto.
  expect(
    what((await fixture.ok(publicWriteups({ viewer: 'vera' }))).items),
  ).toEqual(['beto:tt9000101', 'caio:tt9000102'])
})

test('pages walk every entry once, and a bad size is refused', async () => {
  const fixture = useFixture()
  const beto = await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'ana', 'Ana')
  const films = ['tt9000101', 'tt9000102', 'tt9000103', 'tt9000104']
  for (const [i, film] of films.entries())
    await fixture.ok(
      watch(beto.person, { film, watched: `2026-11-1${i}`, text: 'Texto.' }),
      {},
      beto.as,
    )
  const all = await fixture.ok(publicWriteups({ viewer: 'ana' }))

  const seen: string[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await fixture.ok(
      publicWriteups({
        viewer: 'ana',
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    )
    seen.push(...page.items.map((item) => item.entry.id))
    if (page.next === null) break
    cursor = page.next
  }

  expect(seen).toEqual(all.items.map((item) => item.entry.id))
  expect(what(all.items)).toEqual(films.toReversed().map((f) => `beto:${f}`))
  const done = await fixture.run(publicWriteups({ viewer: 'ana', limit: 0 }))
  expect(done.exitCode).toBe(2)
})
// Lists

// The Listas (#595, map #459): a Pessoa's own collections of films, ranked
// or not, with a note per film, public or only hers. They are documents
// `lists/<owner>/<id>.md` and rows of `film_lists` and `film_list_items`
// for the Feed; every read goes through the visibility rule, and a Lista
// someone may not see is `not_found`, as one that does not exist.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */
const listsCodeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** The rows of the derived database. */
const listsRows = (fixture: Fixture, sql: string) => {
  const db = new DatabaseSync(fixture.database, { readOnly: true })
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

const TERROR = {
  title: 'Os melhores de terror',
  description: 'Pra ver de luz apagada',
  ranked: true,
  items: [
    { film: 'tt9000101', note: 'o primeiro que me assustou' },
    { film: 'tt9000102' },
    { film: 'tt9000103' },
  ],
}

// a Lista:
test('is created by her own Pessoa, public, with its films and notes in order', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  const list = await fixture.ok(listCreate(TERROR), {}, ana.as)

  expect(list).toEqual({
    id: list.id,
    owner: 'ana',
    title: 'Os melhores de terror',
    description: 'Pra ver de luz apagada',
    ranked: true,
    visibility: 'public',
    createdOn: FIXTURE_TODAY,
    editedOn: FIXTURE_TODAY,
    clonedFrom: null,
    items: [
      {
        film: 'tt9000101',
        title: 'O Farol de Areia',
        year: 2012,
        note: 'o primeiro que me assustou',
      },
      { film: 'tt9000102', title: 'Maré Baixa', year: 2015, note: null },
      { film: 'tt9000103', title: 'Cidade de Vidro', year: 2018, note: null },
    ],
  })
  expect(list.id).toMatch(/^[0-9a-f]{10}$/)
  const document = fixture.docs.read(`lists/ana/${list.id}.md`)
  expect(document).toContain('title: Os melhores de terror\n')
  expect(document).toContain('note: o primeiro que me assustou')
  // Another engine reads it back, and anyone sees a public one.
  expect(await fixture.ok(listGet({ id: list.id, viewer: null }))).toEqual(list)
})

test('is edited by her: reordered, with notes, films added and taken out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(listCreate(TERROR), {}, ana.as)

  const edited = await fixture.ok(
    listEdit({
      id: list.id,
      title: 'Terror, do melhor ao pior',
      description: null,
      items: [
        { film: 'tt9000103', note: 'agora o primeiro' },
        { film: 'tt9000101', note: 'o primeiro que me assustou' },
        { film: 'tt9000104' },
        { film: 'tt9000103', note: 'repetido sai' },
      ],
    }),
    {},
    ana.as,
  )

  expect(edited).toMatchObject({
    title: 'Terror, do melhor ao pior',
    description: null,
    ranked: true,
    items: [
      { film: 'tt9000103', note: 'agora o primeiro' },
      { film: 'tt9000101', note: 'o primeiro que me assustou' },
      { film: 'tt9000104', note: null },
    ],
  })
  const unranked = await fixture.ok(
    listEdit({ id: list.id, ranked: false, visibility: 'private' }),
    {},
    ana.as,
  )
  expect(unranked).toMatchObject({
    ranked: false,
    visibility: 'private',
    items: edited.items,
  })
})

test('a private one, or one whose author closed her Perfil, is not found by others and seen by her', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const secret = await fixture.ok(
    listCreate({ ...TERROR, visibility: 'private' }),
    {},
    ana.as,
  )
  const open = await fixture.ok(
    listCreate({ title: 'Pra ver com a Lia', items: [] }),
    {},
    ana.as,
  )

  expect(
    await listsCodeOf(
      fixture.run(listGet({ id: secret.id, viewer: 'beto' }), {}, beto.as),
    ),
  ).toBe('not_found')
  expect(
    await listsCodeOf(fixture.run(listGet({ id: secret.id, viewer: null }))),
  ).toBe('not_found')
  expect(
    (await fixture.ok(listGet({ id: secret.id, viewer: 'ana' }), {}, ana.as))
      .visibility,
  ).toBe('private')

  const seenByBeto = await fixture.ok(
    listsOf({ handle: 'ana', viewer: 'beto' }),
    {},
    beto.as,
  )
  expect(seenByBeto.lists.map((l) => l.id)).toEqual([open.id])
  const seenByAna = await fixture.ok(
    listsOf({ handle: 'ana', viewer: 'ana' }),
    {},
    ana.as,
  )
  expect(seenByAna.lists.map((l) => l.title)).toEqual([
    'Os melhores de terror',
    'Pra ver com a Lia',
  ])
  expect(
    (await fixture.ok(publicProfile({ handle: 'ana', viewer: 'beto' }))).counts
      .lists,
  ).toBe(1)

  await fixture.ok(
    setProfilePublic({ person: 'ana', public: false }),
    {},
    ana.as,
  )
  expect(
    await listsCodeOf(fixture.run(listGet({ id: open.id, viewer: 'beto' }))),
  ).toBe('not_found')
  expect(
    await listsCodeOf(fixture.run(listsOf({ handle: 'ana', viewer: 'beto' }))),
  ).toBe('not_found')
  expect(
    (await fixture.ok(listsOf({ handle: 'ana', viewer: 'ana' }), {}, ana.as))
      .lists,
  ).toHaveLength(2)
})

test('an unknown id or handle is not found', async () => {
  const fixture = useFixture()

  for (const id of ['0123456789', '../people/bruno'])
    expect(await listsCodeOf(fixture.run(listGet({ id, viewer: null })))).toBe(
      'not_found',
    )
  expect(
    await listsCodeOf(
      fixture.run(listsOf({ handle: 'ninguem', viewer: null })),
    ),
  ).toBe('not_found')
})

test('is cloned as a private copy that remembers its source, which stays as it was', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const source = await fixture.ok(listCreate(TERROR), {}, ana.as)

  const copy = await fixture.ok(listClone({ id: source.id }), {}, beto.as)

  expect(copy).toMatchObject({
    owner: 'beto',
    title: source.title,
    description: source.description,
    ranked: true,
    visibility: 'private',
    clonedFrom: source.id,
    items: source.items,
  })
  expect(copy.id).not.toBe(source.id)
  await fixture.ok(
    listEdit({ id: copy.id, items: [{ film: 'tt9000105' }] }),
    {},
    beto.as,
  )
  expect(
    await fixture.ok(listGet({ id: source.id, viewer: 'ana' }), {}, ana.as),
  ).toEqual(source)
  // An id of hex digits alone (one in about a hundred) is quoted in YAML.
  expect(fixture.docs.read(`lists/beto/${copy.id}.md`)).toMatch(
    new RegExp(`\ncloned_from: '?${source.id}'?\n`),
  )
})

test('one she cannot see is not cloned', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const secret = await fixture.ok(
    listCreate({ ...TERROR, visibility: 'private' }),
    {},
    ana.as,
  )

  expect(
    await listsCodeOf(fixture.run(listClone({ id: secret.id }), {}, beto.as)),
  ).toBe('not_found')
  expect(fixture.docs.exists('lists/beto')).toBe(false)
})

test('is deleted by her, and another Conta neither edits nor deletes it', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const list = await fixture.ok(listCreate(TERROR), {}, ana.as)

  expect(
    await listsCodeOf(
      fixture.run(listEdit({ id: list.id, title: 'minha' }), {}, beto.as),
    ),
  ).toBe('not_found')
  expect(
    await listsCodeOf(fixture.run(listDelete({ id: list.id }), {}, beto.as)),
  ).toBe('not_found')

  expect(await fixture.ok(listDelete({ id: list.id }), {}, ana.as)).toEqual({
    id: list.id,
  })
  expect(fixture.docs.exists(`lists/ana/${list.id}.md`)).toBe(false)
  expect(
    await listsCodeOf(fixture.run(listGet({ id: list.id, viewer: 'ana' }))),
  ).toBe('not_found')
  expect(
    listsRows(fixture, `SELECT id FROM film_lists`).map((r) => r['id']),
  ).toEqual([])
})

test('takes only films of the Catálogo, a title, and up to the films the config allows', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const weights = join(fixture.config, 'weights.toml')
  writeFileSync(
    weights,
    readFileSync(weights, 'utf8').replace('max_films = 500', 'max_films = 2'),
  )

  expect(
    await listsCodeOf(
      fixture.run(
        listCreate({ title: 'x', items: [{ film: 'tt0000000' }] }),
        {},
        ana.as,
      ),
    ),
  ).toBe('unknown_film')
  expect(
    await fixture.run(listCreate({ title: '  ', items: [] }), {}, ana.as),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { reason: 'name_required' } },
  })
  expect(
    await fixture.run(
      listCreate({ title: 'x'.repeat(101), items: [] }),
      {},
      ana.as,
    ),
  ).toMatchObject({ output: { error: { reason: 'name_too_long' } } })
  expect(await fixture.run(listCreate(TERROR), {}, ana.as)).toEqual({
    exitCode: 2,
    output: {
      error: {
        code: 'invalid_usage',
        message: 'uma Lista vai até 2 filmes; esta tem 3',
        reason: 'too_many_films',
      },
    },
  })
})

test('is in the derived tables for the Feed, after each write and after a reload', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const list = await fixture.ok(listCreate(TERROR), {}, ana.as)

  expect(
    listsRows(
      fixture,
      'SELECT id, owner, title, ranked, visibility, cloned_from FROM film_lists',
    ),
  ).toEqual([
    {
      id: list.id,
      owner: 'ana',
      title: 'Os melhores de terror',
      ranked: 1,
      visibility: 'public',
      cloned_from: null,
    },
  ])
  expect(
    listsRows(
      fixture,
      'SELECT list, position, film, note FROM film_list_items ORDER BY position',
    ),
  ).toEqual([
    {
      list: list.id,
      position: 1,
      film: 'tt9000101',
      note: 'o primeiro que me assustou',
    },
    { list: list.id, position: 2, film: 'tt9000102', note: null },
    { list: list.id, position: 3, film: 'tt9000103', note: null },
  ])

  // A document written behind the engine's back comes in on the reload.
  const db = new DatabaseSync(fixture.database)
  db.exec('DELETE FROM film_lists; DELETE FROM film_list_items')
  db.close()
  await fixture.ok(reloadData)
  expect(listsRows(fixture, 'SELECT id FROM film_lists')).toEqual([
    { id: list.id },
  ])
  expect(listsRows(fixture, 'SELECT film FROM film_list_items')).toHaveLength(3)
})

test('a broken document is invalid data', async () => {
  const fixture = useFixture()
  fixture.docs.write('lists/ana/0123456789.md', '---\ntitle: 3\n---\n')
  fixture.docs.write(
    'lists/ana/abcdefabcd.md',
    '---\ntitle: x\nranked: false\nvisibility: public\ncreated_on: 2026-11-01\nedited_on: 2026-11-01\nitems: [tt9000101]\n---\n',
  )

  for (const id of ['0123456789', 'abcdefabcd'])
    expect(await listsCodeOf(fixture.run(listGet({ id, viewer: 'ana' })))).toBe(
      'invalid_data',
    )
})

test('without a login is the Dono’s, and a film that left the Catálogo shows its id', async () => {
  const fixture = useFixture()
  const list = await fixture.ok(listCreate({ title: 'Do Dono' }))
  fixture.docs.write(
    `lists/${list.owner}/${list.id}.md`,
    fixture.docs
      .read(`lists/${list.owner}/${list.id}.md`)
      .replace('items: []', 'items:\n- {film: tt0000000, note: saiu}'),
  )

  expect(
    await fixture.ok(listGet({ id: list.id, viewer: list.owner })),
  ).toMatchObject({
    ranked: false,
    visibility: 'public',
    items: [
      { film: 'tt0000000', title: 'tt0000000', year: null, note: 'saiu' },
    ],
  })
})

test('a document without a frontmatter mapping is invalid data', async () => {
  const fixture = useFixture()
  fixture.docs.write('lists/ana/0123456789.md', '---\n- a\n---\n')

  expect(
    await listsCodeOf(
      fixture.run(listGet({ id: '0123456789', viewer: 'ana' })),
    ),
  ).toBe('invalid_data')
})

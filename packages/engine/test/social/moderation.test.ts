// Moderação (#603, map #459): a Bloqueio works both ways and drops the
// follows between the two; a Denúncia goes to the admins; an admin hides
// an item (Oculto), which then shows to its author, with a notice, and to
// the admins only.

import { describe, expect, test } from 'vite-plus/test'
import {
  block,
  canSee,
  comment,
  diaryAdd,
  diaryEntry,
  diaryList,
  dismissFlag,
  flag,
  flags,
  follow,
  followers,
  following,
  hide,
  listCreate,
  listGet,
  listsOf,
  profileHide,
  publicComments,
  publicProfile,
  signIn,
  unblock,
  unhide,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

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
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  if (done.exitCode === 0) return 'ok'
  const { code, reason } = done.output.error
  return reason === undefined ? code : `${code}/${reason}`
}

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

describe('flag', () => {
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
    expect(await codeOf(fixture.run(flags({})))).toBe(
      'invalid_usage/no_account',
    )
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
        fixture.run(
          flag({ target: 'profile:beto', reason: 'spam' }),
          {},
          ana.as,
        ),
      ),
    ).toBe('not_found')
    expect(
      await codeOf(
        fixture.run(
          flag({ target: 'profile:ana', reason: 'spam' }),
          {},
          ana.as,
        ),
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
})

describe('hide', () => {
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

    await fixture.ok(
      hide({ target: 'profile:ana', reason: 'spam' }),
      {},
      vera.as,
    )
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
        target.startsWith('film:')
          ? 'invalid_usage/invalid_target'
          : 'not_found',
      )
  })

  test('a Diário entry, a Lista and a comment are reported and hidden', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    const vera = await signUpAdmin(fixture, 'vera', 'Vera')
    const entry = await fixture.ok(
      diaryAdd({ film: 'tt9000101', rating: 9, writeup: 'O farol.' }),
      {},
      ana.as,
    )
    const list = await fixture.ok(
      listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
      {},
      ana.as,
    )
    const review = `diary:${entry.id}`
    const said = await fixture.ok(
      comment({ target: review, text: 'Spam' }),
      {},
      beto.as,
    )
    const targets = [review, `list:${list.id}`, `comment:${said.id}`]
    for (const target of targets)
      await fixture.ok(flag({ target, reason: 'spam' }), {}, carla.as)
    expect(
      (await fixture.ok(flags({}), {}, vera.as)).map((f) => [
        f.target,
        f.owner,
      ]),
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
      await codeOf(fixture.run(diaryEntry({ id: entry.id, viewer: 'carla' }))),
    ).toBe('not_found')
    expect(
      (await fixture.ok(diaryList({ handle: 'ana', viewer: 'carla' }))).total,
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
        await fixture.ok(diaryEntry({ id: entry.id, viewer })),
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
      await fixture.ok(diaryEntry({ id: entry.id, viewer: 'carla' })),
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

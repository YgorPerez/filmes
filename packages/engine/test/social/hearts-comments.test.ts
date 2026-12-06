// Curtidas and Comentários públicos (#601, map #459): a Pessoa with her own
// Conta hearts and comments on a public entry of the Diário or a public
// Lista she sees. Hearting twice is one Curtida; what is private, gone or
// unseen is `not_found`; the comment's author or the item's author takes a
// comment out; the counts go through the Visibilidade, and the derived
// tables follow each write, the reload and the rebuild.

import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  comment,
  commentEdit,
  commentRemove,
  publicComments,
  diaryAdd,
  diaryEdit,
  heart,
  listCreate,
  personCreate,
  rebuild,
  reloadData,
  setProfilePublic,
  signIn,
  socialCounts,
  socialTarget,
  unheart,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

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

/** Ana's public entry and public Lista, and Beto and Carla to react. */
const scene = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  const entry = await fixture.ok(
    diaryAdd({ film: 'tt9000101', rating: 9, writeup: 'O farol no fim.' }),
    {},
    ana.as,
  )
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

describe('hearts', () => {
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
      await fixture.ok(
        socialCounts({ targets: [review, list], viewer: 'beto' }),
      ),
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
    const { ana, beto, entryId, review } = await scene(fixture)
    const hidden = await fixture.ok(
      diaryAdd({ film: 'tt9000102', visibility: 'private' }),
      {},
      ana.as,
    )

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
      diaryEdit({ id: entryId, visibility: 'private' }),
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
})

describe('public comments', () => {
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
    expect(
      await fixture.ok(commentRemove({ id: betos.id }), {}, ana.as),
    ).toEqual({ id: betos.id, removed: true })
    expect(
      await fixture.ok(commentRemove({ id: carlas.id }), {}, carla.as),
    ).toEqual({ id: carlas.id, removed: true })
    expect(
      await failure(
        fixture.run(commentRemove({ id: carlas.id }), {}, carla.as),
      ),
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
      (
        await fixture.ok(publicComments({ target: review, viewer }))
      ).comments.map((c) => c.author)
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

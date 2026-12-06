// The Listas (#595, map #459): a Pessoa's own collections of films, ranked
// or not, with a note per film, public or only hers. They are documents
// `lists/<owner>/<id>.md` and rows of `film_lists` and `film_list_items`
// for the Feed; every read goes through the visibility rule, and a Lista
// someone may not see is `not_found`, as one that does not exist.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  listClone,
  listCreate,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  publicProfile,
  reloadData,
  setProfilePublic,
  signIn,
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

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** The rows of the derived database. */
const rows = (fixture: Fixture, sql: string) => {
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

describe('a Lista', () => {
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
    expect(await fixture.ok(listGet({ id: list.id, viewer: null }))).toEqual(
      list,
    )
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
      await codeOf(
        fixture.run(listGet({ id: secret.id, viewer: 'beto' }), {}, beto.as),
      ),
    ).toBe('not_found')
    expect(
      await codeOf(fixture.run(listGet({ id: secret.id, viewer: null }))),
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
      (await fixture.ok(publicProfile({ handle: 'ana', viewer: 'beto' })))
        .counts.lists,
    ).toBe(1)

    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana.as,
    )
    expect(
      await codeOf(fixture.run(listGet({ id: open.id, viewer: 'beto' }))),
    ).toBe('not_found')
    expect(
      await codeOf(fixture.run(listsOf({ handle: 'ana', viewer: 'beto' }))),
    ).toBe('not_found')
    expect(
      (await fixture.ok(listsOf({ handle: 'ana', viewer: 'ana' }), {}, ana.as))
        .lists,
    ).toHaveLength(2)
  })

  test('an unknown id or handle is not found', async () => {
    const fixture = useFixture()

    for (const id of ['0123456789', '../people/bruno'])
      expect(await codeOf(fixture.run(listGet({ id, viewer: null })))).toBe(
        'not_found',
      )
    expect(
      await codeOf(fixture.run(listsOf({ handle: 'ninguem', viewer: null }))),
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
      await codeOf(fixture.run(listClone({ id: secret.id }), {}, beto.as)),
    ).toBe('not_found')
    expect(fixture.docs.exists('lists/beto')).toBe(false)
  })

  test('is deleted by her, and another Conta neither edits nor deletes it', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const list = await fixture.ok(listCreate(TERROR), {}, ana.as)

    expect(
      await codeOf(
        fixture.run(listEdit({ id: list.id, title: 'minha' }), {}, beto.as),
      ),
    ).toBe('not_found')
    expect(
      await codeOf(fixture.run(listDelete({ id: list.id }), {}, beto.as)),
    ).toBe('not_found')

    expect(await fixture.ok(listDelete({ id: list.id }), {}, ana.as)).toEqual({
      id: list.id,
    })
    expect(fixture.docs.exists(`lists/ana/${list.id}.md`)).toBe(false)
    expect(
      await codeOf(fixture.run(listGet({ id: list.id, viewer: 'ana' }))),
    ).toBe('not_found')
    expect(
      rows(fixture, `SELECT id FROM film_lists`).map((r) => r['id']),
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
      await codeOf(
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
      rows(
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
      rows(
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
    expect(rows(fixture, 'SELECT id FROM film_lists')).toEqual([
      { id: list.id },
    ])
    expect(rows(fixture, 'SELECT film FROM film_list_items')).toHaveLength(3)
  })

  test('a broken document is invalid data', async () => {
    const fixture = useFixture()
    fixture.docs.write('lists/ana/0123456789.md', '---\ntitle: 3\n---\n')
    fixture.docs.write(
      'lists/ana/abcdefabcd.md',
      '---\ntitle: x\nranked: false\nvisibility: public\ncreated_on: 2026-11-01\nedited_on: 2026-11-01\nitems: [tt9000101]\n---\n',
    )

    for (const id of ['0123456789', 'abcdefabcd'])
      expect(await codeOf(fixture.run(listGet({ id, viewer: 'ana' })))).toBe(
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
      await codeOf(fixture.run(listGet({ id: '0123456789', viewer: 'ana' }))),
    ).toBe('invalid_data')
  })
})

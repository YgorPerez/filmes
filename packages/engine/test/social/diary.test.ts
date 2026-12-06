// The Diário (#592, map #459): a Pessoa with her own Conta keeps an entry
// per time she watched a film. Each entry is also a Já visto of hers with
// the Fonte "diário", and its Nota a Nota like the rating screen's: editing
// the entry edits that Fato, removing it removes it. Reads go through the
// Visibilidade: a private entry is hers alone.

import { describe, expect, test } from 'vite-plus/test'
import {
  consult,
  diaryAdd,
  diaryEdit,
  diaryEntry,
  diaryList,
  diaryRemove,
  personCreate,
  publicProfile,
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

/** `ok`, or the error's code and reason. */
const failure = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error
}

/** Her Fatos of the film, from notas and ja_visto. */
const factsOf = async (fixture: Fixture, person: string, film: string) =>
  (
    await fixture.ok(
      consult(
        `SELECT v.fato_id, v.tipo, n.nota, v.data, v.fonte FROM ja_vistos v LEFT JOIN notas n ON n.fato_id = v.fato_id WHERE v.pessoa = '${person}' AND v.filme_id = '${film}' ORDER BY v.data, v.fato_id`,
      ),
    )
  ).rows

describe('writing the Diário', () => {
  test('an entry is a document, and its Nota a Fato of the Fonte "diário"', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    const entry = await fixture.ok(
      diaryAdd({
        film: 'tt9000101',
        watched: '2026-11-18',
        rating: 9,
        writeup: '  O farol   no fim. ',
      }),
      {},
      ana.as,
    )

    expect(entry).toEqual({
      id: '2026-11-20-1',
      author: 'ana',
      film: 'tt9000101',
      title: 'O Farol de Areia',
      watched: '2026-11-18',
      rating: 9,
      rewatched: false,
      writeup: 'O farol   no fim.',
      spoiler: false,
      visibility: 'public',
      created: FIXTURE_TODAY,
      factId: entry.factId,
    })
    expect(entry.factId).toMatch(/^diario:/)
    const file = fixture.docs.read('diary/ana/2026-11-20-1.md')
    expect(file).toContain('film: tt9000101\n')
    expect(file).toContain('O farol   no fim.')
    expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([
      [entry.factId, 'nota', 4.5, '2026-11-18', 'diário'],
    ])
  })

  test('without a Nota it is a Já visto, dated today when she does not remember', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    const entry = await fixture.ok(
      diaryAdd({ film: 'tt9000102', watched: null }),
      {},
      ana.as,
    )

    expect(entry).toMatchObject({ watched: null, rating: null, writeup: null })
    expect(await factsOf(fixture, 'ana', 'tt9000102')).toEqual([
      [entry.factId, 'declarado', null, FIXTURE_TODAY, 'diário'],
    ])
  })

  test('editing the Nota edits the same Fato; removing the entry removes it', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const added = await fixture.ok(
      diaryAdd({ film: 'tt9000101', rating: 6 }),
      {},
      ana.as,
    )

    const edited = await fixture.ok(
      diaryEdit({
        id: added.id,
        rating: 8,
        spoiler: true,
        writeup: 'Ele morre.',
      }),
      {},
      ana.as,
    )
    expect(edited).toMatchObject({
      id: added.id,
      rating: 8,
      spoiler: true,
      writeup: 'Ele morre.',
      edited: FIXTURE_TODAY,
      factId: added.factId,
    })
    expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([
      [added.factId, 'nota', 4, FIXTURE_TODAY, 'diário'],
    ])

    const unrated = await fixture.ok(
      diaryEdit({ id: added.id, rating: null, writeup: null, watched: null }),
      {},
      ana.as,
    )
    expect(unrated).toMatchObject({
      rating: null,
      writeup: null,
      watched: null,
    })
    expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([
      [added.factId, 'declarado', null, FIXTURE_TODAY, 'diário'],
    ])

    const removed = await fixture.ok(diaryRemove({ id: added.id }), {}, ana.as)
    expect(removed).toEqual({ id: added.id, removed: true })
    expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([])
    expect(fixture.docs.exists(`diary/ana/${added.id}.md`)).toBe(false)
  })

  test('a Revisão is a second entry, and still one Nota in force', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const first = await fixture.ok(
      diaryAdd({ film: 'tt9000101', watched: '2025-01-10', rating: 6 }),
      {},
      ana.as,
    )

    const again = await fixture.ok(
      diaryAdd({
        film: 'tt9000101',
        watched: '2026-11-19',
        rating: 10,
        rewatched: true,
      }),
      {},
      ana.as,
    )

    expect(again).toMatchObject({ id: '2026-11-20-2', rewatched: true })
    expect((await factsOf(fixture, 'ana', 'tt9000101')).length).toBe(2)
    const inForce = await fixture.ok(
      consult(
        "SELECT fato_id, nota FROM notas_vigentes WHERE pessoa = 'ana' AND filme_id = 'tt9000101'",
      ),
    )
    expect(inForce.rows).toEqual([[again.factId, 5]])
    expect(first.factId).not.toBe(again.factId)
  })

  test('the logged-in Pessoa writes without a Conta, as a script would', async () => {
    const fixture = useFixture()

    const entry = await fixture.ok(
      diaryAdd({ film: 'tt9000103' }),
      {},
      { owner: 'bruno' },
    )

    expect(entry).toMatchObject({ author: 'bruno', watched: FIXTURE_TODAY })
  })

  test('what it refuses', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const add = (input: Parameters<typeof diaryAdd>[0], as = ana.as) =>
      failure(fixture.run(diaryAdd(input), {}, as))

    expect(await add({ film: 'tt9000101' }, {})).toMatchObject({
      code: 'invalid_usage',
    })
    expect(await add({ film: 'nm0000001' })).toMatchObject({
      code: 'invalid_usage',
    })
    expect(await add({ film: 'tt0000000' })).toMatchObject({
      code: 'unknown_target',
    })
    expect(await add({ film: 'tt9000101', rating: 11 })).toMatchObject({
      code: 'invalid_usage',
    })
    expect(await add({ film: 'tt9000101', watched: 'ontem' })).toMatchObject({
      code: 'invalid_usage',
    })
    expect(
      await add({ film: 'tt9000101', watched: '2026-11-21' }),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await add({ film: 'tt9000101', writeup: 'a'.repeat(20_001) }),
    ).toMatchObject({ code: 'invalid_usage' })
  })

  test('only her own entries are hers to edit or remove', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const entry = await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)

    for (const id of [entry.id, 'nenhuma', '../ana/x'])
      expect(
        await failure(fixture.run(diaryEdit({ id, rating: 3 }), {}, beto.as)),
      ).toMatchObject({ code: 'not_found' })
    expect(
      await failure(fixture.run(diaryRemove({ id: entry.id }), {}, beto.as)),
    ).toMatchObject({ code: 'not_found' })
    expect(fixture.docs.exists(`diary/ana/${entry.id}.md`)).toBe(true)
  })
})

describe('reading the Diário', () => {
  test('a private entry is hers alone; a spoiler comes flagged', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const secret = await fixture.ok(
      diaryAdd({ film: 'tt9000101', visibility: 'private' }),
      {},
      ana.as,
    )
    const spoiler = await fixture.ok(
      diaryAdd({ film: 'tt9000102', writeup: 'Ele morre.', spoiler: true }),
      {},
      ana.as,
    )

    for (const viewer of [null, beto.person]) {
      const list = await fixture.ok(diaryList({ handle: 'ana', viewer }))
      expect(list.entries.map((e) => e.id)).toEqual([spoiler.id])
      expect(list.entries[0]).toMatchObject({
        writeup: 'Ele morre.',
        spoiler: true,
      })
      expect(
        await failure(fixture.run(diaryEntry({ id: secret.id, viewer }))),
      ).toMatchObject({ code: 'not_found' })
    }
    const hers = await fixture.ok(diaryList({ handle: 'ana', viewer: 'ana' }))
    expect(hers.entries.map((e) => e.id)).toEqual([spoiler.id, secret.id])
    expect(
      await fixture.ok(diaryEntry({ id: secret.id, viewer: 'ana' })),
    ).toMatchObject({ visibility: 'private' })
    expect(
      (await fixture.ok(publicProfile({ handle: 'ana', viewer: null }))).counts
        .diary,
    ).toBe(1)
  })

  test('newest watched first, a page at a time', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    for (const watched of ['2026-01-01', null, '2026-03-01'])
      await fixture.ok(diaryAdd({ film: 'tt9000101', watched }), {}, ana.as)
    const dates = (list: { entries: readonly { watched: string | null }[] }) =>
      list.entries.map((e) => e.watched)

    const all = await fixture.ok(diaryList({ handle: 'ana', viewer: null }))
    expect(dates(all)).toEqual(['2026-03-01', '2026-01-01', null])
    expect(all).toMatchObject({ page: 1, total: 3 })

    const second = await fixture.ok(
      diaryList({ handle: 'ana', viewer: null, page: 2, pageSize: 2 }),
    )
    expect(dates(second)).toEqual([null])
    expect(
      await failure(
        fixture.run(diaryList({ handle: 'ana', viewer: null, page: 0 })),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
  })

  test('a closed Perfil, a Pessoa without a Conta and an unknown handle are not found', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const entry = await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)
    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana.as,
    )
    await fixture.ok(personCreate({ name: 'Lia' }), {}, ana.as)

    for (const handle of ['ana', 'lia', 'bruno', 'ninguem'])
      expect(
        await failure(fixture.run(diaryList({ handle, viewer: null }))),
      ).toMatchObject({ code: 'not_found' })
    expect(
      await failure(fixture.run(diaryEntry({ id: entry.id, viewer: null }))),
    ).toMatchObject({ code: 'not_found' })
    expect(
      (await fixture.ok(diaryList({ handle: 'ana', viewer: 'ana' }))).total,
    ).toBe(1)
  })
})

describe('the Diário’s documents', () => {
  test('a file out of the format is invalid_data; one that is not an entry is skipped', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)
    fixture.docs.write('diary/ana/notes.md', 'not an entry')
    fixture.docs.write('diary/ana/old/2026-01-01-1.md', 'not an entry')

    expect(
      (await fixture.ok(diaryList({ handle: 'ana', viewer: null }))).total,
    ).toBe(1)

    fixture.docs.write('diary/ana/2026-11-20-9.md', '---\nfilm: 3\n---\n')
    expect(
      await failure(fixture.run(diaryList({ handle: 'ana', viewer: null }))),
    ).toMatchObject({ code: 'invalid_data' })
  })
})

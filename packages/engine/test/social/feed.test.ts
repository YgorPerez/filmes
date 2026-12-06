// The Feed (#598, map #459): what the Pessoas she follows wrote in the
// Diário and the Listas they made or changed, newest first, a page at a
// time, each item through the visibility rule. Notas of an Import and what
// happens in Sessions never enter it.

import { describe, expect, test } from 'vite-plus/test'
import {
  block,
  diaryAdd,
  diaryEdit,
  feed,
  follow,
  listCreate,
  listEdit,
  setProfilePublic,
  signIn,
  unfollow,
  type FeedItem,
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

/** What each item is about: the film of an entry, the title of a Lista. */
const what = (items: readonly FeedItem[]) =>
  items.map((item) =>
    item.kind === 'diary'
      ? `${item.person.handle}:${item.entry.film}`
      : `${item.person.handle}:${item.list.title}`,
  )

const on = (day: string) => ({ FILMES_HOJE: day })

describe('the Feed', () => {
  test('has the public entries of whom she follows, not the private ones nor those of whom she does not', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

    const shown = await fixture.ok(
      diaryAdd({
        film: 'tt9000101',
        watched: '2026-11-18',
        rating: 9,
        writeup: 'O farol no fim.',
        spoiler: true,
      }),
      {},
      beto.as,
    )
    await fixture.ok(
      diaryAdd({ film: 'tt9000102', visibility: 'private' }),
      {},
      beto.as,
    )
    await fixture.ok(diaryAdd({ film: 'tt9000103' }), {}, caio.as)

    const page = await fixture.ok(feed({ viewer: 'ana' }))

    expect(page).toEqual({
      next: null,
      items: [
        {
          kind: 'diary',
          at: FIXTURE_TODAY,
          person: { handle: 'beto', name: 'Beto' },
          entry: {
            id: shown.id,
            film: 'tt9000101',
            title: shown.title,
            year: expect.any(Number),
            watched: '2026-11-18',
            rating: 9,
            rewatched: false,
            writeup: 'O farol no fim.',
            spoiler: true,
          },
        },
      ],
    })
  })

  test('has the public Listas of whom she follows, made or changed, and never her own', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(diaryAdd({ film: 'tt9000104' }), {}, ana.as)

    const made = await fixture.ok(
      listCreate({
        title: 'De terror',
        ranked: true,
        items: [
          { film: 'tt9000101', note: 'o primeiro' },
          { film: 'tt9000102' },
        ],
      }),
      on('2026-11-15'),
      beto.as,
    )
    const changed = await fixture.ok(
      listCreate({ title: 'Pra rever', items: [{ film: 'tt9000103' }] }),
      on('2026-11-10'),
      beto.as,
    )
    await fixture.ok(
      listEdit({
        id: changed.id,
        items: [{ film: 'tt9000103' }, { film: 'tt9000101' }],
      }),
      on('2026-11-17'),
      beto.as,
    )
    await fixture.ok(
      listCreate({ title: 'Só minha', visibility: 'private' }),
      {},
      beto.as,
    )

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(what(items)).toEqual(['beto:Pra rever', 'beto:De terror'])
    expect(items[0]).toMatchObject({
      kind: 'list',
      at: '2026-11-17',
      list: { id: changed.id, created: false, films: 2 },
    })
    expect(items[1]).toEqual({
      kind: 'list',
      at: '2026-11-15',
      person: { handle: 'beto', name: 'Beto' },
      list: {
        id: made.id,
        title: 'De terror',
        description: null,
        ranked: true,
        created: true,
        films: 2,
        preview: made.items.map((i) => ({
          film: i.film,
          title: i.title,
          year: i.year,
        })),
      },
    })
  })

  test('is newest first, and pages stay stable when items share a day', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
    await fixture.ok(diaryAdd({ film: 'tt9000105' }), on('2026-11-01'), beto.as)
    for (const film of ['tt9000101', 'tt9000102', 'tt9000103'])
      await fixture.ok(diaryAdd({ film }), {}, beto.as)
    await fixture.ok(diaryAdd({ film: 'tt9000104' }), {}, caio.as)
    await fixture.ok(listCreate({ title: 'Hoje' }), {}, caio.as)

    const whole = what((await fixture.ok(feed({ viewer: 'ana' }))).items)
    const pages: string[] = []
    let before: string | undefined
    for (;;) {
      const page = await fixture.ok(feed({ viewer: 'ana', before, limit: 2 }))
      pages.push(...what(page.items))
      if (page.next === null) break
      before = page.next
    }

    expect(whole).toHaveLength(6)
    expect(whole.at(-1)).toBe('beto:tt9000105')
    expect(pages).toEqual(whole)
  })

  test('a later entry on the same day comes before an earlier one, and an edit does not move it', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    const first = await fixture.ok(
      diaryAdd({ film: 'tt9000101' }),
      on('2026-11-18'),
      beto.as,
    )
    for (const film of ['tt9000102', 'tt9000103', 'tt9000104', 'tt9000105'])
      await fixture.ok(diaryAdd({ film }), on('2026-11-18'), beto.as)
    await fixture.ok(diaryEdit({ id: first.id, rating: 7 }), {}, beto.as)

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(what(items)).toEqual([
      'beto:tt9000105',
      'beto:tt9000104',
      'beto:tt9000103',
      'beto:tt9000102',
      'beto:tt9000101',
    ])
  })

  test('unfollowing empties it, and a Perfil closed later drops out', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
    await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, beto.as)
    await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)

    await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(
      setProfilePublic({ person: 'caio', public: false }),
      {},
      caio.as,
    )

    expect(await fixture.ok(feed({ viewer: 'ana' }))).toEqual({
      next: null,
      items: [],
    })
  })

  test('a Bloqueio either way takes the other out of her Feed', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'ana' }), {}, beto.as)
    await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, beto.as)
    await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)
    await fixture.ok(diaryAdd({ film: 'tt9000102' }), {}, ana.as)

    // Beto blocks Ana; Ana blocks Caio.
    await fixture.ok(block({ handle: 'ana' }), {}, beto.as)
    await fixture.ok(block({ handle: 'caio' }), {}, ana.as)

    expect(await fixture.ok(feed({ viewer: 'ana' }))).toEqual({
      next: null,
      items: [],
    })
    expect(await fixture.ok(feed({ viewer: 'beto' }))).toEqual({
      next: null,
      items: [],
    })
  })

  test('nobody logged in has an empty Feed, and a bad page size is invalid usage', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')

    expect(await fixture.ok(feed({ viewer: null }))).toEqual({
      next: null,
      items: [],
    })
    expect(await codeOf(fixture.run(feed({ viewer: 'ana', limit: 0 })))).toBe(
      'invalid_usage',
    )
    expect(await codeOf(fixture.run(feed({ viewer: 'ana', limit: 101 })))).toBe(
      'invalid_usage',
    )
    expect(await codeOf(fixture.run(feed({ viewer: 'ana', limit: 1.5 })))).toBe(
      'invalid_usage',
    )
  })
})

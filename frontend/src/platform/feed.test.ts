import {
  comment,
  diaryAdd,
  follow,
  heart,
  makeEngine,
  personRate,
  recommendSession,
  recordFeedback,
  watchedTarget,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { feedPage, watchedRows } from './feed'

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return as
}

const withEngine = async <A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
): Promise<A> => {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

describe('the Feed page', () => {
  it('has the entries of whom she follows, newest first, each with its poster slot, a page at a time', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    for (const film of ['tt9000101', 'tt9000102', 'tt9000103'])
      await fixture.ok(diaryAdd({ film, rating: 8 }), {}, beto)

    const first = await withEngine(fixture, (engine) =>
      feedPage(engine, 'ana', undefined, 2),
    )
    if (first === null) throw new Error('no feed')
    expect(
      first.items.map((item) => item.kind === 'diary' && item.entry.film),
    ).toEqual(['tt9000103', 'tt9000102'])
    expect(first.items[0]).toMatchObject({
      person: { handle: 'beto', name: 'Beto' },
      poster: null,
    })
    expect(first.next).not.toBeNull()

    const second = await withEngine(fixture, (engine) =>
      feedPage(engine, 'ana', first.next ?? undefined, 2),
    )
    expect(
      second?.items.map((item) => item.kind === 'diary' && item.entry.film),
    ).toEqual(['tt9000101'])
    expect(second?.next).toBeNull()
  })

  it('counts the Curtidas and comments of each item (#1039)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    const entry = await fixture.ok(
      diaryAdd({ film: 'tt9000101', rating: 8 }),
      {},
      beto,
    )
    const target = `diary:${entry.id}`
    await fixture.ok(heart({ target }), {}, ana)
    await fixture.ok(comment({ target, text: 'Também gostei.' }), {}, ana)

    const page = await withEngine(fixture, (engine) => feedPage(engine, 'ana'))
    expect(page?.items[0]?.counts).toEqual({ hearts: 1, comments: 1 })
  })
})

describe('the Feed session pick', () => {
  it('has a Sessão pick on its night, with the counts of her mark of the film (#1681)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['beto'], count: 3 }),
      { FILMES_HOJE: '2026-11-15' },
      { owner: 'beto', account: null },
    )
    const film = opened.films[0]!.id
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film, ratings: ['beto=4'] }),
      { FILMES_HOJE: '2026-11-16' },
      { owner: 'beto', account: null },
    )
    await fixture.ok(
      comment({ target: watchedTarget('beto', film), text: 'Que noite.' }),
      {},
      ana,
    )

    const page = await withEngine(fixture, (engine) => feedPage(engine, 'ana'))
    const pick = page?.items.find((item) => item.kind === 'session')
    expect(pick).toMatchObject({
      kind: 'session',
      person: { handle: 'beto' },
      pick: { film, day: '2026-11-15', rating: 8 },
      poster: null,
      counts: { hearts: 0, comments: 1 },
    })
  })
})

describe('the Feed shared views and empty states', () => {
  it('has Também viram: a row per Pessoa she follows, with the films the timeline has no day for', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    await fixture.ok(
      personRate({
        person: 'beto',
        ratings: [{ film: 'tt9000101', rating: 9 }],
        seen: ['tt9000102'],
      }),
      {},
      beto,
    )
    await fixture.ok(diaryAdd({ film: 'tt9000103', rating: 7 }), {}, beto)

    const rows = await withEngine(fixture, (engine) =>
      watchedRows(engine, 'ana'),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.person).toEqual({ handle: 'beto', name: 'Beto' })
    expect(rows[0]?.total).toBe(2)
    expect(
      rows[0]?.films
        .map((f) => [f.film, f.rating, f.poster])
        .toSorted((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['tt9000101', 9, null],
      ['tt9000102', null, null],
    ])
    expect(
      await withEngine(fixture, (engine) => watchedRows(engine, 'beto')),
    ).toEqual([])
  })

  it('is empty for whom follows no one', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    const page = await withEngine(fixture, (engine) => feedPage(engine, 'ana'))
    expect(page).toEqual({ items: [], next: null })
  })

  it('is null when the engine cannot answer', async () => {
    const fixture = useFixture()
    const broken = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
    try {
      expect(await feedPage(broken, 'ana')).toBeNull()
    } finally {
      await broken.dispose()
    }
  })
})

import {
  comment,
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
import { watch } from '../../../packages/engine/test/social/watch.ts'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { feedPage } from './feed'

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
  it('has the watches of whom she follows, newest first, each with its poster slot, a page at a time', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    for (const [film, watched] of [
      ['tt9000101', '2026-11-17'],
      ['tt9000102', '2026-11-18'],
      ['tt9000103', '2026-11-19'],
    ] as const)
      await fixture.ok(watch('beto', { film, watched, rating: 8 }), {}, beto)

    const first = await withEngine(fixture, (engine) =>
      feedPage(engine, 'ana', undefined, 2),
    )
    if (first === null) throw new Error('no feed')
    expect(
      first.items.map((item) => item.kind === 'watch' && item.watch.film),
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
      second?.items.map((item) => item.kind === 'watch' && item.watch.film),
    ).toEqual(['tt9000101'])
    expect(second?.next).toBeNull()
  })

  it('counts the Curtidas and comments of each item (#1039)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana)
    const entry = await fixture.ok(
      watch('beto', { film: 'tt9000101', rating: 8 }),
      {},
      beto,
    )
    const { target } = entry
    await fixture.ok(heart({ target }), {}, ana)
    await fixture.ok(comment({ target, text: 'Também gostei.' }), {}, ana)

    const page = await withEngine(fixture, (engine) => feedPage(engine, 'ana'))
    expect(page?.items[0]?.counts).toEqual({ hearts: 1, comments: 1 })
  })
})

describe('the Feed session pick', () => {
  it('has a Sessão pick on its night, with the counts of her mark of the film (#1681, #1746)', async () => {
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
      watch: { film, day: '2026-11-15', rating: 8 },
      with: { named: [], you: false, others: 0 },
      poster: null,
      counts: { hearts: 0, comments: 1 },
    })
  })
})

describe('the Feed shared views and empty states', () => {
  it('has her app watches, each with the counts of her mark of the film (#1746)', async () => {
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
    await fixture.ok(
      heart({ target: watchedTarget('beto', 'tt9000101') }),
      {},
      ana,
    )

    const page = await withEngine(fixture, (engine) => feedPage(engine, 'ana'))
    expect(
      page?.items
        .flatMap((item) =>
          item.kind === 'watch'
            ? [[item.watch.film, item.watch.rating, item.counts?.hearts]]
            : [],
        )
        .toSorted((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['tt9000101', 9, 1],
      ['tt9000102', null, 0],
    ])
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

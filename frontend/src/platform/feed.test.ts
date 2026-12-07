import {
  comment,
  diaryAdd,
  follow,
  heart,
  makeEngine,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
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

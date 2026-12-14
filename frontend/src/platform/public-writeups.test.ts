import {
  comment,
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
import { watch } from '../../../packages/engine/test/social/watch.ts'
import { writeupsPage } from './public-writeups'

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

describe('the Resenhas tab (#1680)', () => {
  it('has the Resenhas of anyone as Feed cards, the popular first, a page at a time', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const liked = await fixture.ok(
      watch('beto', { film: 'tt9000101', rating: 8, text: 'Lindo.' }),
      {},
      beto,
    )
    await fixture.ok(watch('beto', { film: 'tt9000102', rating: 7 }), {}, beto)
    await fixture.ok(
      watch('beto', { film: 'tt9000103', text: 'Longo demais.' }),
      {},
      beto,
    )
    const { target } = liked
    await fixture.ok(heart({ target }), {}, ana)
    await fixture.ok(comment({ target, text: 'Também.' }), {}, ana)

    const first = await withEngine(fixture, (engine) =>
      writeupsPage(engine, 'ana', undefined, 1),
    )
    if (first === null) throw new Error('no page')
    expect(first.items).toHaveLength(1)
    expect(first.items[0]).toMatchObject({
      kind: 'watch',
      person: { handle: 'beto', name: 'Beto' },
      watch: { film: 'tt9000101', rating: 8, text: 'Lindo.' },
      poster: null,
      counts: { hearts: 1, comments: 1 },
      popular: true,
    })
    expect(first.next).not.toBeNull()

    const second = await withEngine(fixture, (engine) =>
      writeupsPage(engine, 'ana', first.next ?? undefined, 1),
    )
    expect(second?.items.map((item) => item.watch.film)).toEqual(['tt9000103'])
    expect(second?.items[0]?.popular).toBe(false)
    expect(second?.next).toBeNull()
  })

  it('is null when the engine cannot answer', async () => {
    const fixture = useFixture()
    const broken = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
    try {
      expect(await writeupsPage(broken, 'ana')).toBeNull()
    } finally {
      await broken.dispose()
    }
  })
})

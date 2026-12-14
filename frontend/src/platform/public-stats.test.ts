import {
  makeEngine,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { watch } from '../../../packages/engine/test/social/watch.ts'
import { publicStatsPage, publicYearInReviewPage } from './public-stats'

/** A new Conta and her own Pessoa, as her first login makes them. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { as }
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

it('shows anyone her Estatísticas without a "só eu" watch', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    watch('ana', { film: 'tt9000101', watched: '2026-11-18', rating: 9 }),
    {},
    ana.as,
  )
  await fixture.ok(
    watch('ana', { film: 'tt9000102', rating: 2, private: true }),
    {},
    ana.as,
  )

  const page = await withEngine(fixture, (engine) =>
    publicStatsPage(engine, 'ana', null, null),
  )

  expect(page).toMatchObject({
    handle: 'ana',
    name: 'Ana',
    totals: { films: 1 },
    ratings: { count: 1, mean: 9 },
  })
})

it('is unknown for a Pessoa without a Perfil and for a year not offered', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')

  const [bruno, review, past] = await withEngine(fixture, (engine) =>
    Promise.all([
      publicStatsPage(engine, 'bruno', null, null),
      publicYearInReviewPage(engine, 'ana', null, 2026),
      publicYearInReviewPage(engine, 'ana', null, 2025),
    ]),
  )

  expect(bruno).toBe('unknown')
  expect(review).toBe('unknown')
  expect(past).toMatchObject({
    review: { handle: 'ana', name: 'Ana', year: 2025, totals: { films: 0 } },
    covers: {},
  })
})

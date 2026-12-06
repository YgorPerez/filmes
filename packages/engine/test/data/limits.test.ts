// Write limits per Conta (#527, map #458): a token bucket over the store's
// transactions. Numbers in `config/limits.toml`; an admin is exempt. The
// clock is the TestClock. The quotas are in quotas.test.ts.

import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vite-plus/test'
import { accountLimits, makeEngine, personCreate } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { AUTHOR, makeAdmin, signUp } from './accounts.ts'

/** Creates Pessoa `n`, giving `ok` or the error's code; never fails. */
const create = (n: number) =>
  personCreate({ name: `Pessoa ${n}`, author: AUTHOR }).pipe(
    Effect.as('ok'),
    Effect.catchTag('EngineError', (error) => Effect.succeed(error.code)),
  )

describe('write limits', () => {
  test('config/limits.toml has the numbers of #527', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(accountLimits)).toEqual({
      writes: { per_minute: 60, burst: 20 },
      quotas: { people: 200, open_sessions: 30, imports_per_day: 10 },
      sign_ups: { per_hour_per_ip: 20 },
    })
  })

  test('a burst of more than 20 writes is refused until the bucket refills', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const codes = await fixture.ok(
      Effect.gen(function* () {
        const at0: string[] = []
        for (let n = 1; n <= 21; n++) at0.push(yield* create(n))
        // One write a second comes back.
        yield* TestClock.adjust('1 second')
        const after = yield* create(22)
        return { at0, after }
      }).pipe(Effect.provide(TestClock.layer())),
      {},
      ana.as,
    )
    expect(codes.at0.slice(0, 20)).toEqual(Array(20).fill('ok'))
    expect(codes.at0[20]).toBe('rate_limited')
    expect(codes.after).toBe('ok')
  })

  test('the 61st write in a minute is refused; the next minute works', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const codes = await fixture.ok(
      Effect.gen(function* () {
        const done: string[] = []
        // 20 at once, then one a second: 60 writes in 40 seconds.
        for (let n = 1; n <= 20; n++) done.push(yield* create(n))
        for (let n = 21; n <= 60; n++) {
          yield* TestClock.adjust('1 second')
          done.push(yield* create(n))
        }
        yield* TestClock.adjust('1 second')
        const sixtyFirst = yield* create(61)
        // A minute after the first 20, they no longer count.
        yield* TestClock.adjust('19 seconds')
        const nextMinute = yield* create(62)
        return { done, sixtyFirst, nextMinute }
      }).pipe(Effect.provide(TestClock.layer())),
      {},
      ana.as,
    )
    expect(codes.done).toEqual(Array(60).fill('ok'))
    expect(codes.sixtyFirst).toBe('rate_limited')
    expect(codes.nextMinute).toBe('ok')
  })

  test('the refusal says what to do, in pt-BR', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const outcome = await fixture.run(
      Effect.gen(function* () {
        for (let n = 1; n <= 20; n++) yield* create(n)
        return yield* personCreate({ name: 'Pessoa 21', author: AUTHOR })
      }).pipe(Effect.provide(TestClock.layer())),
      {},
      ana.as,
    )
    expect(outcome.output).toEqual({
      error: {
        code: 'rate_limited',
        message:
          'Muitas gravações seguidas: o limite é de 60 por minuto. Espere um pouco e tente de novo.',
      },
    })
  })

  test('each Conta has her own bucket, and an admin has none', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    makeAdmin(fixture, beto.person)
    const engine = makeEngine(fixture.vars)
    try {
      const burst = (from: number) =>
        Effect.gen(function* () {
          const done: string[] = []
          for (let n = from; n < from + 25; n++) done.push(yield* create(n))
          return done
        }).pipe(Effect.provide(TestClock.layer()))
      const ofAna = await engine.run(burst(1), ana.as)
      const ofBeto = await engine.run(burst(100), beto.as)
      expect(ofAna.exitCode === 0 && ofAna.output.at(-1)).toBe('rate_limited')
      expect(ofBeto.exitCode === 0 && ofBeto.output).toEqual(
        Array(25).fill('ok'),
      )
    } finally {
      await engine.dispose()
    }
  })

  test('a run with no Conta (a script, the Session link) has no limit', async () => {
    const fixture = useFixture()
    const codes = await fixture.ok(
      Effect.gen(function* () {
        const done: string[] = []
        for (let n = 1; n <= 25; n++) done.push(yield* create(n))
        return done
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(codes).toEqual(Array(25).fill('ok'))
  })
})

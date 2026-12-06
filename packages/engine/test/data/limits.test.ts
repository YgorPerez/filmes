// Write limits and quotas per Conta (#527, map #458): a token bucket over
// the store's transactions, and quotas on the Pessoas a Conta keeps, the
// Sessions she has open and the imports of a day. Numbers in
// `config/limits.toml`; an admin is exempt. The clock is the TestClock.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vite-plus/test'
import {
  accountLimits,
  importImdb,
  joinSession,
  makeEngine,
  personCreate,
  recommendSession,
  signIn,
  storeAnswers,
  type RunOptions,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa, as the app passes them. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return {
    account: result.account,
    person: result.login.person,
    as: { account: result.account, owner: result.login.person } as RunOptions,
  }
}

/** The fixture's `limits.toml` with these quotas. */
const quotas = (
  fixture: Fixture,
  numbers: {
    people?: number
    open_sessions?: number
    imports_per_day?: number
  },
) => {
  const file = join(fixture.config, 'limits.toml')
  let text = readFileSync(file, 'utf8')
  for (const [key, value] of Object.entries(numbers))
    text = text.replace(new RegExp(`^${key} = \\d+`, 'm'), `${key} = ${value}`)
  writeFileSync(file, text)
}

/** Her Pessoa made an admin. */
const makeAdmin = (fixture: Fixture, person: string) => {
  const path = `people/${person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace('---\n', '---\nadmin: true\n'),
  )
}

/** `ok`, or the error's code. */
const codeOf = (exit: { exitCode: number; output: unknown }) =>
  exit.exitCode === 0
    ? 'ok'
    : (exit.output as { error: { code: string } }).error.code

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

describe('maintenance (#483)', () => {
  test('FILMES_MAINTENANCE=1 refuses every write, a script included, and reads go on', async () => {
    const fixture = useFixture()
    const before = await fixture.ok(storeAnswers)
    const on = { FILMES_MAINTENANCE: '1' }

    const write = await fixture.run(
      personCreate({ name: 'Durante', author: AUTHOR }),
      on,
    )

    expect(write.output).toEqual({
      error: {
        code: 'maintenance',
        message:
          'O filmes está em manutenção e não grava nada agora. Tente de novo em alguns minutos.',
      },
    })
    expect(await fixture.run(storeAnswers, on)).toEqual({
      exitCode: 0,
      output: before,
    })
    expect(await fixture.ok(storeAnswers)).toBe(before)
    expect(
      codeOf(
        await fixture.run(personCreate({ name: 'Depois', author: AUTHOR })),
      ),
    ).toBe('ok')
  })

  test('FILMES_MAINTENANCE takes only 0 or 1', async () => {
    const fixture = useFixture()
    expect(
      codeOf(await fixture.run(storeAnswers, { FILMES_MAINTENANCE: 'sim' })),
    ).toBe('invalid_config')
  })
})

describe('quotas', () => {
  test('a Conta keeps up to `people` Pessoas; the next is refused', async () => {
    const fixture = useFixture()
    quotas(fixture, { people: 2 })
    const ana = await signUp(fixture, 'ana', 'Ana')
    const run = (n: number) =>
      fixture.run(
        personCreate({ name: `Pessoa ${n}`, author: AUTHOR }),
        {},
        ana.as,
      )
    expect(codeOf(await run(1))).toBe('ok')
    expect(codeOf(await run(2))).toBe('ok')
    const third = await run(3)
    expect(third.output).toEqual({
      error: {
        code: 'quota_exceeded',
        reason: 'people_quota',
        message:
          'Esta conta já cuida de 2 Pessoas, o limite. Tire uma antes de criar outra.',
      },
    })
    expect(fixture.docs.exists('people/pessoa-3.md')).toBe(false)
  })

  test('a guest of the Session link counts for the Session Dono', async () => {
    const fixture = useFixture()
    quotas(fixture, { people: 1 })
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
      {},
      ana.as,
    )
    const joined = await fixture.run(
      joinSession({ session: opened.session.id, name: 'Dora' }),
      {},
      { account: null },
    )
    expect(codeOf(joined)).toBe('quota_exceeded')
  })

  test('a Conta has up to `open_sessions` open Sessions; the next is refused', async () => {
    const fixture = useFixture()
    quotas(fixture, { open_sessions: 1 })
    const ana = await signUp(fixture, 'ana', 'Ana')
    const open = () =>
      fixture.run(
        recommendSession({ attendees: ['ana'], count: 3 }),
        {},
        ana.as,
      )
    expect(codeOf(await open())).toBe('ok')
    const second = await open()
    expect(second.output).toEqual({
      error: {
        code: 'quota_exceeded',
        reason: 'sessions_quota',
        message:
          'Esta conta já tem 1 Sessão aberta, o limite. Conte como foi ou exclua uma antes de abrir outra.',
      },
    })
  })

  test('a Conta makes up to `imports_per_day` imports a day; the next is refused', async () => {
    const fixture = useFixture()
    quotas(fixture, { imports_per_day: 1 })
    const ana = await signUp(fixture, 'ana', 'Ana')
    const csv = readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))
    const importing = (content: Uint8Array, today = '2026-11-20') =>
      fixture.run(
        importImdb({
          person: ana.person,
          original: 'ratings.csv',
          content,
          author: AUTHOR,
        }),
        { FILMES_HOJE: today },
        ana.as,
      )
    expect(codeOf(await importing(csv))).toBe('ok')
    // The same file again stores nothing new: it does not count.
    expect(codeOf(await importing(csv))).toBe('ok')
    const other = Buffer.concat([csv, Buffer.from('\n')])
    const refused = await importing(other)
    expect(refused.output).toEqual({
      error: {
        code: 'quota_exceeded',
        reason: 'imports_quota',
        message:
          'Esta conta já fez 1 import hoje, o limite. Tente de novo amanhã.',
      },
    })
    expect(codeOf(await importing(other, '2026-11-21'))).toBe('ok')
  })

  test('an admin has no quota', async () => {
    const fixture = useFixture()
    quotas(fixture, { people: 1 })
    const ana = await signUp(fixture, 'ana', 'Ana')
    makeAdmin(fixture, ana.person)
    for (const n of [1, 2, 3])
      expect(
        codeOf(
          await fixture.run(
            personCreate({ name: `Pessoa ${n}`, author: AUTHOR }),
            {},
            ana.as,
          ),
        ),
      ).toBe('ok')
  })
})

describe('sign-ups', () => {
  test('a login that would make a new account is refused when the caller allows none; an account that exists logs in', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    const closed = { newAccounts: false }
    expect(
      await fixture.ok(
        signIn(
          { sub: 'beto', email: 'beto@example.org', name: 'Beto' },
          closed,
        ),
      ),
    ).toEqual({ kind: 'limited' })
    expect(fixture.docs.exists('people/beto.md')).toBe(false)
    const again = await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }, closed),
    )
    expect(again.kind).toBe('account')
  })
})

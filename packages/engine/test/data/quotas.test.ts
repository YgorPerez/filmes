// Quotas per Conta (#527, map #458): the Pessoas a Conta keeps, the
// Sessions she has open and the imports of a day, the store in maintenance
// (#483) and the sign-ups. Numbers in `config/limits.toml`; an admin is
// exempt.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  importImdb,
  joinSession,
  personCreate,
  recommendSession,
  signIn,
  storeAnswers,
} from '../../src/index.ts'
import { ROOT, useFixture } from '../fixture.ts'
import { AUTHOR, makeAdmin, quotas, signUp } from './accounts.ts'

/** `ok`, or the error's code. */
const codeOf = (exit: { exitCode: number; output: unknown }) =>
  exit.exitCode === 0
    ? 'ok'
    : (exit.output as { error: { code: string } }).error.code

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

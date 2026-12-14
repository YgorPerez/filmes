import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vite-plus/test'
import {
  accountLimits,
  makeEngine,
  personCreate,
  importImdb,
  joinSession,
  recommendSession,
  signIn,
  storeAnswers,
  formatRating,
  readRating,
  pyFloat,
  pyInt,
} from '../../src/index.ts'
import { useFixture, ROOT } from '../fixture.ts'
import { AUTHOR, makeAdmin, signUp, quotas } from './accounts.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  isMapping,
  parseYaml,
  pyDate,
  pyIterate,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  stringifyYaml,
  yamlToJson,
  YamlError,
  type YamlValue,
} from '../../src/data/yaml.ts'

// Limits

// Write limits per Conta (#527, map #458): a token bucket over the store's
// transactions. Numbers in `config/limits.toml`; an admin is exempt. The
// clock is the TestClock. The quotas are in quotas.test.ts.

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

// Quotas

// Quotas per Conta (#527, map #458): the Pessoas a Conta keeps, the
// Sessions she has open and the imports of a day, the store in maintenance
// (#483) and the sign-ups. Numbers in `config/limits.toml`; an admin is
// exempt.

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

// Rating

// The Nota scales (`filmes/dados/nota.py`): 0,5 to 5, or 1 to 10 with
// "/10", worth half. tests/test_pessoa_visto.py and test_feedback.py check
// them through `pessoa visto` and `feedback`; these go straight to the
// parser.

describe('a Nota as the Dono writes it', () => {
  test.each([
    ['4', 4, null],
    [' 4,5 ', 4.5, null],
    ['4.5', 4.5, null],
    ['0,5', 0.5, null],
    ['8/10', 4, '8/10'],
    ['9,5 / 10', 4.75, '9,5/10'],
    ['10/10', 5, '10/10'],
  ])('%j', async (text, rating, tenScale) => {
    const fixture = useFixture()

    expect(await fixture.ok(readRating(text))).toEqual({ rating, tenScale })
  })

  test.each([
    [
      '8',
      'nota fora da escala de 0,5 a 5: \'8\' (se é de 1 a 10, escreva "8/10")',
    ],
    ['0,2', "nota fora da escala de 0,5 a 5: '0,2'"],
    ['11/10', "nota de 1 a 10 fora da escala: '11/10'"],
    ['nan/10', "nota de 1 a 10 fora da escala: 'nan/10'"],
    ['4/5', 'nota inválida: \'4/5\' (use de 0,5 a 5, ou de 1 a 10 com "/10")'],
    ['boa', 'nota inválida: \'boa\' (use de 0,5 a 5, ou de 1 a 10 com "/10")'],
    ["4'", 'nota inválida: "4\'" (use de 0,5 a 5, ou de 1 a 10 com "/10")'],
  ])('%j is invalid_usage', async (text, message) => {
    const fixture = useFixture()

    const outcome = await fixture.run(readRating(text))

    expect(outcome).toEqual({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', message } },
    })
  })

  test('is shown with a comma, without a needless decimal', () => {
    expect([5, 4.5, 0.5, 4.75].map(formatRating)).toEqual([
      '5',
      '4,5',
      '0,5',
      '4,75',
    ])
  })
})

// Yaml

describe('YAML as PyYAML reads it', () => {
  test.each([
    ['a: [unclosed\n', /sufficiently indented/],
    ['a: !!binary aGk=\n', /Unresolved tag/],
    ['a: <<\n', /no constructor|could not determine a constructor/],
    ['{<<: 1}\n', /mappings for merging/],
    ['? [a]\n: 1\n', /unhashable key/],
    ['a: 0b_\n', /invalid literal for int\(\) with base 2/],
    ['a: =\n', /tag:yaml.org,2002:value/],
    ['a: "\x7f"\n', /unacceptable character #x007f/],
  ])('refuses what PyYAML refuses: %j', (text, message) => {
    expect(() => parseYaml(text)).toThrow(message)
  })

  test('timestamps become the str() of the date or datetime', () => {
    const at = (text: string) => {
      const value = parseYaml(`v: ${text}\n`)
      return isMapping(value) ? value.get('v') : undefined
    }
    expect(at('2026-11-20')).toBe('2026-11-20')
    expect(at('2026-1-5 1:02:03')).toBe('2026-01-05 01:02:03')
    expect(at('2026-11-20T10:00:00.5Z')).toBe(
      '2026-11-20 10:00:00.500000+00:00',
    )
    expect(at('2026-11-20 10:00:00 -3:30')).toBe('2026-11-20 10:00:00-03:30')
    expect(at('2026-11-20 10:00:00 -0')).toBe('2026-11-20 10:00:00+00:00')
    for (const bad of [
      '2026-02-30',
      '0000-01-01',
      '2026-13-01',
      '2026-11-20 24:00:00',
      '2026-11-20 10:60:00',
      '2026-11-20 10:00:60',
      '2026-11-20 10:00:00+24',
    ])
      expect(() => at(bad)).toThrow(YamlError)
  })
})

describe("Python's view of a value", () => {
  test('truthiness, str(), repr() and iteration', () => {
    const map = new Map<string, YamlValue>([['a', [pyInt(1), null, true]]])
    expect(
      (
        [
          '',
          'x',
          null,
          true,
          false,
          pyInt(0),
          pyInt(2n),
          pyFloat(0),
          pyFloat(0.5),
          [],
          [null],
          new Map(),
          map,
        ] satisfies YamlValue[]
      ).map((value) => pyTruthy(value)),
    ).toEqual([
      false,
      true,
      false,
      true,
      false,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ])
    expect(pyTruthy(undefined)).toBe(false)
    expect(pyReprValue(map)).toBe("{'a': [1, None, True]}")
    expect(pyStrValue(map)).toBe("{'a': [1, None, True]}")
    expect(pyStrValue(pyFloat(4))).toBe('4.0')
    expect(pyIterate('Ana')).toEqual(['A', 'n', 'a'])
    expect(pyIterate(map)).toEqual(['a'])
    expect(pyIterate([true])).toEqual([true])
    expect(() => pyIterate(pyInt(1))).toThrow("'int' object is not iterable")
    expect(() => pyIterate(null)).toThrow("'NoneType'")
    expect(() => pyIterate(false)).toThrow("'bool'")
    expect(() => pyIterate(pyFloat(1))).toThrow("'float'")
  })
})

describe('a date the engine writes', () => {
  test('goes plain, as PyYAML writes a date, and reads back as its text', () => {
    const text = stringifyYaml(
      new Map<string, YamlValue>([
        ['date', pyDate('2026-11-20')],
        ['text', '2026-11-20'],
      ]),
    )

    expect(text).toBe("{date: 2026-11-20, text: '2026-11-20'}\n")
    expect(parseYaml(text)).toEqual(
      new Map([
        ['date', '2026-11-20'],
        ['text', '2026-11-20'],
      ]),
    )
  })

  test('is a date to Python', () => {
    const date = pyDate('2026-01-05')

    expect(pyTruthy(date)).toBe(true)
    expect(pyStrValue(date)).toBe('2026-01-05')
    expect(pyReprValue(date)).toBe('datetime.date(2026, 1, 5)')
    expect(yamlToJson(new Map([['d', date]]))).toEqual({ d: '2026-01-05' })
    expect(() => pyIterate(date)).toThrow(
      "TypeError: 'datetime.date' object is not iterable",
    )
  })
})

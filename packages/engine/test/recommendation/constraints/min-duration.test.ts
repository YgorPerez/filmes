// Duração mínima (`minDuration`, #540): "nada curto", "pelo menos 2h". The
// film shorter than the minimum is out; a film with no runtime in the
// Catálogo passes, since nobody can say it is short. Maré Baixa is set to
// 75 minutes and Cidade de Vidro to no runtime on this copy.

import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  readConstraints,
  recommend,
  Sqlite,
  storedConstraints,
  type RecommendRequest,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { engineRecommendation, film, titles } from '../support.ts'

const change = (sql: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    yield* sqlite.write((db) => db.run(sql))
  })

/** Maré Baixa down to 75 minutes, Cidade de Vidro with no runtime. */
const shorten = async (fixture: Fixture): Promise<Fixture> => {
  await fixture.ok(
    change("UPDATE filmes SET duracao_min = 75 WHERE id = 'tt9000102'"),
  )
  await fixture.ok(
    change("UPDATE filmes SET duracao_min = NULL WHERE id = 'tt9000103'"),
  )
  return fixture
}

const all = (fixture: Fixture, request: Partial<RecommendRequest> = {}) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100, ...request })

test('removes the 75-minute film and keeps the one with no runtime', async () => {
  const fixture = await shorten(useFixture())
  expect(titles(await all(fixture))).toContain('Maré Baixa')

  const out = await all(fixture, { minDuration: 90 })

  expect(titles(out)).not.toContain('Maré Baixa') // 75 min
  expect(titles(out)).toContain('Cidade de Vidro') // no runtime
  expect(titles(out)).toContain('As Horas Lentas') // 104 min
  const runtimes = out.films.flatMap((f) =>
    f.runtimeMinutes === null ? [] : [f.runtimeMinutes],
  )
  expect(Math.min(...runtimes)).toBeGreaterThanOrEqual(90)
  expect(out.constraints['min_duration']).toMatchObject({
    minMinutes: 90,
    removed: expect.any(Number),
  })
})

test('a film that lasts long enough shows the line, one with no runtime shows none', async () => {
  const out = await all(await shorten(useFixture()), { minDuration: 90 })

  expect(
    film(out, 'As Horas Lentas').filmLines.map((line) => line.text),
  ).toContain('duração 1h44, acima do mínimo de 1h30')
  expect(
    film(out, 'Cidade de Vidro').filmLines.some((line) =>
      line.text.startsWith('duração'),
    ),
  ).toBe(false)
})

test('with the maximum, only the films in between pass', async () => {
  const out = await all(await shorten(useFixture()), {
    minDuration: 100,
    maxDuration: 104,
  })

  for (const f of out.films) {
    expect(f.runtimeMinutes).toBeGreaterThanOrEqual(100)
    expect(f.runtimeMinutes).toBeLessThanOrEqual(104)
  }
  expect(titles(out)).toContain('As Horas Lentas')
})

test('below 1 minute is invalid usage', async () => {
  const outcome = await useFixture().run(
    recommend({ attendees: ['dono'], minDuration: 0 }),
  )

  expect(outcome).toEqual({
    exitCode: 2,
    output: {
      error: {
        code: 'invalid_usage',
        message: 'a duração mínima precisa ser 1 minuto ou mais',
      },
    },
  })
})

test('the Session stores it, and it reads "pelo menos 1h30"', async () => {
  const asked = await Effect.runPromise(readConstraints({ minDuration: 90 }))

  expect(storedConstraints(asked)).toEqual([
    { name: 'min_duration', min_minutes: 90 },
  ])
  expect(constraintLabel({ name: 'min_duration', min_minutes: 90 })).toBe(
    'pelo menos 1h30',
  )
})

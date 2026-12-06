// Com fulano (`withPeople`, #649): only the films with one of the people
// asked in a direção, roteiro, elenco (any billing), fotografia or produtor
// edge pass. In the fixture (LEIAME) Helena Prado (Q9000001) directs 101–106
// and Sombra Morna (3401); 106 has too few votes and Sombra Morna too low a
// rating to be Candidates. Rita Lobo (Q9001902) is in the cast of Ponte
// Aérea (201), Voo Noturno (1902) and Escala em Lisboa (3501), where she is
// past the first 3 credits.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  readConstraints,
  recommend,
  storedConstraints,
  type Recommendation,
  type RecommendRequest,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { engineRecommendation, titles } from '../support.ts'

const HELENA_PRADO = 'Q9000001'
const RITA_LOBO = 'Q9001902'

const all = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100, ...request })

const failure = async (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) => {
  const outcome = await fixture.run(
    recommend({ attendees: ['dono'], ...request }),
  )
  return (outcome.output as { error: { code: string; message: string } }).error
}

describe('with a person', () => {
  test("a director's films pass and the rest leave", async () => {
    const out = await all(useFixture(), { withPeople: [HELENA_PRADO] })

    expect(new Set(titles(out))).toEqual(
      new Set([
        'O Farol de Areia',
        'Maré Baixa',
        'Cidade de Vidro',
        'As Horas Lentas',
        'Sal e Ferrugem',
      ]),
    )
    expect(out.constraints['with_person']).toMatchObject({
      people: [HELENA_PRADO],
      names: ['Helena Prado'],
    })
  })

  test('a cast member past the first 3 credits still passes', async () => {
    const out = await all(useFixture(), { withPeople: [RITA_LOBO] })

    expect(titles(out)).toContain('Escala em Lisboa')
    expect(new Set(titles(out))).toEqual(
      new Set(['Ponte Aérea', 'Voo Noturno', 'Escala em Lisboa']),
    )
  })

  test('with several people, a film with any of them passes', async () => {
    const out = await all(useFixture(), {
      withPeople: [HELENA_PRADO, RITA_LOBO],
    })

    expect(titles(out)).toHaveLength(8)
  })

  test('a person out of the Catálogo is unknown_target', async () => {
    expect(await failure(useFixture(), { withPeople: ['Q123456789'] })).toEqual(
      {
        code: 'unknown_target',
        message: "'Q123456789' não está no Catálogo",
      },
    )
  })

  test('an id that is not a Wikidata QID is invalid usage', async () => {
    expect(
      (await failure(useFixture(), { withPeople: ['Helena Prado'] })).code,
    ).toBe('invalid_usage')
  })

  test('the Session stores it, and it reads "com Helena Prado"', async () => {
    const asked = await Effect.runPromise(
      readConstraints({ withPeople: [HELENA_PRADO] }),
    )

    expect(storedConstraints(asked)).toEqual([
      { name: 'with_person', people: [HELENA_PRADO], names: [] },
    ])
    expect(
      constraintLabel({
        name: 'with_person',
        people: [HELENA_PRADO, RITA_LOBO],
        names: ['Helena Prado', 'Rita Lobo'],
      }),
    ).toBe('com Helena Prado e Rita Lobo')
  })
})

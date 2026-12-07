// Filtros de lista (`filters`, #988): the Galeria's list filters as a
// Restrição. Include is OR within a field and AND across fields, exclude
// takes out a film with any value; in a Session a refazer keeps them and
// empty ones drop them. In the fixture (LEIAME) Helena Prado (Q9000001)
// directs O Farol de Areia, Maré Baixa, Cidade de Vidro, As Horas Lentas and
// Sal e Ferrugem among the Candidatos; As Horas Lentas is on Netflix in
// TMDB's recorded offers.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  readConstraints,
  recommend,
  recommendSession,
  storedConstraints,
  type RecommendRequest,
  type RecommendSessionRequest,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { RECORDINGS } from '../../sources/support.ts'
import { engineRecommendation, titles } from '../support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const HELENA_PRADO = 'Q9000001'
const HELENA_FILMS = [
  'O Farol de Areia',
  'Maré Baixa',
  'Cidade de Vidro',
  'As Horas Lentas',
  'Sal e Ferrugem',
]

const all = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
  vars = {},
) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 100, ...request },
    vars,
  )

describe('list filters', () => {
  test('exclude takes out the films of any excluded value', async () => {
    const fixture = useFixture()
    const everything = titles(await all(fixture))

    const out = await all(fixture, {
      filters: { exclude: { people: [HELENA_PRADO] } },
    })

    expect(new Set(titles(out))).toEqual(
      new Set(everything.filter((title) => !HELENA_FILMS.includes(title))),
    )
  })

  test('include keeps only the films of an included value, AND across fields', async () => {
    const fixture = useFixture()

    const hers = await all(fixture, {
      filters: { include: { people: [HELENA_PRADO] } },
    })
    const romance = await all(fixture, {
      filters: { include: { people: [HELENA_PRADO], genres: ['Romance'] } },
    })

    expect(new Set(titles(hers))).toEqual(new Set(HELENA_FILMS))
    expect(titles(romance)).toEqual(['Maré Baixa'])
    expect(romance.constraints['list_filters']).toMatchObject({
      include: { people: [HELENA_PRADO], genres: ['Romance'] },
      label: 'só Romance, Helena Prado',
    })
  })

  test('agrees with the same request through the older fields', async () => {
    const fixture = useFixture()

    const filters = await all(fixture, {
      filters: { include: { tags: ['Romance', 'Terror'] } },
    })
    const onlyTags = await all(fixture, { onlyTags: ['Romance', 'Terror'] })

    expect(titles(filters)).toEqual(titles(onlyTags))
  })

  test('an excluded streaming service takes out the film on it', async () => {
    const fixture = useFixture()
    const everything = titles(await all(fixture, {}, TMDB))

    const out = await all(
      fixture,
      { filters: { exclude: { services: [NETFLIX] } } },
      TMDB,
    )

    expect(everything).toContain('As Horas Lentas')
    expect(titles(out)).toEqual(
      everything.filter((title) => title !== 'As Horas Lentas'),
    )
  })

  test('an included service keeps only the film on it, and without the TMDB key it warns and removes nothing', async () => {
    const fixture = useFixture()
    const filters = { include: { services: [NETFLIX] } }

    const ours = await all(fixture, { filters }, TMDB)
    const keyless = await all(fixture, { filters })

    expect(titles(ours)).toEqual(['As Horas Lentas'])
    expect(titles(keyless)).toEqual(titles(await all(fixture)))
    expect(keyless.warnings.join(' ')).toContain('FILMES_TMDB_CHAVE')
  })

  test('a value of the wrong shape or outside the vocabulary is invalid usage', async () => {
    const fixture = useFixture()
    for (const filters of [
      { exclude: { decades: [1985] } },
      { exclude: { moods: ['xpto'] } },
    ]) {
      const outcome = await fixture.run(
        recommend({ attendees: ['dono'], filters }),
      )
      expect((outcome.output as { error: { code: string } }).error.code).toBe(
        'invalid_usage',
      )
    }
  })

  test('the Session stores it, and it reads as asked', async () => {
    const asked = await Effect.runPromise(
      readConstraints({
        filters: {
          include: { genres: ['Drama', 'Drama'], decades: [] },
          exclude: { decades: [1980] },
        },
      }),
    )

    expect(storedConstraints(asked)).toEqual([
      {
        name: 'list_filters',
        include: { genres: ['Drama'] },
        exclude: { decades: [1980] },
      },
    ])
    expect(
      constraintLabel({
        name: 'list_filters',
        include: { genres: ['Drama', 'Comedy'], decades: [1990] },
        exclude: { genres: ['Horror'], people: [HELENA_PRADO] },
        names: { [HELENA_PRADO]: 'Helena Prado' },
      }),
    ).toBe('só Drama ou Comédia, anos 1990; sem Terror, Helena Prado')
    const none = await Effect.runPromise(readConstraints({ filters: {} }))
    expect(none.map((c) => c.name)).not.toContain('list_filters')
  })
})

describe('in a Session', () => {
  const open = (fixture: Fixture, request: RecommendSessionRequest) =>
    fixture.ok(recommendSession({ count: 5, ...request }))

  test('a refazer keeps the filters, and empty ones drop them', async () => {
    const fixture = useFixture()
    const filters = { include: { people: [HELENA_PRADO] } }
    const session = await open(fixture, { attendees: ['dono'], filters })
    const id = session.session.id

    const kept = await open(fixture, { attendees: ['dono'], session: id })
    const dropped = await open(fixture, {
      attendees: ['dono'],
      session: id,
      filters: {},
    })

    expect(kept.constraints['list_filters']).toMatchObject(filters)
    expect(kept.films.every((f) => HELENA_FILMS.includes(f.title))).toBe(true)
    expect(dropped.constraints).not.toHaveProperty('list_filters')
  })

  test('never relaxes: a short list stays short', async () => {
    const fixture = useFixture()

    const session = await open(fixture, {
      attendees: ['dono'],
      filters: { include: { people: [HELENA_PRADO], genres: ['Romance'] } },
      // Maré Baixa is a Já visto of his: the only film the filters leave.
      unseen: false,
    })

    expect(session.films.map((f) => f.title)).toEqual(['Maré Baixa'])
    expect(session.shortfall).toMatchObject({ asked: 5, found: 1 })
    expect(session.shortfall?.relaxed ?? []).toEqual([])
  })
})

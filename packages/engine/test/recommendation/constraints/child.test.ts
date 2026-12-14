import { describe, expect, test } from 'vite-plus/test'
import { Effect } from 'effect'
import {
  consult,
  constraintLabel,
  readConstraints,
  rebuild,
  recommend,
  storedConstraints,
  type EvidenceJson,
  type Recommendation,
  type Vars,
  type RecommendedFilm,
  personVeto,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { RECORDINGS } from '../../sources/support.ts'
import {
  expectRanking,
  engineRecommendation,
  film,
  titles,
  weightsWith,
  withoutPosterWarning,
} from '../support.ts'

// Child

// `tests/test_restricoes.py`, the child cases (`child`). In the fixture
// (classificacoes.csv, adultos.csv):
//   L: O Farol de Areia (ClassInd L), Maré Baixa (Kijkwijzer AL; CNC "tous
//      publics" does not count)
//   6: Cidade de Vidro (FSK 6), A Volta do Mar (Medierådet 7), Asfalto
//      Quente (ClassInd 6)
//   12: As Horas Lentas (ClassInd 12, which beats MPA R), Sal e Ferrugem
//       (MPA PG and BBFC 12A: the highest holds), O Último Bonde (CNC -12)
//   14: Rio Abaixo (MPA PG-13). 16: Fronteira (MPA R), Barulho (BBFC 15),
//       Explosão Final (Medierådet 15, FSK 16)
//   no local rating: Noite de Estreia (only EIRIN G), Vento Norte, Inverno
//   em Lisboa, Ponte Aérea
//   Jardim Suspenso: isAdult on IMDb
// OMDb recordings: Vento Norte PG, Noite de Estreia PG-13, Inverno em
// Lisboa Not Rated, Jardim Suspenso G (but isAdult), Ponte Aérea no record.

const ONLY_L = new Set(['O Farol de Areia', 'Maré Baixa'])
const UP_TO_6 = new Set([
  ...ONLY_L,
  'Cidade de Vidro',
  'A Volta do Mar',
  'Asfalto Quente',
])
const UP_TO_12 = new Set([
  ...UP_TO_6,
  'As Horas Lentas',
  'Sal e Ferrugem',
  'O Último Bonde',
])

const WITH_OMDB = {
  FILMES_OMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
} as const

/** No key and no recordings: only the cache answers. */
const OFFLINE = {
  FILMES_OMDB_CHAVE: undefined,
  FILMES_DDD_CHAVE: undefined,
  FILMES_GRAVACOES: '/nonexistent/recordings',
} as const

const all = (
  fixture: Fixture,
  child: number,
  vars: Vars = {},
): Promise<Recommendation> =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 100, child },
    vars,
  )

const ratingLine = (out: Recommendation, title: string): EvidenceJson => {
  const lines = film(out, title).filmLines.filter(
    (e: EvidenceJson) => !e.text.endsWith(' no IMDb'),
  )
  expect(lines).toHaveLength(1)
  for (const line of lines) expect(line.person).toBeNull()
  return lines[0] as EvidenceJson
}

describe('the local rating chain', () => {
  test('a child of 7 gets only films up to 6', async () => {
    expect(new Set(titles(await all(useFixture(), 7)))).toEqual(UP_TO_6)
  })

  test('a child with no age holds as L', async () => {
    expect(new Set(titles(await all(useFixture(), 0)))).toEqual(ONLY_L)
  })

  test('a child of 12 gets up to 12', async () => {
    expect(new Set(titles(await all(useFixture(), 12)))).toEqual(UP_TO_12)
  })

  test('a child of 17 gets no adult film and none without a rating', async () => {
    const out = new Set(titles(await all(useFixture(), 17)))

    expect(out.has('Jardim Suspenso')).toBe(false) // isAdult
    expect(out.has('Vento Norte')).toBe(false) // no rating anywhere
    expect(out.has('Fronteira')).toBe(true) // 16
  })

  test('ClassInd holds directly, with no conversion', async () => {
    const fixture = useFixture()
    const line = ratingLine(await all(fixture, 12), 'As Horas Lentas')

    expect(line.text).toBe('classificação 12 (ClassInd)')
    expect([line.source, line.date, line.strength, line.kind]).toEqual([
      'Wikidata P3216',
      '2026-11-20',
      'strong',
      'metadata',
    ])
    const { rows } = await fixture.ok(
      consult(
        "SELECT fato_id FROM classificacoes WHERE filme_id = 'tt9000104' AND propriedade = 'P3216'",
      ),
    )
    expect(rows.map(([id]) => id)).toContain(line.factId)
  })

  test('without ClassInd the highest rating holds and the line says it was converted', async () => {
    const out = await all(useFixture(), 12)

    expect(ratingLine(out, 'Sal e Ferrugem').text).toBe(
      'classificação 12 (BBFC 12A convertida)',
    )
    expect(ratingLine(out, 'Sal e Ferrugem').source).toBe('Wikidata P2629')
    expect(ratingLine(out, 'Maré Baixa').text).toBe(
      'classificação L (Kijkwijzer AL convertida)',
    )
    expect(ratingLine(out, 'A Volta do Mar').text).toBe(
      'classificação 6 (Medierådet 7 convertida)',
    )
  })
})

describe('the local rating chain', () => {
  test('a label that already has the system name does not repeat it', async () => {
    // FSK writes "FSK 6".
    expect(
      ratingLine(await all(useFixture(), 12), 'Cidade de Vidro').text,
    ).toBe('classificação 6 (FSK 6 convertida)')
  })

  test('an age outside 0 to 17 is invalid usage', async () => {
    for (const child of [18, -1]) {
      const outcome = await useFixture().run(
        recommend({ attendees: ['dono'], child }),
      )
      expect(outcome.exitCode).toBe(2)
      expect(outcome.output).toEqual({
        error: {
          code: 'invalid_usage',
          message: '--crianca: idade de 0 a 17 (sem idade vale L)',
        },
      })
    }
  })
})

describe("OMDb's Rated, for a film with no local rating", () => {
  test('is converted by the MPA row', async () => {
    const out = await all(useFixture(), 10, WITH_OMDB)

    expect(titles(out)).toContain('Vento Norte')
    const line = ratingLine(out, 'Vento Norte')
    expect(line.text).toBe('classificação 10 (MPA PG convertida)')
    expect([line.source, line.date, line.factId]).toEqual([
      'OMDb',
      '2026-11-20',
      'omdb:tt9000302',
    ])
    expect(titles(out)).not.toContain('Noite de Estreia') // PG-13 is 14
    expect(titles(out)).not.toContain('Inverno em Lisboa') // Not Rated
    expect(titles(out)).not.toContain('Ponte Aérea') // OMDb does not know it
  })

  test('also passes higher ratings', async () => {
    expect(titles(await all(useFixture(), 14, WITH_OMDB))).toContain(
      'Noite de Estreia',
    )
  })

  test('an adult film is out without asking OMDb', async () => {
    expect(titles(await all(useFixture(), 17, WITH_OMDB))).not.toContain(
      'Jardim Suspenso',
    )
  })

  test('without the key the film is out, with a warning', async () => {
    const out = await all(useFixture(), 10, { FILMES_GRAVACOES: RECORDINGS })

    expect(new Set(titles(out))).toEqual(UP_TO_6)
    const [warning, ...rest] = withoutPosterWarning(out.warnings)
    expect(rest).toEqual([])
    expect(warning).toContain('OMDb')
    expect(warning).toContain('FILMES_OMDB_CHAVE')
  })

  test('the answer stays in the cache for 30 days', async () => {
    const fixture = useFixture()
    await all(fixture, 10, WITH_OMDB)

    const cached = await all(fixture, 10, OFFLINE)
    expect(ratingLine(cached, 'Vento Norte').date).toBe('2026-11-20')
    expect(
      titles(await all(fixture, 10, { ...OFFLINE, FILMES_HOJE: '2026-12-19' })),
    ).toContain('Vento Norte')
    expect(
      titles(await all(fixture, 10, { ...OFFLINE, FILMES_HOJE: '2026-12-20' })),
    ).not.toContain('Vento Norte')
  })
})

describe("OMDb's Rated, for a film with no local rating", () => {
  test('the cache survives a rebuild', async () => {
    const fixture = useFixture()
    await all(fixture, 10, WITH_OMDB)
    await fixture.ok(rebuild)

    expect(titles(await all(fixture, 10, OFFLINE))).toContain('Vento Norte')
  })

  test('only the films that would reach the top ask OMDb', async () => {
    // With a child of 10, Vento Norte is 2nd in the order (6th while the
    // Já visto weighed 1, #440); with a reach of 1 it is not asked and is out.
    const fixture = useFixture()
    const weights = weightsWith(
      fixture,
      'on_demand_reach = 50',
      'on_demand_reach = 1',
    )

    expect(
      titles(await all(fixture, 10, { ...WITH_OMDB, ...weights })),
    ).not.toContain('Vento Norte')
  })
})

describe('what the Session keeps', () => {
  const stored = (child: number) =>
    Effect.runSync(
      readConstraints({ child }).pipe(Effect.map(storedConstraints)),
    )

  test('the age and the highest rating, and how it reads', () => {
    expect(stored(7)).toEqual([{ name: 'child', age: 7, max_age_rating: '6' }])
    expect(stored(0)).toEqual([{ name: 'child', age: 0, max_age_rating: 'L' }])
    expect(constraintLabel({ name: 'child', age: 7 })).toBe(
      'com criança de 7 anos',
    )
    expect(constraintLabel({ name: 'child', age: 0 })).toBe('com criança')
  })
})

describe('ranking and coverage', () => {
  const cases: ReadonlyArray<[string, number, Vars, number, string]> = [
    ['no age', 0, {}, 2, 'tt9000102'],
    ['12, local chain only', 12, {}, 8, 'tt9000104'],
    ['10 with OMDb', 10, WITH_OMDB, 6, 'tt9000103'],
    ['17 with OMDb', 17, WITH_OMDB, 14, 'tt9000104'],
    [
      '10 without the OMDb key',
      10,
      { FILMES_GRAVACOES: RECORDINGS },
      5,
      'tt9000103',
    ],
  ]

  test.each(cases)('child %s', async (_, child, vars, size, first) => {
    await expectRanking(
      size,
      first,
      useFixture(),
      { attendees: ['dono'], count: 100, child },
      vars,
    )
  })
})

test('the answer repeats the age and the highest rating', async () => {
  const out = await all(useFixture(), 7)

  const child = out.constraints['child'] as Record<string, unknown>
  expect(child['age']).toBe(7)
  expect(child['maxAgeRating']).toBe('6')
  expect(child['removed']).toBeGreaterThan(0)
  expect(out.films).toHaveLength(UP_TO_6.size)
})

// Trigger

// `tests/test_restricoes.py`, the trigger cases (`triggers`) and the
// attributions. Does the Dog Die recorded, topic "a dog dies":
//   As Horas Lentas 12 yes, 2 no; A Volta do Mar 3 yes, 2 no     -> out
//   Sal e Ferrugem 1 yes, 14 no; Cidade de Vidro 2 yes, 0 no (few votes);
//   Noite de Estreia 3 yes, 3 no (tie)                           -> pass
//   O Farol de Areia (only "there are jump scares"), Maré Baixa (no
//   record): no information

const DOG = 'a dog dies'
const WITH_DDD = {
  FILMES_DDD_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
} as const

const withTriggers = (
  fixture: Fixture,
  triggers: ReadonlyArray<string>,
  vars: Vars = WITH_DDD,
): Promise<Recommendation> =>
  engineRecommendation(
    fixture,
    {
      attendees: ['dono'],
      count: 100,
      ...(triggers.length > 0 && { triggers }),
    },
    vars,
  )

/** The film lines but the IMDb rating's (#56). */
const filmLines = (f: RecommendedFilm): EvidenceJson[] => {
  const lines = f.filmLines.filter((e) => !e.text.endsWith(' no IMDb'))
  for (const line of lines) expect(line.person).toBeNull()
  return lines
}

describe('a trigger', () => {
  test('removes a film with 3 or more votes and more yes than no', async () => {
    const out = new Set(titles(await withTriggers(useFixture(), [DOG])))

    expect(out.has('As Horas Lentas')).toBe(false)
    expect(out.has('A Volta do Mar')).toBe(false)
    for (const title of [
      'Sal e Ferrugem',
      'Cidade de Vidro',
      'Noite de Estreia',
    ])
      expect(out.has(title)).toBe(true)
  })

  test('the line quotes Does the Dog Die as it came', async () => {
    const [line, ...rest] = filmLines(
      film(await withTriggers(useFixture(), [DOG]), 'Sal e Ferrugem'),
    )

    expect(rest).toEqual([])
    expect(line?.text).toBe(
      'Does the Dog Die, "a dog dies": 1 sim, 14 não. Powered by DoesTheDogDie.com',
    )
    expect([
      line?.source,
      line?.date,
      line?.strength,
      line?.kind,
      line?.factId,
    ]).toEqual([
      'Does the Dog Die',
      '2026-11-20',
      'strong',
      'metadata',
      'ddd:tt9000105',
    ])
  })

  test('with no information from Does the Dog Die the film stays, with a warning line', async () => {
    const out = await withTriggers(useFixture(), [DOG])

    for (const title of ['O Farol de Areia', 'Maré Baixa']) {
      const [line, ...rest] = filmLines(film(out, title))
      expect(rest).toEqual([])
      expect(line?.text).toBe(
        'sem informação do Does the Dog Die sobre "a dog dies"',
      )
      expect([line?.kind, line?.strength, line?.factId]).toEqual([
        'guess',
        'weak',
        null,
      ])
    }
  })
})

describe('a trigger', () => {
  test('each trigger asked holds on its own', async () => {
    const out = await withTriggers(useFixture(), [DOG, 'there are jump scares'])

    expect(titles(out)).not.toContain('Sal e Ferrugem') // 8 yes, 1 no on jump scares
    expect(filmLines(film(out, 'O Farol de Areia'))).toHaveLength(2)
  })

  test('without the key nobody is out and every film has a warning line', async () => {
    const out = await withTriggers(useFixture(), [DOG], {
      FILMES_GRAVACOES: RECORDINGS,
    })

    expect(titles(out)).toContain('As Horas Lentas')
    for (const f of out.films) expect(filmLines(f)[0]?.kind).toBe('guess')
    const [warning, ...rest] = withoutPosterWarning(out.warnings)
    expect(rest).toEqual([])
    expect(warning).toContain('Does the Dog Die')
    expect(warning).toContain('FILMES_DDD_CHAVE')
  })

  test('past the top Does the Dog Die is not asked', async () => {
    // A Volta do Mar is 3rd in the order: with a reach of 2 it has no
    // information instead of being out.
    const fixture = useFixture()
    const weights = weightsWith(
      fixture,
      'on_demand_reach = 50',
      'on_demand_reach = 2',
    )
    const out = await withTriggers(fixture, [DOG], { ...WITH_DDD, ...weights })

    expect(filmLines(film(out, 'A Volta do Mar'))[0]?.kind).toBe('guess')
  })

  test('an empty topic is invalid usage; a repeated one counts once', async () => {
    const outcome = await useFixture().run(
      recommend({ attendees: ['dono'], triggers: [DOG, '  '] }),
    )
    expect(outcome.exitCode).toBe(2)
    expect(outcome.output).toEqual({
      error: { code: 'invalid_usage', message: '--gatilho vazio' },
    })

    const out = await withTriggers(useFixture(), [DOG, ` ${DOG} `])
    expect(out.constraints['trigger']).toMatchObject({ themes: [DOG] })
  })
})

describe('the attributions', () => {
  const IMDB = {
    source: 'IMDb',
    text: 'Information courtesy of IMDb (https://www.imdb.com). Used with permission.',
  }
  const DDD = {
    source: 'Does the Dog Die',
    text: 'Powered by DoesTheDogDie.com',
  }

  test('always have the IMDb', async () => {
    expect((await withTriggers(useFixture(), [])).attributions).toEqual([IMDB])
  })

  test('have Does the Dog Die when its data shows', async () => {
    expect((await withTriggers(useFixture(), [DOG])).attributions).toEqual([
      IMDB,
      DDD,
    ])
  })

  test('without information from Does the Dog Die there is no credit to it', async () => {
    const out = await withTriggers(useFixture(), [DOG], {
      FILMES_GRAVACOES: RECORDINGS,
    })

    expect(out.attributions).toEqual([IMDB])
  })
})

test('what the Session keeps, and how it reads', () => {
  const stored = Effect.runSync(
    readConstraints({ triggers: [DOG, 'there are jump scares'] }).pipe(
      Effect.map(storedConstraints),
    ),
  )

  expect(stored).toEqual([
    { name: 'trigger', themes: [DOG, 'there are jump scares'] },
  ])
  expect(constraintLabel(stored[0] as (typeof stored)[number])).toBe(
    'sem “a dog dies”, “there are jump scares”',
  )
})

describe('ranking and coverage', () => {
  const cases: ReadonlyArray<[string, string[], Vars, number, string]> = [
    ['one topic', [DOG], WITH_DDD, 83, 'tt9000103'],
    ['two topics', [DOG, 'there are jump scares'], WITH_DDD, 82, 'tt9000103'],
    [
      'without the key',
      [DOG],
      { FILMES_GRAVACOES: RECORDINGS },
      85,
      'tt9000104',
    ],
  ]

  test.each(cases)('trigger, %s', async (_, triggers, vars, size, first) => {
    await expectRanking(
      size,
      first,
      useFixture(),
      { attendees: ['dono'], count: 100, triggers },
      vars,
    )
  })

  test('child and trigger together', async () => {
    const vars = { ...WITH_DDD, FILMES_OMDB_CHAVE: 'chave-de-teste' }
    await expectRanking(
      9,
      'tt9000103',
      useFixture(),
      { attendees: ['dono'], count: 100, child: 14, triggers: [DOG] },
      vars,
    )
  })
})

// No sad

// `tests/test_restricao_tristeza.py`: "nada triste" (`noSad`). Signals in
// the fixture, all on films nobody rated:
// - tags.csv: Pequenos Milagres "sad" by 5 users, Casa Cheia "sad" by 2, Os
//   Inquilinos "massacre" by 2.
// - Tag Genome: Deserto Branco "tearjerker" 0.6, A Última Estação "sad"
//   0.59.
// - Wikidata: Fim de Tarde has the Holocaust (Q2763) as theme, Café Amargo
//   is based on suicide (Q10737), Linha Cruzada has football as theme.
// - Grief (#58): Casa Vazia "grief", Último Verão "tragic loss" and Aliança
//   Partida "death of wife", each with only that tag, by 2 users.
// - Canal Fundo "sad ending" by 3 users, its only tag (#449).
// What the Session stores and the Cartaz's top line are the stored form and
// the label (the Session and the Cartaz are ported apart).

const withSadFilter = (
  fixture: Fixture,
  noSad = true,
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...(noSad && { noSad }),
  })

test('a sad tag by 3 or more users removes the film', async () => {
  const fixture = useFixture()
  expect(titles(await withSadFilter(fixture, false))).toContain(
    'Pequenos Milagres',
  )

  const out = titles(await withSadFilter(fixture))

  expect(out).not.toContain('Pequenos Milagres')
  expect(out).toContain('Casa Cheia') // "sad" by only 2 users
})

test('"sad ending" by 3 users counts as a sad tag', async () => {
  const fixture = useFixture()
  expect(titles(await withSadFilter(fixture, false))).toContain('Canal Fundo')

  expect(titles(await withSadFilter(fixture))).not.toContain('Canal Fundo')
})

test('a sad tag in the Tag Genome at relevance 0.6 removes the film', async () => {
  const out = titles(await withSadFilter(useFixture()))

  expect(out).not.toContain('Deserto Branco') // "tearjerker" 0.6, at the limit
  expect(out).toContain('A Última Estação') // "sad" 0.59
})

test('a heavy-theme tag by 2 users removes the film', async () => {
  const fixture = useFixture()
  expect(titles(await withSadFilter(fixture, false))).toContain('Os Inquilinos')

  expect(titles(await withSadFilter(fixture))).not.toContain('Os Inquilinos')
})

test("Wikidata's heavy theme removes the film", async () => {
  const out = titles(await withSadFilter(useFixture()))

  expect(out).not.toContain('Fim de Tarde') // Holocaust as theme
  expect(out).not.toContain('Café Amargo') // based on suicide
  expect(out).toContain('Linha Cruzada') // football as theme
})

test('a grief tag counts as heavy theme', async () => {
  const fixture = useFixture()
  const grief = ['Casa Vazia', 'Último Verão', 'Aliança Partida']
  expect(titles(await withSadFilter(fixture, false))).toEqual(
    expect.arrayContaining(grief),
  )

  const out = titles(await withSadFilter(fixture))
  for (const t of grief) expect(out).not.toContain(t)
})

test('the answer counts the removed films by signal', async () => {
  const fixture = useFixture()
  const without = titles(await withSadFilter(fixture, false))
  const out = await withSadFilter(fixture)

  expect(new Set(without.filter((t) => !titles(out).includes(t)))).toEqual(
    new Set([
      'Pequenos Milagres',
      'Deserto Branco',
      'Os Inquilinos',
      'Fim de Tarde',
      'Café Amargo',
      'Casa Vazia',
      'Último Verão',
      'Aliança Partida',
      'Canal Fundo',
    ]),
  )
  expect(out.constraints['no_sad']).toEqual({
    bySignal: { sad: 3, heavy_theme: 6 },
    removed: 9,
  })
})

test('without the request nothing leaves and the Restrição is not there', async () => {
  expect(
    Object.keys((await withSadFilter(useFixture(), false)).constraints),
  ).not.toContain('no_sad')
})

const line = (out: Recommendation, title: string) => {
  const found = film(out, title).filmLines.filter((l) =>
    l.text.startsWith('nada triste:'),
  )
  expect(found).toHaveLength(1)
  return found[0]
}

test('a film that passes says no sad tag was found', async () => {
  const found = line(await withSadFilter(useFixture()), 'Casa Cheia')

  expect(found?.text).toBe(
    'nada triste: nenhuma tag de tristeza ou de tema pesado no MovieLens, nenhum tema pesado no Wikidata',
  )
  expect([found?.person, found?.strength, found?.kind]).toEqual([
    null,
    'weak',
    'guess',
  ])
})

test('a film with no tag at all passes and the line says so', async () => {
  expect(line(await withSadFilter(useFixture()), 'Linha Cruzada')?.text).toBe(
    'nada triste: o filme não tem tags no MovieLens, e o Wikidata não dá tema pesado',
  )
})

test('the Session stores the request without the counts, and it reads "nada triste"', async () => {
  const asked = await Effect.runPromise(readConstraints({ noSad: true }))

  expect(storedConstraints(asked)).toEqual([{ name: 'no_sad' }])
  expect(constraintLabel({ name: 'no_sad' })).toBe('nada triste')
})

describe('ranking and coverage', () => {
  test('nothing sad', async () => {
    await expectRanking(76, 'tt9000104', useFixture(), {
      attendees: ['dono'],
      count: 100,
      noSad: true,
    })
  })
})

// No violence

// "nada violento" (`noViolence`, #539) removes the film with a tag of the
// `violent` group of `tag_vetoes.toml`, in any genre (see the fixture's
// LEIAME: the `tt90539NN` films have 900 votes, Candidatos only with
// `min_votes` lowered).

const withViolenceFilter = (fixture: Fixture, noViolence = false) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 200, ...(noViolence && { noViolence }) },
    weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
  )

const VIOLENT = ['Tiro Cego', 'Troca de Tiros', 'Briga de Rua']

test('removes the film with a violence tag, by the Genome or by users', async () => {
  const fixture = useFixture()
  expect(titles(await withViolenceFilter(fixture))).toEqual(
    expect.arrayContaining(VIOLENT),
  )

  const out = await withViolenceFilter(fixture, true)

  const after = titles(out)
  expect(after).not.toContain('Tiro Cego') // violence 0.8 in the Genome
  expect(after).not.toContain('Troca de Tiros') // shootout by 12 users
  expect(after).toContain('Briga de Rua') // violence 0.6, below the minimum
  expect(out.constraints['no_violence']).toEqual({ removed: 2 })
})

test('the Session stores the request, and it reads "nada violento"', async () => {
  const asked = await Effect.runPromise(readConstraints({ noViolence: true }))

  expect(storedConstraints(asked)).toEqual([{ name: 'no_violence' }])
  expect(constraintLabel({ name: 'no_violence' })).toBe('nada violento')
})

test('violent is also a group for a Veto', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({
      person: 'dono',
      text: 'não aguenta tiroteio',
      target: 'violent',
      group: true,
    }),
  )

  const after = titles(await withViolenceFilter(fixture))
  expect(after).not.toContain('Tiro Cego')
  expect(after).toContain('Briga de Rua')
})

// No slow

// `tests/test_sem_lento.py`: "nada lento" (`noSlow`, #57) removes the film
// with a tag of the `slow` group of `tag_vetoes.toml` (see the fixture's
// LEIAME). What the Session stores is the stored form (the Session is
// ported apart).

const withPaceFilter = (fixture: Fixture, noSlow = false) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...(noSlow && { noSlow }),
  })

test('removes the film with a pace tag, of any genre', async () => {
  const fixture = useFixture()
  expect(titles(await withPaceFilter(fixture))).toEqual(
    expect.arrayContaining(['Piada Pronta', 'Riso Contido', 'Drama Juvenil']),
  )

  const out = await withPaceFilter(fixture, true)

  const after = titles(out)
  expect(after).not.toContain('Piada Pronta') // boring, 10 users
  expect(after).not.toContain('Drama Juvenil') // boring 0.8 in the Genome, a drama
  expect(after).toContain('Riso Contido') // boring by 9 users, below the minimum
  expect(after).not.toContain('Silêncio no Lago') // slow 0.9 in the Genome
  expect(out.constraints['no_slow']).toEqual({ removed: 3 })
})

test('the Session stores the request, and it reads "nada lento"', async () => {
  const asked = await Effect.runPromise(readConstraints({ noSlow: true }))

  expect(storedConstraints(asked)).toEqual([{ name: 'no_slow' }])
  expect(constraintLabel({ name: 'no_slow' })).toBe('nada lento')
})

describe('ranking and coverage', () => {
  test('slow is also a group for a Veto', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personVeto({
        person: 'bruno',
        text: 'não aguenta filme lento',
        target: 'slow',
        group: true,
      }),
    )

    expect(titles(await withPaceFilter(fixture))).not.toContain('Drama Juvenil')
  })

  test('nothing slow', async () => {
    await expectRanking(82, 'tt9000104', useFixture(), {
      attendees: ['dono'],
      count: 100,
      noSlow: true,
    })
  })
})

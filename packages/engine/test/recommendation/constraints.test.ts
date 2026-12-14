import * as names from '../python-names.ts'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  drop,
  makeEvidence,
  pass,
  recommend,
  type Candidate,
  type Constraint,
  type ConstraintName,
  personCreate,
  personRemove,
  personVeto,
  panelSliders,
  type RecommendRequest,
  kindOf,
  LINK_PREDICATE,
  linkOf,
  targetOf,
  CONSTRAINT_ORDER,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles, film } from './support.ts'
import { DatabaseSync } from 'node:sqlite'

// Constraints

// The seam the Restrições (#91, #92) plug into: what the pipeline does with
// their verdicts. The real Restrições are not ported yet, so these stand-ins
// exercise each verdict through `recommend`.

const line = (filmId: string, text: string) =>
  makeEvidence({
    person: null,
    filmId,
    text,
    source: 'teste',
    date: '2026-11-20',
    strength: 'strong',
    kind: 'metadata',
    factId: `teste:${filmId}`,
    base: 0,
  })

/** Passes every film with a line, except the ones named. */
const local = (
  name: ConstraintName,
  out: ReadonlyArray<string>,
  cause: string | null = null,
): Constraint => ({
  name,
  toJson: () => ({ asked: name }),
  stored: () => ({ name }),
  result: (drops) =>
    drops.size > 0 ? { byCause: Object.fromEntries(drops) } : {},
  evaluate: (_, films) =>
    Effect.succeed(
      new Map(
        [...films.keys()].map((id) => [
          id,
          out.includes(id) ? drop(cause) : pass([line(id, `passa em ${name}`)]),
        ]),
      ),
    ),
})

/** Leaves every film pending; a source answers for the ones in reach. */
const onDemand = (out: ReadonlyArray<string>, asked: string[]): Constraint => ({
  name: 'child',
  toJson: () => ({}),
  stored: () => ({ name: 'child' }),
  result: () => ({}),
  evaluate: (_, films) =>
    Effect.succeed(
      new Map([...films.keys()].map((id) => [id, 'pending' as const])),
    ),
  resolve: (_, film: Candidate, consult) =>
    Effect.sync(() => {
      if (consult) asked.push(film.id)
      return out.includes(film.id)
        ? drop('sem classificação')
        : pass([line(film.id, 'livre')])
    }),
  listWarning: (found, count) =>
    found < count ? `só ${found} de ${count}` : null,
})

describe('the Restrições seam', () => {
  test('a film a Restrição drops never reaches the order, and the count says so', async () => {
    const fixture = useFixture()
    const plain = titles(
      await engineRecommendation(fixture, { attendees: ['dono'] }),
    )
    const out = await engineRecommendation(fixture, {
      attendees: ['dono'],
      constraints: [local('year', ['tt9000104'], 'antes')],
    })

    expect(plain).toContain('As Horas Lentas')
    expect(titles(out)).not.toContain('As Horas Lentas')
    // The Série na ordem is on by default (#165): the Dono saw no film of
    // the Trilogia do Cais, so Cais 2 and Cais 3 leave.
    expect(out.constraints).toEqual({
      year: { asked: 'year', byCause: { antes: 1 }, removed: 1 },
      series_order: { mode: 'previous', removed: 2 },
    })
    expect(out.films[0]?.filmLines[0]?.text).toBe('passa em year')
  })

  test("the Restrições run in Python's module order, and the first to drop a film counts it", async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono'],
      constraints: [
        local('no_sad', ['tt9000104']),
        local('duration', ['tt9000104']),
      ],
    })

    expect(Object.keys(out.constraints)).toEqual([
      'duration',
      'no_sad',
      'series_order',
    ])
    expect(out.constraints['duration']?.['removed']).toBe(1)
    expect(out.constraints['no_sad']?.['removed']).toBe(0)
    expect(out.films[0]?.filmLines.slice(0, 2).map((l) => l.text)).toEqual([
      'passa em duration',
      'passa em no_sad',
    ])
  })
})

describe('the Restrições seam', () => {
  test('a pending film is resolved after the order, asking only within reach', async () => {
    const fixture = useFixture()
    const asked: string[] = []
    const plain = await engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 100,
    })
    const [first, second] = plain.films.map((f) => f.id)

    const out = await engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 100,
      constraints: [onDemand([first ?? ''], asked)],
    })

    expect(out.films[0]?.id).toBe(second)
    expect(out.films[0]?.filmLines[0]?.text).toBe('livre')
    expect(out.constraints).toEqual({
      child: { removed: 1 },
      series_order: { mode: 'previous', removed: 2 },
    })
    // `[constraints] on_demand_reach` is 50: the films past it are decided
    // without asking. A film within reach asks twice here, all at once and
    // then in order, where a real source answers from its cache.
    expect(new Set(asked).size).toBe(50)
    expect(out.films.length).toBeLessThan(100)
    expect(out.warnings).toContain(`só ${out.films.length} de 100`)
  })

  test('a Restrição that leaves a film pending must resolve it', async () => {
    const { resolve: _, ...cannot } = onDemand([], [])
    const outcome = await useFixture().run(
      recommend({ attendees: ['dono'], constraints: [cannot] }),
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toEqual({
      error: {
        code: 'internal',
        message:
          'TypeError: the constraint child left a film pending and cannot resolve it',
      },
    })
  })
})

// Vetoes

// `tests/test_veto_por_tag_e_nota_imdb.py` and `tests/test_veto_subgeneros.py`:
// a Veto to a tag group, the IMDb rating bonus (#56), and a Veto to a genre
// taking its Wikidata subgenres and the equivalent IMDb genre (#48).
//
// The films `tt90056NN` have no director and no Nota: Turma do Recreio
// (Comedy, "teen" 0.9 in the genome), Piada Pronta (Comedy, "silly" by 12
// users), Riso Contido (Comedy, below both minimums), Drama Juvenil (Drama,
// "teen" 0.95) and Obra-Prima (8.5 on the IMDb, 1,000 votes). Comédia
// romântica (Q9004801) is a subclass of romance (Q1054574) and comedy;
// comédia de recasamento (Q9004802) is a subclass of comédia romântica.

const vetoSillyComedy = (fixture: Fixture) =>
  fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'não quer comédia boba',
      target: 'silly_comedy',
      group: true,
    }),
  )

const all = (fixture: Fixture) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100 })

describe('a Veto to a tag group', () => {
  test('removes the comedy with the tag above the minimum', async () => {
    const fixture = useFixture()
    const before = new Set(titles(await all(fixture)))
    for (const t of [
      'Turma do Recreio',
      'Piada Pronta',
      'Riso Contido',
      'Drama Juvenil',
    ])
      expect(before.has(t)).toBe(true)

    await vetoSillyComedy(fixture)
    const out = await all(fixture)

    const after = new Set(titles(out))
    expect(after.has('Turma do Recreio')).toBe(false) // genome 0.9
    expect(after.has('Piada Pronta')).toBe(false) // 12 users
    expect(after.has('Riso Contido')).toBe(true) // below both minimums
    expect(after.has('Drama Juvenil')).toBe(true) // not a comedy
    expect(out.vetoes).toEqual([
      {
        person: 'bruno',
        text: 'não quer comédia boba',
        target: 'silly_comedy',
        label: 'comédia boba',
        filmsRemoved: 2,
        byPath: { tags: 2 },
      },
    ])
  })

  test('removed, it removes nothing', async () => {
    const fixture = useFixture()
    await vetoSillyComedy(fixture)
    await fixture.ok(
      personRemove({ person: 'bruno', kind: 'veto', id: 'silly_comedy' }),
    )

    expect(titles(await all(fixture))).toContain('Turma do Recreio')
  })
})

describe('the IMDb rating bonus', () => {
  test('gives the film a bonus and the film line', async () => {
    const obra = film(await all(useFixture()), 'Obra-Prima')

    // 0.3 × (8.5 − 7) / 3
    expect(
      obra.filmLines
        .filter((l) => l.text.endsWith(' no IMDb'))
        .map((l) => [l.text, l.source, l.strength, l.kind, l.contribution]),
    ).toEqual([['nota 8,5 no IMDb', 'IMDb', 'strong', 'metadata', 0.15]])
  })

  test('is no Fact but pulls the order among the guesses', async () => {
    const guesses = (await all(useFixture())).films
      .filter((f) => f.onlyGuesses)
      .map((f) => f.title)

    // Obra-Prima has only 1,000 votes, but the rating puts it first.
    expect(guesses[0]).toBe('Obra-Prima')
  })

  test('a film with no rating or at the limit gets no line', async () => {
    const drama = film(await all(useFixture()), 'Drama Juvenil')

    expect(drama.filmLines.filter((l) => l.text.endsWith(' no IMDb'))).toEqual(
      [],
    )
  })
})

describe('a Veto to a genre', () => {
  const vetoRomance = async (fixture: Fixture, count?: number) => {
    await fixture.ok(personCreate({ name: 'Lopo', slug: 'lopo' }))
    await fixture.ok(
      personVeto({
        person: 'lopo',
        text: 'não vê romance',
        target: 'Q1054574',
      }),
    )
    return engineRecommendation(fixture, {
      attendees: ['dono', 'lopo'],
      count,
    })
  }

  test("removes the Wikidata subgenres and the IMDb's equivalent genre", async () => {
    const out = titles(await vetoRomance(useFixture(), 80))

    expect(out).not.toContain('Carta de Amor') // romance
    expect(out).not.toContain('Amor em Paris') // comédia romântica
    expect(out).not.toContain('Casar de Novo') // a subclass of the subclass
    expect(out).toContain('Dia de Feira') // comedy, a supergenre: stays
    expect(out).not.toContain('Baile de Formatura') // Romance on the IMDb only
    expect(out).not.toContain('Maré Baixa') // Drama and Romance on the IMDb
  })

  test('the result says how many films each path removed', async () => {
    const out = await vetoRomance(useFixture())

    expect(out.vetoes).toEqual([
      {
        person: 'lopo',
        text: 'não vê romance',
        target: 'Q1054574',
        label: 'romance',
        filmsRemoved: 5,
        byPath: { direct: 1, subgenres: 2, imdbGenre: 2 },
      },
    ])
  })
})

// Lifted veto

// A Clima the request asks for lifts the Veto it contradicts (#436): "nunca
// vê romance" with the Clima romântico removes nothing in that
// recommendation and comes back as a warning; the Veto stays, and every
// other request keeps it (see the fixture's LEIAME: Carta de Amor is a
// romance on Wikidata).

const addRomanceVeto = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Lopo', slug: 'lopo' }))
  await fixture.ok(
    personVeto({
      person: 'lopo',
      text: 'nunca vê romance',
      target: 'Q1054574',
    }),
  )
}

const lopo = (fixture: Fixture, moods: string[]) =>
  engineRecommendation(fixture, {
    attendees: ['dono', 'lopo'],
    count: 100,
    moods,
  })

test('the Clima romântico lifts a Veto to romance, with a warning', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)

  const out = await lopo(fixture, ['romântico'])

  expect(titles(out)).toContain('Carta de Amor')
  expect(out.vetoes.map((v) => v.target)).not.toContain('Q1054574')
  expect(out.warnings).toContain(
    'Lopo tem o Veto "nunca vê romance", mas o pedido é romântico: o Veto não vale nesta Recomendação',
  )
})

test('a request that does not ask for the genre keeps the Veto', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)

  // leve takes in romantic comedy, a subgenre: it does not ask for romance.
  for (const moods of [[], ['leve']]) {
    const out = await lopo(fixture, moods)

    expect(titles(out)).not.toContain('Carta de Amor')
    expect(out.vetoes.map((v) => v.target)).toContain('Q1054574')
    expect(out.warnings.join(' ')).not.toContain('nunca vê romance')
  }
})

// Era

// The slider Novo ↔ Clássico (#486): a bonus on the Regra's score for the
// film's year, never a filter. The fixture's films are all from 2001 on,
// so a test that needs a classic sets a film's year in its own copy.

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...request,
  })

const setYear = (fixture: Fixture, title: string, year: number | null) => {
  const db = new DatabaseSync(fixture.database)
  db.prepare('UPDATE filmes SET ano = ? WHERE titulo = ?').run(year, title)
  db.close()
}

describe('the slider Novo ↔ Clássico', () => {
  test('panelSliders gives its steps with the years', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'era')).toEqual({
      name: 'era',
      label: 'Novo ↔ Clássico',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'de 2015 pra cá', value: 2 },
        { step: 2, label: 'de 2000 pra cá', value: 1 },
        { step: 3, label: 'tanto faz', value: 0 },
        { step: 4, label: 'até 1999', value: -1 },
        { step: 5, label: 'até 1979', value: -2 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { era: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('step 5 pulls a film up to 1979 and step 1 one from 2015 on', async () => {
    const fixture = useFixture()
    setYear(fixture, 'Inverno em Lisboa', 1975)
    const classic = await ask(fixture, { panel: { era: 5 } })
    const recent = await ask(fixture, { panel: { era: 1 } })
    const none = await ask(fixture, {})

    expect(film(classic, 'Inverno em Lisboa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 1975, pedido clássico',
        contribution: 0.2,
      }),
    )
    // Not a Fato: a film "só palpites" stays so.
    expect(
      classic.films
        .filter((f) => f.onlyGuesses)
        .map((f) => f.title)
        .sort(),
    ).toEqual(
      none.films
        .filter((f) => f.onlyGuesses)
        .map((f) => f.title)
        .sort(),
    )
    expect(film(recent, 'Maré Baixa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 2015, pedido novo',
        contribution: 0.2,
      }),
    )
    // 1975 is 1999 or before, and 2015 is 2000 or after.
    expect(film(classic, 'Maré Baixa').filmLines).not.toContainEqual(
      expect.objectContaining({ text: expect.stringMatching(/pedido/) }),
    )
    expect(titles(classic).sort()).toEqual(titles(none).sort())
    expect(titles(classic).indexOf('Inverno em Lisboa')).toBeLessThan(
      titles(none).indexOf('Inverno em Lisboa'),
    )
    expect(titles(recent).indexOf('Inverno em Lisboa')).toBeGreaterThanOrEqual(
      titles(none).indexOf('Inverno em Lisboa'),
    )
  })

  test('steps 2 and 4 give 0.1 from 2000 on and up to 1999', async () => {
    const fixture = useFixture()
    setYear(fixture, 'Inverno em Lisboa', 1995)
    const newer = await ask(fixture, { panel: { era: 2 } })
    const older = await ask(fixture, { panel: { era: 4 } })

    expect(film(newer, 'Fronteira').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 2008, pedido novo',
        contribution: 0.1,
      }),
    )
    expect(film(older, 'Inverno em Lisboa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 1995, pedido clássico',
        contribution: 0.1,
      }),
    )
  })

  test('a film without a year gets nothing', async () => {
    const fixture = useFixture()
    setYear(fixture, 'Maré Baixa', null)
    const out = await ask(fixture, { panel: { era: 1 } })

    expect(
      film(out, 'Maré Baixa').filmLines.filter((l) =>
        l.text.includes('pedido'),
      ),
    ).toEqual([])
  })
})

// Vocabulary

// The closed lists the database stores in Portuguese, read into the
// engine's English names: the same maps as Python's (`python-names.ts`).

test('every stored Tipo, link and tag group has its English name', () => {
  for (const [pt, en] of Object.entries(names.KINDS))
    expect(kindOf(pt)).toBe(en)
  expect(
    Object.fromEntries(
      Object.entries(LINK_PREDICATE).map(([en, pt]) => [pt, en]),
    ),
  ).toEqual({ ...names.LINKS, ...names.LATER_LINKS })
  for (const [pt, en] of Object.entries({
    ...names.LINKS,
    ...names.LATER_LINKS,
  }))
    expect(linkOf(pt)).toBe(en)
  for (const [pt, en] of Object.entries(names.TAG_GROUPS))
    expect(targetOf(pt)).toBe(en)
})

test('an id is no tag group, and a predicate outside the links is none', () => {
  expect(targetOf('Q1054574')).toBe('Q1054574')
  expect(targetOf('tt9000104')).toBe('tt9000104')
  expect(linkOf('pais')).toBeUndefined()
  expect(() => kindOf('outro')).toThrow("unknown tipo: 'outro'")
})

test("the Restrições' order is the Python modules', in English, then the ones born after Python left", () => {
  const pythonModules = Object.keys(names.CONSTRAINTS)
    .filter((name) => name !== 'sem_repetido')
    .sort()
  expect([...CONSTRAINT_ORDER]).toEqual([
    ...pythonModules.map(
      (name) => (names.CONSTRAINTS as Record<string, string>)[name],
    ),
    'no_mood',
    'only_mood',
    'series_order',
    'tag',
    'only_tag',
    'min_rating',
    'min_votes',
    'with_person',
    'only_ours',
    'watchlist_only',
    'no_violence',
    'min_duration',
    'list_filters',
    'exceptions',
  ])
})

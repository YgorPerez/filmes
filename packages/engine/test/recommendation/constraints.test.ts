import { DatabaseSync } from 'node:sqlite'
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
  personCreate,
  personRemove,
  personVeto,
  panelSliders,
  kindOf,
  LINK_PREDICATE,
  linkOf,
  targetOf,
  CONSTRAINT_ORDER,
  personSeen,
  constraintLabel,
  readConstraints,
  storedConstraints,
  billboardModel,
  recommendSession,
  type RecommendSessionRequest,
  type Vars,
  billboard,
  importTrakt,
  sessionRedoRequest,
  consult,
  rebuild,
  type EvidenceJson,
  type Recommendation,
  type RecommendRequest,
  browseCatalog,
  browseCount,
  type BrowseRequest,
  type ListFilters,
  type RecommendedFilm,
  parseYaml,
  yamlToJson,
  type SessionRecommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture, suiteFixture, doc } from '../fixture.ts'
import {
  engineRecommendation,
  titles,
  expectRanking,
  film,
  withoutPosterWarning,
  weightsWith,
} from './support.ts'
import { RECORDINGS } from '../sources/support.ts'
import { zipOf } from '../imports/zip.ts'

describe('constraints', () => {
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

  /** Leaves every film pending; a source answers for the ones in reach. */
  const onDemand = (
    out: ReadonlyArray<string>,
    asked: string[],
  ): Constraint => ({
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
    test('is no Fact but pulls the order among the guesses', async () => {
      const guesses = (await all(useFixture())).films
        .filter((f) => f.onlyGuesses)
        .map((f) => f.title)

      // Obra-Prima has only 1,000 votes, but the rating puts it first.
      expect(guesses[0]).toBe('Obra-Prima')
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

  const withLopo = async (fixture: Fixture) => {
    await fixture.ok(personCreate({ name: 'Lopo', slug: 'lopo' }))
    return fixture
  }

  const lopo = (fixture: Fixture, moods: string[]) =>
    engineRecommendation(fixture, {
      attendees: ['dono', 'lopo'],
      count: 100,
      moods,
    })

  // As after a rollback: a newer version saved what it is about (#3808).
  test('a Veto whose target this version does not know removes nothing, with a warning', async () => {
    const fixture = useFixture()
    const before = titles(await lopo(await withLopo(fixture), []))
    const path = 'people/lopo.md'
    fixture.docs.write(
      path,
      fixture.docs
        .read(path)
        .replace(
          'vetoes: []',
          "vetoes:\n- {text: nunca, target: studio-of-tomorrow-7, label: Alguém, date: '2026-11-20'}",
        ),
    )
    expect(fixture.docs.read(path)).toContain('studio-of-tomorrow-7')
    await fixture.ok(rebuild)

    const out = await lopo(fixture, [])

    expect(titles(out)).toEqual(before)
    expect(out.warnings).toContain(
      'Lopo tem o Veto "nunca", mas esta versão não conhece o alvo dele: o Veto não vale nesta Recomendação',
    )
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
    ).toEqual({
      ...names.LINKS,
      ...names.LATER_LINKS,
    })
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
      'anime',
      'exceptions',
    ])
  })
})

describe('availability', () => {
  // Only ours

  // "só o que temos" (`onlyOurs`, #496): only a film offered in Brazil on one
  // of the services, as a subscription, free or with ads, stays. Recorded
  // TMDB offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix
  // and Claro video (subscription), free on Pluto TV, for rent and to buy on
  // Apple TV; Sal & Ferrugem and Noite de Estreia have no Brazilian offer;
  // TMDB does not know the others.

  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const

  const NETFLIX = 8

  const APPLE = 2

  const withServices = (
    fixture: Fixture,
    services?: ReadonlyArray<number>,
    vars: Vars = TMDB,
  ) =>
    engineRecommendation(
      fixture,
      {
        attendees: ['dono'],
        count: 100,
        ...(services && { onlyOurs: { services } }),
      },
      vars,
    )

  describe('só o que temos', () => {
    test('a film only for rent or to buy on the services is out', async () => {
      const out = await withServices(useFixture(), [APPLE])

      expect(titles(out)).toEqual([])
      expect(out.constraints['only_ours']).toMatchObject({
        services: [APPLE],
        removed: expect.any(Number),
      })
    })

    test('a film with no Brazilian offer, or that TMDB does not know, is out', async () => {
      const fixture = useFixture()
      const before = titles(await withServices(fixture))
      expect(before).toEqual(
        expect.arrayContaining(['Sal & Ferrugem', 'Noite de Estreia']),
      )

      const after = titles(await withServices(fixture, [NETFLIX, 73]))

      expect(after).not.toContain('Sal & Ferrugem') // Tubi only in the US
      expect(after).not.toContain('Noite de Estreia')
    })

    test('without the TMDB key nothing is out, and a warning says so', async () => {
      const fixture = useFixture()
      const before = titles(await withServices(fixture, undefined, {}))

      const out = await withServices(fixture, [NETFLIX], {
        FILMES_GRAVACOES: RECORDINGS,
      })

      expect(titles(out)).toEqual(before)
      expect(out.warnings.join(' ')).toContain(
        'Só o que temos não vale nesta Recomendação',
      )
    })
  })

  test('the Session stores the services, and it reads "só no que vocês têm"', async () => {
    const asked = await Effect.runPromise(
      readConstraints({ onlyOurs: { services: [NETFLIX, 337, NETFLIX] } }),
    )

    expect(storedConstraints(asked)).toEqual([
      { name: 'only_ours', services: [NETFLIX, 337] },
    ])
    expect(constraintLabel({ name: 'only_ours', services: [NETFLIX] })).toBe(
      'só no que vocês têm',
    )
    const none = await Effect.runPromise(readConstraints({}))
    expect(none.map((c) => c.name)).not.toContain('only_ours')
  })

  describe('in a Session', () => {
    const open = (fixture: Fixture, request: RecommendSessionRequest) =>
      fixture.ok(recommendSession({ count: 5, ...request }), TMDB)

    test('is said at the top, kept by a refazer, and never relaxed', async () => {
      const fixture = useFixture()
      const session = await open(fixture, {
        attendees: ['dono'],
        onlyOurs: { services: [NETFLIX] },
      })
      const id = session.session.id

      expect(session.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
      expect(session.shortfall).toMatchObject({
        asked: 5,
        found: 1,
        ours: true,
      })
      expect(session.shortfall?.relaxed ?? []).toEqual([])
      const shown = await fixture.ok(billboardModel({ session: id }))
      expect(shown.request.parts).toContain('só no que vocês têm')
      // The Falta names it: Só o que temos is what emptied the list (#500).
      expect(shown.shortfall).toBe(
        'Só 1 filme no que vocês têm passou, dos 5 pedidos.',
      )

      const redone = await open(fixture, { attendees: ['dono'], session: id })
      expect(redone.constraints['only_ours']).toMatchObject({
        services: [NETFLIX],
      })
      expect(redone.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
    })
  })

  // Watchlist only

  // "das nossas listas" (`watchlistOnly`, #504): only the film on some
  // Presente's current Watchlist stays. Teo puts Jardim Suspenso and Dia de
  // Feira on his Trakt watchlist, Iara puts Dia de Feira and Piada Pronta on
  // hers. A Já visto takes the film off her list (as the Watchlist signal
  // reads it), but the film stays while it is on the other's.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const JARDIM = 'tt9000301'

  const FEIRA = 'tt9001101'

  const PIADA = 'tt9005602'

  const onTrakt = (imdb: string, rank: number) => ({
    rank,
    id: 7000 + rank,
    listed_at: '2025-03-10T21:00:00.000Z',
    notes: null,
    type: 'movie',
    movie: { title: imdb, year: 2017, ids: { imdb } },
  })

  const watchlistOf = (fixture: Fixture, person: string, films: string[]) =>
    fixture.ok(
      importTrakt({
        person,
        original: `trakt-${person}.zip`,
        content: zipOf([
          [
            'trakt-export/watchlist.json',
            JSON.stringify(films.map((f, i) => onTrakt(f, i + 1))),
          ],
        ]),
        author: AUTHOR,
      }),
    )

  const withLists = async (fixture: Fixture) => {
    await watchlistOf(fixture, 'teo', [JARDIM, FEIRA])
    await watchlistOf(fixture, 'iara', [FEIRA, PIADA])
    return fixture
  }

  const both = (fixture: Fixture) =>
    engineRecommendation(fixture, {
      attendees: ['teo', 'iara'],
      count: 100,
      watchlistOnly: true,
    })

  test('a film she has seen leaves her list, but stays on the other one', async () => {
    const fixture = await withLists(useFixture())
    await fixture.ok(personSeen({ person: 'teo', film: JARDIM }))
    await fixture.ok(personSeen({ person: 'teo', film: FEIRA }))

    expect(titles(await both(fixture)).toSorted()).toEqual([
      'Dia de Feira',
      'Piada Pronta',
    ])
  })

  test('reads as "só das listas" and is stored', async () => {
    const fixture = useFixture()
    const read = await fixture.ok(readConstraints({ watchlistOnly: true }))
    const stored = storedConstraints(read)

    expect(stored).toEqual([{ name: 'watchlist_only' }])
    expect(constraintLabel({ name: 'watchlist_only' })).toBe('só das listas')
    const off = await fixture.ok(readConstraints({ watchlistOnly: false }))
    expect(off.map((c) => c.name)).not.toContain('watchlist_only')
  })

  test('the Session stores it, a redo keeps it, and the Cartaz says how many came from the lists', async () => {
    const fixture = await withLists(useFixture())
    const first = await fixture.ok(
      recommendSession({
        attendees: ['teo', 'iara'],
        count: 10,
        watchlistOnly: true,
      }),
    )
    const cartaz = await fixture.ok(billboard({ session: first.session.id }))

    expect(first.shortfall).toMatchObject({ asked: 10, found: 3, lists: true })
    expect(cartaz.billboard.shortfall).toBe(
      'Só 3 filmes das listas passaram, dos 10 pedidos.',
    )
    const redo = await fixture.ok(sessionRedoRequest(first.session.id))
    expect(redo.watchlistOnly).toBe(true)
    const again = await fixture.ok(recommendSession(redo))
    expect(again.films.map((f) => f.title).toSorted()).toEqual(
      first.films.map((f) => f.title).toSorted(),
    )
  })
})

describe('child', () => {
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
  })

  describe("OMDb's Rated, for a film with no local rating", () => {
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

    test('the cache survives a rebuild', async () => {
      const fixture = useFixture()
      await all(fixture, 10, WITH_OMDB)
      await fixture.ok(rebuild)

      expect(titles(await all(fixture, 10, OFFLINE))).toContain('Vento Norte')
    })
  })

  describe('what the Session keeps', () => {
    const stored = (child: number) =>
      Effect.runSync(
        readConstraints({ child }).pipe(Effect.map(storedConstraints)),
      )

    test('the age and the highest rating, and how it reads', () => {
      expect(stored(7)).toEqual([
        { name: 'child', age: 7, max_age_rating: '6' },
      ])
      expect(stored(0)).toEqual([
        { name: 'child', age: 0, max_age_rating: 'L' },
      ])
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

  describe('a trigger', () => {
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

    test('without information from Does the Dog Die there is no credit to it', async () => {
      const out = await withTriggers(useFixture(), [DOG], {
        FILMES_GRAVACOES: RECORDINGS,
      })

      expect(out.attributions).toEqual([IMDB])
    })
  })

  test('the Session stores the request without the counts, and it reads "nada triste"', async () => {
    const asked = await Effect.runPromise(readConstraints({ noSad: true }))

    expect(storedConstraints(asked)).toEqual([{ name: 'no_sad' }])
    expect(constraintLabel({ name: 'no_sad' })).toBe('nada triste')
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

      expect(titles(await withPaceFilter(fixture))).not.toContain(
        'Drama Juvenil',
      )
    })
  })
})

describe('list filters', () => {
  // List filters

  // Filtros de lista (`filters`, #988): the Galeria's list filters as a
  // Restrição. Include is OR within a field and AND across fields, exclude
  // takes out a film with any value; in a Session a refazer keeps them and
  // empty ones drop them. In the fixture (LEIAME) Helena Prado (Q9000001)
  // directs O Farol de Areia, Maré Baixa, Cidade de Vidro, As Horas Lentas and
  // Sal e Ferrugem among the Candidatos; As Horas Lentas is on Netflix in
  // TMDB's recorded offers.

  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const

  const NETFLIX = 8

  const HELENA_PRADO = 'Q9000001'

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
  })

  describe('in a Session', () => {
    const open = (fixture: Fixture, request: RecommendSessionRequest) =>
      fixture.ok(recommendSession({ count: 5, ...request }))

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

  // List filters gallery

  // The Galeria's filters that O que assistir?'s steps ask through the list
  // filters (#1531, map #1503): "Os 250 de maior nota" (`topRated`), the
  // "Classificação até" (`maxAgeRating`) and the offers that count with a
  // service (`offerTypes`). Each keeps the films the Galeria's own filter
  // keeps, among the Candidatos.

  /** Apple TV+ and Apple's store are one service in Brazil (#938); As Horas
   * Lentas is to buy only in the store (tests/fixture/gravacoes/tmdb). */
  const APPLE_TV_PLUS = 350

  const HOURS = 'tt9000104'

  const ids = async (fixture: Fixture, filters: ListFilters) =>
    (
      await engineRecommendation(fixture, {
        attendees: ['dono'],
        count: 100,
        filters,
      })
    ).films.map((film) => film.id)

  const browsed = async (fixture: Fixture, request: BrowseRequest) =>
    new Set(
      (await fixture.ok(browseCatalog({ ...request, limit: 60 }))).films.map(
        (film) => film.id,
      ),
    )

  describe('the Galeria filters in the list filters', () => {
    test('distinguishes music and studio credits on the same film', async () => {
      const fixture = useFixture()
      const composers = ['Q9055805']
      const studios = ['Q9055807']
      expect(
        await browsed(fixture, { include: { composers, studios } }),
      ).toEqual(new Set(['tt9055801']))
      expect(
        await browsed(fixture, { include: { composers: studios } }),
      ).toEqual(new Set())
      expect(
        await fixture.ok(
          browseCount({ include: { composers }, exclude: { studios } }),
        ),
      ).toEqual({ total: 0 })
    })

    test('the top 250 and the age rating keep what the Galeria keeps', async () => {
      const fixture = useFixture()
      const everything = await ids(fixture, {})

      const top = await ids(fixture, { topRated: true })
      const rated = await ids(fixture, { maxAgeRating: '12' })

      const topBrowsed = await browsed(fixture, { topRated: true })
      const ratedBrowsed = await browsed(fixture, { maxAgeRating: '12' })
      expect(top.length).toBeGreaterThan(0)
      expect(top.every((id) => topBrowsed.has(id))).toBe(true)
      expect(everything.filter((id) => topBrowsed.has(id)).sort()).toEqual(
        [...top].sort(),
      )
      expect(rated.every((id) => ratedBrowsed.has(id))).toBe(true)
      expect(everything.filter((id) => ratedBrowsed.has(id)).sort()).toEqual(
        [...rated].sort(),
      )
    })
  })

  describe('below a Nota and out of the top 250 (#3173)', () => {
    test('below a rating and out of the top 250 take out what the Galeria takes out', async () => {
      const fixture = useFixture()
      const everything = await ids(fixture, {})

      const below = await ids(fixture, { belowRating: 8 })
      const others = await ids(fixture, { notTopRated: true })

      const under = await browsed(fixture, { belowRating: 8 })
      const top = await browsed(fixture, { topRated: true })
      expect(below.length).toBeGreaterThan(0)
      expect([...below].sort()).toEqual(
        everything.filter((id) => under.has(id)).sort(),
      )
      expect([...others].sort()).toEqual(
        everything.filter((id) => !top.has(id)).sort(),
      )
    })

    test('a Session keeps both, and says them', async () => {
      const [filters] = storedConstraints(
        await Effect.runPromise(
          readConstraints({ filters: { belowRating: 7.5, notTopRated: true } }),
        ),
      )
      expect(filters).toMatchObject({ belowRating: 7.5, notTopRated: true })
      expect(constraintLabel(filters!)).toBe(
        'só nota abaixo de 7,5 no IMDb; sem os 250 de maior nota',
      )
    })
  })

  describe('every tag asked, not one of them (#3843)', () => {
    const tags = ['feel-good', 'suspense']
    const BOTH = ['tt9001101', 'tt9001103']

    test('Explorar and the Recomendação keep the titles with all of them, and one is enough without it', async () => {
      const fixture = useFixture()
      const one = [
        ...(await browsed(fixture, { include: { tags: [tags[0]!] } })),
        ...(await browsed(fixture, { include: { tags: [tags[1]!] } })),
      ]
      const any = await browsed(fixture, { include: { tags } })
      expect(any).toEqual(new Set(one))
      expect(any.size).toBeGreaterThan(BOTH.length)
      expect(
        await browsed(fixture, { include: { tags }, allTags: false }),
      ).toEqual(any)

      const all = { include: { tags }, allTags: true }
      expect(await browsed(fixture, all)).toEqual(new Set(BOTH))
      expect(await ids(fixture, all)).toEqual(
        (await ids(fixture, {})).filter((id) => BOTH.includes(id)),
      )
    })

    test('the tags left out and the other filters stay as they were', async () => {
      const fixture = useFixture()
      const without = { exclude: { tags } }
      expect(await browsed(fixture, { ...without, allTags: true })).toEqual(
        await browsed(fixture, without),
      )
      const genres = { include: { genres: ['Drama', 'Comedy'] } }
      expect(await browsed(fixture, { ...genres, allTags: true })).toEqual(
        await browsed(fixture, genres),
      )
    })
  })

  describe('every tag asked, in a Session (#3843)', () => {
    const tags = ['feel-good', 'suspense']

    test('a Session keeps it, and says it; one kept without it says "ou"', async () => {
      const labelOf = async (filters: ListFilters) => {
        const [stored] = storedConstraints(
          await Effect.runPromise(readConstraints({ filters })),
        )
        return [stored!['allTags'], constraintLabel(stored!)]
      }
      const include = { tags }
      expect(await labelOf({ include, allTags: true })).toEqual([
        true,
        'só feel-good e suspense',
      ])
      expect(await labelOf({ include })).toEqual([
        undefined,
        'só feel-good ou suspense',
      ])
      expect(
        await labelOf({ include: { tags: ['suspense'] }, allTags: true }),
      ).toEqual([undefined, 'só suspense'])
    })

    test('a Veto still takes its title out', async () => {
      const fixture = useFixture()
      const filters = { include: { tags }, allTags: true }
      const [first] = await ids(fixture, filters)
      expect(first).toBeDefined()
      await fixture.ok(
        personVeto({
          person: 'dono',
          text: 'nunca mais',
          target: first!,
          author: { name: 'Dono', email: 'dono@example.org' },
        }),
      )
      expect(await ids(fixture, filters)).not.toContain(first)
    })
  })

  describe('one set of years, fewer votes and above a Classificação (#3175)', () => {
    test('each keeps what the Galeria keeps', async () => {
      const fixture = useFixture()
      const everything = await ids(fixture, {})
      for (const filters of [
        { include: { releaseYears: ['this'], decades: [2000] } },
        {
          exclude: { releaseYears: ['last'], decades: [2010] },
          belowRating: 10,
        },
        { include: { decades: [2020] }, belowVotes: 5000 },
        { aboveAgeRating: '10' },
      ] satisfies ListFilters[]) {
        const kept = await ids(fixture, filters)
        const seen = await browsed(fixture, filters)
        expect(kept.length).toBeGreaterThan(0)
        expect([...kept].sort()).toEqual(
          everything.filter((id) => seen.has(id)).sort(),
        )
      }
    })

    test('a Session keeps them, and says them', async () => {
      const filters: ListFilters = {
        include: { decades: [1990], releaseYears: ['this'] },
        exclude: { releaseYears: ['last'] },
        belowVotes: 10_000,
        aboveAgeRating: '12',
      }
      const [stored] = storedConstraints(
        await Effect.runPromise(readConstraints({ filters })),
      )
      expect(stored).toMatchObject(filters)
      expect(constraintLabel(stored!)).toBe(
        'só anos 1990 ou este ano, menos de 10.000 votos no IMDb, classificação acima de 12; sem ano passado',
      )
    })
  })

  describe('a service in the list filters', () => {
    test('counts the offers under its other TMDB ids, as the Galeria (#1186)', async () => {
      const fixture = useFixture()
      const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
      const filters: ListFilters = {
        include: { services: [APPLE_TV_PLUS] },
        offerTypes: ['buy'],
      }

      const films = await engineRecommendation(
        fixture,
        { attendees: ['dono'], count: 100, filters },
        tmdb,
      )

      expect(films.films.map((film) => film.id)).toEqual([HOURS])
    })
  })

  describe('the Galeria filters in the list filters, kept and refused', () => {
    test('the offers alone are no filter, and a wrong one is invalid usage', async () => {
      const fixture = useFixture()
      const none = await Effect.runPromise(
        readConstraints({ filters: { offerTypes: ['rent'] } }),
      )
      expect(storedConstraints(none)).toEqual([])

      for (const filters of [
        { include: { services: [8] }, offerTypes: ['lend'] },
        { maxAgeRating: '13' },
      ] as unknown as ListFilters[]) {
        const outcome = await fixture.run(
          recommend({ attendees: ['dono'], filters }),
        )
        expect((outcome.output as { error: { code: string } }).error.code).toBe(
          'invalid_usage',
        )
      }
    })
  })

  // Only mood

  // "só comédia" (`onlyMoods`, #444): only the film of a Clima asked for this
  // way stays. A Clima with IMDb genres keeps by them alone (see the
  // fixture's LEIAME: Turma do Recreio, Piada Pronta and Riso Contido are
  // Comedy in the IMDb; Dia de Feira is a comedy only in Wikidata, with
  // "funny" by 12 MovieLens users). A Clima with no IMDb genre keeps the film
  // one of its tags backs as the film's own: Dia de Feira's "feel-good" is
  // leve.

  const onlyMoodAll = (fixture: Fixture, onlyMoods?: string[]) =>
    engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 100,
      ...(onlyMoods && { onlyMoods }),
    })

  test('a Clima with no IMDb genre keeps the film by its own tag', async () => {
    const after = titles(await onlyMoodAll(useFixture(), ['leve']))

    expect(after).toContain('Dia de Feira')
    expect(after).not.toContain('Turma do Recreio') // Comedy, "teen"
    expect(after).not.toContain('Maré Baixa')
  })
})

describe('local', () => {
  const all = (
    fixture: Fixture,
    request: Partial<RecommendRequest> = {},
  ): Promise<Recommendation> =>
    engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 100,
      ...request,
    })

  // Local

  // `tests/test_restricoes.py`, the local cases: duration, language and "sem
  // Já visto". Without a Restrição, Bruno gets with `count: 100` every film
  // with enough votes, the ones with a Fact before the guesses. Each
  // Restrição removes films before the order and puts, in each film that
  // passed, a line (Evidence with `person` null) saying why. The child and
  // trigger cases are in `child.test.ts`.

  /** The film lines but the IMDb rating's (#56), which is no Restrição. */
  const filmLines = (f: RecommendedFilm): EvidenceJson[] => {
    const lines = f.filmLines.filter((e) => !e.text.endsWith(' no IMDb'))
    for (const line of lines) expect(line.person).toBeNull()
    return lines
  }

  const invalid = async (
    fixture: Fixture,
    request: Partial<RecommendRequest>,
  ) => {
    const outcome = await fixture.run(
      recommend({ attendees: ['dono'], ...request }),
    )
    expect(outcome.exitCode).toBe(2)
    return outcome.output as { error: { code: string; message: string } }
  }

  describe('the maximum duration', () => {
    const shortFilms = suiteFixture((fixture) =>
      all(fixture, { maxDuration: 100 }),
    )

    test('the answer repeats the Restrições asked and how many films each removed', async () => {
      const out = shortFilms()

      const duration = out.constraints['duration'] as Record<string, number>
      expect(duration['maxMinutes']).toBe(100)
      expect(duration['removed']).toBeGreaterThan(0)
    })

    test('below 1 minute is invalid usage', async () => {
      expect((await invalid(useFixture(), { maxDuration: 0 })).error).toEqual({
        code: 'invalid_usage',
        message: '--duracao-max precisa ser 1 minuto ou mais',
      })
    })
  })

  const unrestricted = suiteFixture((fixture) => all(fixture))

  describe('the original language', () => {
    const portuguese = suiteFixture((fixture) =>
      all(fixture, { language: 'pt' }),
    )

    test('a film in that language shows the language line', async () => {
      const fixture = useFixture()
      const out = portuguese()

      const [line, ...rest] = filmLines(film(out, 'Jardim Suspenso'))
      expect(rest).toEqual([])
      expect(line?.text).toBe('idioma original português')
      expect([line?.source, line?.date, line?.strength, line?.kind]).toEqual([
        'Wikidata P364',
        '2026-11-20',
        'strong',
        'metadata',
      ])
      const { rows } = await fixture.ok(
        consult(
          "SELECT fato_id FROM idiomas_originais WHERE filme_id = 'tt9000301' AND codigo = 'pt'",
        ),
      )
      expect(rows.map(([id]) => id)).toContain(line?.factId)
    })

    test('a dialect counts for its language (#3372)', async () => {
      const fixture = useFixture()
      const db = new DatabaseSync(fixture.database)
      db.exec(`UPDATE idiomas_originais SET idioma_id = 'Q750553', codigo = NULL, rotulo = 'português brasileiro'
                WHERE idioma_id = 'Q5146'`)
      db.close()
      const ids = (out: Awaited<ReturnType<typeof all>>) =>
        out.films.map((each) => each.id).sort()
      const joined = ids(await all(fixture, { language: 'pt' }))
      expect(joined.length).toBeGreaterThan(0)
      expect(joined).toEqual(ids(portuguese()))
    })

    test('a blank language is invalid usage', async () => {
      expect((await invalid(useFixture(), { language: ' \t' })).error).toEqual({
        code: 'invalid_usage',
        message: '--idioma vazio',
      })
    })
  })

  // #1093: a Nota given on the film page before the Session is a Já visto
  // the Session's "sem Já visto" reads, so the film never shows.
  test('"sem Já visto" removes a film rated on its page before the Session', async () => {
    const fixture = useFixture()
    const before = await all(fixture, { unseen: true })
    const rated = film(before, 'Sal e Ferrugem')

    await fixture.ok(
      personSeen({
        person: 'bruno',
        film: rated.id,
        rating: '8/10',
        source: 'página do filme',
      }),
    )

    const after = await all(fixture, { unseen: true })
    expect(titles(after)).not.toContain('Sal e Ferrugem')
    expect(after.constraints['unseen']).toEqual({
      removed:
        (before.constraints['unseen'] as { removed: number }).removed + 1,
    })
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

  describe('the minimum IMDb rating', () => {
    test('a film at 7,4 leaves with 7,5, and so does one with no rating', async () => {
      const out = await all(useFixture(), { minRating: 7.5 })

      expect(titles(out)).toEqual(['Obra-Prima'])
      expect(out.constraints['min_rating']).toMatchObject({ rating: 7.5 })
    })
  })

  describe('the minimum IMDb votes', () => {
    test('the film with fewer votes leaves', async () => {
      const fixture = useFixture()
      expect(titles(unrestricted())).toContain('Obra-Prima')

      const after = titles(await all(fixture, { minVotes: 20_000 }))

      expect(after).toContain('As Horas Lentas') // 28.000
      expect(after).not.toContain('Obra-Prima') // 1.000
    })
  })

  test('the answer repeats the range and how many films it removed', async () => {
    const fixture = useFixture()
    // Off, the Série na ordem (#165) takes no film the year left.
    const without = await all(fixture, { seriesOrder: 'off' })
    const out = await all(fixture, { since: 2016, seriesOrder: 'off' })

    expect(out.constraints['year']).toMatchObject({ since: 2016, until: null })
    const before = titles(without).filter((t) => !titles(out).includes(t))
    expect(before).toEqual(
      expect.arrayContaining(['Maré Baixa', 'O Farol de Areia']),
    )
    expect(out.constraints['year']?.['removed']).toBe(before.length)
  })

  describe('ranking and coverage', () => {
    test.each<[Partial<RecommendRequest>, number, string]>([
      [{ since: 2016 }, 54, 'tt9000104'],
      [{ until: 2018 }, 59, 'tt9000103'],
      [{ since: 2015, until: 2016 }, 17, 'tt9000102'],
    ])('%j', async (request, size, first) => {
      await expectRanking(size, first, useFixture(), {
        attendees: ['dono'],
        count: 100,
        ...request,
      })
    })
  })

  const failure = async (
    fixture: Fixture,
    request: Partial<RecommendRequest>,
  ) => {
    const outcome = await fixture.run(
      recommend({ attendees: ['dono'], ...request }),
    )
    return (outcome.output as { error: { code: string; message: string } })
      .error
  }

  describe('with a person', () => {
    test('an id that is not a Wikidata QID is invalid usage', async () => {
      expect(
        (await failure(useFixture(), { withPeople: ['Helena Prado'] })).code,
      ).toBe('invalid_usage')
    })
  })
})

describe('series order', () => {
  // Series order

  // Série na ordem (#165): a film of a film series leaves when some Presente
  // has not seen the film before it. The fixture's `tt90165NN` films (see its
  // LEIAME): the Trilogia do Cais (Cais, Cais 2, Cais 3, and Cais: Origens with
  // no release date), the media franchise Universo Estelar and the Díptico dos
  // Lados, two films with the same date. Rosa saw Cais 2 only; Teo saw nothing.

  const CAIS = 'tt9016501'

  const SERIES_FILMS = [
    'Cais',
    'Cais 2',
    'Cais 3',
    'Cais: Origens',
    'Estelar',
    'Estelar: Retorno',
    'Lado A',
    'Lado B',
  ]

  /** The #165 films that come for `attendees`, in the fixture's order. */
  const seriesFilms = async (
    fixture: Fixture,
    attendees: string[],
    request: { seriesOrder?: 'previous' | 'all' | 'off' } = {},
  ): Promise<string[]> => {
    const out = await engineRecommendation(fixture, {
      attendees,
      count: 100,
      ...request,
    })
    return SERIES_FILMS.filter((t) => titles(out).includes(t))
  }

  describe('the default mode: the film right before', () => {
    test('the answer repeats the mode and how many films it removed', async () => {
      const out = await engineRecommendation(useFixture(), {
        attendees: ['teo'],
        count: 100,
      })

      expect(out.constraints['series_order']).toEqual({
        mode: 'previous',
        removed: 2,
      })
      // The rule writes no line on the films that pass.
      for (const f of out.films)
        expect(f.filmLines.map((l) => l.text).join(' ')).not.toContain('série')
    })

    test('a Já visto recorded now counts, as any other', async () => {
      const fixture = useFixture()
      await fixture.ok(personSeen({ person: 'teo', film: CAIS }))

      expect(await seriesFilms(fixture, ['teo'])).toContain('Cais 2')
    })
  })

  describe('the other modes', () => {
    test('a mode that does not exist is invalid usage', async () => {
      const outcome = await useFixture().run(
        recommend({
          attendees: ['teo'],
          seriesOrder: 'sometimes' as 'off',
        }),
      )

      expect(outcome.exitCode).toBe(2)
      expect(outcome.output).toMatchObject({
        error: {
          message:
            'série na ordem: sometimes não é um modo (previous, all, off)',
        },
      })
    })
  })

  const open = (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ): Promise<SessionRecommendation> =>
    fixture.ok(recommendSession({ count: 100, ...request }))

  const stored = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    const front = yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as {
      context: { constraints?: Array<Record<string, unknown>> }
    }
    return (front.context.constraints ?? []).filter(
      (c) => c['name'] === 'series_order',
    )
  }

  describe('in a Session', () => {
    test('the default mode is not stored, and the top says nothing of it', async () => {
      const fixture = useFixture()
      const session = await open(fixture, { attendees: ['rosa'] })
      const id = session.session.id

      expect(stored(fixture, id)).toEqual([])
      const model = await fixture.ok(billboardModel({ session: id }))
      expect(model.request.parts.join(' ')).not.toContain('série')
    })
  })

  // Similar

  // `tests/test_parecido.py`: "algo igual X" (`similar`, #67). Only the
  // `[similar] candidates` most similar to the reference pass after the IMDb
  // minimum, the Vetos and the other Restrições. The Regra orders them.
  // The films are the fixture's `tt90067NN` (see its LEIAME). The rebuild's
  // precomputed tables (`tags_no_catalogo`, `normas_tags_movielens`) come with
  // the rebuild's port; the hooks a refazer uses are in `hooks.test.ts`.

  const WRITING_LETTERS = 'tt9006701'
  // in the genome, the tags and the neighbours
  const DOWN_THE_ROAD = 'tt9006702'
  // not in the genome
  const SUNDAY_TABLE = 'tt9006711'
  // rated 6.5: below the minimum
  const INK_AND_PAPER = 'tt9006716'
  // not in the genome, the reference's tags
  const STARTING_POINT = 'tt9006720'
  // the reference's director

  const ids = (out: Recommendation): string[] => out.films.map((f) => f.id)

  const similarTo = (
    fixture: Fixture,
    similar: ReadonlyArray<string>,
    count?: number,
    vars?: Vars,
  ) =>
    engineRecommendation(
      fixture,
      { attendees: ['dono'], similar, ...(count !== undefined && { count }) },
      vars,
    )

  const candidates = (fixture: Fixture, n: number) =>
    weightsWith(fixture, '\ncandidates = 50\n', `\ncandidates = ${n}\n`)

  test('a vetoed film takes no place in the cut', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personVeto({
        person: 'dono',
        text: 'não vejo esse',
        target: INK_AND_PAPER,
      }),
    )

    const out = await similarTo(
      fixture,
      [WRITING_LETTERS],
      1,
      candidates(fixture, 1),
    )

    expect(ids(out)).toEqual([SUNDAY_TABLE])
  })

  describe('reading the request', () => {
    test('ids split on commas, stripped, without repeats', async () => {
      const asked = await Effect.runPromise(
        readConstraints({ similar: [' tt1, tt2', 'tt1,,', ' '] }),
      )

      expect(
        asked.filter((c) => c.name === 'similar').map((c) => c.toJson()),
      ).toEqual([{ films: ['tt1', 'tt2'], titles: [] }])
    })
  })

  describe('the card header', () => {
    test('reads the stored titles, else the ids', () => {
      expect(
        constraintLabel({
          name: 'similar',
          films: [WRITING_LETTERS],
          titles: ['Escrever Cartas'],
        }),
      ).toBe('parecidos com Escrever Cartas')
      expect(
        constraintLabel({
          name: 'similar',
          films: ['tt1', 'tt2', 'tt3'],
          titles: [],
        }),
      ).toBe('parecidos com tt1, tt2 e tt3')
    })
  })

  describe('ranking and coverage', () => {
    test.each([
      [[WRITING_LETTERS], 3, 'tt9006716'],
      [[DOWN_THE_ROAD], 1, 'tt9006713'],
      [[WRITING_LETTERS, DOWN_THE_ROAD], 4, 'tt9006716'],
      [[STARTING_POINT], 1, 'tt9006722'],
      [[`${WRITING_LETTERS},${SUNDAY_TABLE}`], 2, 'tt9006716'],
    ])('similar to %j', async (similar, size, first) => {
      await expectRanking(size, first, useFixture(), {
        attendees: ['dono'],
        count: 10,
        similar,
      })
    })
  })

  // Hooks

  // What holds over every Restrição (`restricoes/__init__.py`): reading the
  // request in the modules' order, the label of a stored one, and the two
  // hooks a refazer uses, `inherit` (`herdar`) and `replacesList`
  // (`troca_a_lista`). Only the "parecido" (`similar`) has them.

  test('the first request that makes no sense fails, in the modules order', async () => {
    // Year comes before duration, as `ano.py` before `duracao.py`.
    expect(
      await useFixture().run(
        readConstraints({ maxDuration: 0, since: 2020, until: 2010 }),
      ),
    ).toEqual({
      exitCode: 2,
      output: {
        error: {
          code: 'invalid_usage',
          message: '--desde 2020 depois de --ate 2010',
        },
      },
    })
  })
})

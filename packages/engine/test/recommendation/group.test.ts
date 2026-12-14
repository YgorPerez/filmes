import { describe, expect, test } from 'vite-plus/test'
import {
  recommend,
  type RecommendRequest,
  type Recommendation,
  panelSliders,
  recordFeedback,
  recommendSession,
  answerBillboard,
  type SessionRecommendation,
  importImdb,
  importMappedCsv,
  importLetterboxd,
  importSimkl,
  importTrakt,
  personImports,
  personSeen,
} from '../../src/index.ts'
import { useFixture, type Fixture, ROOT } from '../fixture.ts'
import { engineRecommendation, film, titles, weightsWith } from './support.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipOf } from '../imports/zip.ts'

// Group

// `tests/test_grupo.py`: a recommendation for several Presentes and the
// Regra de escolha. Besides Bruno: Iara gave 3 to O Farol de Areia (Helena
// Prado) and 4 to Fronteira (Rui Tavares); Teo has no Nota.

const ask = (fixture: Fixture, request: RecommendRequest) =>
  engineRecommendation(fixture, request)

const order = async (fixture: Fixture, request: RecommendRequest) =>
  titles(await ask(fixture, request))

/** Whether every name is in the list, in this order. */
const inOrder = (list: string[], ...names: string[]): boolean =>
  names.every(
    (name, i) =>
      list.includes(name) &&
      (i === 0 || list.indexOf(names[i - 1] ?? '') < list.indexOf(name)),
  )

const WITHOUT_FACT = {
  text: 'sem fato',
  source: null,
  date: null,
  strength: 'weak',
  kind: 'guess',
  factId: null,
  contribution: 0,
}

describe('several Presentes', () => {
  test("the Evidence comes grouped by Pessoa, in the Presentes' order", async () => {
    const out = await ask(useFixture(), {
      attendees: ['dono', 'Iara'],
      count: 50,
    })

    expect(out.attendees).toEqual(['bruno', 'iara'])
    const f = film(out, 'As Horas Lentas')
    expect(Object.keys(f.evidence)).toEqual(['bruno', 'iara'])
    expect(new Set(f.evidence['bruno']?.map((e) => e.person))).toEqual(
      new Set(['bruno']),
    )
    expect(f.evidence['iara']).toHaveLength(1)
    const [hers] = f.evidence['iara'] ?? []
    expect(hers?.text).toBe(
      'deu 6 de 10 a O Farol de Areia (2012), também de Helena Prado',
    )
    expect(hers?.source).toBe('Letterboxd da Iara')
    // Weak (0.3), ×0.8003 for the 3 of 2025-04-12 (a half-life of 5 years).
    expect([hers?.strength, hers?.kind, hers?.contribution]).toEqual([
      'weak',
      'rating',
      0.2401,
    ])
  })

  test('a Presente with no Fact on the film has an unknown utility and the "sem fato" line', async () => {
    const f = film(
      await ask(useFixture(), { attendees: ['dono', 'iara'], count: 50 }),
      'Noite de Estreia',
    )

    expect(f.utility['iara']).toBeNull()
    expect(f.evidence['iara']).toEqual([{ person: 'iara', ...WITHOUT_FACT }])
  })
})

describe('several Presentes', () => {
  test('someone with no Nota counts as neutral and does not change the order', async () => {
    const fixture = useFixture()
    const alone = await ask(fixture, { attendees: ['dono'], count: 50 })
    const withTeo = await ask(fixture, {
      attendees: ['dono', 'teo'],
      count: 50,
    })

    // With Teo the Session is a group, and the group-or-alone bonus moves to
    // other films; besides those, the order is the same.
    const withBonus = new Set(
      [alone, withTeo].flatMap((o) =>
        o.films.filter((f) => f.filmLines.length > 0).map((f) => f.title),
      ),
    )
    expect(titles(withTeo).filter((t) => !withBonus.has(t))).toEqual(
      titles(alone).filter((t) => !withBonus.has(t)),
    )
    const bruno = (o: typeof alone) =>
      Object.fromEntries(o.films.map((f) => [f.title, f.utility['bruno']]))
    expect(bruno(withTeo)).toEqual(bruno(alone))
    for (const f of withTeo.films) {
      expect(f.utility['teo']).toBeNull()
      expect(f.evidence['teo']).toEqual([{ person: 'teo', ...WITHOUT_FACT }])
    }
  })
})

// Bruno and Quim: Voo Noturno has a strong Nota of both (0.657 each); Maré
// Cheia is strong for Bruno only (0.739), and Quim has no Fact on it.
describe('the Regra de escolha', () => {
  test('the default rule counts whoever has no Fact as neutral', async () => {
    const out = await ask(useFixture(), {
      attendees: ['dono', 'quim'],
      count: 50,
    })

    expect(inOrder(titles(out), 'Voo Noturno', 'Maré Cheia')).toBe(true)
    expect(film(out, 'Maré Cheia').utility['quim']).toBeNull()
  })

  test('the average rule counts whoever has no Fact as neutral', async () => {
    // Maré Cheia: (0.739 + 0.5) / 2 = 0.619, below Voo Noturno's 0.657.
    expect(
      inOrder(
        await order(useFixture(), {
          attendees: ['dono', 'quim'],
          rule: 'average',
          count: 50,
        }),
        'Voo Noturno',
        'Maré Cheia',
      ),
    ).toBe(true)
  })

  test("in someone's rule, no Fact of theirs is neutral", async () => {
    // By Quim, Maré Cheia is 0.5 and A Volta do Mar, a moderate Nota against, 0.354.
    expect(
      inOrder(
        await order(useFixture(), {
          attendees: ['dono', 'quim'],
          by: 'quim',
          count: 50,
        }),
        'Maré Cheia',
        'A Volta do Mar',
      ),
    ).toBe(true)
  })

  // Bruno loves As Horas Lentas (strong) and Iara likes it little (a 3 on
  // the same director). A Volta do Mar pleases both about equally.
  test('the default rule puts first the film where nobody is badly off', async () => {
    expect(
      inOrder(
        await order(useFixture(), { attendees: ['dono', 'iara'], count: 50 }),
        'A Volta do Mar',
        'As Horas Lentas',
      ),
    ).toBe(true)
  })
})

describe('the Regra de escolha', () => {
  test('the average rule puts first the film with the higher mean', async () => {
    const out = await ask(useFixture(), {
      attendees: ['dono', 'iara'],
      rule: 'average',
      count: 50,
    })

    expect(out.rule).toEqual({ name: 'average' })
    expect(inOrder(titles(out), 'As Horas Lentas', 'A Volta do Mar')).toBe(true)
  })

  test("someone's rule orders by that Pessoa's taste only", async () => {
    const fixture = useFixture()
    const byDefault = await order(fixture, {
      attendees: ['dono', 'iara'],
      count: 50,
    })
    const byBruno = await ask(fixture, {
      attendees: ['dono', 'iara'],
      rule: 'by',
      by: 'Bruno',
      count: 50,
    })

    expect(byBruno.rule).toEqual({ name: 'by', person: 'bruno' })
    expect(inOrder(byDefault, 'A Volta do Mar', 'As Horas Lentas')).toBe(true)
    expect(inOrder(titles(byBruno), 'As Horas Lentas', 'A Volta do Mar')).toBe(
      true,
    )
  })

  test("in someone's rule, a film with no Fact of theirs comes after the ones they like", async () => {
    // Noite de Estreia pleases Bruno, but Iara has no Fact on it: 0.5 for
    // her, below her Notas for.
    expect(
      inOrder(
        await order(useFixture(), {
          attendees: ['dono', 'iara'],
          rule: 'by',
          by: 'iara',
          count: 50,
        }),
        'A Volta do Mar',
        'As Horas Lentas',
        'Noite de Estreia',
      ),
    ).toBe(true)
  })
})

describe('the Regra de escolha', () => {
  test.each([
    {
      name: 'the rule of someone not among the Presentes',
      request: { attendees: ['dono'], rule: 'by', by: 'iara' },
      message: '--de iara: iara não está entre os Presentes',
    },
    {
      name: 'the "by" rule without saying whose',
      request: { attendees: ['dono', 'iara'], rule: 'by' },
      message: '--regra de precisa de --de com a Pessoa cujo gosto ordena',
    },
    {
      name: 'a Pessoa with another rule',
      request: { attendees: ['dono', 'iara'], rule: 'average', by: 'iara' },
      message: '--de só vale com --regra de, não com --regra average',
    },
  ] as const)('$name is invalid usage', async ({ request, message }) => {
    const outcome = await useFixture().run(recommend(request))

    expect(outcome).toEqual({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', message } },
    })
  })
})

// Lia Moura, Tomás Reis, Beatriz Sá and Jorge Amaral link to no Nota of the
// fixture: their films are Candidates with guesses only. Mar Aberto too.
const ONLY_GUESSES = new Set([
  'Pequenos Milagres',
  'Casa Cheia',
  'Deserto Branco',
  'A Última Estação',
  'Café Amargo',
  'Linha Cruzada',
  'Os Inquilinos',
  'Fim de Tarde',
  'Porão Escuro',
  'A Casa do Fim',
  'Risos de Domingo',
  'Carta de Amor',
  'Amor em Paris',
  'Casar de Novo',
  'Baile de Formatura',
  'Mar Aberto',
  'Turma do Recreio',
  'Piada Pronta',
  'Riso Contido',
  'Drama Juvenil',
  'Obra-Prima',
  'Ensaio Geral',
  'Bastidores',
  'Ato Final',
  'Coxia',
  'Casa Vazia',
  'Último Verão',
  'Aliança Partida',
  'Escrever Cartas',
  'Estrada Afora',
  'Mesa de Domingo',
  'Rascunho',
  'Pé na Estrada',
  'Tinta e Papel',
  'Ponto de Partida',
  'Mesmo Elenco',
  'Mesma Diretora',
  'Reprise',
  'Bis',
  // #165's films, but Cais 2 and Cais 3, which neither has seen the film
  // before (the Série na ordem).
  'Cais',
  'Cais: Origens',
  'Estelar',
  'Estelar: Retorno',
  'Lado A',
  'Lado B',
])

describe('films with guesses only', () => {
  test('stay out while there are Candidates with Facts', async () => {
    const out = await ask(useFixture(), { attendees: ['dono', 'iara'] })

    expect(titles(out).filter((t) => ONLY_GUESSES.has(t))).toEqual([])
    expect(out.films.some((f) => f.onlyGuesses)).toBe(false)
  })

  test('fill the list at the end, marked', async () => {
    const out = await ask(useFixture(), {
      attendees: ['dono', 'iara'],
      count: 100,
    })

    const marked = out.films.filter((f) => f.onlyGuesses)
    expect(new Set(marked.map((f) => f.title))).toEqual(ONLY_GUESSES)
    expect(out.films.slice(-marked.length)).toEqual(marked)
    // Among them, the one rated above 7 on the IMDb first (#56), then the
    // most voted.
    expect(marked.slice(0, 3).map((f) => f.title)).toEqual([
      'Obra-Prima',
      'Pequenos Milagres',
      'Deserto Branco',
    ])
    for (const f of marked) {
      expect(f.utility).toEqual({ bruno: null, iara: null })
      expect(f.evidence).toEqual({
        bruno: [{ person: 'bruno', ...WITHOUT_FACT }],
        iara: [{ person: 'iara', ...WITHOUT_FACT }],
      })
    }
  })
})

// Group era

// Época do grupo (#536): a film older than what the Presentes usually see
// loses `[era] weight` from the Regra's score, with a film line. The floor
// is the 10th percentile of the years of the films they have a Nota or a
// Já visto for, or 1970 with fewer than `min_films` of them. A year
// Restrição replaces it. See the fixture's LEIAME: the `tt90536NN` films
// have 900 votes, Candidatos only with `min_votes` lowered.

const CLASSIC = 'Sinfonia de Outrora' // 1950
const RECENT = 'Estação Central' // 2005
const LINE = 'mais antigo do que o grupo costuma ver'

const ranked = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
  more: ReadonlyArray<readonly [string, string]> = [],
) =>
  engineRecommendation(
    fixture,
    { attendees: ['bruno'], count: 200, ...request },
    weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900', more),
  )

const linesOf = (out: Recommendation, title: string) =>
  out.films.find((f) => f.title === title)?.filmLines.map((l) => l.text) ?? []

const before = (out: Recommendation, a: string, b: string) =>
  titles(out).indexOf(a) < titles(out).indexOf(b)

test('with few films seen, a film before 1970 sinks below a recent one of equal utility', async () => {
  const fixture = useFixture()

  const out = await ranked(fixture)

  // Bruno's Notas are all from 2008 on, fewer than 20: the floor is 1970.
  expect(before(out, RECENT, CLASSIC)).toBe(true)
  expect(linesOf(out, CLASSIC)).toContain(LINE)
  expect(linesOf(out, RECENT)).not.toContain(LINE)
})

test("with enough films seen, the floor is the group's 10th percentile", async () => {
  const fixture = useFixture()

  const out = await ranked(fixture, {}, [['min_films = 20', 'min_films = 5']])

  // His oldest film seen is from 2008: 2005 is older than the group too.
  expect(linesOf(out, RECENT)).toContain(LINE)
  expect(linesOf(out, CLASSIC)).toContain(LINE)
})

test('a year Restrição replaces it: no penalty', async () => {
  const fixture = useFixture()

  const out = await ranked(fixture, { since: 1900 })

  expect(before(out, CLASSIC, RECENT)).toBe(true)
  expect(linesOf(out, CLASSIC)).not.toContain(LINE)
})

// Fairness

// The Painel's Justo com o grupo ↔ Maioria slider (#1007, map #985): a
// multiplier on `[satisfaction] factor`. After a Session that Bruno (the
// Dono) disliked and Quim liked, Bruno is behind; step 1 weighs that as a
// factor twice as big, step 5 not at all, as if the factor were 0.

const fairnessAsk = (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
  vars = {},
) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono', 'quim'], count: 50, ...request },
    vars,
  )

const factor = (fixture: Fixture, value: number) =>
  weightsWith(fixture, 'factor = 0.25\n', `factor = ${value}\n`)

/** A fixture where Bruno is behind Quim in the Satisfação. */
const behind = async (fixture: Fixture): Promise<Fixture> => {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'quim'], count: 5 }),
  )
  await fixture.ok(
    recordFeedback({
      session: opened.session.id,
      film: 'Pequenos Milagres',
      ratings: ['dono=1', 'quim=5'],
    }),
  )
  return fixture
}

describe('Justo com o grupo ↔ Maioria steps', () => {
  test('has 5 steps from the Satisfação ×2 to nothing', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'fairness')).toEqual({
      name: 'fairness',
      label: 'Justo com o grupo ↔ Maioria',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem justo', value: 2 },
        { step: 2, label: 'mais justo', value: 1.5 },
        { step: 3, label: 'equilibrado', value: 1 },
        { step: 4, label: 'mais a maioria', value: 0.5 },
        { step: 5, label: 'a maioria', value: 0 },
      ],
    })
  })

  test('each step orders as the factor times its number', async () => {
    const fixture = await behind(useFixture())
    const plain = await fairnessAsk(fixture, {})

    expect(plain.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
    expect(await fairnessAsk(fixture, { panel: { fairness: 3 } })).toEqual(
      plain,
    )
    const fair = titles(await fairnessAsk(fixture, { panel: { fairness: 1 } }))
    const most = titles(await fairnessAsk(fixture, { panel: { fairness: 5 } }))
    expect(fair).toEqual(
      titles(await fairnessAsk(fixture, {}, factor(fixture, 0.5))),
    )
    expect(most).toEqual(
      titles(await fairnessAsk(fixture, {}, factor(fixture, 0))),
    )
    expect(fair).not.toEqual(most)
  })
})

describe('Satisfação outside the default order', () => {
  test('at Maioria nobody gets the satisfaction line', async () => {
    const fixture = await behind(useFixture())
    // Without the IMDb bonus the order is the utility's, which the
    // satisfaction moves (ranking.test.ts).
    const noImdbBonus = weightsWith(
      fixture,
      '\nweight = 0.3\n\n[no_sad]',
      '\nweight = 0.0\n\n[no_sad]',
    )
    const named = async (step: 3 | 5) =>
      (
        await fairnessAsk(fixture, { panel: { fairness: step } }, noImdbBonus)
      ).films.some((f) => f.filmLines.some((l) => l.person === 'bruno'))

    expect(await named(3)).toBe(true)
    expect(await named(5)).toBe(false)
  })

  test('outside the default Regra the slider changes nothing', async () => {
    const fixture = await behind(useFixture())

    expect(
      titles(
        await fairnessAsk(fixture, { rule: 'average', panel: { fairness: 1 } }),
      ),
    ).toEqual(titles(await fairnessAsk(fixture, { rule: 'average' })))
  })
})

// Recent swaps

// Trocado recente (#522): a film the Dono swapped in another recent Session
// with one of today's Presentes sinks in the Regra's order, with a film
// line, and is never the Aposta. It is never removed.

const COUNT = 30

const recentSwapsRanked = (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) =>
  engineRecommendation(fixture, {
    attendees: ['iara'],
    count: COUNT,
    ...request,
  })

const position = (out: Recommendation, id: string) =>
  out.films.findIndex((f) => f.id === id)

const recentSwapsLinesOf = (out: Recommendation, id: string) =>
  out.films.find((f) => f.id === id)?.filmLines.map((l) => l.text) ?? []

/** A Session for `attendees` whose Cartaz marks its 2nd film with `mark`;
 * returns that film. */
const swapInSession = async (
  fixture: Fixture,
  attendees: ReadonlyArray<string>,
  mark: string,
): Promise<string> => {
  const opened = JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({ attendees: [...attendees] }),
        {},
        {
          owner: attendees[0]!,
        },
      ),
    ),
  ) as SessionRecommendation
  const film = opened.films[1]!.id
  await fixture.ok(
    answerBillboard({
      session: opened.session.id,
      text: `#cartaz ${opened.session.id} v1\n2 ${film} · ${mark}\n`,
    }),
    {},
    { owner: attendees[0]! },
  )
  return film
}

describe('Trocado recente', () => {
  test('a film Trocado in a recent Session with the same Presente sinks, with the line', async () => {
    const fixture = useFixture()
    const before = await recentSwapsRanked(fixture, {})
    const film = await swapInSession(fixture, ['iara'], 'trocar')
    const after = await recentSwapsRanked(fixture, {})

    expect(position(after, film)).toBeGreaterThan(position(before, film))
    expect(recentSwapsLinesOf(after, film)).toContain(
      'trocado em 1 Sessão recente',
    )
    expect(recentSwapsLinesOf(before, film)).not.toContain(
      'trocado em 1 Sessão recente',
    )
  })

  test('the swap of a Já vi (`trocar: já vi`) does not count', async () => {
    const fixture = useFixture()
    const film = await swapInSession(
      fixture,
      ['iara'],
      'já vi: iara=8 · trocar: já vi',
    )
    const after = await recentSwapsRanked(fixture, { count: 100 })

    expect(position(after, film)).toBeGreaterThanOrEqual(0)
    expect(
      recentSwapsLinesOf(after, film).filter((l) => l.startsWith('trocado em')),
    ).toEqual([])
  })

  test('a Session with no Presente in common is unaffected', async () => {
    const fixture = useFixture()
    const before = await recentSwapsRanked(fixture, { attendees: ['bruno'] })
    await swapInSession(fixture, ['iara'], 'trocar')
    const after = await recentSwapsRanked(fixture, { attendees: ['bruno'] })

    expect(after.films).toEqual(before.films)
  })
})

// Watchlist

// The watchlist [watchlist] as a Declarado in favour (#280): a film on a
// Presente's Letterboxd, Trakt or Simkl (#299) watchlist. Teo has no Nota, so his only
// Evidence on Jardim Suspenso (tt9000301) is the one his import gives.

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const HEADER = 'Date,Name,Year,Letterboxd URI\n'
const JARDIM = '2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n'

const letterboxdZip = (watchlist: string) =>
  zipOf([['watchlist.csv', HEADER + watchlist]])

const traktWatchlist = (items: readonly object[], name = 'watchlist.json') =>
  zipOf([[`trakt-export/${name}`, JSON.stringify(items)]])

const JARDIM_ON_TRAKT = {
  rank: 1,
  id: 7001,
  listed_at: '2025-03-10T21:00:00.000Z',
  notes: null,
  type: 'movie',
  movie: {
    title: 'Jardim Suspenso',
    year: 2017,
    ids: { trakt: 71, imdb: 'tt9000301', tmdb: 9008 },
  },
}

const simklBackup = (status: string) =>
  JSON.stringify({
    movies: [
      {
        added_to_watchlist_at: '2025-05-06T12:00:00Z',
        last_watched_at: null,
        user_rating: null,
        status,
        movie: {
          title: 'Jardim Suspenso',
          year: 2017,
          ids: { simkl: 9100301, imdb: 'tt9000301' },
        },
      },
    ],
  })

const importSimklBackup = (fixture: Fixture, json: string) =>
  fixture.ok(
    importSimkl({
      person: 'teo',
      original: 'SimklBackup.json',
      content: new TextEncoder().encode(json),
      author: AUTHOR,
    }),
  )

const importLetterboxdZip = (fixture: Fixture, content: Uint8Array) =>
  fixture.ok(
    importLetterboxd({
      person: 'teo',
      original: 'letterboxd-teo.zip',
      content,
      author: AUTHOR,
    }),
  )

const importTraktZip = (fixture: Fixture, content: Uint8Array) =>
  fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt-teo.zip',
      content,
      author: AUTHOR,
    }),
  )

const IMDB_WATCHLIST = readFileSync(
  join(ROOT, 'tests/fixture/imdb/teo-watchlist.csv'),
)

const importImdbCsv = (fixture: Fixture, content: Uint8Array | string) =>
  fixture.ok(
    importImdb({
      person: 'teo',
      original: 'WATCHLIST.csv',
      content:
        typeof content === 'string'
          ? new TextEncoder().encode(content)
          : content,
      author: AUTHOR,
    }),
  )

/** Teo's Evidence on Jardim Suspenso, alone in the round. */
const teoOnJardim = async (fixture: Fixture) =>
  film(
    await engineRecommendation(fixture, { attendees: ['teo'], count: 50 }),
    'Jardim Suspenso',
  ).evidence['teo']

describe('the watchlist', () => {
  test('a film on the Letterboxd watchlist is a moderate Declarado in favour', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdZip(JARDIM))

    const lines = await teoOnJardim(fixture)

    expect(lines).toHaveLength(1)
    expect(lines?.[0]).toMatchObject({
      person: 'teo',
      text: 'está na lista do Letterboxd',
      source: 'Letterboxd de Teo',
      date: '2024-10-01',
      strength: 'moderate',
      kind: 'stated',
      // `[people] statement_weight` 1, times moderate's 0.6.
      contribution: 0.6,
    })
    expect(lines?.[0]?.factId).toMatch(/^letterboxd:/)
  })

  test('a film on the Trakt watchlist is the same Declarado, from Trakt', async () => {
    const fixture = useFixture()
    const report = await importTraktZip(
      fixture,
      traktWatchlist([JARDIM_ON_TRAKT]),
    )

    expect(report.newFacts).toEqual({ ratings: 0, seen: 0, watchlist: 1 })
    const lines = await teoOnJardim(fixture)
    expect(lines).toHaveLength(1)
    expect(lines?.[0]).toMatchObject({
      text: 'está na lista do Trakt',
      source: 'Trakt de Teo',
      date: '2025-03-10',
      strength: 'moderate',
      kind: 'stated',
      contribution: 0.6,
    })
    expect(lines?.[0]?.factId).toMatch(/^trakt:/)
    expect((await fixture.ok(personImports('teo'))).trakt).toEqual({
      ratings: 0,
      seen: 0,
      watchlist: 1,
    })
  })

  test('the export may name it lists-watchlist.json', async () => {
    const fixture = useFixture()
    await importTraktZip(
      fixture,
      traktWatchlist([JARDIM_ON_TRAKT], 'lists-watchlist.json'),
    )

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
      'está na lista do Trakt',
    ])
  })

  test('on both watchlists, the film gets one line: the latest', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
    await importTraktZip(fixture, traktWatchlist([JARDIM_ON_TRAKT]))

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
      'está na lista do Trakt',
    ])
  })

  test('a Já visto of the film wins: a seen film is no longer wanted', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
    await importTraktZip(fixture, traktWatchlist([JARDIM_ON_TRAKT]))
    await fixture.ok(personSeen({ person: 'teo', film: 'tt9000301' }))

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual(['já viu'])
  })

  test('a new Letterboxd export replaces the watchlist of the earlier one', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
    await importLetterboxdZip(fixture, letterboxdZip(''))

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
      'sem fato',
    ])
  })

  test('a Letterboxd export without a watchlist leaves the earlier one', async () => {
    const fixture = useFixture()
    await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
    await importLetterboxdZip(
      fixture,
      zipOf([
        [
          'watched.csv',
          `${HEADER}2025-01-02,O Farol de Areia,2012,https://boxd.it/9a1\n`,
        ],
      ]),
    )

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
      'está na lista do Letterboxd',
    ])
  })

  test('a new Trakt export replaces the watchlist of the earlier one', async () => {
    const fixture = useFixture()
    await importTraktZip(fixture, traktWatchlist([JARDIM_ON_TRAKT]))
    const report = await importTraktZip(fixture, traktWatchlist([]))

    expect(report.facts.watchlist).toBe(0)
    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
      'sem fato',
    ])
  })

  test('a film on the Simkl watchlist (plantowatch) is the same Declarado, from Simkl', async () => {
    const fixture = useFixture()
    await importSimklBackup(fixture, simklBackup('plantowatch'))

    const lines = await teoOnJardim(fixture)
    expect(lines).toHaveLength(1)
    expect(lines?.[0]).toMatchObject({
      text: 'está na lista do Simkl',
      source: 'Simkl de Teo',
      date: '2025-05-06',
      strength: 'moderate',
      kind: 'stated',
      contribution: 0.6,
    })
  })

  test('a new Simkl backup replaces the watchlist of the earlier one', async () => {
    const fixture = useFixture()
    await importSimklBackup(fixture, simklBackup('plantowatch'))
    await importSimklBackup(fixture, simklBackup('completed'))

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual(['já viu'])
  })

  test('a film on the IMDb Watchlist is the same Declarado, from IMDb', async () => {
    const fixture = useFixture()
    const report = await importImdbCsv(fixture, IMDB_WATCHLIST)

    expect(report.newFacts).toEqual({ ratings: 0, watchlist: 1 })
    expect(report.outsideCatalog).toEqual([
      { film: 'tt9028502', title: 'Cais' },
    ])
    const lines = await teoOnJardim(fixture)
    expect(lines).toHaveLength(1)
    expect(lines?.[0]).toMatchObject({
      text: 'está na lista do IMDb',
      source: 'IMDb de Teo',
      date: '2025-04-12',
      strength: 'moderate',
      kind: 'stated',
      contribution: 0.6,
    })
    expect(lines?.[0]?.factId).toMatch(/^imdb:/)
    expect((await fixture.ok(personImports('teo'))).imdb).toEqual({
      ratings: 0,
      watchlist: 1,
    })
  })

  test('a film on another CSV’s Watchlist is the same Declarado (#645)', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importMappedCsv({
        person: 'teo',
        original: 'quero-ver.csv',
        content: new TextEncoder().encode(
          'Filme;Ano;Quando\nJardim Suspenso;2017;2025-05-01\n',
        ),
        mapping: {
          kind: 'watchlist',
          title: 'Filme',
          year: 'Ano',
          date: 'Quando',
        },
        author: AUTHOR,
      }),
    )
    const lines = await teoOnJardim(fixture)
    expect(lines).toHaveLength(1)
    expect(lines?.[0]).toMatchObject({
      text: 'está numa lista importada',
      source: 'CSV quero-ver.csv de Teo',
      date: '2025-05-01',
      strength: 'moderate',
      contribution: 0.6,
    })
  })

  test('a newer IMDb Watchlist without the film drops it', async () => {
    const fixture = useFixture()
    await importImdbCsv(fixture, IMDB_WATCHLIST)
    const header = IMDB_WATCHLIST.toString('utf8').split('\n')[0]
    await importImdbCsv(fixture, `${header}\n`)

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
      'sem fato',
    ])
  })

  test('an IMDb Watchlist with a bad date is refused, naming the line', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      importImdb({
        person: 'teo',
        original: 'WATCHLIST.csv',
        content: new TextEncoder().encode(
          'Position,Const,Created,Title\n1,tt9000301,ontem,Jardim Suspenso\n',
        ),
        author: AUTHOR,
      }),
    )

    expect(outcome.output).toEqual({
      error: {
        code: 'invalid_file',
        message: 'WATCHLIST.csv, linha 2: data inválida em Created',
      },
    })
  })

  test('a Já visto wins over the IMDb Watchlist', async () => {
    const fixture = useFixture()
    await importImdbCsv(fixture, IMDB_WATCHLIST)
    await fixture.ok(personSeen({ person: 'teo', film: 'tt9000301' }))

    expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual(['já viu'])
  })
})

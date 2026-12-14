import { describe, expect, test, vi } from 'vite-plus/test'
import {
  satisfactionNow,
  recommendSession,
  recordFeedback,
  reloadSessions,
  type FeedbackRequest,
  type Recommendation,
  type RecommendSessionRequest,
  type Vars,
  answerSeenCheck,
  personView,
  recordSeenBatch,
  seenCheck,
  castVotes,
  decidePairwise,
  deleteSession,
  pairwiseAnswers,
  parseYaml,
  yamlToJson,
  type CastVotes,
  type CastVotesRequest,
  type SessionRecommendation,
  addReaction,
  answerBillboard,
  makeEngine,
  TRAKT_REVOKED,
  type TraktConnection,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture, ROOT } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'
import { join } from 'node:path'

// Satisfaction

// Satisfação replaces the Crédito (ticket #176, map #169). Whoever left the
// recent shared Sessions less satisfied weighs more in the default Regra.
//
// A reaction goes from 0 to 1 (a Nota n is (n − 0,5) / 4,5; a Relato gostou
// 1, neutro 0,5, não gostou 0). Each Presente's satisfaction is the mean of
// her reactions over the 5 latest group Sessions she shared with someone
// here today. The disagreement is the highest satisfaction minus the
// lowest. In the default Regra, u' = u − 0,25 × (highest − hers): with two
// Presentes, the same as the Crédito's u − 0,5 × (average − hers).
//
// In the fixture Quim gave 5 to Ponte Aérea, 3,5 to Maré Baixa, 4,5 to
// Barulho and 2 to Fronteira. With Bruno:
// - As Horas Lentas pleases Bruno a lot and Quim little; Voo Noturno
//   pleases both the same, less than As Horas Lentas pleases Bruno.
// - Asfalto Quente pleases Quim and not Bruno; A Volta do Mar pleases Bruno
//   and Quim little.

/** The IMDb bonus of As Horas Lentas (7,4) would change the order without
 * the satisfaction, and so would the Decaimento of the Notas (#173): the
 * margins here are small, so only the satisfaction moves it. A floor of 1 keeps every Nota at its full
 * weight. */
const useSatisfactionFixture = (): { fixture: Fixture; vars: Vars } => {
  const fixture = useFixture()
  const vars = weightsWith(
    fixture,
    '\nweight = 0.3\n\n[no_sad]',
    '\nweight = 0.0\n\n[no_sad]',
    [['floor = 0.25', 'floor = 1.0']],
  )
  return { fixture, vars }
}

const recommend = async (
  fixture: Fixture,
  vars: Vars,
  request: RecommendSessionRequest,
): Promise<Recommendation & { session: { id: string } }> =>
  JSON.parse(
    JSON.stringify(
      // The seen films stay, as the cases were measured: a Já visto weighs
      // nothing now (#996), so only the satisfaction moves them.
      await fixture.ok(recommendSession({ unseen: false, ...request }), vars),
    ),
  ) as Recommendation & { session: { id: string } }

const titles = (out: Recommendation) => out.films.map((f) => f.title)

const film = (out: Recommendation, title: string) => {
  const found = out.films.filter((f) => f.title === title)
  expect(found).toHaveLength(1)
  return found[0]!
}

const DONO_QUIM = { attendees: ['dono', 'quim'], count: 50 }

const withFeedback = async (
  fixture: Fixture,
  vars: Vars,
  attendees: string[],
  reaction: Omit<FeedbackRequest, 'session' | 'film'>,
  chosen = 'Pequenos Milagres',
) => {
  const { session } = await recommend(fixture, vars, { attendees })
  await fixture.ok(
    recordFeedback({ session: session.id, film: chosen, ...reaction }),
    vars,
  )
}

const LINE =
  'Nas últimas noites, Bruno gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o lado de Bruno.'
/** Contar says it to the Dono who looks: she is "Você" (#346). */
const LINE_NOW =
  'Nas últimas noites, você gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o seu lado.'

describe('the satisfaction', () => {
  test('the satisfaction now names the Session of who fell behind', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    expect(await fixture.ok(satisfactionNow(['bruno', 'quim']), vars)).toEqual({
      people: [
        { person: 'bruno', satisfaction: null, line: null },
        { person: 'quim', satisfaction: null, line: null },
      ],
      disagreement: null,
    })
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=1', 'quim=5'],
    })

    expect(await fixture.ok(satisfactionNow(['bruno', 'quim']), vars)).toEqual({
      people: [
        { person: 'bruno', satisfaction: 0.1111, line: LINE_NOW },
        { person: 'quim', satisfaction: 1, line: null },
      ],
      disagreement: 0.8889,
    })
    // Alone, nobody is behind anybody.
    expect(await fixture.ok(satisfactionNow(['bruno']), vars)).toEqual({
      people: [{ person: 'bruno', satisfaction: null, line: null }],
      disagreement: null,
    })
  })
})

describe('the satisfaction now', () => {
  test('the line no longer names the most satisfied, the Dono who looks either (#1358)', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=5', 'quim=1'],
    })

    const now = await fixture.ok(satisfactionNow(['bruno', 'quim']), vars)

    expect(now.people.map((p) => p.line)).toEqual([
      null,
      'Nas últimas noites, Quim gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o lado de Quim.',
    ])
  })
})

describe('the satisfaction', () => {
  test('who left less satisfied weighs more, and her film rises with the satisfaction line', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    const before = await recommend(fixture, vars, DONO_QUIM)
    expect([before.satisfaction, before.disagreement]).toEqual([{}, null])
    expect(titles(before).indexOf('Voo Noturno')).toBeLessThan(
      titles(before).indexOf('As Horas Lentas'),
    )

    // Bruno hated Pequenos Milagres; Quim loved it.
    await fixture.ok(
      recordFeedback({
        session: before.session.id,
        film: 'Pequenos Milagres',
        ratings: ['dono=1', 'quim=5'],
      }),
      vars,
    )
    const after = await recommend(fixture, vars, DONO_QUIM)

    // Reactions 0,111 and 1: Bruno is 0,889 below Quim, who loses nothing.
    expect(after.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
    expect(after.disagreement).toBe(0.8889)
    expect(titles(after).indexOf('As Horas Lentas')).toBeLessThan(
      titles(after).indexOf('Voo Noturno'),
    )
    const [line] = film(after, 'As Horas Lentas').filmLines
    expect(line).toEqual({
      person: 'bruno',
      text: LINE,
      source: 'Feedback da Sessão 2026-11-20',
      date: '2026-11-20',
      strength: 'strong',
      kind: 'rating',
      factId: line?.factId,
      contribution: 0,
    })
    expect(line?.factId).toMatch(/^notas:/u)
    expect(film(after, 'Voo Noturno').filmLines).toEqual([])
    expect(film(before, 'As Horas Lentas').filmLines).toEqual([])
  })
})

describe('the satisfaction', () => {
  test("the line's Força reads her Nota on her own scale", async () => {
    // Bruno rates high: with his Feedback, 12 Notas, five of them a 4.
    // Below the config's 20, his 4 is read on the population: its 77th
    // percentile, moderate, strong as a Feedback. With min_ratings 10 it is
    // read on his own scale: his 46th, weak, moderate as a Feedback.
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=4', 'quim=5'],
    })
    const strengths = async (weights: Vars) =>
      (await recommend(fixture, weights, DONO_QUIM)).films.flatMap((f) =>
        f.filmLines
          .filter(
            (l) => l.person === 'bruno' && l.text.includes(' gostou menos ('),
          )
          .map((l) => l.strength),
      )

    const onPopulation = await strengths(vars)
    expect(onPopulation.length).toBeGreaterThan(0)
    expect(new Set(onPopulation)).toEqual(new Set(['strong']))
    // Written after the run above: it replaces the same weights file.
    const own = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10', [
      ['\nweight = 0.3\n\n[no_sad]', '\nweight = 0.0\n\n[no_sad]'],
      ['floor = 0.25', 'floor = 1.0'],
    ])
    const onHisOwn = await strengths(own)
    expect(onHisOwn.length).toBeGreaterThan(0)
    expect(new Set(onHisOwn)).toEqual(new Set(['moderate']))
  })

  test('a film that rose but where who fell behind is the minimum gets no line', async () => {
    // Fronteira pleases Bruno (0,699) more than Quim (0,5). Weighed by his
    // satisfaction, Bruno becomes its minimum (0,476): it
    // rises only because others fell more, and it is not Bruno's film.
    const { fixture, vars } = useSatisfactionFixture()
    const before = await recommend(fixture, vars, DONO_QUIM)
    await fixture.ok(
      recordFeedback({
        session: before.session.id,
        film: 'Pequenos Milagres',
        ratings: ['dono=1', 'quim=5'],
      }),
      vars,
    )
    const after = await recommend(fixture, vars, DONO_QUIM)

    expect(titles(after).indexOf('Fronteira')).toBeLessThan(
      titles(before).indexOf('Fronteira'),
    )
    expect(film(after, 'Fronteira').filmLines).toEqual([])
  })
})

describe('the satisfaction', () => {
  test('the Dono’s Relato counts in three levels', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=5'],
      reports: ['quim=não gostou'],
    })

    const out = await recommend(fixture, vars, DONO_QUIM)

    // Reactions 1 and 0: Quim is 1 below Bruno.
    expect(out.satisfaction).toEqual({ bruno: 1, quim: 0 })
    expect(out.disagreement).toBe(1)
    expect(titles(out).indexOf('Asfalto Quente')).toBeLessThan(
      titles(out).indexOf('A Volta do Mar'),
    )
    const [line] = film(out, 'Asfalto Quente').filmLines
    expect([line?.person, line?.source, line?.kind, line?.strength]).toEqual([
      'quim',
      'Feedback da Sessão 2026-11-20',
      'report',
      'strong',
    ])
    expect(line?.text).toBe(
      'Nas últimas noites, Quim gostou menos (não gostou de Pequenos Milagres). A escolha puxa para o lado de Quim.',
    )
  })

  test('the satisfaction leaves alone the neutral of who has no Fato', async () => {
    // Quim is 1 below Bruno (u' = u − 0,25). On Voo Noturno he has a Fato
    // and falls to 0,407. On Maré Cheia he has none and counts 0,5.
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=5'],
      reports: ['quim=não gostou'],
    })

    const out = await recommend(fixture, vars, DONO_QUIM)

    expect(out.satisfaction['quim']).toBe(0)
    expect(titles(out).indexOf('Maré Cheia')).toBeLessThan(
      titles(out).indexOf('Voo Noturno'),
    )
  })

  test('with nobody behind, the film of who fell behind comes later', async () => {
    const { fixture, vars } = useSatisfactionFixture()

    const out = await recommend(fixture, vars, DONO_QUIM)

    expect(titles(out).indexOf('A Volta do Mar')).toBeLessThan(
      titles(out).indexOf('Asfalto Quente'),
    )
  })
})

describe('the satisfaction', () => {
  test('a Presente with no reaction has no satisfaction, and nobody is behind', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=1'],
    })

    const out = await recommend(fixture, vars, DONO_QUIM)
    expect([out.satisfaction, out.disagreement]).toEqual([
      { bruno: 0.1111 },
      null,
    ])
    expect(out.films.flatMap((f) => f.filmLines)).not.toContainEqual(
      expect.objectContaining({ person: 'bruno' }),
    )
  })

  test('"não vimos nada" leaves the satisfaction alone', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    const { session } = await recommend(fixture, vars, {
      attendees: ['dono', 'quim'],
    })
    await fixture.ok(recordFeedback({ session: session.id, film: null }), vars)

    const out = await recommend(fixture, vars, {
      attendees: ['dono', 'quim'],
    })
    expect([out.satisfaction, out.disagreement]).toEqual([{}, null])
  })

  test('an open Session is not in the satisfaction', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    await recommend(fixture, vars, { attendees: ['dono', 'quim'] })

    const out = await recommend(
      fixture,
      { ...vars, FILMES_HOJE: '2026-11-21' },
      { attendees: ['dono', 'quim'] },
    )
    expect([out.satisfaction, out.disagreement]).toEqual([{}, null])
  })
})

describe('the satisfaction', () => {
  test('the average Regra and "de fulano" do not weigh the satisfaction', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=1', 'quim=5'],
    })

    for (const rule of [
      { rule: 'average' as const },
      { rule: 'by' as const, by: 'quim' },
    ]) {
      const out = await recommend(fixture, vars, { ...DONO_QUIM, ...rule })
      expect([out.satisfaction, out.disagreement]).toEqual([{}, null])
      const lines = out.films.flatMap((f) => f.filmLines)
      expect(lines.length).toBeGreaterThan(0)
      expect(lines.every((l) => l.person === null)).toBe(true)
    }
  })

  test('the Dono alone is behind nobody', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=1', 'quim=5'],
    })

    const out = await recommend(fixture, vars, { attendees: ['dono'] })
    expect([out.satisfaction, out.disagreement]).toEqual([{}, null])
  })
})

/** A Session written straight into filmes-dados, as the Feedback leaves
 * it. */
const writeSession = (
  fixture: Fixture,
  id: string,
  date: string,
  attendees: string[],
  ratings: Array<[string, number]>,
  chosen = 'tt9000601',
) => {
  const lines = ratings
    .map(([p, n]) => `    - {person: ${p}, kind: rating, rating: ${n}}\n`)
    .join('')
  fixture.docs.write(
    doc('sessions', `${id}.md`),
    `---\ndate: ${date}\nattendees: [${attendees.join(', ')}]\n` +
      'context: {request: null, max_duration: null, moods: [], constraints: []}\n' +
      `rule: {name: default}\nchosen: ${chosen}\nchosen_in_recommendation: null\n` +
      `feedback:\n  recorded_on: ${date}\n  reactions:\n${lines}` +
      'recommendation: []\n---\n## Recomendação\n',
  )
}

/** Bruno's Sessions with Quim, with Iara and alone, for the window. */
const writeWindowSessions = (fixture: Fixture) => {
  // With Quim: in the oldest Bruno fell behind; in the next 5, a tie.
  writeSession(
    fixture,
    '2026-10-01-quim',
    '2026-10-01',
    ['bruno', 'quim'],
    [
      ['bruno', 0.5],
      ['quim', 5],
    ],
  )
  for (let day = 2; day < 7; day++)
    writeSession(
      fixture,
      `2026-10-0${day}-quim`,
      `2026-10-0${day}`,
      ['bruno', 'quim'],
      [
        ['bruno', 4],
        ['quim', 4],
      ],
    )
  // With Iara, and alone: Bruno fell behind, but none of it is with Quim.
  writeSession(
    fixture,
    '2026-11-01-iara',
    '2026-11-01',
    ['bruno', 'iara'],
    [
      ['bruno', 0.5],
      ['iara', 5],
    ],
  )
  writeSession(
    fixture,
    '2026-11-02-bruno',
    '2026-11-02',
    ['bruno'],
    [['bruno', 0.5]],
  )
}

describe('the satisfaction’s window', () => {
  test('looks at the 5 latest Sessions with someone here today', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    writeWindowSessions(fixture)
    await fixture.ok(reloadSessions)

    const measured = async (attendees: string[]) => {
      const out = await recommend(fixture, vars, { attendees })
      return [out.satisfaction, out.disagreement]
    }
    // A 4 is 0,778.
    expect(await measured(['dono', 'quim'])).toEqual([
      { bruno: 0.7778, quim: 0.7778 },
      0,
    ])
    expect(await measured(['dono', 'iara'])).toEqual([{ bruno: 0, iara: 1 }, 1])
    // With the three, each one's 5 latest shared with someone here: Bruno's
    // are the one with Iara and 4 ties with Quim; Quim's, the 5 ties.
    expect(await measured(['dono', 'quim', 'iara'])).toEqual([
      { bruno: 0.6222, quim: 0.7778, iara: 1 },
      0.3778,
    ])
  })

  test('cuts the window by the numeric suffixes on the same day', async () => {
    const { fixture, vars } = useSatisfactionFixture()
    const date = '2026-11-20'
    for (let n = 5; n < 10; n++)
      writeSession(
        fixture,
        `${date}-quim-${n}`,
        date,
        ['bruno', 'quim'],
        [
          ['bruno', 5],
          ['quim', 5],
        ],
      )
    writeSession(
      fixture,
      `${date}-quim-10`,
      date,
      ['bruno', 'quim'],
      [
        ['bruno', 0.5],
        ['quim', 5],
      ],
    )
    await fixture.ok(reloadSessions)

    expect(
      (await recommend(fixture, vars, { attendees: ['dono', 'quim'] }))
        .satisfaction,
    ).toEqual({ bruno: 0.8, quim: 1 })
  })
})

describe('regenerating with the satisfaction', () => {
  const satisfactionLines = (f: Recommendation['films'][number]) =>
    f.filmLines.filter((line) => line.text.includes(' gostou menos ('))

  test('only the free places compete, and a kept film gets no satisfaction line', async () => {
    // With Bruno behind, As Horas Lentas goes past Ruído Branco and Voo
    // Noturno. Version 1, by Quim's taste, showed Casa Cheia and Explosão
    // Final on top; kept there, As Horas Lentas takes the first free place
    // (3), which without the satisfaction would be Ruído Branco's.
    const { fixture, vars } = useSatisfactionFixture()
    await withFeedback(fixture, vars, ['dono', 'quim'], {
      ratings: ['dono=1', 'quim=5'],
    })
    const byQuim = await recommend(fixture, vars, {
      attendees: ['dono', 'quim'],
      rule: 'by',
      by: 'quim',
    })
    const session = byQuim.session.id
    expect(titles(byQuim).slice(0, 2)).toEqual(['Casa Cheia', 'Explosão Final'])

    const redone = await recommend(fixture, vars, {
      attendees: ['dono', 'quim'],
      session,
      keep: [
        byQuim.films
          .slice(0, 2)
          .map((f) => f.id)
          .join(','),
      ],
    })

    const third = redone.films[2]!
    expect([third.title, third.new]).toEqual(['As Horas Lentas', true])
    expect(satisfactionLines(third).map((line) => line.person)).toEqual([
      'bruno',
    ])

    const keepingWhatRose = await recommend(fixture, vars, {
      attendees: ['dono', 'quim'],
      session,
      keep: [third.id],
    })

    const kept = keepingWhatRose.films.filter((f) => !f.new)
    expect(kept.map((f) => f.title)).toEqual(['As Horas Lentas'])
    expect(satisfactionLines(kept[0]!)).toEqual([])
  })
})

// Seen check answer

// Quem já viu? answered (#543): a Presente below the Nota minimum marks,
// on the Session's grid, the films she has seen; "Pronto" records them in
// one commit (`recordSeenBatch`) and redoes the Session keeping the
// Mantidos, so the next version has none of them, on screen or not.

// Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
// with none, is below it.
const own = (fixture: Fixture) =>
  weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

const OWNER = { owner: 'bruno' }

const open = async (fixture: Fixture) =>
  fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
    own(fixture),
    OWNER,
  )

const listed = async (fixture: Fixture, session: string) =>
  (await fixture.ok(seenCheck(session), own(fixture))).people[0]!.films.map(
    (f) => f.id,
  )

describe('answerSeenCheck', () => {
  test('records her marks and the next version has none of them, keeping the rest', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const session = opened.session.id
    const shown = opened.films.map((f) => f.id)
    const top = await listed(fixture, session)
    // Two on the screen and one just below it.
    const offScreen = top.find((id) => !shown.includes(id))!
    const marked = [shown[0]!, shown[2]!, offScreen]

    const answered = await fixture.ok(
      answerSeenCheck({
        session,
        person: 'teo',
        films: marked.map((film, i) =>
          i === 0 ? { film, rating: 9 } : { film },
        ),
      }),
      own(fixture),
      OWNER,
    )

    expect(answered.added).toBe(3)
    const redone = answered.redone!
    expect(redone.session).toMatchObject({ id: session, version: 2 })
    const now = redone.films.map((f) => f.id)
    expect(now).toHaveLength(3)
    for (const film of marked) expect(now).not.toContain(film)
    expect(now[1]).toBe(shown[1])
    const teo = await fixture.ok(personView('teo'))
    expect(JSON.stringify(teo)).toContain(offScreen)
  })

  test('from the link, with no one logged in, she speaks for herself', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id

    const answered = await fixture.ok(
      answerSeenCheck({
        session: opened.session.id,
        person: 'teo',
        films: [{ film }],
      }),
      own(fixture),
    )

    expect(answered.added).toBe(1)
    expect(answered.redone!.films.map((f) => f.id)).not.toContain(film)
  })

  test('a film on the screen she had already seen leaves too', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id
    const answer = {
      session: opened.session.id,
      person: 'teo',
      films: [{ film }],
    }
    await fixture.ok(recordSeenBatch(answer), own(fixture))

    const answered = await fixture.ok(
      answerSeenCheck(answer),
      own(fixture),
      OWNER,
    )

    expect(answered.added).toBe(0)
    expect(answered.redone!.films.map((f) => f.id)).not.toContain(film)
  })

  test('nothing new seen and nothing on the screen redoes nothing', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id
    const answer = {
      session: opened.session.id,
      person: 'teo',
      films: [{ film }],
    }
    await fixture.ok(answerSeenCheck(answer), own(fixture), OWNER)

    const again = await fixture.ok(answerSeenCheck(answer), own(fixture), OWNER)

    expect(again).toEqual({ person: 'teo', added: 0, redone: null })
  })

  test('only for a Presente of the open Session', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const film = opened.films[0]!.id
    const session = opened.session.id

    const stranger = await fixture.run(
      answerSeenCheck({ session, person: 'iara', films: [{ film }] }),
      own(fixture),
      OWNER,
    )
    expect(stranger.exitCode).not.toBe(0)
    expect(stranger.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })

    await fixture.ok(
      recordFeedback({ session, film: null }),
      own(fixture),
      OWNER,
    )
    const closed = await fixture.run(
      answerSeenCheck({ session, person: 'teo', films: [{ film }] }),
      own(fixture),
      OWNER,
    )
    expect(closed.exitCode).not.toBe(0)
  })
})

test('marking every film on the screen redoes the whole list without them', async () => {
  const fixture = useFixture()
  const opened = await open(fixture)
  const shown = opened.films.map((f) => f.id)
  const answered = await fixture.ok(
    answerSeenCheck({
      session: opened.session.id,
      person: 'teo',
      films: shown.map((film) => ({ film })),
    }),
    own(fixture),
  )
  const now = answered.redone!.films.map((f) => f.id)
  expect(now).toHaveLength(3)
  for (const film of shown) expect(now).not.toContain(film)
})

// Seen check sagas

// Quem já viu? by saga (#1491): when 2 or more of a Presente's films are of
// one Saga, `seenCheck` names it, with the whole saga in release order and
// what she has seen of it, so the grid shows them as one cover.

test('two films of the Trilogia do Cais in the grid come as its saga, whole', async () => {
  const fixture = useFixture()
  // Bruno, with 11 Notas, has his own scale; Teo and Rosa are below it.
  const weights = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo', 'rosa'], count: 3 }),
    weights,
    { owner: 'bruno' },
  )
  const check = await fixture.ok(seenCheck(opened.session.id), weights)
  const rosa = check.people.find((p) => p.person === 'rosa')!
  expect(rosa.sagas).toHaveLength(1)
  const [cais] = rosa.sagas
  expect(cais).toMatchObject({
    id: 'Q9016501',
    label: 'Trilogia do Cais',
    listed: ['tt9016501', 'tt9016504'],
  })
  for (const film of cais!.listed)
    expect(rosa.films.map((f) => f.id)).toContain(film)
  // All four, not only the grid's, with what she saw of it.
  expect(cais!.films.map((f) => f.id)).toEqual([
    'tt9016501',
    'tt9016502',
    'tt9016503',
    'tt9016504',
  ])
  expect(cais!.films.some((f) => f.seen)).toBe(true)
  // Teo has the same two films and has seen none of the saga.
  const teo = check.people.find((p) => p.person === 'teo')!
  expect(teo.sagas[0]?.films.every((f) => !f.seen)).toBe(true)
})

// Seen gestures

// Vi e gostei / Vi e não gostei (#378): the swipe's up and down. The film
// leaves the group list at once, like the Cartaz's Já vi, and becomes a Já
// visto plus a Declarado without a number for that Presente. The Dono's go
// into her file at once; a guest's wait in the Session for the Dono's yes,
// next to the Perguntas par a par.

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

/** A Session of the Dono and Iara, opened by the Dono. */
const seenGesturesOpen = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  const id = out.session.id
  return {
    id,
    f: out.films.map((film) => film.id),
    titles: out.films.map((film) => film.title),
    owner: String(front(fixture, id).owner),
  }
}

const vote = async (fixture: Fixture, request: CastVotesRequest) =>
  JSON.parse(JSON.stringify(await fixture.ok(castVotes(request)))) as CastVotes

const redo = async (
  fixture: Fixture,
  session: string,
  keep: readonly string[],
) =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({
          session,
          attendees: ['dono', 'iara'],
          keep: [keep.join(',')],
        }),
      ),
    ),
  ) as SessionRecommendation

const fromSession = (id: string) => (item: { source: string }) =>
  item.source.includes(id)

describe('seen gestures', () => {
  test('the Dono’s vi e gostei takes the film out for everyone and lands in her file at once', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await seenGesturesOpen(fixture)

    const out = await vote(fixture, {
      session: id,
      person: owner,
      version: 1,
      votes: [{ film: f[0]!, vote: 'yes' }],
      seen: [{ film: f[2]!, reaction: 'like' }],
    })

    expect(out.regenerate).toBe(true)
    expect(out.keep).toEqual([f[0], f[1], f[3], f[4]])
    expect(out.dropped).toEqual([
      expect.objectContaining({
        id: f[2],
        position: 3,
        cause: 'seen',
        people: [owner],
      }),
    ])

    const view = await fixture.ok(personView(owner))
    expect(view.seen.filter(fromSession(id))).toEqual([
      expect.objectContaining({ film: f[2], rating: null }),
    ])
    expect(view.stated.filter(fromSession(id))).toEqual([
      expect.objectContaining({
        target: f[2],
        reaction: 'like',
        specific: true,
      }),
    ])
    // Nothing waits for her own yes.
    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([])

    const redone = await redo(fixture, id, out.keep)
    expect(redone.films.map((film) => film.id)).not.toContain(f[2])
    expect(redone.films).toHaveLength(5)
    expect(redone.dropped).toEqual([
      expect.objectContaining({ id: f[2], cause: 'seen', people: [owner] }),
    ])
  })

  test('a guest’s vi e não gostei takes the film out at once but waits for the Dono’s yes', async () => {
    const fixture = useFixture()
    const { id, f } = await seenGesturesOpen(fixture)
    const before = await fixture.ok(personView('iara'))

    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [],
      seen: [{ film: f[1]!, reaction: 'dislike' }],
    })

    expect(out.dropped).toEqual([
      expect.objectContaining({ id: f[1], cause: 'seen', people: ['iara'] }),
    ])
    // Her taste waits: nothing in her file yet.
    expect(await fixture.ok(personView('iara'))).toEqual(before)

    const redone = await redo(fixture, id, out.keep)
    expect(redone.films.map((film) => film.id)).not.toContain(f[1])
    expect(redone.dropped).toEqual([
      expect.objectContaining({ id: f[1], cause: 'seen', people: ['iara'] }),
    ])
    // Out for the rest of the Session, also when nobody keeps anything.
    const again = await fixture.ok(
      recommendSession({ session: id, attendees: ['dono', 'iara'] }),
    )
    expect(again.films.map((film) => film.id)).not.toContain(f[1])

    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([
      {
        person: 'iara',
        name: 'Iara',
        groups: [],
        answers: [],
        seen: [
          {
            film: expect.objectContaining({ id: f[1] }),
            reaction: 'dislike',
          },
        ],
      },
    ])

    await fixture.ok(
      decidePairwise({ session: id, person: 'iara', record: true }),
    )
    const view = await fixture.ok(personView('iara'))
    expect(view.seen.filter(fromSession(id))).toEqual([
      expect.objectContaining({ film: f[1], rating: null }),
    ])
    expect(view.stated.filter(fromSession(id))).toEqual([
      expect.objectContaining({ target: f[1], reaction: 'dislike' }),
    ])
    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([])
  })

  test('a discarded guest’s gesture writes no taste and the film stays out', async () => {
    const fixture = useFixture()
    const { id, f } = await seenGesturesOpen(fixture)
    const before = await fixture.ok(personView('iara'))
    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [],
      seen: [{ film: f[4]!, reaction: 'like' }],
    })

    await fixture.ok(
      decidePairwise({ session: id, person: 'iara', record: false }),
    )

    expect(await fixture.ok(personView('iara'))).toEqual(before)
    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([])
    const redone = await redo(fixture, id, out.keep)
    expect(redone.films.map((film) => film.id)).not.toContain(f[4])
  })

  test('a gesture on a film off the screen is skipped with a warning', async () => {
    const fixture = useFixture()
    const { id, f } = await seenGesturesOpen(fixture)

    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [{ film: f[0]!, vote: 'yes' }],
      seen: [{ film: 'tt0000001', reaction: 'like' }],
    })

    expect(out.dropped).toEqual([])
    expect(out.warnings).toEqual([
      'vi tt0000001 ignorado: o filme não está mais na tela da versão 1',
    ])
    expect(front(fixture, id).seen_gestures).toBeUndefined()
  })

  test('a gesture wins over a Voto on the same film', async () => {
    const fixture = useFixture()
    const { id, f } = await seenGesturesOpen(fixture)

    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[3]!, vote: 'no' },
        { film: f[0]!, vote: 'yes' },
      ],
      seen: [{ film: f[3]!, reaction: 'like' }],
    })

    expect(out.dropped).toEqual([
      expect.objectContaining({ id: f[3], cause: 'seen', people: ['iara'] }),
    ])
    expect(front(fixture, id).swapped).toBeUndefined()
    expect(front(fixture, id).votes).toEqual([
      expect.objectContaining({ film: f[0], vote: 'yes' }),
    ])
  })

  test('deleting the Session and keeping the taste discards the gestures that wait', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await seenGesturesOpen(fixture)
    await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [],
      seen: [{ film: f[0]!, reaction: 'like' }],
    })
    await vote(fixture, {
      session: id,
      person: owner,
      version: 1,
      votes: [],
      seen: [{ film: f[1]!, reaction: 'dislike' }],
    })

    await fixture.ok(
      deleteSession({ session: id, mode: 'keep_taste' }),
      {},
      {
        owner,
      },
    )

    expect(front(fixture, id).seen_gestures).toEqual([
      expect.objectContaining({ person: 'iara', discarded_on: '2026-11-20' }),
      expect.objectContaining({ person: owner, recorded_on: '2026-11-20' }),
    ])
  })
})

// Trakt

type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

const setup = async (
  fixture: Fixture,
  token: (person: string) => Token = (person) =>
    person === 'iara' ? 'fixture-token' : null,
) => {
  const open = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara', 'teo'] }),
  )
  const { id } = open.session
  const seen = 'tt9001101'
  const { position } = open.films.find((film) => film.id === seen)!
  const reply = await fixture.ok(
    answerBillboard({
      session: id,
      text: `#cartaz ${id} v1\n${position} ${seen} · já vi: iara=8\n`,
    }),
  )
  expect(reply.seen).toEqual([
    expect.objectContaining({ person: 'iara', film: seen, rating: 4 }),
  ])
  // Each recording matches the POST path and exact JSON body; no request
  // reaches the network. Iara consented, Bruno and Teo did not.
  const accessToken = vi.fn<TraktConnection['accessToken']>(async (person) =>
    token(person),
  )
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken } },
  )
  return { engine, id, accessToken }
}

test('sends the chosen film and Cartaz Já vi only to the consenting Pessoa', async () => {
  const { engine, id, accessToken } = await setup(useFixture())
  try {
    const request = { session: id, film: 'tt9000203', ratings: ['iara=9/10'] }
    const outcome = await engine.run(recordFeedback(request))
    expect(outcome.exitCode).toBe(0)
    expect(outcome.output).not.toHaveProperty('warnings')
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual([
      'bruno',
      'iara',
      'iara',
      'teo',
    ])
    const lookups = accessToken.mock.calls.length
    expect(await engine.run(recordFeedback(request))).toMatchObject({
      output: { error: { code: 'closed_session' } },
    })
    expect(accessToken).toHaveBeenCalledTimes(lookups)
  } finally {
    await engine.dispose()
  }
})

test('keeps Feedback after Trakt exhausts its attempts', async () => {
  const { engine, id, accessToken } = await setup(useFixture())
  try {
    const request = {
      session: id,
      film: 'tt9000402',
      reports: ['iara=gostou'],
    }
    expect(await engine.run(recordFeedback(request))).toMatchObject({
      exitCode: 0,
      output: { warnings: [expect.stringContaining('Trakt')] },
    })
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual([
      'bruno',
      'iara',
    ])
    expect(await engine.run(recordFeedback(request))).toMatchObject({
      output: { error: { code: 'closed_session' } },
    })
  } finally {
    await engine.dispose()
  }
})

test('a film Trakt does not know becomes a warning, and the rest still goes', async () => {
  const { engine, id, accessToken } = await setup(useFixture(), (person) =>
    person === 'bruno' ? null : 'fixture-token',
  )
  try {
    const request = { session: id, film: 'tt9000301', ratings: ['iara=9/10'] }
    expect(await engine.run(recordFeedback(request))).toMatchObject({
      exitCode: 0,
      output: {
        warnings: [
          'O Trakt não encontrou Dia de Feira (2016); ele ficou fora do envio.',
        ],
      },
    })
    // Iara's ratings leave the unknown film out; Teo still gets his history.
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual([
      'bruno',
      'iara',
      'iara',
      'teo',
    ])
  } finally {
    await engine.dispose()
  }
})

test('a refused grant asks to reconnect and skips only that Pessoa', async () => {
  const { engine, id, accessToken } = await setup(useFixture(), (person) =>
    person === 'iara'
      ? TRAKT_REVOKED
      : person === 'teo'
        ? 'fixture-token'
        : null,
  )
  try {
    const request = { session: id, film: 'tt9000301' }
    expect(await engine.run(recordFeedback(request))).toMatchObject({
      exitCode: 0,
      output: {
        warnings: [
          'O Trakt de Iara recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.',
        ],
      },
    })
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual([
      'bruno',
      'iara',
      'teo',
    ])
  } finally {
    await engine.dispose()
  }
})

test('a correction sends only what changed, and takes nothing back (#344)', async () => {
  const { engine, id, accessToken } = await setup(useFixture())
  try {
    const first = { session: id, film: 'tt9000203', ratings: ['iara=9/10'] }
    expect(await engine.run(recordFeedback(first))).toMatchObject({
      exitCode: 0,
    })
    accessToken.mockClear()
    // Another film, and her Nota for it: the new film goes into her
    // history and gets the Nota; the first chosen film and the Cartaz Já
    // vi are not sent again.
    const correction = {
      session: id,
      film: 'tt9000301',
      ratings: ['iara=6/10'],
      correct: true,
    }
    const outcome = await engine.run(recordFeedback(correction))
    expect(outcome.exitCode).toBe(0)
    expect(outcome.output).not.toHaveProperty('warnings')
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual([
      'bruno',
      'iara',
      'iara',
      'teo',
    ])
    accessToken.mockClear()
    // The same correction again changes nothing on Trakt.
    expect(await engine.run(recordFeedback(correction))).toMatchObject({
      exitCode: 0,
    })
    expect(accessToken).not.toHaveBeenCalled()
  } finally {
    await engine.dispose()
  }
})

test('a Nota added later sends only hers (#579)', async () => {
  const { engine, id, accessToken } = await setup(useFixture())
  try {
    const first = { session: id, film: 'tt9000203', ratings: ['iara=9/10'] }
    expect(await engine.run(recordFeedback(first))).toMatchObject({
      exitCode: 0,
    })
    accessToken.mockClear()
    // The film is in everyone's history already: only Teo's new Nota is
    // due, and Teo did not consent.
    const outcome = await engine.run(
      addReaction({
        session: id,
        person: 'teo',
        film: 'tt9000203',
        rating: 7,
      }),
    )
    expect(outcome).toMatchObject({ exitCode: 0, output: { recorded: true } })
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual(['teo'])
  } finally {
    await engine.dispose()
  }
})

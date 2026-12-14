import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  openSessions,
  parseYaml,
  personRemove,
  personView,
  readConstraints,
  recommendSession,
  recordFeedback,
  reloadSessions,
  Sqlite,
  yamlToJson,
  type FeedbackRequest,
  type FeedbackResult,
  type Recommendation,
  type RecommendSessionRequest,
  type Vars,
  recordedFeedback,
  feedbackEpisodes,
  markEpisodes,
  progress,
  billboardModel,
  nominateFilm,
  type SessionRecommendation,
  addReaction,
  deleteSession,
  listSessions,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'

const notas = (fixture: Fixture, id: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) =>
        db.all(
          'SELECT pessoa, filme_id, nota FROM notas WHERE sessao = ? ORDER BY pessoa',
          id,
        ),
      )
      return rows.map((row) => Object.values(row))
    }),
  )

// Feedback

// The Feedback (ticket #96); the pytest twin is tests/test_feedback.py. The
// Dono tells what they watched and how each Presente reacted, and that
// closes the Session:
// - the Dono's Nota and the number he relays from someone are Nota; the
//   relayed one says "repassado pelo Dono" in its Fonte;
// - the Dono's impression of someone is a Relato: gostou, neutro or não
//   gostou;
// - a Presente with no reaction gives no Fato but gets the Já visto;
// - a Nota or Relato from the Feedback is one Força level up.
// Where Python rebuilt the database, these reload the Sessions
// (`reloadSessions`).

const open = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
): Promise<string> => (await fixture.ok(recommendSession(request))).session.id

const feedback = (
  fixture: Fixture,
  request: FeedbackRequest,
  vars?: Vars,
): Promise<FeedbackResult> =>
  fixture.ok(recordFeedback(request), vars).then(
    // As an edge prints it.
    (out) => JSON.parse(JSON.stringify(out)) as FeedbackResult,
  )

const errorOf = async (
  fixture: Fixture,
  request: FeedbackRequest,
): Promise<[number, string]> => {
  const { exitCode, output } = await fixture.run(recordFeedback(request))
  return [exitCode, (output as { error: { code: string } }).error.code]
}

const sessionFile = (id: string) => doc('sessions', `${id}.md`)

const readFile = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(sessionFile(id))
  const end = text.indexOf('\n---', 4)
  return {
    text,
    front: yamlToJson(parseYaml(text.slice(4, end))) as Record<string, any>,
    body: text.slice(end + 5),
  }
}

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
  )

const execute = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      yield* (yield* Sqlite).write((db) => db.exec(sql))
    }),
  )

const writeSessionFile = (fixture: Fixture, id: string, text: string) => {
  fixture.docs.write(sessionFile(id), text)
}

// For the Bruno, Noite de Estreia comes 3rd: As Horas Lentas, Sal e
// Ferrugem, Noite de Estreia.

/** The Fatos of Noite de Estreia's Feedback, but the Já visto ones. */
const firstFacts = (source: string) => [
  // A 4 is moderate on the ruler; 2 is moderate against. From the
  // Feedback, both go up to strong.
  {
    person: 'bruno',
    text: 'deu 8 de 10 a Noite de Estreia (2022)',
    source,
    date: '2026-11-20',
    strength: 'strong',
    kind: 'rating',
  },
  {
    person: 'iara',
    text: 'deu 4 de 10 a Noite de Estreia (2022)',
    source: `${source}, repassado pelo Dono`,
    date: '2026-11-20',
    strength: 'strong',
    kind: 'rating',
  },
  // A Relato about a film: one level under the specific Declarado
  // (moderate), and up for coming from the Feedback.
  {
    person: 'teo',
    text: 'não gostou de Noite de Estreia (2022)',
    source,
    date: '2026-11-20',
    strength: 'strong',
    kind: 'report',
  },
]

describe('feedback', () => {
  test('writes the chosen film and the reactions, and closes the Session', async () => {
    const fixture = useFixture()
    const id = await open(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      rule: 'by',
      by: 'dono',
    })
    const before = readFile(fixture, id)

    await feedback(
      fixture,
      {
        session: id,
        film: 'noite de estreia',
        ratings: ['dono=4', 'iara=4,5'],
        reports: ['teo=gostou'],
      },
      { FILMES_HOJE: '2026-11-21' },
    )

    const after = readFile(fixture, id)
    expect(after.front.chosen).toBe('tt9000203')
    expect(after.front.chosen_in_recommendation).toBe(2)
    expect(after.text).toContain('\n  recorded_on: 2026-11-21\n')
    expect(after.front.feedback.reactions).toEqual([
      { person: 'bruno', kind: 'rating', rating: 4 },
      { person: 'iara', kind: 'rating', rating: 4.5, relayed: true },
      { person: 'teo', kind: 'report', reaction: 'liked' },
    ])
    // A float stays a float, as PyYAML writes it.
    expect(after.text).toMatch(/rating: 4\.0[,}\n]/u)
    expect(after.body).toBe(before.body)
    const rest = (front: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(front).filter(
          ([key]) =>
            !['chosen', 'chosen_in_recommendation', 'feedback'].includes(key),
        ),
      )
    expect(rest(after.front)).toEqual(rest(before.front))
    expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
  })
})

describe('feedback', () => {
  test('returns the Fatos written, one Força level up', async () => {
    const fixture = useFixture()
    const id = await open(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      rule: 'by',
      by: 'dono',
    })

    const out = await feedback(fixture, {
      session: id,
      film: 'Noite de Estreia (2022)',
      ratings: ['eu=4', 'Iara=2'],
      reports: ['teo=não gostou'],
    })

    expect(out.session).toEqual({ id, file: `sessions/${id}.md` })
    expect(out.chosen).toEqual({
      id: 'tt9000203',
      title: 'Noite de Estreia',
      year: 2022,
      position: 2,
    })
    expect(out.withoutReaction).toEqual([])
    const source = 'Feedback da Sessão 2026-11-20'
    expect(
      out.facts
        .filter((f) => f.text !== 'já viu')
        .map((fact) => ({ ...fact, factId: undefined })),
    ).toEqual(firstFacts(source))
    expect(out.facts.every((f) => f.factId)).toBe(true)
  })
})

describe('feedback', () => {
  test('a weak Nota from the Feedback goes up to moderate', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] })

    const out = await feedback(fixture, {
      session: id,
      film: 'tt9000203',
      ratings: ['dono=3'],
    })

    expect(
      out.facts.filter((f) => f.kind === 'rating').map((f) => f.strength),
    ).toEqual(['moderate'])
  })

  test('a Presente with no reaction gives no Fato but gets the Já visto', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara', 'teo'] })

    const out = await feedback(fixture, {
      session: id,
      film: 'Noite de Estreia',
      ratings: ['dono=4'],
    })

    expect(out.withoutReaction).toEqual(['iara', 'teo'])
    expect(
      new Set(
        out.facts.filter((f) => f.text !== 'já viu').map((f) => f.person),
      ),
    ).toEqual(new Set(['bruno']))
    const source = 'Feedback da Sessão 2026-11-20'
    expect(
      out.facts
        .filter((f) => f.text === 'já viu')
        .map(({ person, source, strength, kind }) => ({
          person,
          source,
          strength,
          kind,
        })),
    ).toEqual([
      { person: 'bruno', source, strength: 'strong', kind: 'stated' },
      { person: 'iara', source, strength: 'strong', kind: 'report' },
      { person: 'teo', source, strength: 'strong', kind: 'report' },
    ])
    expect(
      await query(fixture, 'SELECT pessoa FROM notas WHERE sessao IS NOT NULL'),
    ).toEqual([['bruno']])
  })
})

describe('feedback', () => {
  test('a Nota from the Feedback is a seed one level up', async () => {
    // Bruno gave 4 to Jardim Suspenso on Letterboxd (moderate). Giving 4 to
    // Vento Norte in the Feedback, the new Nota is a strong seed for Rio
    // Abaixo, by the same director.
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] })
    await feedback(fixture, {
      session: id,
      film: 'Vento Norte',
      ratings: ['dono=4'],
    })

    // Bruno has seen Rio Abaixo: with the default on it would be out (#996).
    const out: Recommendation = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 50, unseen: false }),
    )

    const [film] = out.films.filter((f) => f.title === 'Rio Abaixo')
    const seeds = Object.fromEntries(
      (film?.evidence['bruno'] ?? [])
        .filter((e) => e.kind === 'rating' && e.text !== 'já viu')
        .map((e) => [e.text, [e.source, e.strength]]),
    )
    expect(seeds).toEqual({
      'deu 8 de 10 a Jardim Suspenso (2017), também de Marta Quintal': [
        'Letterboxd do Bruno',
        'moderate',
      ],
      'deu 8 de 10 a Vento Norte (2020), também de Marta Quintal': [
        'Feedback da Sessão 2026-11-20',
        'strong',
      ],
    })
  })
})

describe('feedback', () => {
  test('a film someone has seen shows a strong Já visto that weighs nothing, and leaves the default list (#996)', async () => {
    const fixture = useFixture()
    const request = { attendees: ['dono', 'iara'], count: 50, unseen: false }
    const before = await fixture.ok(recommendSession(request))
    await feedback(fixture, {
      session: before.session.id,
      film: 'As Horas Lentas',
    })

    const after = await fixture.ok(recommendSession(request))

    const titles = (out: Recommendation) => out.films.map((f) => f.title)
    const film = (out: Recommendation) =>
      out.films.find((f) => f.title === 'As Horas Lentas')!
    for (const [person, kind] of [
      ['bruno', 'stated'],
      ['iara', 'report'],
    ] as const) {
      const seen = (film(after).evidence[person] ?? []).filter(
        (e) => e.text === 'já viu',
      )
      expect(JSON.parse(JSON.stringify(seen))).toEqual([
        {
          person,
          text: 'já viu',
          source: 'Feedback da Sessão 2026-11-20',
          date: '2026-11-20',
          strength: 'strong',
          kind,
          factId: seen[0]?.factId,
          contribution: 0,
        },
      ])
    }
    expect(titles(before)).toContain('As Horas Lentas')
    const byDefault = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 50 }),
    )
    expect(titles(byDefault)).not.toContain('As Horas Lentas')
  })
})

describe('feedback', () => {
  test('"não vimos nada" closes the Session with no chosen film and no Fato', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara'] })

    const out = await feedback(fixture, { session: id, film: null })

    expect(out.chosen).toBeNull()
    expect(out.facts).toEqual([])
    expect(out.withoutReaction).toEqual([])
    const { front } = readFile(fixture, id)
    expect(front.chosen).toBeNull()
    expect(front.feedback.reactions).toEqual([])
    expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
    expect(await query(fixture, 'SELECT count(*) FROM ja_visto')).toEqual([[0]])
  })

  test('a film outside the Recomendação is found by its title', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] }) // no Deserto Branco

    const out = await feedback(fixture, {
      session: id,
      film: 'DESERTO BRANCO',
      ratings: ['dono=3,5'],
    })

    expect(out.chosen).toEqual({
      id: 'tt9000701',
      title: 'Deserto Branco',
      year: 2015,
      position: null,
    })
    const { front } = readFile(fixture, id)
    expect([front.chosen, front.chosen_in_recommendation]).toEqual([
      'tt9000701',
      null,
    ])
  })

  test('a closed Session takes no other Feedback', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] })
    await feedback(fixture, { session: id, film: null })

    expect(
      await errorOf(fixture, { session: id, film: 'Vento Norte' }),
    ).toEqual([1, 'closed_session'])
  })
})

describe('feedback', () => {
  test('refuses what does not fit the Session', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara'] })
    const film = { session: id, film: 'Vento Norte' }

    const cases: Array<[FeedbackRequest, [number, string]]> = [
      [{ session: '2026-01-01-ninguem', film: null }, [1, 'unknown_session']],
      [{ session: id, film: 'Filme Que Não Existe' }, [1, 'unknown_film']],
      [{ ...film, ratings: ['teo=4'] }, [2, 'invalid_usage']],
      [{ ...film, ratings: ['iara=6'] }, [2, 'invalid_usage']],
      [{ ...film, reports: ['dono=gostou'] }, [2, 'invalid_usage']],
      [{ ...film, reports: ['iara=amou'] }, [2, 'invalid_usage']],
      [
        { ...film, ratings: ['iara=4'], reports: ['iara=gostou'] },
        [2, 'invalid_usage'],
      ],
      [{ ...film, ratings: ['iara'] }, [2, 'invalid_usage']],
      [{ ...film, ratings: ['=4'] }, [2, 'invalid_usage']],
      [{ session: id, film: null, ratings: ['dono=4'] }, [2, 'invalid_usage']],
    ]
    for (const [request, expected] of cases)
      expect(await errorOf(fixture, request)).toEqual(expected)
    expect((await fixture.ok(openSessions)).sessions[0]?.id).toBe(id)
  })
})

describe('feedback', () => {
  test('the messages name the option and the item', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara'] })
    const message = async (request: Omit<FeedbackRequest, 'session'>) =>
      (
        (await fixture.run(recordFeedback({ session: id, ...request })))
          .output as { error: { message: string } }
      ).error.message

    expect(await message({ film: 'Vento Norte', ratings: ['teo=4'] })).toBe(
      '--nota teo=4: teo não estava entre os Presentes da Sessão',
    )
    expect(await message({ film: 'Vento Norte', ratings: ['iara=6'] })).toBe(
      '--nota iara=6: nota fora da escala de 0,5 a 5: \'6\' (se é de 1 a 10, escreva "6/10")',
    )
    expect(
      await message({ film: 'Vento Norte', reports: ['dono=gostou'] }),
    ).toBe('--relato dono=gostou: o Dono fala por si com --nota')
    expect(
      await message({
        film: 'Vento Norte',
        ratings: ['iara=4'],
        reports: ['iara=gostou'],
      }),
    ).toBe('mais de uma reação para iara')
    expect(await message({ film: 'Ninguém Viu' })).toBe(
      "nenhum filme do Catálogo se chama 'Ninguém Viu'; passe o ID do IMDb",
    )
  })

  test('a Relato level is read loosely', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara', 'teo'] })

    await feedback(fixture, {
      session: id,
      film: 'Vento Norte',
      reports: ['iara=  NAO_gostou ', 'teo=Neutro'],
    })

    expect(readFile(fixture, id).front.feedback.reactions).toEqual([
      { person: 'iara', kind: 'report', reaction: 'disliked' },
      { person: 'teo', kind: 'report', reaction: 'neutral' },
    ])
  })
})

describe('feedback', () => {
  test('a failure to load the Fatos keeps the file open', async () => {
    const fixture = useFixture()
    const id = '2026-11-20-bruno'
    const opened =
      '---\ndate: 2026-11-20\nattendees: [bruno, bruno]\nrule: {name: default}\n---\n'
    writeSessionFile(fixture, id, opened)

    const { exitCode } = await fixture.run(
      recordFeedback({ session: id, film: 'tt9000302' }),
    )

    expect(exitCode).not.toBe(0)
    expect(fixture.docs.read(sessionFile(id))).toBe(opened)
    expect((await fixture.ok(openSessions)).sessions[0]?.id).toBe(id)
  })

  test('sem Já visto takes out the Session’s film for a Presente with no reaction', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'teo'] })
    await feedback(fixture, {
      session: id,
      film: 'Vento Norte',
      ratings: ['dono=4'],
    })

    const constraints = await Effect.runPromise(
      readConstraints({ unseen: true }),
    )
    const out = JSON.parse(
      JSON.stringify(
        await fixture.ok(
          recommendSession({ attendees: ['teo'], constraints, count: 50 }),
        ),
      ),
    ) as Recommendation & { constraints: Record<string, { removed: number }> }
    expect(out.films.every((f) => f.id !== 'tt9000302')).toBe(true)
    expect(out.constraints['unseen']?.removed).toBe(1)
  })
})

describe('feedback', () => {
  test('finds by title a recommended film that left the Catalog', async () => {
    const fixture = useFixture()
    const id = '2026-11-20-bruno'
    writeSessionFile(
      fixture,
      id,
      '---\ndate: 2026-11-20\nattendees: [bruno]\nrule: {name: default}\n' +
        'recommendation: [{position: 1, id: tt9999999, title: Filme Arquivado}]\n---\n',
    )

    const byTitle = await feedback(fixture, {
      session: id,
      film: 'filme arquivado',
    })

    expect(byTitle.chosen).toEqual({
      id: 'tt9999999',
      title: 'Filme Arquivado',
      year: null,
      position: 1,
    })
  })

  test('finds by id a film that left the Catalog, with its recommended title', async () => {
    const fixture = useFixture()
    const id = '2026-11-20-bruno'
    writeSessionFile(
      fixture,
      id,
      '---\ndate: 2026-11-20\nattendees: [bruno]\nrule: {name: default}\n' +
        'recommendation: [{position: 1, id: tt9999999, title: Filme Arquivado}]\n' +
        'shown: [{position: 1, id: tt9000302, title: Vento Norte}]\n---\n',
    )

    const out = await feedback(fixture, { session: id, film: ' tt9999999 ' })

    expect(out.chosen).toEqual({
      id: 'tt9999999',
      title: 'Filme Arquivado',
      year: null,
      position: 1,
      shownPosition: null,
    })
    expect(out.facts[0]?.text).toBe('já viu')
    expect(readFile(fixture, id).front.chosen_in_shown).toBeNull()
  })
})

describe('feedback', () => {
  test('the films the Dono saw give the chosen film its shown position', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] })
    const file = fixture.docs.read(sessionFile(id))
    fixture.docs.write(
      sessionFile(id),
      file.replace(
        '\nchosen:',
        '\nshown:\n- {position: 1, id: tt9000101, title: O Farol de Areia}\n- {position: 2, id: tt9000302, title: Vento Norte}\nchosen:',
      ),
    )

    const out = await feedback(fixture, {
      session: id,
      film: 'Vento Norte (2020)',
    })

    expect(out.chosen?.shownPosition).toBe(2)
    expect(readFile(fixture, id).front.chosen_in_shown).toBe(2)
  })

  test('a title with no year that two films share is ambiguous', async () => {
    const fixture = useFixture()
    await execute(
      fixture,
      "INSERT INTO filmes (id, titulo, ano, duracao_min, votos) VALUES ('tt9999998', 'Vento Norte', 1990, 90, 10)",
    )
    // Vento Norte (2020) is 5th for the Dono: a Session of 3 does not show
    // it, so the title alone names neither.
    const id = await open(fixture, { attendees: ['dono'], count: 3 })

    const { output } = await fixture.run(
      recordFeedback({ session: id, film: 'vento norte' }),
    )
    expect(output).toEqual({
      error: {
        code: 'ambiguous_film',
        message:
          "'vento norte' pode ser mais de um filme: Vento Norte (2020) tt9000302; Vento Norte (1990) tt9999998",
      },
    })
    // The year tells them apart.
    const out = await feedback(fixture, {
      session: id,
      film: 'Vento Norte (1990)',
    })
    expect(out.chosen?.id).toBe('tt9999998')
  })
})

describe('feedback', () => {
  test('the Recomendação wins over the Catalog for a shared title', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] })
    const [first] = readFile(fixture, id).front.recommendation
    await execute(
      fixture,
      `INSERT INTO filmes (id, titulo, ano, duracao_min, votos) VALUES ('tt9999998', '${first.title}', 1990, 90, 999999)`,
    )

    const out = await feedback(fixture, { session: id, film: first.title })

    expect(out.chosen?.id).toBe(first.id)
    expect(out.chosen?.position).toBe(1)
  })
})

const STATED =
  'SELECT pessoa, reacao, alvo, especifico, fonte, data, texto FROM declarados WHERE sessao IS NOT NULL ORDER BY pessoa'

/** The `declarados` rows of the three comments on Noite de Estreia. */
const commentRows = (source: string, relayed: string) => [
  [
    'bruno',
    'gosta',
    'tt9000203',
    1,
    source,
    '2026-11-21',
    'enquadramento e diálogo muito bons',
  ],
  ['iara', null, 'tt9000203', 1, relayed, '2026-11-21', 'bonito, mas comprido'],
  [
    'teo',
    'nao_gosta',
    'tt9000203',
    1,
    relayed,
    '2026-11-21',
    'muita violência sem sentido',
  ],
]

/** The stated Fatos of a Feedback, but the Já visto ones. */
const statedComments = (out: FeedbackResult) =>
  out.facts
    .filter((f) => f.kind === 'stated' && f.text !== 'já viu')
    .map(({ person, text, source, strength, kind }) => ({
      person,
      text,
      source,
      strength,
      kind,
    }))

/** The stated Fatos of the three comments on Noite de Estreia. */
const commentFacts = (source: string, relayed: string) => [
  {
    person: 'bruno',
    text: 'disse "enquadramento e diálogo muito bons" de Noite de Estreia (2022)',
    source,
    strength: 'strong',
    kind: 'stated',
  },
  {
    person: 'iara',
    text: 'disse "bonito, mas comprido" de Noite de Estreia (2022)',
    source: relayed,
    strength: 'strong',
    kind: 'stated',
  },
  {
    person: 'teo',
    text: 'disse "muita violência sem sentido" de Noite de Estreia (2022)',
    source: relayed,
    strength: 'strong',
    kind: 'stated',
  },
]

describe('a Nota on the scale of 10, and a comment per Presente (#40)', () => {
  test('writes the Nota converted and the number said', async () => {
    const fixture = useFixture()
    const id = await open(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      rule: 'by',
      by: 'dono',
    })

    const out = await feedback(fixture, {
      session: id,
      film: 'Noite de Estreia',
      ratings: ['dono=9/10', 'iara=7/10', 'teo=4'],
    })

    expect(readFile(fixture, id).front.feedback.reactions).toEqual([
      {
        person: 'bruno',
        kind: 'rating',
        rating: 4.5,
        original_rating: '9/10',
      },
      {
        person: 'iara',
        kind: 'rating',
        rating: 3.5,
        original_rating: '7/10',
        relayed: true,
      },
      { person: 'teo', kind: 'rating', rating: 4, relayed: true },
    ])
    expect(
      await query(
        fixture,
        'SELECT pessoa, nota FROM notas WHERE sessao IS NOT NULL ORDER BY pessoa',
      ),
    ).toEqual([
      ['bruno', 4.5],
      ['iara', 3.5],
      ['teo', 4],
    ])
    expect(
      Object.fromEntries(
        out.facts
          .filter((f) => f.kind === 'rating')
          .map((f) => [f.person, f.text]),
      ),
    ).toEqual({
      bruno: 'deu 9/10 a Noite de Estreia (2022)',
      iara: 'deu 7/10 a Noite de Estreia (2022)',
      teo: 'deu 8 de 10 a Noite de Estreia (2022)',
    })
  })
})

describe('a Nota on the scale of 10, and a comment per Presente (#40)', () => {
  test('the scale of 10 goes from 1 to 10', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono'] })
    const film = { session: id, film: 'Vento Norte' }

    for (const rating of ['dono=0/10', 'dono=11/10', 'dono=9/7'])
      expect(await errorOf(fixture, { ...film, ratings: [rating] })).toEqual([
        2,
        'invalid_usage',
      ])
    const out = await feedback(fixture, { ...film, ratings: ['dono=8,5/10'] })
    expect(out.facts[0]?.text).toBe('deu 8,5/10 a Vento Norte (2020)')
  })
})

describe('a Nota on the scale of 10, and a comment per Presente (#40)', () => {
  test('a comment is a specific Declarado, liking by the Nota', async () => {
    const fixture = useFixture()
    const id = await open(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      rule: 'by',
      by: 'dono',
    })
    const [[ratings]] = (await query(
      fixture,
      'SELECT count(*) FROM notas',
    )) as [[number]]

    const out = await feedback(
      fixture,
      {
        session: id,
        film: 'Noite de Estreia',
        ratings: ['dono=9/10', 'iara=5/10', 'teo=4/10'],
        comments: [
          'dono=enquadramento e diálogo muito bons',
          'iara=  bonito,   mas   comprido ',
          'teo=muita violência sem sentido',
        ],
      },
      { FILMES_HOJE: '2026-11-21' },
    )

    const source = 'Feedback da Sessão 2026-11-20'
    const relayed = `${source}, repassado pelo Dono`
    expect(await query(fixture, STATED)).toEqual(commentRows(source, relayed))
    // The comment gives no new Nota: only the Session's three came in.
    expect(await query(fixture, 'SELECT count(*) FROM notas')).toEqual([
      [ratings + 3],
    ])
    expect(statedComments(out)).toEqual(commentFacts(source, relayed))
    expect(readFile(fixture, id).front.feedback.reactions[2]).toEqual({
      person: 'teo',
      kind: 'rating',
      rating: 2,
      original_rating: '4/10',
      relayed: true,
      comment: 'muita violência sem sentido',
    })
    const view = await fixture.ok(personView('teo'), {
      FILMES_HOJE: '2026-11-21',
    })
    expect(view.stated.map((s) => [s.text, s.reaction, s.strength])).toEqual([
      ['muita violência sem sentido', 'dislike', 'strong'],
    ])

    await fixture.ok(reloadSessions)
    expect((await query(fixture, STATED))[2]?.at(-1)).toBe(
      'muita violência sem sentido',
    )
  })
})

describe('a Nota on the scale of 10, and a comment per Presente (#40)', () => {
  test('a comment on the scale of 5 and with a Relato', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara', 'teo'] })

    await feedback(fixture, {
      session: id,
      film: 'Vento Norte',
      ratings: ['dono=3,5'],
      reports: ['iara=gostou', 'teo=neutro'],
      comments: ['dono=lento', 'iara=amou a trilha', 'teo=tanto faz'],
    })

    // 3,5 is 7 on the scale of 10: likes it.
    expect(
      (await query(fixture, STATED)).map((row) => row.slice(0, 2)),
    ).toEqual([
      ['bruno', 'gosta'],
      ['iara', 'gosta'],
      ['teo', null],
    ])
  })

  test('a comment needs a reaction of the same Pessoa', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'iara'] })
    const film = { session: id, film: 'Vento Norte', ratings: ['dono=4'] }

    for (const comments of [['iara=chato'], ['dono=  '], ['dono=a', 'dono=b']])
      expect(await errorOf(fixture, { ...film, comments })).toEqual([
        2,
        'invalid_usage',
      ])
    expect(
      await errorOf(fixture, {
        session: id,
        film: null,
        comments: ['dono=a'],
      }),
    ).toEqual([2, 'invalid_usage'])
  })
})

describe('pessoa remover of a Feedback comment', () => {
  test('takes it out of the Session file and the database', async () => {
    const fixture = useFixture()
    const id = await open(fixture, { attendees: ['dono', 'teo'] })
    await feedback(fixture, {
      session: id,
      film: 'Vento Norte',
      ratings: ['dono=8/10', 'teo=9/10'],
      comments: ['teo=a trilha é linda'],
    })
    const comments = async () =>
      (await fixture.ok(personView('teo'))).stated.filter((s) =>
        s.factId.startsWith('feedback:'),
      )
    const [comment] = await comments()

    const out = await fixture.ok(
      personRemove({ person: 'teo', kind: 'stated', id: comment!.factId }),
    )

    expect(out.removed.factId).toBe(comment!.factId)
    expect((out.removed as { text: string }).text).toBe('a trilha é linda')
    expect(await comments()).toEqual([])
    const teo = readFile(fixture, id).front.feedback.reactions.find(
      (r: { person: string }) => r.person === 'teo',
    )
    expect(teo).toEqual({
      person: 'teo',
      kind: 'rating',
      rating: 4.5,
      original_rating: '9/10',
      relayed: true,
    })
    expect(
      await query(
        fixture,
        'SELECT count(*) FROM declarados WHERE sessao IS NOT NULL',
      ),
    ).toEqual([[0]])
    expect(
      await query(
        fixture,
        "SELECT nota FROM notas WHERE pessoa = 'teo' AND sessao IS NOT NULL",
      ),
    ).toEqual([[4.5]])
  })
})

// Correct feedback

// Correcting a told Session (#344, decided in #341): the Dono reopens
// Contar, prefilled with what was told, and saving replaces the whole
// Feedback. The night's date stays; the Fatos, the Satisfação and the
// Histórico de apostas follow from the file.

const correctFeedbackOpen = async (fixture: Fixture, attendees: string[]) =>
  (await fixture.ok(recommendSession({ attendees }))).session.id

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return {
    text,
    front: yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>,
  }
}

const told = (fixture: Fixture, request: FeedbackRequest, vars?: object) =>
  fixture.ok(recordFeedback(request), vars as never)

describe('correcting a told Session', () => {
  test('replaces the whole Feedback and keeps the night’s date', async () => {
    const fixture = useFixture()
    const id = await correctFeedbackOpen(fixture, ['dono', 'iara'])
    await told(fixture, {
      session: id,
      film: 'noite de estreia',
      ratings: ['dono=4', 'iara=2'],
      comments: ['iara=longo demais'],
    })

    await told(
      fixture,
      {
        session: id,
        film: 'deserto branco',
        ratings: ['dono=9/10'],
        reports: ['iara=gostou'],
        correct: true,
      },
      { FILMES_HOJE: '2026-11-23' },
    )

    const after = front(fixture, id)
    expect(after.front.chosen).toBe('tt9000701')
    expect(after.front.feedback.reactions).toEqual([
      {
        person: 'bruno',
        kind: 'rating',
        rating: 4.5,
        original_rating: '9/10',
      },
      { person: 'iara', kind: 'report', reaction: 'liked' },
    ])
    // The night is when it was told; the correction has its own date.
    expect(after.text).toContain('\n  recorded_on: 2026-11-20\n')
    expect(after.text).toContain('\n  corrected_on: 2026-11-23\n')
    expect(await notas(fixture, id)).toEqual([['bruno', 'tt9000701', 4.5]])
    expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
  })

  test('without correct, a told Session still takes no other Feedback', async () => {
    const fixture = useFixture()
    const id = await correctFeedbackOpen(fixture, ['dono'])
    await told(fixture, { session: id, film: null })

    const { output } = await fixture.run(
      recordFeedback({ session: id, film: 'Vento Norte' }),
    )
    expect(output).toMatchObject({ error: { code: 'closed_session' } })
  })

  test('only a Dono who was there corrects it, and she becomes its Dono', async () => {
    const fixture = useFixture()
    const id = await correctFeedbackOpen(fixture, ['dono', 'iara'])
    await told(fixture, { session: id, film: null })
    const request = {
      session: id,
      film: 'noite de estreia',
      ratings: ['iara=4'],
      correct: true,
    }

    const outsider = await fixture.run(recordFeedback(request), undefined, {
      owner: 'teo',
    })
    expect(outsider.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
    expect(front(fixture, id).front.chosen).toBeNull()

    await fixture.ok(recordFeedback(request), undefined, { owner: 'iara' })
    expect(front(fixture, id).front.owner).toBe('iara')
  })

  test('correct on an open Session is a plain Feedback', async () => {
    const fixture = useFixture()
    const id = await correctFeedbackOpen(fixture, ['dono'])

    await told(fixture, { session: id, film: null, correct: true })

    const after = front(fixture, id)
    expect(after.front.feedback.reactions).toEqual([])
    expect(after.text).not.toContain('corrected_on')
  })
})

describe('what was told, to prefill the correction', () => {
  test('gives the chosen film and each reaction on the scale of 10', async () => {
    const fixture = useFixture()
    const id = await correctFeedbackOpen(fixture, ['dono', 'iara', 'teo'])
    await told(fixture, {
      session: id,
      film: 'noite de estreia',
      ratings: ['dono=9/10', 'iara=2'],
      reports: ['teo=não gostou'],
      comments: ['iara=longo demais'],
    })

    expect(await fixture.ok(recordedFeedback(id))).toEqual({
      session: id,
      chosen: 'tt9000203',
      reactions: [
        { person: 'bruno', rating: 9, report: null, comment: null },
        { person: 'iara', rating: 4, report: null, comment: 'longo demais' },
        { person: 'teo', rating: null, report: 'disliked', comment: null },
      ],
    })
  })

  test('an open Session has nothing told', async () => {
    const fixture = useFixture()
    const id = await correctFeedbackOpen(fixture, ['dono'])
    expect(await fixture.ok(recordedFeedback(id))).toBeNull()
  })
})

// Show feedback

// A Sessão of Séries de TV starts a show together (#523): its Feedback
// marks the episodes watched that night for every Presente, with the
// Sessão as their Fonte, from the episode after the furthest one all of
// them share up to the one they stopped at. The reaction stays the
// Sessão's (Satisfação, Histórico de apostas) and becomes the rating of
// that last episode, never a Nota of the show.

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.
const VILA = 'tt9050701'

const showFeedbackOpen = async (fixture: Fixture, attendees: string[]) =>
  (await fixture.ok(recommendSession({ attendees, count: 2, kind: 'show' })))
    .session.id

const nextOf = async (fixture: Fixture, person: string) =>
  (await fixture.ok(progress({ person }))).shows.find((s) => s.show === VILA)
    ?.next.code

const rows = (fixture: Fixture, sql: string, ...params: string[]) =>
  fixture.ok(
    Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) => db.all(sql, ...params)),
    ),
  )

// the Feedback of a Sessão of Séries de TV:
test('marks the episodes up to the one they stopped at for every Presente', async () => {
  const fixture = useFixture()
  const id = await showFeedbackOpen(fixture, ['dono', 'iara'])

  const out = await fixture.ok(
    recordFeedback({ session: id, film: VILA, upTo: 'tt9050712' }),
  )

  expect(out.episodes?.map((e) => e.code)).toEqual(['T1E1', 'T1E2'])
  expect(await nextOf(fixture, 'bruno')).toBe('T2E1')
  expect(await nextOf(fixture, 'iara')).toBe('T2E1')
  const sources = await rows(
    fixture,
    'SELECT DISTINCT fonte FROM episodios_vistos WHERE serie_id = ?',
    VILA,
  )
  expect(sources).toEqual([{ fonte: `Sessão ${id}` }])
})

test('starts after the furthest episode all Presentes share', async () => {
  const fixture = useFixture()
  for (const [person, upTo] of [
    ['bruno', 'tt9050713'],
    ['iara', 'tt9050711'],
  ] as const)
    await fixture.ok(markEpisodes({ person, show: VILA, upTo }))
  const id = await showFeedbackOpen(fixture, ['dono', 'iara'])

  const before = await fixture.ok(
    feedbackEpisodes({ session: id, shows: [VILA] }),
  )
  const out = await fixture.ok(recordFeedback({ session: id, film: VILA }))

  expect(before.shows[VILA]?.start).toBe('tt9050712')
  expect(before.shows[VILA]?.episodes.map((e) => e.code)).toEqual([
    'T1E1',
    'T1E2',
    'T2E1',
    'T2E2',
    'T3E1',
  ])
  expect(out.episodes?.map((e) => e.code)).toEqual(['T1E2'])
  expect(await nextOf(fixture, 'iara')).toBe('T2E1')
  expect(await nextOf(fixture, 'bruno')).toBe('T2E2')
})

test('the reaction rates the last episode, and is no Nota of the show', async () => {
  const fixture = useFixture()
  const id = await showFeedbackOpen(fixture, ['dono', 'iara'])

  await fixture.ok(
    recordFeedback({
      session: id,
      film: VILA,
      upTo: 'tt9050712',
      ratings: ['dono=4,5', 'iara=8/10'],
    }),
  )

  expect(
    await rows(
      fixture,
      'SELECT pessoa, episodio_id, nota FROM episodios_vistos WHERE serie_id = ? AND nota IS NOT NULL ORDER BY pessoa',
      VILA,
    ),
  ).toEqual([
    { pessoa: 'bruno', episodio_id: 'tt9050712', nota: 9 },
    { pessoa: 'iara', episodio_id: 'tt9050712', nota: 8 },
  ])
  expect(
    await rows(fixture, 'SELECT * FROM notas WHERE filme_id = ?', VILA),
  ).toEqual([])
  expect(
    await rows(
      fixture,
      'SELECT pessoa FROM reacoes WHERE sessao = ? ORDER BY pessoa',
      id,
    ),
  ).toEqual([{ pessoa: 'bruno' }, { pessoa: 'iara' }])
  expect(await fixture.ok(recordedFeedback(id))).toMatchObject({
    chosen: VILA,
    upTo: 'tt9050712',
  })
})

test('correcting the Feedback replaces the episodes it marked', async () => {
  const fixture = useFixture()
  await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )
  const id = await showFeedbackOpen(fixture, ['dono', 'iara'])
  await fixture.ok(
    recordFeedback({ session: id, film: VILA, upTo: 'tt9050713' }),
  )

  await fixture.ok(
    recordFeedback({
      session: id,
      film: VILA,
      upTo: 'tt9050711',
      attendees: ['dono'],
      correct: true,
    }),
    undefined,
    { owner: 'bruno' },
  )

  expect(await nextOf(fixture, 'bruno')).toBe('T1E2')
  // Hers from before the Sessão stays; the Sessão's are gone.
  expect(await nextOf(fixture, 'iara')).toBe('T1E2')
  expect(
    await rows(
      fixture,
      'SELECT episodio_id, fonte FROM episodios_vistos WHERE pessoa = ?',
      'iara',
    ),
  ).toEqual([{ episodio_id: 'tt9050711', fonte: 'conversa com o Dono' }])
})

test('the episode is asked only of a show', async () => {
  const fixture = useFixture()
  const id = await showFeedbackOpen(fixture, ['dono'])

  const out = await fixture.run(
    recordFeedback({ session: id, film: 'tt9000701', upTo: 'tt9050712' }),
  )
  const other = await fixture.run(
    recordFeedback({ session: id, film: VILA, upTo: 'tt9050721' }),
  )

  expect(out).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
  expect(other).toMatchObject({
    output: { error: { code: 'invalid_usage' } },
  })
})

// Mood quality

// The Climas steer the top and the refills, and an Indicação no asked
// Clima backs is flagged (#937, map #919). In the fixture, Bruno's taste
// puts As Horas Lentas, Noite de Estreia and A Volta do Mar (dramas with
// no Clima tag) among his first five; the films 1101 to 1110 carry the
// leve and pra rir tags and genres (see the fixture's LEIAME), and Porão
// Escuro (1801) is terror.

const OWNER = { owner: 'bruno' }
const MOODS = ['leve', 'pra rir']

const backed = (film: SessionRecommendation['films'][number]) =>
  film.filmLines.some((line) => line.text.startsWith('Clima '))

const moodQualityOpen = (
  fixture: Fixture,
  attendees: string[],
  more: { panel?: Record<string, number> } = {},
) =>
  fixture.ok(
    recommendSession({ attendees, count: 5, moods: MOODS, ...more }),
    undefined,
    OWNER,
  )

describe('the Climas steer the order', () => {
  test('a film no asked Clima backs does not lead while backed films remain', async () => {
    const out = await moodQualityOpen(useFixture(), ['bruno'])

    expect(out.films.map((f) => [f.title, backed(f)])).toEqual([
      ['Dia de Feira', true],
      ['Quermesse', true],
      ['Tarde de Domingo', true],
      ['Bolo de Fubá', true],
      ['Carnaval de Rua', true],
    ])
  })

  test('the refill after a Trocar comes from a backed film', async () => {
    const fixture = useFixture()
    const opened = await moodQualityOpen(fixture, ['bruno'])

    const redone = await fixture.ok(
      recommendSession({
        session: opened.session.id,
        attendees: ['bruno'],
        moods: MOODS,
        keep: opened.films.slice(1).map((f) => f.id),
        swap: [opened.films[0]!.id],
      }),
      undefined,
      OWNER,
    )

    const refill = redone.films.filter((f) => f.new)
    expect(refill.map((f) => f.title)).toEqual(['Piquenique'])
    expect(refill.every(backed)).toBe(true)
  })

  test('on the taste side of Pedido ↔ Gosto the Climas only pull', async () => {
    const out = await moodQualityOpen(useFixture(), ['bruno'], {
      panel: { request: 5 },
    })

    expect(out.films.some((f) => !backed(f))).toBe(true)
  })
})

describe('an Indicação off the Climas', () => {
  test('enters with "não é leve" on its line and in the warnings', async () => {
    const fixture = useFixture()
    const opened = await moodQualityOpen(fixture, ['bruno', 'iara'])

    const redone = await fixture.ok(
      nominateFilm({
        session: opened.session.id,
        person: 'iara',
        film: 'tt9001801',
      }),
      undefined,
      OWNER,
    )

    const entered = redone.films.find((f) => f.id === 'tt9001801')
    expect(entered).toMatchObject({ position: 6, nominatedBy: ['iara'] })
    expect(entered?.filmLines).toContainEqual(
      expect.objectContaining({
        text: 'indicado por Iara, mas não é leve nem pra rir',
      }),
    )
    expect(redone.warnings).toContain(
      'Porão Escuro não é leve nem pra rir: entrou pela Indicação de Iara.',
    )
    const billboard = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )
    expect(billboard.films.find((f) => f.id === 'tt9001801')).toMatchObject({
      nomination: 'indicado por Iara, mas não é leve nem pra rir',
    })
  })

  test('a nominated film a Clima backs keeps the plain line', async () => {
    const fixture = useFixture()
    const opened = await moodQualityOpen(fixture, ['bruno', 'iara'])

    const redone = await fixture.ok(
      nominateFilm({
        session: opened.session.id,
        person: 'iara',
        film: 'tt9001104',
      }),
      undefined,
      OWNER,
    )

    expect(
      redone.films.find((f) => f.id === 'tt9001104')?.filmLines,
    ).toContainEqual(expect.objectContaining({ text: 'indicado por Iara' }))
    expect(redone.warnings.some((w) => w.includes('Indicação'))).toBe(false)
  })
})

// Add reaction

// One Presente's Nota without the form (#579, map #457): `addReaction`
// creates the Feedback with the Session's film and only her reaction, or
// adds or replaces only hers in a told Session. Her reaction is a Nota as
// the form's is: the same Fato, Satisfação and Histórico de apostas.

const addReactionOpen = async (fixture: Fixture, attendees: string[]) => {
  const out = await fixture.ok(recommendSession({ attendees }))
  return { id: out.session.id, films: out.films.map((f) => f.id) }
}

const sessionText = (fixture: Fixture, id: string) =>
  fixture.docs.read(`sessions/${id}.md`)

const addReactionFront = (fixture: Fixture, id: string) => {
  const text = sessionText(fixture, id)
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const code = async (fixture: Fixture, effect: ReturnType<typeof addReaction>) =>
  ((await fixture.run(effect)).output as { error: { code: string } }).error.code

// addReaction:
test('a Session with no Feedback gets one, with the film and only her Nota', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  const film = films[1]!

  const out = await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )

  expect(out).toMatchObject({ recorded: true, film })
  const after = addReactionFront(fixture, id)
  expect(after.chosen).toBe(film)
  expect(after.feedback).toEqual({
    recorded_on: '2026-11-20',
    partial: true,
    reactions: [
      {
        person: 'iara',
        kind: 'rating',
        rating: 4,
        original_rating: '8/10',
      },
    ],
  })
  expect(await notas(fixture, id)).toEqual([['iara', film, 4]])
  expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
})

test('a told Session gets her Nota and keeps the rest byte for byte', async () => {
  const fixture = useFixture()
  const { id } = await addReactionOpen(fixture, ['dono', 'iara', 'teo'])
  await fixture.ok(
    recordFeedback({
      session: id,
      film: 'noite de estreia',
      ratings: ['dono=4', 'iara=2'],
      comments: ['iara=longo demais'],
    }),
  )
  const before = sessionText(fixture, id)
  const film = addReactionFront(fixture, id).chosen as string

  await fixture.ok(
    addReaction({ session: id, person: 'teo', film, rating: 7 }),
    { FILMES_HOJE: '2026-11-23' },
  )

  const reactions = addReactionFront(fixture, id).feedback.reactions
  expect(reactions).toEqual([
    { person: 'bruno', kind: 'rating', rating: 4 },
    {
      person: 'iara',
      kind: 'rating',
      rating: 2,
      relayed: true,
      comment: 'longo demais',
    },
    { person: 'teo', kind: 'rating', rating: 3.5, original_rating: '7/10' },
  ])
  // Only her lines were added: the night's date and the others stay.
  const after = sessionText(fixture, id)
  const removed = before.split('\n').filter((l) => !after.includes(l))
  expect(removed).toEqual([])
  expect(after).toContain('\n  recorded_on: 2026-11-20\n')
  expect(await notas(fixture, id)).toEqual([
    ['bruno', film, 4],
    ['iara', film, 2],
    ['teo', film, 3.5],
  ])
})

test('her new Nota replaces hers and keeps her comment', async () => {
  const fixture = useFixture()
  const { id } = await addReactionOpen(fixture, ['dono', 'iara'])
  await fixture.ok(
    recordFeedback({
      session: id,
      film: 'noite de estreia',
      ratings: ['dono=4', 'iara=2'],
      comments: ['iara=longo demais'],
    }),
  )
  const film = addReactionFront(fixture, id).chosen as string

  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 9 }),
  )

  expect(addReactionFront(fixture, id).feedback.reactions).toEqual([
    { person: 'bruno', kind: 'rating', rating: 4 },
    {
      person: 'iara',
      kind: 'rating',
      rating: 4.5,
      original_rating: '9/10',
      comment: 'longo demais',
    },
  ])
  expect(await notas(fixture, id)).toEqual([
    ['bruno', film, 4],
    ['iara', film, 4.5],
  ])
})

test('a told Session refuses another film', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  await fixture.ok(recordFeedback({ session: id, film: films[0]! }))

  expect(
    await code(
      fixture,
      addReaction({
        session: id,
        person: 'iara',
        film: films[1]!,
        rating: 8,
      }),
    ),
  ).toBe('invalid_usage')
})

test('a film the Session never showed is refused', async () => {
  const fixture = useFixture()
  const { id } = await addReactionOpen(fixture, ['dono', 'iara'])

  expect(
    await code(
      fixture,
      addReaction({
        session: id,
        person: 'iara',
        film: 'tt0000001',
        rating: 8,
      }),
    ),
  ).toBe('invalid_usage')
})

test('"não vi" records nothing', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  const before = sessionText(fixture, id)

  const out = await fixture.ok(
    addReaction({
      session: id,
      person: 'iara',
      film: films[0]!,
      rating: 'not_seen',
    }),
  )

  expect(out).toMatchObject({ recorded: false })
  expect(sessionText(fixture, id)).toBe(before)
  expect(await notas(fixture, id)).toEqual([])
})

test('a deleted Session is closed, and a Pessoa not there is not found', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  const film = films[0]!

  expect(
    await code(
      fixture,
      addReaction({ session: id, person: 'teo', film, rating: 8 }),
    ),
  ).toBe('not_found')
  await fixture.ok(deleteSession({ session: id }), undefined, {
    owner: 'bruno',
  })
  expect(
    await code(
      fixture,
      addReaction({ session: id, person: 'iara', film, rating: 8 }),
    ),
  ).toBe('closed_session')
})

test('the Satisfação of the next Session sees her Nota', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'quim'])
  await fixture.ok(
    addReaction({ session: id, person: 'quim', film: films[0]!, rating: 10 }),
  )

  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'quim'] }),
  )
  expect(out.satisfaction).toEqual({ quim: 1 })
})

// Contar como foi after Como foi (#1074): the form's Feedback merges.
test('Contar como foi after her Como foi merges, and her Nota stays', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara', 'teo'])
  const film = films[0]!
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )

  await fixture.ok(
    recordFeedback({
      session: id,
      film,
      ratings: ['dono=9/10', 'teo=6/10'],
      reports: ['iara=não gostou'],
      comments: ['iara=gostou do fim'],
    }),
    { FILMES_HOJE: '2026-11-21' },
  )

  const after = addReactionFront(fixture, id)
  expect(after.feedback).toEqual({
    recorded_on: '2026-11-20',
    reactions: [
      {
        person: 'bruno',
        kind: 'rating',
        rating: 4.5,
        original_rating: '9/10',
      },
      {
        person: 'iara',
        kind: 'rating',
        rating: 4,
        original_rating: '8/10',
        comment: 'gostou do fim',
      },
      {
        person: 'teo',
        kind: 'rating',
        rating: 3,
        original_rating: '6/10',
        relayed: true,
      },
    ],
  })
  expect(await notas(fixture, id)).toEqual([
    ['bruno', film, 4.5],
    ['iara', film, 4],
    ['teo', film, 3],
  ])
})

test("the Dono's own Nota in the form replaces her Como foi", async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  const film = films[0]!
  await fixture.ok(
    addReaction({ session: id, person: 'bruno', film, rating: 3 }),
  )

  await fixture.ok(
    recordFeedback({ session: id, film, ratings: ['dono=7/10'] }),
  )

  expect(addReactionFront(fixture, id).feedback.reactions).toEqual([
    { person: 'bruno', kind: 'rating', rating: 3.5, original_rating: '7/10' },
  ])
})

test('Contar como foi with another film leaves the Como foi Nota out', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film: films[0]!, rating: 8 }),
  )

  await fixture.ok(
    recordFeedback({ session: id, film: films[1]!, ratings: ['dono=7/10'] }),
  )

  const after = addReactionFront(fixture, id)
  expect(after.chosen).toBe(films[1])
  expect(
    after.feedback.reactions.map((r: { person: string }) => r.person),
  ).toEqual(['bruno'])
})

test('a Feedback the form told still refuses a second one', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  await fixture.ok(recordFeedback({ session: id, film: films[0]! }))
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film: films[0]!, rating: 8 }),
  )

  const out = await fixture.run(
    recordFeedback({ session: id, film: films[0]! }),
  )
  expect((out.output as { error: { code: string } }).error.code).toBe(
    'closed_session',
  )
})

test('the told Feedback says when only Como foi wrote it (#1074)', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  const film = films[0]!
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )

  expect(await fixture.ok(recordedFeedback(id))).toEqual({
    session: id,
    chosen: film,
    partial: true,
    reactions: [{ person: 'iara', rating: 8, report: null, comment: null }],
  })

  await fixture.ok(
    recordFeedback({ session: id, film, ratings: ['dono=7/10'] }),
  )
  expect(await fixture.ok(recordedFeedback(id))).not.toHaveProperty('partial')
})

test('the Session list says a Feedback only Como foi wrote (#1076)', async () => {
  const fixture = useFixture()
  const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
  const film = films[0]!
  const listed = async () =>
    (await fixture.ok(listSessions)).sessions.find((s) => s.id === id)
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )
  expect(await listed()).toMatchObject({ open: false, partial: true })

  await fixture.ok(
    recordFeedback({ session: id, film, ratings: ['dono=7/10'] }),
  )
  expect(await listed()).not.toHaveProperty('partial')
})

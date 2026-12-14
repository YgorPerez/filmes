import * as names from '../python-names.ts'
import { Effect } from 'effect'
import { describe, expect, test, onTestFinished } from 'vite-plus/test'
import {
  filmReason,
  filmsInBody,
  KIND_IN_BODY,
  makeEngine,
  listSessions,
  openSessions,
  readConstraints,
  parseYaml,
  currentVersion,
  onScreen,
  readSession,
  writeSession,
  recommendSession,
  recordFeedback,
  reloadSessions,
  sessionContext,
  Sqlite,
  STRENGTH_IN_BODY,
  yamlToJson,
  type Outcome,
  type YamlMapping,
  type SessionRecommendation,
  type Vars,
  billboardModel,
  castVotes,
  confirmTonight,
  sessionTonight,
  type CastVotes,
  openSessionOfToday,
  personSeen,
  prepareSession,
  type Engine,
  surpriseDraw,
  type SurpriseDraw,
  staleSessions,
  billboard,
  personCreate,
  personVeto,
  type RecommendSessionRequest,
  filmDetails,
  nominateFilm,
  nominationCheck,
  recommend,
  sessionVersions,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { RECORDINGS } from '../sources/support.ts'

const open = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara')!.slug,
  }
}

// Sessions

// Sessions, opening and listing (ticket #94); the pytest twin is
// tests/test_sessoes.py. `recomendar` opens the Session in
// `sessions/<date>-<attendees>.md`: a frontmatter with the date, the
// Presentes, the context, the Regra and no Feedback yet, and in the body
// the whole Recomendação with every Evidence in the full line format.
// `sessoes-abertas` lists the ones without Feedback. Where a test needs the
// database rebuilt, it reloads the Sessions (`reloadSessions`), the loading
// step of a rebuild.

const NO_TMDB_KEY =
  'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse'

const sessionFile = (id: string) => doc('sessions', `${id}.md`)

const readFile = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(sessionFile(id))
  const end = text.indexOf('\n---', 4)
  return {
    text,
    front: yamlToJson(parseYaml(text.slice(4, end))) as Record<string, unknown>,
    body: text.slice(end + 5).replace(/^\n+/u, ''),
  }
}

const sessionsOpen = (
  fixture: Fixture,
  request: Parameters<typeof recommendSession>[0],
  vars?: Vars,
): Promise<SessionRecommendation> => fixture.ok(recommendSession(request), vars)

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      return yield* (yield* Sqlite).read((db) => db.all(sql))
    }),
  )

/** Every row of the tables a Session fills. */
const sessionRows = async (fixture: Fixture) => {
  const rows: Record<string, unknown[]> = {}
  for (const table of [
    'sessoes',
    'sessao_presentes',
    'sessao_recomendacao',
    'reacoes',
    'notas',
    'ja_visto',
    'declarados',
  ])
    rows[table] = (await query(fixture, `SELECT * FROM "${table}` + '"')).map(
      (row) => ({ ...row }),
    )
  for (const list of Object.values(rows))
    list.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  return rows
}

describe('recomendar opens the Session', () => {
  test('in a file of filmes-dados', async () => {
    const fixture = useFixture()

    const out = await sessionsOpen(fixture, {
      attendees: ['dono', 'iara'],
      request: 'eu e a Iara, algo bom',
    })

    expect(out.session).toEqual({
      id: '2026-11-20-iara',
      file: 'sessions/2026-11-20-iara.md',
      version: 1,
    })
    const { text, front } = readFile(fixture, '2026-11-20-iara')
    // A date, as PyYAML writes a Python date: plain.
    expect(text).toContain('\ndate: 2026-11-20\n')
    expect(front).toEqual({
      date: '2026-11-20',
      owner: 'bruno',
      attendees: ['bruno', 'iara'],
      context: {
        request: 'eu e a Iara, algo bom',
        max_duration: null,
        moods: [],
        constraints: [],
      },
      rule: { name: 'default' },
      recommendation: out.films.map((f) => ({
        position: f.position,
        id: f.id,
        title: f.title,
        utility: f.utility,
        reason: filmReason(f.evidence),
      })),
      // The Recomendação's warnings, for the Cartaz (#550).
      warnings: [NO_TMDB_KEY],
      chosen: null,
      chosen_in_recommendation: null,
      feedback: null,
      opened_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/u),
      join_code: expect.stringMatching(/^[A-Z2-9]{6}$/u),
    })
  })
})

describe('recomendar opens the Session', () => {
  test('its body keeps every Evidence in the full line format', async () => {
    const fixture = useFixture()

    await sessionsOpen(fixture, { attendees: ['dono', 'iara'], count: 50 })

    const { body } = readFile(fixture, '2026-11-20-iara')
    expect(body.startsWith('## Recomendação\n')).toBe(true)
    expect(body).toContain(
      '. As Horas Lentas (2021, 1h44) · tt9000104\n   - Bruno\n',
    )
    expect(body).toContain(
      '     - Evidência: deu 10 de 10 a O Farol de Areia (2012), também de Helena Prado' +
        ' · Fonte: Letterboxd do Bruno, 2025-06-01 · Força: forte · Tipo: nota\n',
    )
    expect(body).toContain(
      '     - Evidência: dirigido por Helena Prado, como 3 filmes a que deu nota alta:' +
        ' O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018)' +
        ' · Fonte: Wikidata, 2026-11-20 · Força: forte · Tipo: metadado\n',
    )
    expect(body).toContain(
      '     - Evidência: deu 6 de 10 a O Farol de Areia (2012), também de Helena Prado' +
        ' · Fonte: Letterboxd da Iara, 2025-04-12 · Força: fraca · Tipo: nota\n',
    )
    expect(body).toContain(
      'Pequenos Milagres (2019, 1h36) · tt9000601 · sem fato que o sustente\n',
    )
    expect(body).toContain(
      '     - Evidência: sem fato · Força: fraca · Tipo: palpite\n',
    )
  })
})

describe('recomendar opens the Session', () => {
  test('the body reads back into each Presente’s Evidence', async () => {
    const fixture = useFixture()
    const out = await sessionsOpen(fixture, {
      attendees: ['dono', 'iara'],
      count: 50,
    })

    const { body } = readFile(fixture, '2026-11-20-iara')
    const films = filmsInBody(['bruno', 'iara'], body)

    expect(films).toEqual(
      out.films.map((f) => ({
        position: f.position,
        id: f.id,
        onlyGuesses: f.onlyGuesses,
        evidence: Object.fromEntries(
          Object.entries(f.evidence).map(([person, list]) => [
            person,
            list.map((e) => ({
              text: e.text,
              source: e.source,
              date: e.date,
              strength: e.strength,
              kind: e.kind,
              // The body marks what weighs against the film (#272).
              against: e.contribution < 0,
            })),
          ]),
        ),
        // The film's own lines come back too (#1094).
        filmLines: f.filmLines.map((e) => ({
          text: e.text,
          source: e.source,
          date: e.date,
          strength: e.strength,
          kind: e.kind,
          against: e.contribution < 0,
        })),
      })),
    )
  })

  test('the Dono alone names the Session', async () => {
    const fixture = useFixture()

    const out = await sessionsOpen(fixture, { attendees: ['dono'] })

    expect(out.session.id).toBe('2026-11-20-bruno')
    expect(fixture.docs.list('sessions')).toEqual([
      'sessions/2026-11-20-bruno.md',
    ])
  })
})

describe('recomendar opens the Session', () => {
  test('a new request on the same day keeps the earlier Session', async () => {
    const fixture = useFixture()

    const first = await sessionsOpen(fixture, {
      attendees: ['dono', 'iara'],
      request: 'primeira Sessão',
    })
    const second = await sessionsOpen(fixture, {
      attendees: ['dono', 'iara'],
      rule: 'average',
      request: 'outra Sessão',
    })

    expect(first.session.id).toBe('2026-11-20-iara')
    expect(second.session.id).toBe('2026-11-20-iara-2')
    expect(readFile(fixture, '2026-11-20-iara').front['context']).toMatchObject(
      { request: 'primeira Sessão' },
    )
    const { sessions } = await fixture.ok(openSessions)
    expect(sessions.map((s) => s.id)).toEqual([
      '2026-11-20-iara-2',
      '2026-11-20-iara',
    ])
  })
})

describe('recomendar opens the Session', () => {
  test('the Session’s rows are those a reload gives', async () => {
    const fixture = useFixture()
    await sessionsOpen(fixture, {
      attendees: ['dono', 'iara'],
      request: 'algo bom',
    })
    await sessionsOpen(fixture, {
      attendees: ['dono', 'teo'],
      rule: 'by',
      by: 'teo',
    })
    const synced = await sessionRows(fixture)
    expect(synced['sessoes']).toHaveLength(2)

    await fixture.ok(
      Effect.gen(function* () {
        yield* (yield* Sqlite).write((db) =>
          Effect.gen(function* () {
            for (const table of [
              'sessao_presentes',
              'sessao_recomendacao',
              'sessoes',
            ])
              yield* db.run(`DELETE FROM ${table}`)
          }),
        )
      }),
    )
    const ids = await fixture.ok(reloadSessions)

    expect(ids).toEqual(['2026-11-20-iara', '2026-11-20-teo'])
    expect(await sessionRows(fixture)).toEqual(synced)
    expect(
      await query(
        fixture,
        'SELECT regra, regra_pessoa, pedido FROM sessoes ORDER BY id',
      ),
    ).toEqual([
      { regra: 'padrao', regra_pessoa: null, pedido: 'algo bom' },
      { regra: 'de', regra_pessoa: 'teo', pedido: null },
    ])
  })
})

describe('recomendar opens the Session', () => {
  test('the logged-in Pessoa is the Dono of the request', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const out = await engine.run(
        recommendSession({ attendees: ['dono', 'bruno'] }),
        { owner: 'iara' },
      )
      expect(out.exitCode).toBe(0)
      const { session, attendees } = (
        out as Outcome<SessionRecommendation> & {
          exitCode: 0
        }
      ).output
      expect(attendees).toEqual(['iara', 'bruno'])
      expect(session.id).toBe('2026-11-20-bruno')
      expect(readFile(fixture, session.id).front['owner']).toBe('iara')
    } finally {
      await engine.dispose()
    }
  })

  test('the Session keeps the Restrições asked and the Climas accepted', () => {
    // The child Restrição's report and stored keys differ
    // (`maxAgeRating`, `max_age_rating`).
    const asked = Effect.runSync(
      readConstraints({ maxDuration: 120, unseen: false, child: 7 }),
    )

    const context = sessionContext('duas horas', ['leve'], asked)

    expect(yamlToJson(context)).toEqual({
      request: 'duas horas',
      max_duration: 120,
      moods: ['leve'],
      constraints: [
        { name: 'child', age: 7, max_age_rating: '6' },
        { name: 'unseen', off: true },
      ],
    })
  })
})

describe('recomendar opens the Session', () => {
  test('the Session file stores the Restrições the request asks for, without the counts', async () => {
    const fixture = useFixture()
    const { session } = await sessionsOpen(fixture, {
      attendees: ['dono'],
      since: 1990,
      noSlow: true,
      noSad: true,
    })

    expect(readFile(fixture, session.id).front['context']).toMatchObject({
      constraints: [
        { name: 'year', since: 1990, until: null },
        { name: 'no_slow' },
        { name: 'no_sad' },
      ],
    })
  })

  test('the body writes Força and Tipo as the Python engine', () => {
    const invert = (table: Readonly<Record<string, string>>) =>
      Object.fromEntries(Object.entries(table).map(([pt, en]) => [en, pt]))
    expect(STRENGTH_IN_BODY).toEqual(invert(names.STRENGTHS))
    expect(KIND_IN_BODY).toEqual(invert(names.KINDS))
  })
})

describe('sessoes-abertas', () => {
  test('lists the Sessions without Feedback, the latest first', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })

    await sessionsOpen(
      fixture,
      { attendees: ['dono', 'iara'], count: 2, request: 'eu e a Iara' },
      { FILMES_HOJE: '2026-11-19' },
    )
    await sessionsOpen(fixture, { attendees: ['dono'] })

    const { sessions } = await fixture.ok(openSessions)
    expect(sessions.map((s) => s.id)).toEqual([
      '2026-11-20-bruno',
      '2026-11-19-iara',
    ])
    expect(sessions[1]).toEqual({
      id: '2026-11-19-iara',
      file: 'sessions/2026-11-19-iara.md',
      date: '2026-11-19',
      attendees: ['bruno', 'iara'],
      request: 'eu e a Iara',
      recommendation: [
        {
          position: 1,
          id: 'tt9000403',
          title: 'A Volta do Mar',
          utility: { bruno: 0.6751, iara: 0.6414 },
          reason: {
            kind: 'entity',
            name: 'Rui Tavares',
            people: ['bruno', 'iara'],
          },
        },
        {
          position: 2,
          id: 'tt9001004',
          title: 'Luz de Inverno',
          utility: { bruno: 0.6177, iara: 0.624 },
          reason: {
            kind: 'film',
            name: 'Fronteira (2008)',
            people: ['bruno', 'iara'],
          },
        },
      ],
      version: 1,
    })
  })
})

describe('sessoes-abertas', () => {
  test('the tenth Session of a day comes after the ninth', async () => {
    const fixture = useFixture()
    for (const n of [1, 2, 9, 10]) {
      const id = n === 1 ? '2026-11-20-iara' : `2026-11-20-iara-${n}`
      fixture.docs.write(
        sessionFile(id),
        '---\ndate: 2026-11-20\nattendees: [bruno, iara]\nrule: {name: default}\n---\n',
      )
    }

    const { sessions } = await fixture.ok(openSessions)

    expect(sessions.map((s) => s.id)).toEqual([
      '2026-11-20-iara-10',
      '2026-11-20-iara-9',
      '2026-11-20-iara-2',
      '2026-11-20-iara',
    ])
  })

  test('a Session with Feedback is not listed', async () => {
    const fixture = useFixture()
    fixture.docs.write(
      sessionFile('2026-11-20-iara'),
      '---\ndate: 2026-11-20\nattendees: [bruno, iara]\nrule: {name: default}\n' +
        'chosen: tt9000302\nfeedback: {recorded_on: 2026-11-21, reactions: []}\n---\n',
    )

    expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
  })
})

describe('every Session', () => {
  test('two Sessions of one day come by when they were opened, the newest first (#346)', async () => {
    const fixture = useFixture()
    // "iara" sorts before "teo": the order of the ids would put Teo first.
    await sessionsOpen(fixture, { attendees: ['dono', 'teo'], count: 1 })
    await sessionsOpen(fixture, { attendees: ['dono', 'iara'], count: 1 })
    await sessionsOpen(fixture, { attendees: ['dono', 'teo'], count: 1 })

    const { sessions } = await fixture.ok(listSessions)

    expect(sessions.map((s) => s.id)).toEqual([
      '2026-11-20-teo-2',
      '2026-11-20-iara',
      '2026-11-20-teo',
    ])
    expect(readFile(fixture, '2026-11-20-iara').front['opened_at']).toMatch(
      /^\d{4}-\d{2}-\d{2}T/u,
    )
  })
})

describe('every Session', () => {
  test('lists the open and the closed ones, with their Restrições', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(listSessions)).toEqual({ sessions: [] })
    await sessionsOpen(
      fixture,
      { attendees: ['dono', 'iara'], count: 2, maxDuration: 120, child: 7 },
      { FILMES_HOJE: '2026-11-19' },
    )
    await sessionsOpen(fixture, { attendees: ['dono'], count: 1 })
    fixture.docs.write(
      sessionFile('2026-11-18-teo'),
      '---\ndate: 2026-11-18\nattendees: [bruno, teo]\nrule: {name: default}\n' +
        'recommendation: [{position: 1, id: tt9000302, title: Casa Cheia}]\n' +
        'chosen: tt9000302\nfeedback: {recorded_on: 2026-11-19, reactions: []}\n---\n',
    )

    const { sessions } = await fixture.ok(listSessions)

    expect(
      sessions.map(({ id, open, chosen, constraints, toTell }) => ({
        id,
        open,
        chosen,
        constraints,
        toTell,
      })),
    ).toEqual([
      // Opened today: open, but nothing to tell until tomorrow (#936).
      {
        id: '2026-11-20-bruno',
        open: true,
        chosen: null,
        constraints: [],
        toTell: false,
      },
      {
        id: '2026-11-19-iara',
        open: true,
        chosen: null,
        constraints: ['até 2h', 'com criança de 7 anos'],
        toTell: true,
      },
      {
        id: '2026-11-18-teo',
        open: false,
        chosen: 'tt9000302',
        constraints: [],
        toTell: false,
      },
    ])
    const { sessions: still } = await fixture.ok(openSessions)
    expect(still.map((s) => s.id)).toEqual([
      '2026-11-20-bruno',
      '2026-11-19-iara',
    ])
    expect(Object.keys(still[0] ?? {})).not.toContain('open')
  })
})

describe('every Session', () => {
  test('a Restrição stored with no module left, or turned on by the engine, is not labelled', async () => {
    const fixture = useFixture()
    fixture.docs.write(
      sessionFile('2026-11-20-iara'),
      '---\ndate: 2026-11-20\nattendees: [bruno, iara]\nrule: {name: default}\n' +
        'context:\n  constraints:\n' +
        '  - {name: similar, films: [tt9000101, tt9000601], titles: [O Farol de Areia, Pequenos Milagres]}\n' +
        '  - {name: no_repeat}\n  - {name: out_of_session}\n---\n',
    )

    const { sessions } = await fixture.ok(listSessions)

    expect(sessions[0]?.constraints).toEqual([
      'parecidos com O Farol de Areia e Pequenos Milagres',
    ])
  })
})

const write = (fixture: Fixture, id: string, text: string) => {
  fixture.docs.write(sessionFile(id), text)
}

const error = async (fixture: Fixture, id: string) =>
  (await fixture.run(readSession(id))).output

describe('the Session file', () => {
  test('the prototype’s format is read as today’s', async () => {
    const fixture = useFixture()
    write(
      fixture,
      '2026-11-20-iara',
      `---
date: 2026-11-20
attendees: [bruno, iara]
rule: {name: default}
---

## Recomendação

1. Vento Norte (tt9000302)
`,
    )

    await fixture.ok(reloadSessions)

    expect(await query(fixture, 'SELECT id, regra FROM sessoes')).toEqual([
      { id: '2026-11-20-iara', regra: 'padrao' },
    ])
    expect(
      await query(fixture, 'SELECT posicao, filme_id FROM sessao_recomendacao'),
    ).toEqual([{ posicao: 1, filme_id: 'tt9000302' }])
    const { sessions } = await fixture.ok(openSessions)
    expect(sessions[0]?.recommendation).toEqual([
      { position: 1, id: 'tt9000302', title: 'Vento Norte' },
    ])
  })

  test('the legacy Regra in an English file is the default one', async () => {
    const fixture = useFixture()
    write(
      fixture,
      'x',
      '---\ndate: 2026-11-20\nattendees: [bruno]\nrule: media-sem-miseria-com-justica\n---\n',
    )

    const session = await fixture.ok(readSession('x'))

    expect(yamlToJson(session.frontmatter.get('rule') ?? null)).toEqual({
      name: 'default',
    })
  })
})

describe('the Session file', () => {
  test('an unknown id, a path, or a missing field is an error', async () => {
    const fixture = useFixture()
    write(
      fixture,
      'sem-regra',
      '---\ndate: 2026-11-20\nattendees: [bruno]\n---\n',
    )

    expect(await error(fixture, 'nada')).toEqual({
      error: {
        code: 'unknown_session',
        message: `não há Sessão 'nada' em ${fixture.docs.located('sessions')}`,
      },
    })
    for (const id of ['', '.', '..', 'a/b', '../x'])
      expect(await error(fixture, id)).toMatchObject({
        error: { code: 'invalid_usage' },
      })
    expect(await error(fixture, 'sem-regra')).toEqual({
      error: {
        code: 'invalid_data',
        message: `${fixture.docs.located(sessionFile('sem-regra'))}: falta o campo regra`,
      },
    })
  })
})

const REDONE =
  '---\ndate: 2026-11-20\nowner: bruno\nattendees: [bruno, iara]\n' +
  "context: {request: '2026-11-19', max_duration: null, moods: [], constraints: []}\n" +
  'rule: {name: default}\n' +
  'recommendation:\n- {position: 1, id: tt9000104, title: As Horas Lentas, new: true}\n' +
  'kept: []\n' +
  "replies:\n- {date: '2026-11-21', addition: algo leve}\n" +
  "redone_on: '2026-11-21'\n" +
  'versions:\n' +
  "- version: 1\n  date: '2026-11-20'\n  attendees: [bruno, iara]\n  context: null\n" +
  '  rule: {name: default}\n' +
  '  recommendation:\n  - {position: 1, id: tt9000102, title: Maré Baixa}\n' +
  '  shown:\n  - {position: 1, id: tt9000102, title: Maré Baixa}\n' +
  "  replies:\n  - {date: '2026-11-20', films: []}\n" +
  "feedback: {recorded_on: '2026-11-22', reactions: []}\n---\n## Recomendação\n"

describe('a redone Session', () => {
  test('is written with its dates as dates, and reads back the same', async () => {
    const fixture = useFixture()
    fixture.docs.write(sessionFile('x'), REDONE)
    const before = await fixture.ok(readSession('x'))

    await fixture.ok(writeSession('x', before.frontmatter, before.body))

    const text = fixture.docs.read(sessionFile('x'))
    for (const line of [
      'redone_on: 2026-11-21',
      '- {date: 2026-11-21, addition: algo leve}',
      '  date: 2026-11-20',
      '  - date: 2026-11-20',
      '  recorded_on: 2026-11-22',
    ])
      expect(text.split('\n')).toContain(line)
    // A request that looks like a date stays text.
    expect(text).toContain("request: '2026-11-19'")
    const after = await fixture.ok(readSession('x'))
    expect(yamlToJson(after.frontmatter)).toEqual(
      yamlToJson(before.frontmatter),
    )
    expect(after.body).toBe(before.body)
  })
})

describe('a redone Session', () => {
  test('its current version is the top of the frontmatter', async () => {
    const fixture = useFixture()
    fixture.docs.write(sessionFile('x'), REDONE)
    const { frontmatter } = await fixture.ok(readSession('x'))

    const current = currentVersion(frontmatter)

    expect(yamlToJson(current)).toEqual({
      version: 2,
      date: '2026-11-21',
      attendees: ['bruno', 'iara'],
      context: {
        request: '2026-11-19',
        max_duration: null,
        moods: [],
        constraints: [],
      },
      rule: { name: 'default' },
      recommendation: [
        { position: 1, id: 'tt9000104', title: 'As Horas Lentas', new: true },
      ],
      kept: [],
      replies: [{ date: '2026-11-21', addition: 'algo leve' }],
    })
    expect(yamlToJson([...onScreen(current)])).toEqual([
      { position: 1, id: 'tt9000104', title: 'As Horas Lentas', new: true },
    ])
    const [first] = frontmatter.get('versions') as YamlMapping[]
    expect(yamlToJson([...onScreen(first as YamlMapping)])).toEqual([
      { position: 1, id: 'tt9000102', title: 'Maré Baixa' },
    ])
    expect(onScreen(new Map())).toEqual([])
    expect(
      yamlToJson(currentVersion(new Map([['date', '2026-11-20']]))),
    ).toMatchObject({
      version: 1,
      date: '2026-11-20',
      recommendation: [],
    })
  })
})

describe('the Feedback’s Fatos in the database', () => {
  test('a reload gives the rows the Feedback wrote', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara', 'teo'] }),
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: 'Vento Norte',
        ratings: ['dono=4', 'iara=9/10'],
        reports: ['teo=gostou'],
        comments: ['iara=lindo demais', 'dono=longo'],
      }),
    )
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'] }),
    )
    await fixture.ok(
      recordFeedback({
        session: other.session.id,
        film: 'Vento Norte',
        reports: ['teo=neutro'],
      }),
    )
    const written = await sessionRows(fixture)
    expect(written['declarados']).toContainEqual(
      expect.objectContaining({
        alvo: 'tt9000302',
        fato_id: 'feedback:787e3cb04697',
      }),
    )
    expect(written['reacoes']?.length).toBeGreaterThan(0)
    expect(
      written['declarados']?.some((r) => (r as { sessao: unknown }).sessao),
    ).toBe(true)

    await fixture.ok(reloadSessions)

    expect(await sessionRows(fixture)).toEqual(written)
  })

  test('a reaction outside the list is invalid data', async () => {
    const fixture = useFixture()
    fixture.docs.write(
      sessionFile('x'),
      '---\ndate: 2026-11-20\nattendees: [bruno]\nrule: {name: default}\nchosen: tt9000302\n' +
        'feedback: {recorded_on: 2026-11-21, reactions: [{person: bruno, kind: report, reaction: amou}]}\n---\n',
    )

    expect((await fixture.run(reloadSessions)).output).toEqual({
      error: {
        code: 'invalid_data',
        message:
          "Sessão x: reação inválida {'person': 'bruno', 'kind': 'report', 'reaction': 'amou'}",
      },
    })
  })
})

// Tonight

// Hoje é este (#398): once every Presente has voted, the Cartaz suggests the
// first film of the group order with its Motivo; before that, only a Dono
// who asks sees it (`waiting`), from the Votos so far or, with none, the
// current order. A Dono among the Presentes confirms it, which records it
// in the Session and closes the Votos.

const vote = (
  fixture: Fixture,
  session: string,
  person: string,
  order: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
): Promise<CastVotes> =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: [
        ...order.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
    }),
  )

const redo = (fixture: Fixture, session: string, keep: readonly string[]) =>
  fixture.ok(
    recommendSession({
      session,
      attendees: ['dono', 'iara'],
      keep: [keep.join(',')],
    }),
  )

describe('Hoje é este', () => {
  test('before any Voto, the suggestion is the current order’s first film', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)

    const model = await fixture.ok(billboardModel({ session: id }))
    expect(await fixture.ok(sessionTonight(id))).toEqual({
      film: f[0],
      title: model.films[0]!.title,
      confirmed: false,
      waiting: [owner, 'iara'],
      allYes: [],
    })
    expect(model.tonight).toMatchObject({
      film: f[0],
      confirmed: false,
      waiting: [owner, 'iara'],
    })
  })

  test('with Votos so far, the film with the most yes waits for the others; a tie by the screen (#1529)', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)

    await vote(fixture, id, 'iara', [f[2]!, f[0]!])

    expect(await fixture.ok(sessionTonight(id))).toEqual({
      film: f[0],
      title: expect.any(String),
      confirmed: false,
      waiting: [owner],
      allYes: [],
    })
  })

  test('a film nobody voted yes to is never the suggestion (#1075)', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    // The first film of the screen has no Voto.
    await vote(fixture, id, 'iara', [f[2]!])

    expect((await fixture.ok(sessionTonight(id)))?.film).toBe(f[2])
  })

  test('a film everyone said yes to is the match: tonight’s film, confirmed by the Votos (#1511)', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[3]!, f[1]!])
    const out = await vote(fixture, id, owner, [f[2]!, f[3]!])

    // f[2] and f[1] have one yes each, f[0] none: f[3] has everyone's.
    expect(out.match?.film).toBe(f[3])
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[3],
      confirmed: true,
      match: true,
      allYes: [],
    })
  })

  test('with Votos and no yes left on the screen, there is no suggestion', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await vote(fixture, id, 'iara', [], [f[0]!])

    expect(await fixture.ok(sessionTonight(id))).toBeNull()
  })

  test('once everyone voted, the film with the most yes, with its Motivo', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const [a, b, c, d, e] = f as [string, string, string, string, string]
    await vote(fixture, id, 'iara', [c, a, b, d])
    // A shared yes would be the match (#1511): the Dono only swaps e.
    const out = await vote(fixture, id, owner, [], [e])
    await redo(fixture, id, out.keep)

    // No Ordem moves the films (#1529): a, b, c and d tie, and a is first.
    const model = await fixture.ok(billboardModel({ session: id }))
    const section = model.sections.find((s) => s.films.includes(a))!
    expect(model.films[0]!.id).toBe(a)
    expect(model.tonight).toEqual({
      film: a,
      title: model.films[0]!.title,
      reason: section.kind === 'other' ? null : section.title,
      confirmed: false,
      waiting: [],
      allYes: [],
    })
  })

  test('off the films shown, it keeps the screen’s title and has no Motivo', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f.slice(0, 4))
    await vote(fixture, id, owner, [], [f[4]!])
    const { title } = (await fixture.ok(sessionTonight(id)))!

    const model = await fixture.ok(
      billboardModel({ session: id, shown: [f[1]!] }),
    )
    expect(model.tonight).toEqual({
      film: f[0],
      title,
      reason: null,
      confirmed: false,
      waiting: [],
      allYes: [],
    })
  })

  test('the Motivo names only whoever looks', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)
    await vote(fixture, id, owner, f)

    const iaras = await fixture.ok(
      billboardModel({ session: id, viewers: ['iara'] }),
      undefined,
      { owner: 'iara' },
    )
    const everyones = await fixture.ok(billboardModel({ session: id }))
    // Iara's own sheet says why she would like it, never that the Dono does.
    expect(everyones.tonight?.reason).toBe(
      'Porque você e Iara gostam de Rui Tavares',
    )
    expect(iaras.tonight).toMatchObject({
      film: everyones.tonight?.film,
      reason: 'Porque você gosta de Rui Tavares',
    })
  })

  test('a Dono among the Presentes confirms it, and the Votos close', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)

    const confirmed = await fixture.ok(
      confirmTonight({ session: id, film: f[1]! }),
      undefined,
      { owner },
    )

    expect(confirmed).toMatchObject({ film: f[1], session: { id } })
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[1],
      confirmed: true,
      waiting: [owner],
    })
    const { sessions } = await fixture.ok(listSessions)
    expect(sessions.find((s) => s.id === id)).toMatchObject({
      open: true,
      tonight: f[1],
    })
    const refused = await fixture.run(
      castVotes({
        session: id,
        person: owner,
        version: 1,
        votes: [{ film: f[0]!, vote: 'yes' }],
      }),
    )
    expect(refused.output).toMatchObject({
      error: { code: 'closed_session', reason: 'votes_closed' },
    })
  })

  test('a redo keeps the confirmed film', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)
    await fixture.ok(confirmTonight({ session: id, film: f[2]! }), undefined, {
      owner,
    })

    await redo(fixture, id, f.slice(1))

    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[2],
      confirmed: true,
    })
  })

  test('only a Dono among the Presentes confirms', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    for (const owner of ['iara', undefined]) {
      const refused = await fixture.run(
        confirmTonight({ session: id, film: f[0]! }),
        undefined,
        owner === undefined ? {} : { owner },
      )
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'not_attending' },
      })
    }
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      confirmed: false,
    })
  })

  test('a film a no took out cannot be confirmed', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[1]!], [f[0]!])

    const refused = await fixture.run(
      confirmTonight({ session: id, film: f[0]! }),
      undefined,
      { owner },
    )

    expect(refused.output).toMatchObject({ error: { code: 'invalid_usage' } })
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[1],
      confirmed: false,
    })
  })
})

// Today

// Today's open Session (#548): a new Session offers to continue the one the
// Dono already has open today instead.

/** "dono" is Bruno in the fixture. */
const AS_BRUNO = { owner: 'bruno' }

describe('openSessionOfToday', () => {
  test('gives the latest open Session of today the Dono is in', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_BRUNO,
    )
    const later = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
      undefined,
      AS_BRUNO,
    )

    const today = await fixture.ok(openSessionOfToday, undefined, AS_BRUNO)

    expect(today).toEqual({
      id: later.session.id,
      attendees: ['bruno', 'teo'],
      openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
    })
  })

  test('is null for a Dono who is not among the Presentes', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_BRUNO,
    )

    expect(
      await fixture.ok(openSessionOfToday, undefined, { owner: 'vera' }),
    ).toBeNull()
  })

  test('is null once the Session was told', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_BRUNO,
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: opened.films[0]!.id,
        ratings: ['bruno=4', 'iara=4'],
      }),
      undefined,
      AS_BRUNO,
    )

    expect(await fixture.ok(openSessionOfToday, undefined, AS_BRUNO)).toBeNull()
  })
})

// Prepare

// Pedir filme's Resumo prepares the Recomendação (#1583): a dry run that
// writes nothing, whose list the open of the same request on the same data
// takes instead of computing another.

/** One engine for the whole test, as the app keeps one. */
const engineOf = (fixture: Fixture): Engine => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return engine
}

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

const sessionsIn = (fixture: Fixture) =>
  fixture.docs.list('sessions').filter((f) => f.endsWith('.md'))

/** A Clima the config gains after the dry run: a list computed after it
 * asks for the Clima; the prepared one, computed without it, does not. */
const addMood = (fixture: Fixture) =>
  appendFileSync(
    join(fixture.config, 'moods.toml'),
    '\n[novo]\npopularity = "known"\n',
  )

const request = {
  attendees: ['dono', 'iara'],
  request: 'algo leve',
  moods: ['novo'],
}

const filmIds = (r: { films: ReadonlyArray<{ id: string }> }) =>
  r.films.map((f) => f.id)

describe('preparing the Recomendação of a new Session', () => {
  test('writes no Session', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)

    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

    expect(sessionsIn(fixture)).toEqual([])
  })

  test('the open of the same request takes the prepared list', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))
    addMood(fixture)

    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )
    const fresh = valueOf(
      await engineOf(fixture).run(recommendSession(request), {
        owner: 'bruno',
      }),
    )

    // Computed before the Clima existed: not computed again.
    expect(opened.moods).not.toContain('novo')
    expect(fresh.moods).toContain('novo')
    expect(sessionsIn(fixture)).toEqual(['sessions/2026-11-20-iara.md'])
  })

  test('the open gets the same list and Aposta as the dry run', async () => {
    const fixture = useFixture()
    const plain = valueOf(
      await engineOf(fixture).run(recommendSession(request), {
        owner: 'bruno',
      }),
    )
    const other = useFixture()
    const engine = engineOf(other)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )

    expect(filmIds(opened)).toEqual(filmIds(plain))
    expect(opened.films.filter((f) => f.bet).map((f) => f.id)).toEqual(
      plain.films.filter((f) => f.bet).map((f) => f.id),
    )
    expect(opened.session.id).toBe(plain.session.id)
  })

  test('an open that does not wait for the dry run joins it', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)

    const [prepared, opened] = await Promise.all([
      engine.run(prepareSession(request), { owner: 'bruno' }),
      engine.run(recommendSession(request), { owner: 'bruno' }),
    ])

    expect(valueOf(prepared).films).toBe(valueOf(opened).films.length)
    expect(sessionsIn(fixture)).toEqual(['sessions/2026-11-20-iara.md'])
  })

  test('another request computes its own list', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))
    addMood(fixture)

    const opened = valueOf(
      await engine.run(
        recommendSession({ ...request, request: 'algo leve hoje' }),
        { owner: 'bruno' },
      ),
    )

    expect(opened.moods).toContain('novo')
  })

  test('a write after the dry run computes the list again', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const prepared = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )
    const film = prepared.films[0]!.id
    const other = useFixture()
    const again = engineOf(other)
    valueOf(await again.run(prepareSession(request), { owner: 'bruno' }))

    valueOf(
      await again.run(personSeen({ person: 'iara', film }), {
        owner: 'bruno',
      }),
    )
    const opened = valueOf(
      await again.run(recommendSession(request), { owner: 'bruno' }),
    )

    expect(filmIds(opened)).not.toContain(film)
  })

  test('a Session already open is not prepared', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )

    const outcome = await engine.run(
      prepareSession({ ...request, session: opened.session.id }),
      { owner: 'bruno' },
    )

    expect(outcome.exitCode).not.toBe(0)
  })
})

// Surprise

// Surpreenda-me (#652): a Dono among the Presentes gets one film drawn from
// the open Session's current list, after the Votos, the Trocados and the Já
// vi. The draw is seeded by the Session, its version and the films already
// drawn (`after`), so the same question gives the same film and nothing is
// stored; "Outro" sends the drawn films back and never repeats one.

const draw = (
  fixture: Fixture,
  owner: string,
  session: string,
  after: ReadonlyArray<string> = [],
): Promise<SurpriseDraw | null> =>
  fixture.ok(surpriseDraw({ session, after }), undefined, { owner })

/** Draws with "Outro" until nothing is left: the films, in draw order. */
const drawAll = async (fixture: Fixture, owner: string, session: string) => {
  const drawn: string[] = []
  for (;;) {
    const out = await draw(fixture, owner, session, drawn)
    if (out === null) return drawn
    drawn.push(out.film)
  }
}

describe('Surpreenda-me', () => {
  test('the same Session and drawn films give the same film, one of the list', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const model = await fixture.ok(billboardModel({ session: id }))

    const first = (await draw(fixture, owner, id))!
    const again = (await draw(fixture, owner, id))!

    expect(again).toEqual(first)
    expect(f).toContain(first.film)
    expect(first.title).toBe(
      model.films.find((film) => film.id === first.film)!.title,
    )
    expect(first.left).toBe(f.length - 1)
  })

  test('“Outro” never repeats a drawn film, until the list is done', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)

    const drawn = await drawAll(fixture, owner, id)

    expect(drawn).toHaveLength(f.length)
    expect([...drawn].sort()).toEqual([...f].sort())
  })

  test('a film a no or a Já vi took out is never drawn', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await fixture.ok(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[0]!, vote: 'no' }],
        seen: [{ film: f[1]!, reaction: 'like' }],
      }),
    )

    const drawn = await drawAll(fixture, owner, id)

    expect([...drawn].sort()).toEqual(f.slice(2).sort())
  })

  test('the list’s first film comes up more often than its last', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const [top, bottom] = [f[0]!, f.at(-1)!]
    // Each film of the middle drawn first is a different seed; weighted
    // 1/position, the first film wins about a third of them, the last
    // rarely any.
    const next = await Promise.all(
      f
        .slice(1, -1)
        .map(async (seed) => (await draw(fixture, owner, id, [seed]))!.film),
    )

    const count = (film: string) => next.filter((n) => n === film).length
    expect(count(top)).toBeGreaterThan(count(bottom))
  })

  test('accepting it is the Hoje é este confirm', async () => {
    const fixture = useFixture()
    const { id, owner } = await open(fixture)
    const { film } = (await draw(fixture, owner, id))!

    await fixture.ok(confirmTonight({ session: id, film }), undefined, {
      owner,
    })

    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film,
      confirmed: true,
    })
  })

  test('only a Dono among the Presentes draws', async () => {
    const fixture = useFixture()
    const { id } = await open(fixture)

    for (const owner of ['iara', undefined]) {
      const refused = await fixture.run(
        surpriseDraw({ session: id, after: [] }),
        undefined,
        owner === undefined ? {} : { owner },
      )
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'not_attending' },
      })
    }
  })

  test('a told Session draws nothing', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await fixture.ok(recordFeedback({ session: id, film: f[0]! }), undefined, {
      owner,
    })

    const refused = await fixture.run(
      surpriseDraw({ session: id, after: [] }),
      undefined,
      { owner },
    )

    expect(refused.output).toMatchObject({
      error: { code: 'closed_session' },
    })
  })
})

// Stale

// Como foi? (#546): an open Session of the logged-in Dono whose current
// version is from before today is stale, and the home asks how it went.

const YESTERDAY = { FILMES_HOJE: '2026-11-19' }

const staleOpen = async (
  fixture: Fixture,
  attendees: string[],
  vars?: Record<string, string>,
) => (await fixture.ok(recommendSession({ attendees }), vars)).session.id

const stale = (fixture: Fixture, owner?: string) =>
  fixture.ok(staleSessions, undefined, owner === undefined ? {} : { owner })

describe('staleSessions', () => {
  test('lists her open Sessions whose last version is before today', async () => {
    const fixture = useFixture()
    const old = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
    await staleOpen(fixture, ['dono', 'teo'])

    expect(await stale(fixture, 'bruno')).toEqual({
      sessions: [
        {
          id: old,
          date: '2026-11-19',
          attendees: ['bruno', 'iara'],
          tonight: null,
        },
      ],
    })
  })

  test('a Session redone today is not stale', async () => {
    const fixture = useFixture()
    const id = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], session: id }),
    )

    expect(await stale(fixture, 'bruno')).toEqual({ sessions: [] })
  })

  test('nor one with Feedback, nor one she was not in', async () => {
    const fixture = useFixture()
    const told = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
    await fixture.ok(recordFeedback({ session: told, film: null }), YESTERDAY)
    await staleOpen(fixture, ['dono', 'teo'], YESTERDAY)

    expect(await stale(fixture, 'vera')).toEqual({ sessions: [] })
    expect(await stale(fixture)).toEqual({ sessions: [] })
    expect((await stale(fixture, 'bruno')).sessions.map((s) => s.id)).toEqual([
      '2026-11-19-teo',
    ])
  })

  test('names the film confirmed for tonight', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
      YESTERDAY,
    )
    const film = out.films[0]!
    await fixture.ok(
      confirmTonight({ session: out.session.id, film: film.id }),
      YESTERDAY,
      { owner: 'bruno' },
    )

    const [session] = (await stale(fixture, 'bruno')).sessions
    expect(session?.tonight).toEqual({ film: film.id, title: film.title })
  })
})

// Warnings

// The Recomendação's warnings on the Cartaz (#550, map #454): the version of
// the Session keeps the warnings of its Recomendação and the Cartaz shows
// them in its top strip, so a Veto the request lifted (#436), a Clima
// outside the vocabulary, a Clima of popularity in "só" or "nada de" and a
// source without its key no longer reach only the chat. The kept films that
// left and a short Parecido have their own place (`dropped`, the Falta).

const LIFTED =
  'Lopo tem o Veto "nunca vê romance", mas o pedido é romântico: o Veto não vale nesta Recomendação'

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

const warningsRecommend = (
  fixture: Fixture,
  request: RecommendSessionRequest,
) => fixture.ok(recommendSession(request))

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const cartazWarnings = async (fixture: Fixture, session: string) =>
  (await fixture.ok(billboard({ session }))).billboard.warnings ?? []

test('a Session whose request contradicts a Veto says so on the Cartaz', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)

  const out = await warningsRecommend(fixture, {
    attendees: ['dono', 'lopo'],
    moods: ['romântico'],
  })

  expect(front(fixture, out.session.id)['warnings']).toContain(LIFTED)
  expect(await cartazWarnings(fixture, out.session.id)).toContain(LIFTED)
})

test('a redo moves the warnings to the earlier version and keeps its own', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)
  const first = await warningsRecommend(fixture, {
    attendees: ['dono', 'lopo'],
    moods: ['romântico'],
  })
  const id = first.session.id

  await warningsRecommend(fixture, { attendees: ['dono', 'lopo'], session: id })

  const redone = front(fixture, id)
  expect(redone['versions'][0]['warnings']).toContain(LIFTED)
  expect(redone['warnings'] ?? []).not.toContain(LIFTED)
  expect(await cartazWarnings(fixture, id)).not.toContain(LIFTED)
})

test('each warning shows once, and Climas of popularity or outside the vocabulary are among them', async () => {
  const fixture = useFixture()

  const out = await warningsRecommend(fixture, {
    attendees: ['dono'],
    moods: ['inventado'],
    onlyMoods: ['inventado', 'conhecido'],
    noMoods: ['desconhecido'],
  })

  const said = out.warnings.filter((w) => w.startsWith("o Clima 'inventado'"))
  expect(said.length).toBeGreaterThan(1)
  const shown = await cartazWarnings(fixture, out.session.id)
  const unknown = shown.filter((w) => w.startsWith("o Clima 'inventado'"))
  expect(unknown).toHaveLength(1)
  expect(shown).toContain(
    "o Clima 'conhecido' só puxa a ordem e não tira filme.",
  )
  expect(shown.some((w) => w.includes("'desconhecido'"))).toBe(true)
  expect(new Set(shown).size).toBe(shown.length)
})

test('a short Parecido stays in the Falta, not among the warnings', async () => {
  const fixture = useFixture()

  const out = await warningsRecommend(fixture, {
    attendees: ['dono'],
    similar: ['tt9006701'],
    maxDuration: 90,
    count: 10,
  })

  expect(out.warnings).toContain(
    'só 4 parecidos com Escrever Cartas passaram nas Restrições',
  )
  const shown = await cartazWarnings(fixture, out.session.id)
  expect(shown.join(' ')).not.toContain('parecido')
})

test('a source without its key is a warning on the Cartaz', async () => {
  const fixture = useFixture()

  const out = await warningsRecommend(fixture, { attendees: ['dono'] })

  expect(await cartazWarnings(fixture, out.session.id)).toContain(
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse',
  )
})

test('with nothing to warn, the version stores no warnings', async () => {
  const fixture = useFixture()
  const keyed = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  const out = await fixture.ok(recommendSession({ attendees: ['dono'] }), keyed)

  expect(out.warnings).toEqual([])
  expect(front(fixture, out.session.id)).not.toHaveProperty('warnings')
  expect(await cartazWarnings(fixture, out.session.id)).toEqual([])
})

test('a kept film that left is in dropped, not among the warnings', async () => {
  const fixture = useFixture()
  const first = await warningsRecommend(fixture, { attendees: ['dono'] })
  const film = first.films[0]!
  await fixture.ok(
    personVeto({ person: 'dono', text: 'esse não', target: film.id }),
  )

  const redo = await warningsRecommend(fixture, {
    attendees: ['dono'],
    session: first.session.id,
    keep: [first.films.map((f) => f.id).join(',')],
  })

  expect(redo.warnings.join(' ')).toContain(' saiu: Veto de ')
  const shown = await cartazWarnings(fixture, first.session.id)
  expect(shown.join(' ')).not.toContain(' saiu: ')
})

// Nominate

const OWNER = { owner: 'bruno' }

/** An open Session of Bruno and Iara with 3 films, and 3 films that pass
 * for them but are not on it. */
const openWithOthers = async (fixture: ReturnType<typeof useFixture>) => {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
    undefined,
    OWNER,
  )
  const wider = await fixture.ok(
    // A film they saw would not pass the Session's "Só filmes que ninguém
    // viu", on by default (#996).
    recommend({ attendees: ['bruno', 'iara'], count: 12, unseen: true }),
  )
  const shown = new Set(opened.films.map((f) => f.id))
  const others = wider.films.filter((f) => !shown.has(f.id))
  return { opened, session: opened.session.id, others }
}

test('a nominated film that passes enters right after the Mantidos with its line', async () => {
  const fixture = useFixture()
  const { opened, session, others } = await openWithOthers(fixture)
  const film = others[0]!

  const redone = await fixture.ok(
    nominateFilm({ session, person: 'iara', film: film.id }),
    undefined,
    OWNER,
  )

  expect(redone.session).toMatchObject({ id: session, version: 2 })
  expect(redone.films.map((f) => f.id)).toEqual([
    ...opened.films.map((f) => f.id),
    film.id,
  ])
  const entered = redone.films[3]!
  expect(entered).toMatchObject({ position: 4, nominatedBy: ['iara'] })
  expect(entered.filmLines).toContainEqual(
    expect.objectContaining({ text: 'indicado por Iara' }),
  )
  expect(redone.dropped).toEqual([])
  const billboard = await fixture.ok(billboardModel({ session }))
  expect(billboard.films.find((f) => f.id === film.id)).toMatchObject({
    nomination: 'indicado por Iara',
  })
})

test('the Cartaz names whoever looks as "você" on her own Indicação (#935)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!.id
  await fixture.ok(
    nominateFilm({ session, person: 'iara', film }),
    undefined,
    OWNER,
  )

  const nominated = (billboard: { films: ReadonlyArray<{ id: string }> }) =>
    billboard.films.find((f) => f.id === film)
  const hers = await fixture.ok(billboardModel({ session }), undefined, {
    owner: 'iara',
  })
  expect(nominated(hers)).toMatchObject({ nomination: 'indicado por você' })
  const his = await fixture.ok(billboardModel({ session }), undefined, OWNER)
  expect(nominated(his)).toMatchObject({ nomination: 'indicado por Iara' })
})

test('a nominated film blocked by a Veto is refused with the reason, and nothing changes', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!
  await fixture.ok(
    personVeto({ person: 'iara', target: film.id, text: 'não vejo este' }),
  )

  const refused = await fixture.run(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: {
      code: 'invalid_usage',
      message: `${film.title}: Iara vetou este filme`,
    },
  })
  const { frontmatter } = await fixture.ok(readSession(session))
  expect(sessionVersions(frontmatter)).toHaveLength(1)
})

test('a second nomination by the same Presente replaces the first', async () => {
  const fixture = useFixture()
  const { opened, session, others } = await openWithOthers(fixture)
  const [first, second] = others

  await fixture.ok(
    nominateFilm({ session, person: 'iara', film: first!.id }),
    undefined,
    OWNER,
  )
  const redone = await fixture.ok(
    nominateFilm({ session, person: 'iara', film: second!.id }),
    undefined,
    OWNER,
  )

  expect(redone.films.map((f) => f.id)).toEqual([
    ...opened.films.map((f) => f.id),
    first!.id,
    second!.id,
  ])
  expect(redone.films[3]).not.toHaveProperty('nominatedBy')
  expect(redone.films[4]).toMatchObject({ nominatedBy: ['iara'] })
})

test('a film already on the list only gets the line', async () => {
  const fixture = useFixture()
  const { opened, session } = await openWithOthers(fixture)
  const film = opened.films[1]!

  const redone = await fixture.ok(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(redone.films.map((f) => f.id)).toEqual(opened.films.map((f) => f.id))
  expect(redone.films[1]).toMatchObject({ nominatedBy: ['bruno'] })
})

test('only a Presente nominates', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)

  const outsider = await fixture.run(
    nominateFilm({ session, person: 'vera', film: others[0]!.id }),
    undefined,
    OWNER,
  )

  expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('the nomination carries over to the next redo of the Session', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!
  const nominated = await fixture.ok(
    nominateFilm({ session, person: 'iara', film: film.id }),
    undefined,
    OWNER,
  )

  const redone = await fixture.ok(
    recommendSession({
      session,
      attendees: ['bruno', 'iara'],
      keep: nominated.films.slice(1).map((f) => f.id),
    }),
    undefined,
    OWNER,
  )

  expect(redone.films.find((f) => f.id === film.id)).toMatchObject({
    nominatedBy: ['iara'],
  })
})

test('a Veto on someone of the film names its target, not its text (#1077)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const details = await fixture.ok(
    filmDetails({ films: others.map((f) => f.id) }),
  )
  const index = details.findIndex((d) => d.crew.director.length > 0)
  const film = others[index]!
  const director = details[index]!.crew.director[0]!
  await fixture.ok(
    personVeto({ person: 'iara', target: director.id, text: 'odeio esse' }),
  )

  const refused = await fixture.run(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: {
      reason: 'nomination_refused',
      message: `${film.title}: Veto de Iara a ${director.name}`,
    },
  })
})

test('a film a Presente saw names who saw it, not the Restrição (#1077)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const film = others[0]!
  await fixture.ok(personSeen({ person: 'iara', film: film.id }))

  const refused = await fixture.run(
    nominateFilm({ session, person: 'bruno', film: film.id }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: { message: `${film.title}: Iara já viu` },
  })
})

test('a film under the IMDb votes says the minimum, not its votes again (#1458)', async () => {
  const fixture = useFixture()
  const { session } = await openWithOthers(fixture)

  const refused = await fixture.run(
    // 600 votes on the IMDb, under the 1.000 of the minimum.
    nominateFilm({ session, person: 'bruno', film: 'tt9000106' }),
    undefined,
    OWNER,
  )

  expect(refused.output).toMatchObject({
    error: {
      message: 'Curta da Madrugada: poucos votos no IMDb (o mínimo é 1.000)',
    },
  })
})

test('the check says which films of a search would not enter, writing nothing (#1077)', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)
  const [passes, vetoed, seen] = others
  await fixture.ok(
    personVeto({ person: 'iara', target: vetoed!.id, text: 'não vejo este' }),
  )
  await fixture.ok(personSeen({ person: 'bruno', film: seen!.id }))

  const checked = await fixture.ok(
    nominationCheck({
      session,
      person: 'iara',
      films: [passes!.id, vetoed!.id, seen!.id],
    }),
    undefined,
    OWNER,
  )

  expect(checked.refusals).toEqual([
    {
      id: vetoed!.id,
      why: 'Iara vetou este filme',
      reason: `${vetoed!.title}: Iara vetou este filme`,
    },
    {
      id: seen!.id,
      why: 'Bruno já viu',
      reason: `${seen!.title}: Bruno já viu`,
    },
  ])
  const { frontmatter } = await fixture.ok(readSession(session))
  expect(sessionVersions(frontmatter)).toHaveLength(1)
})

test('only a Presente checks', async () => {
  const fixture = useFixture()
  const { session, others } = await openWithOthers(fixture)

  const outsider = await fixture.run(
    nominationCheck({ session, person: 'vera', films: [others[0]!.id] }),
    undefined,
    OWNER,
  )

  expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

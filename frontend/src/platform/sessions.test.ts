import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  recommendSession,
  REQUEST_READING_MAX_LENGTH,
  type ErrorCode,
  type Outcome,
} from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  parseSessionRequest,
  type SessionRequestForm,
} from '#/content/session-request'
import {
  newSessionDraft,
  repeatDraft,
  requestOptions,
  sessionList,
  sessionPage,
  sessionPrepareAction,
  sessionRequestAction,
  sessionsFromEngine,
  type Invite,
  type SessionItem,
  type Sessions,
} from './sessions'
import { Notes } from './notes'
import { peopleFromEngine } from './people'

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const ORIGIN = 'http://localhost'

const failure = (code: ErrorCode, message = `mensagem de ${code}`) =>
  ({ exitCode: 1, output: { error: { code, message } } }) as Outcome<never>

const SESSION: SessionItem = {
  id: '2026-11-20-iara',
  date: '2026-11-20',
  request: null,
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
  ],
  recommendation: [{ position: 1, id: 'tt9000101', title: 'O Farol de Areia' }],
  open: true,
  chosen: null,
  moods: [],
  constraints: [],
  version: 1,
  toTell: true,
  additions: [],
}

/** Sessions that answer from fixed outcomes, and remember what they were
 * asked to open. */
function fake(
  outcomes: {
    list?: Outcome<SessionItem[]>
    open?: Outcome<{ id: string; warnings: string[] }>
  } = {},
) {
  const open = vi.fn<Sessions['open']>(
    async () =>
      outcomes.open ?? {
        exitCode: 0,
        output: { id: '2026-11-20-iara', warnings: [] },
      },
  )
  const prepare = vi.fn<NonNullable<Sessions['prepare']>>(async () => ({
    exitCode: 0,
    output: { films: 5 },
  }))
  const sessions: Sessions = {
    list: async () => outcomes.list ?? { exitCode: 0, output: [SESSION] },
    options: async () => failure('missing_database'),
    presets: async () => failure('missing_database'),
    open,
    prepare,
    read: async () => failure('missing_database'),
  }
  return { sessions, open, prepare }
}

const form = (fields: [string, string][]) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return body
}

const post = (fields: [string, string][], origin: string | null = ORIGIN) =>
  new Request(`${ORIGIN}/sessoes/nova/enviar`, {
    method: 'POST',
    body: form(fields),
    headers: origin === null ? {} : { origin },
  })

const BASIC: [string, string][] = [
  ['presentes', 'bruno'],
  ['presentes', 'iara'],
]

/** `parseSessionRequest` of the basic form plus `fields`. */
const parse = (fields: [string, string][]) =>
  parseSessionRequest(form([...BASIC, ...fields]))

describe('parseSessionRequest', () => {
  it('asks for no Série na ordem in its default mode, nor for a mode it does not offer', () => {
    expect(parse([['serie', 'anterior']])).toEqual(parse([]))
    expect(parse([['serie', 'sempre']])).toEqual(parse([]))
    expect(parse([['serie', 'tanto-faz']])).toMatchObject({
      ok: { seriesOrder: 'off' },
    })
  })
})

describe('parseSessionRequest, the Restrições', () => {
  it('keeps the saga and credit filters when submitting the request', () => {
    expect(
      parse([
        ['saga', 'Q1'],
        ['sem-compositor', 'Q2'],
        ['estudio', 'Q3'],
      ]),
    ).toMatchObject({
      ok: {
        filters: {
          include: { sagas: ['Q1'], studios: ['Q3'] },
          exclude: { composers: ['Q2'] },
        },
      },
    })
  })

  it('reads every Restrição into the engine’s request', () => {
    expect(
      parse([
        ['regra', 'de'],
        ['de', 'iara'],
        ['climas', 'leve'],
        ['climas', 'pra rir'],
        ['quantos', '4'],
        ['pedido', ' eu e a Iara '],
        ['duracao', '110'],
        ['duracao-min', '80'],
        ['desde', '1990'],
        ['ate', '2010'],
        ['idioma', 'pt'],
        ['crianca', '0'],
        ['gatilhos', 'animal morre, , aranhas'],
        ['parecido', 'tt9000101, tt9000601'],
        ['sem-ja-visto', 'sim'],
        ['sem-lento', 'sim'],
        ['sem-violencia', 'sim'],
        ['sem-tristeza', 'sim'],
        ['so-das-listas', 'sim'],
        ['sem-climas', 'assustador, '],
        ['nota-minima', '7.5'],
        ['votos-minimos', '50000'],
        ['serie', 'todos'],
      ]),
    ).toEqual({
      ok: {
        attendees: ['bruno', 'iara'],
        rule: 'by',
        by: 'iara',
        moods: ['leve', 'pra rir'],
        count: 4,
        request: 'eu e a Iara',
        maxDuration: 110,
        minDuration: 80,
        since: 1990,
        until: 2010,
        language: 'pt',
        child: 0,
        triggers: ['animal morre', 'aranhas'],
        similar: ['tt9000101', 'tt9000601'],
        unseen: true,
        noSlow: true,
        noViolence: true,
        noSad: true,
        noMoods: ['assustador'],
        minRating: 7.5,
        minVotes: 50000,
        watchlistOnly: true,
        seriesOrder: 'all',
      } satisfies SessionRequestForm,
    })
  })
})

describe('parseSessionRequest, “Só filmes que ninguém viu” (#996)', () => {
  it('is off when the form showed the chip unchecked, and left to the engine’s default otherwise', () => {
    expect(parse([['sem-ja-visto-campo', 'sim']])).toMatchObject({
      ok: { unseen: false },
    })
    expect(
      parse([
        ['sem-ja-visto-campo', 'sim'],
        ['sem-ja-visto', 'sim'],
      ]),
    ).not.toHaveProperty('ok.unseen')
    expect(parse([])).not.toHaveProperty('ok.unseen')
  })

  it('reads the two-way choice of the Filtros (#1294): an empty one is off', () => {
    expect(
      parse([
        ['sem-ja-visto-campo', 'sim'],
        ['sem-ja-visto', ''],
      ]),
    ).toMatchObject({ ok: { unseen: false } })
  })
})

describe('parseSessionRequest, the plain form’s three-way seats (#1294)', () => {
  it('reads a filter’s seat over its two fields, and the Programa’s Clima seats', () => {
    const parsed = parse([
      ['genero~Drama', 'sem'],
      ['genero~Comedy', 'so'],
      ['so-climas~leve', 'so'],
      ['so-climas~tenso', ''],
      ['climas~sombrio', 'so'],
      ['climas~assustador', 'sem'],
    ])
    expect(parsed).toMatchObject({
      ok: {
        moods: expect.arrayContaining(['sombrio', 'leve']),
        onlyMoods: ['leve'],
        noMoods: ['assustador'],
        filters: {
          include: { genres: ['Comedy'] },
          exclude: { genres: ['Drama'] },
        },
      },
    })
  })
})

describe('parseSessionRequest, the Com field (#650)', () => {
  it('takes the people chosen, by QID, once each', () => {
    expect(parse([['com', 'Q9000001, Q9000002,Q9000001']])).toEqual({
      ok: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: [],
        withPeople: ['Q9000001', 'Q9000002'],
      },
    })
  })
})

describe('parseSessionRequest, the tag picker (#588)', () => {
  it('pulls every chip and keeps only the films of the "só" ones', () => {
    expect(
      parse([
        ['tags', 'heist'],
        ['tags', 'time loop'],
        ['so-tags', 'time loop'],
        ['tags', 'heist'],
      ]),
    ).toEqual({
      ok: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: [],
        tags: ['heist', 'time loop'],
        onlyTags: ['time loop'],
      },
    })
  })
})

describe('parseSessionRequest, the Nada de chips (#346)', () => {
  it('takes each Clima checked under Nada de, once', () => {
    expect(
      parse([
        ['sem-climas', 'assustador'],
        ['sem-climas', 'tenso'],
        ['sem-climas', 'assustador'],
      ]),
    ).toEqual({
      ok: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: [],
        noMoods: ['assustador', 'tenso'],
      },
    })
  })
})

describe('parseSessionRequest, the Só de chips (#444)', () => {
  it('takes each Clima checked under Só de, and it pulls the order too', () => {
    expect(
      parse([
        ['climas', 'sombrio'],
        ['so-climas', 'assustador'],
        ['so-climas', 'sombrio'],
      ]),
    ).toEqual({
      ok: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: ['sombrio', 'assustador'],
        onlyMoods: ['assustador', 'sombrio'],
      },
    })
  })
})

describe('parseSessionRequest, on what is missing or wrong', () => {
  it('leaves out what was not asked', () => {
    expect(
      parse([
        ['regra', 'media'],
        ['de', ''],
      ]),
    ).toEqual({
      ok: { attendees: ['bruno', 'iara'], rule: 'average', moods: [] },
    })
  })

  it.each<[string, [string, string][]]>([
    ['presentes', []],
    ['de', [...BASIC, ['regra', 'de']]],
    ['de', [...BASIC, ['regra', 'de'], ['de', 'quim']]],
    ['quantos', [...BASIC, ['quantos', '0']]],
    ['quantos', [...BASIC, ['quantos', '2,5']]],
    ['duracao', [...BASIC, ['duracao', '-3']]],
    ['duracao-min', [...BASIC, ['duracao-min', '0']]],
    ['anos', [...BASIC, ['desde', '2010'], ['ate', '1990']]],
    ['anos', [...BASIC, ['desde', '90']]],
    ['crianca', [...BASIC, ['crianca', '18']]],
    ['parecido', [...BASIC, ['parecido', 'Casa Cheia']]],
    ['com', [...BASIC, ['com', 'Kubrick']]],
    ['nota', [...BASIC, ['nota-minima', '8.3']]],
    ['nota', [...BASIC, ['nota-minima', '6']]],
    ['votos', [...BASIC, ['votos-minimos', '500']]],
  ])('refuses %s', (refused, fields) => {
    expect(parseSessionRequest(form(fields))).toEqual({ refused })
  })
})

/** `sessionRequestAction` as `owner` (Bruno by default). */
const act = (
  request: Request,
  sessions: Sessions,
  owner: typeof BRUNO | null = BRUNO,
  notes = new Notes(),
) => sessionRequestAction(request, owner, sessions, notes, ORIGIN)

describe('sessionRequestAction', () => {
  it('opens the Session as the logged-in Dono and goes to its page', async () => {
    const { sessions, open } = fake()
    const response = await act(post([...BASIC, ['sem-lento', 'sim']]), sessions)
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(
      '/sessoes/2026-11-20-iara?feito=aberta',
    )
    expect(open).toHaveBeenCalledWith(
      {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: [],
        noSlow: true,
      },
      'bruno',
    )
  })

  it('keeps the Recomendação’s warnings for the page in a note', async () => {
    const warnings = ['sem chave do OMDb: a classificação vem só do banco']
    const { sessions } = fake({
      open: { exitCode: 0, output: { id: '2026-11-20-iara', warnings } },
    })
    const notes = new Notes()
    const location =
      (await act(post(BASIC), sessions, BRUNO, notes)).headers.get(
        'Location',
      ) ?? ''
    const token = /&nota=([\w-]+)$/.exec(location)?.[1]
    expect(location).toMatch(/^\/sessoes\/2026-11-20-iara\?feito=aberta&nota=/)
    expect(notes.recall(token)).toEqual({ warnings, addition: null })
  })
})

describe('sessionPrepareAction (#1583)', () => {
  const prepareAs = (request: Request, sessions: Sessions, owner = BRUNO) =>
    sessionPrepareAction(request, owner, sessions, ORIGIN)

  it('prepares the request the Recomendar would open, as the Dono', async () => {
    const { sessions, open, prepare } = fake()
    const fields: [string, string][] = [...BASIC, ['sem-lento', 'sim']]

    const response = await prepareAs(post(fields), sessions)
    await act(post(fields), sessions)

    expect(response.status).toBe(204)
    expect(prepare).toHaveBeenCalledWith(...open.mock.calls[0]!)
  })

  it('prepares nothing for a form the open would refuse', async () => {
    const { sessions, prepare } = fake()

    const response = await prepareAs(post([]), sessions)

    expect(response.status).toBe(204)
    expect(prepare).not.toHaveBeenCalled()
  })

  it('refuses a form from another site', async () => {
    const { sessions, prepare } = fake()

    const response = await prepareAs(post(BASIC, 'https://outro'), sessions)

    expect(response.status).toBe(403)
    expect(prepare).not.toHaveBeenCalled()
  })
})

describe('“Continuar nela” in sessionRequestAction (#548)', () => {
  it('opens nothing: goes to the edit of today’s Session with the form in a note', async () => {
    const { sessions, open } = fake()
    const notes = new Notes()
    const response = await act(
      post([
        ...BASIC,
        ['presentes', 'teo'],
        ['pedido', 'algo leve'],
        ['climas', 'leve'],
        ['continuar', '2026-11-20-iara'],
      ]),
      sessions,
      BRUNO,
      notes,
    )
    const location = response.headers.get('Location') ?? ''
    expect(location).toMatch(/^\/sessoes\/2026-11-20-iara\/pedido\?nota=/)
    expect(open).not.toHaveBeenCalled()
    const token = /nota=([\w-]+)$/.exec(location)?.[1]
    expect(notes.recall(token)?.form).toMatchObject({
      attendees: ['bruno', 'iara', 'teo'],
      request: 'algo leve',
      moods: ['leve'],
    })
  })
})

describe('sessionRequestAction refusing', () => {
  it('sends who is not logged in to the login, and refuses another site', async () => {
    const { sessions, open } = fake()
    expect(
      (await act(post(BASIC), sessions, null)).headers.get('Location'),
    ).toBe('/entrar')
    expect(
      (await act(post(BASIC, 'https://evil.example'), sessions)).status,
    ).toBe(403)
    expect(open).not.toHaveBeenCalled()
  })

  it('goes back to the form with what the page refused', async () => {
    const { sessions, open } = fake()
    const response = await act(post([]), sessions)
    expect(response.headers.get('Location')).toBe(
      '/sessoes/nova?erro=presentes',
    )
    expect(open).not.toHaveBeenCalled()
  })

  it.each<[ErrorCode, string, string]>([
    ['invalid_usage', '--parecido tt1: filme fora do Catálogo', 'parecido'],
    ['invalid_usage', '--idioma vazio', 'pedido'],
    ['unknown_target', "'Q9000001' não está no Catálogo", 'com'],
    ['unknown_person', 'não há Pessoa', 'pessoa'],
    ['ambiguous_person', 'duas Pessoas', 'pessoa'],
    ['quota_exceeded', 'já tem 30 Sessões abertas', 'limite-sessoes'],
    ['rate_limited', 'muitas gravações', 'indisponivel'],
    ['missing_database', 'sem banco', 'falha'],
    ['outdated_database', 'outro schema', 'falha'],
    ['internal', 'SqliteError: no such column: par_a_par', 'falha'],
    ['internal', 'SqliteError: database is locked', 'indisponivel'],
    ['source_unavailable', 'TMDB fora do ar', 'indisponivel'],
  ])('says why the engine refused %s (%s)', async (code, message, refusal) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { sessions } = fake({ open: failure(code, message) })
    const response = await act(post(BASIC), sessions)
    expect(response.headers.get('Location')).toBe(
      `/sessoes/nova?erro=${refusal}`,
    )
    expect(log.mock.calls.length > 0).toBe(
      refusal === 'indisponivel' || refusal === 'falha',
    )
    log.mockRestore()
  })
})

const ler = (fields: [string, string][], origin: string | null = ORIGIN) =>
  post([...fields, ['ler', 'sim']], origin)

/** "Ler" (or the button `button`) posted with `fields` as the Dono
 * `owner`, with the real engine on `fixture`: where it went and the draft
 * its note holds. Opens nothing. */
async function readForm(
  fixture: Fixture,
  fields: [string, string][],
  owner = 'bruno',
  button: [string, string] = ['ler', 'sim'],
) {
  const engine = makeEngine(fixture.vars)
  const open = vi.fn<Sessions['open']>()
  const notes = new Notes()
  try {
    const response = await sessionRequestAction(
      post([...fields, button]),
      { ...BRUNO, person: owner },
      { ...sessionsFromEngine(engine), open },
      notes,
      ORIGIN,
    )
    expect(open).not.toHaveBeenCalled()
    const location = response.headers.get('Location') ?? ''
    const token = new URL(location, ORIGIN).searchParams.get('nota')
    return {
      location,
      draft: newSessionDraft(token ?? undefined, notes),
    }
  } finally {
    await engine.dispose()
  }
}

describe('“Ler” in sessionRequestAction', () => {
  it('goes back to the form with the sentence read on top of what the Dono set', async () => {
    const { location, draft } = await readForm(useFixture(), [
      ...BASIC,
      ['climas', 'tenso'],
      ['sem-tristeza', 'sim'],
      ['duracao', '90'],
      ['passo', 'quem'],
      [
        'pedido',
        'eu e o Quim, algo leve, dos anos 90, até 2h, 3 filmes, com pipoca, nada de terror',
      ],
    ])

    // Back on the step "Ler" was tapped on (#1504).
    expect(location).toMatch(/^\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)
    expect(draft).toEqual({
      fields: {
        attendees: ['bruno', 'iara', 'quim'],
        rule: 'default',
        moods: ['tenso', 'leve'],
        count: 3,
        request:
          'eu e o Quim, algo leve, dos anos 90, até 2h, 3 filmes, com pipoca, nada de terror',
        maxDuration: 120,
        noSad: true,
        noMoods: ['assustador'],
        // A whole decade is the Década's chip, not "Ano exato" (#1556).
        filters: { include: { decades: [1990] } },
      },
      reading: {
        understood: [
          'Presente: Bruno',
          'Presente: Quim',
          'Clima: leve',
          'entre 1990 e 1999',
          'até 2h',
          '3 filmes',
          'nada assustador',
        ],
        notUnderstood: ['pipoca'],
        ambiguities: [],
      },
    })
  })
})

describe('“Ler” in sessionRequestAction, second part', () => {
  it('keeps the Parecido “Usar” took, and adds the one the sentence names', async () => {
    const { draft } = await readForm(useFixture(), [
      ...BASIC,
      ['parecido', 'tt9000101'],
      ['pedido', 'algo leve'],
    ])
    expect(draft?.fields).toMatchObject({
      moods: ['leve'],
      similar: ['tt9000101'],
    })

    const both = await readForm(useFixture(), [
      ...BASIC,
      ['parecido', 'tt9000101'],
      ['pedido', 'parecido com Poeira'],
    ])
    expect(both.draft?.fields.similar).toEqual(['tt9000101', 'tt9001904'])
  })
})

/** The fixture with its own Programas, so the shipped ones can change. */
const useFixtureWithPresets = () => {
  const fixture = useFixture()
  writeFileSync(
    join(fixture.config, 'presets.toml'),
    '[Encontro]\nmoods = ["romântico"]\nno_moods = ["assustador"]\nunseen = true\nmax_duration = 120\n',
  )
  return fixture
}

describe('a Programa’s chip in sessionRequestAction (#402)', () => {
  it('goes back to the form with the Programa’s Climas and Restrições on top of what the Dono set', async () => {
    const { location, draft } = await readForm(
      useFixtureWithPresets(),
      [...BASIC, ['climas', 'tenso'], ['duracao', '90'], ['pedido', 'oi']],
      'bruno',
      ['programa', 'Encontro'],
    )

    expect(location).toMatch(/^\/sessoes\/nova\?nota=[\w-]+$/)
    expect(draft).toEqual({
      fields: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: ['tenso', 'romântico'],
        request: 'oi',
        maxDuration: 120,
        unseen: true,
        noMoods: ['assustador'],
      },
      reading: null,
      filled: { by: 'preset', name: 'Encontro' },
    })
  })

  it('leaves the form as it was for a name no Programa has', async () => {
    const { draft } = await readForm(
      useFixtureWithPresets(),
      [...BASIC, ['climas', 'tenso']],
      'bruno',
      ['programa', 'Noite antiga'],
    )

    expect(draft?.fields).toEqual({
      attendees: ['bruno', 'iara'],
      rule: 'default',
      moods: ['tenso'],
    })
  })
})

describe('“Ler” in sessionRequestAction, on titles and taste', () => {
  it('keeps the films of an unclear title, with their ids, for “Usar”', async () => {
    const { draft } = await readForm(useFixture(), [
      ...BASIC,
      ['pedido', 'parecido com Reprise; tipo Amélie'],
    ])
    expect(draft?.reading?.ambiguities).toEqual([
      {
        field: 'similar',
        words: 'Reprise',
        candidates: [
          { id: 'tt9012601', label: 'Reprise (2011)' },
          { id: 'tt9012602', label: 'Reprise (2004)' },
        ],
      },
      { field: 'similar', words: 'Amélie', candidates: [] },
    ])
  })

  it('takes "eu" as the logged-in Dono and reads nothing of taste', async () => {
    const { draft } = await readForm(
      useFixture(),
      [['pedido', 'eu; a Iara odeia terror']],
      'vera',
    )
    expect(draft?.fields.attendees).toEqual(['vera'])
    expect(draft?.reading?.notUnderstood).toEqual(['Iara odeia terror'])
  })

  it('refuses an empty sentence and one longer than the engine reads', async () => {
    const empty = await readForm(useFixture(), [...BASIC, ['pedido', '  ']])
    expect(empty.location).toBe('/sessoes/nova?erro=frase')
    const long = await readForm(useFixture(), [
      ...BASIC,
      ['pedido', 'a'.repeat(REQUEST_READING_MAX_LENGTH + 1)],
    ])
    expect(long.location).toBe('/sessoes/nova?erro=frase-longa')
  })
})

describe('“Ler” in sessionRequestAction failing', () => {
  it('says so, and logs why, when the engine cannot read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await sessionRequestAction(
      ler([...BASIC, ['pedido', 'leve']]),
      BRUNO,
      fake().sessions,
      new Notes(),
      ORIGIN,
    )
    expect(response.headers.get('Location')).toBe('/sessoes/nova?erro=falha')
    expect(log).toHaveBeenCalledWith(
      'engine: missing_database: mensagem de missing_database',
    )
    log.mockRestore()
  })

  it('sends who is not logged in to the login, and refuses another site', async () => {
    const act = (request: Request, owner: typeof BRUNO | null = BRUNO) =>
      sessionRequestAction(request, owner, fake().sessions, new Notes(), ORIGIN)
    expect(
      (await act(ler([['pedido', 'eu']]), null)).headers.get('Location'),
    ).toBe('/entrar')
    expect(
      (await act(ler([['pedido', 'eu']], 'https://evil.example'))).status,
    ).toBe(403)
  })
})

/** The Catálogo search of New Session posted with `fields`, as Bruno. */
const search = (fields: [string, string][], notes = new Notes()) =>
  sessionRequestAction(
    post([...fields, ['buscar-catalogo', 'sim']]),
    BRUNO,
    fake().sessions,
    notes,
    ORIGIN,
  )

describe('the Catálogo search in sessionRequestAction', () => {
  it('comes back with the search and the form as the Dono left it, opening nothing', async () => {
    const notes = new Notes()
    const { sessions, open } = fake()
    const response = await sessionRequestAction(
      post([
        ...BASIC,
        ['climas', 'leve'],
        ['pedido', 'eu e a Iara'],
        ['parecido', 'tt9000101'],
        ['buscar', ' farol '],
        ['buscar-catalogo', 'sim'],
      ]),
      BRUNO,
      sessions,
      notes,
      ORIGIN,
    )
    expect(open).not.toHaveBeenCalled()
    const location = new URL(response.headers.get('Location') ?? '', ORIGIN)
    expect(location.pathname).toBe('/sessoes/nova')
    expect(location.searchParams.get('buscar')).toBe('farol')
    const draft = newSessionDraft(
      location.searchParams.get('nota') ?? undefined,
      notes,
    )
    expect(draft).toEqual({
      fields: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: ['leve'],
        request: 'eu e a Iara',
        similar: ['tt9000101'],
      },
      reading: null,
    })
  })
})

describe('the Catálogo search in sessionRequestAction, with Enter', () => {
  it('keeps what “Ler” said about the sentence', async () => {
    const notes = new Notes()
    const reading = {
      understood: ['Presente: Iara'],
      notUnderstood: [],
      ambiguities: [],
    }
    const before = notes.remember({
      warnings: [],
      addition: null,
      form: { attendees: ['iara'] },
      reading,
    })
    const response = await search([...BASIC, ['nota', before ?? '']], notes)
    const token = new URL(
      response.headers.get('Location') ?? '',
      ORIGIN,
    ).searchParams.get('nota')
    expect(newSessionDraft(token ?? undefined, notes)?.reading).toEqual(reading)
  })

  it('Enter with a search not run yet searches instead of opening', async () => {
    const { sessions, open } = fake()
    const response = await sessionRequestAction(
      post([
        ...BASIC,
        ['buscar', 'farol'],
        ['buscado', ''],
        ['tecla', 'enter'],
      ]),
      BRUNO,
      sessions,
      new Notes(),
      ORIGIN,
    )
    const location = new URL(response.headers.get('Location') ?? '', ORIGIN)
    expect(location.pathname).toBe('/sessoes/nova')
    expect(location.searchParams.get('buscar')).toBe('farol')
    expect(open).not.toHaveBeenCalled()
  })
})

describe('the Catálogo search in sessionRequestAction, run or empty', () => {
  it('Enter with the search already run opens the Session', async () => {
    const { sessions, open } = fake()
    await sessionRequestAction(
      post([
        ...BASIC,
        ['buscar', 'farol'],
        ['buscado', 'farol'],
        ['tecla', 'enter'],
      ]),
      BRUNO,
      sessions,
      new Notes(),
      ORIGIN,
    )
    expect(open).toHaveBeenCalled()
  })

  it('with nothing typed, comes back to the form with no search', async () => {
    const location = new URL(
      (await search(BASIC)).headers.get('Location') ?? '',
      ORIGIN,
    )
    expect(location.searchParams.has('buscar')).toBe(false)
  })
})

describe('newSessionDraft', () => {
  it('is null with no note, a forgotten one, or one of another form', () => {
    const notes = new Notes()
    const other = notes.remember({ warnings: ['aviso'], addition: null })
    expect(newSessionDraft(undefined, notes)).toBeNull()
    expect(newSessionDraft('nada', notes)).toBeNull()
    expect(newSessionDraft(other, notes)).toBeNull()
  })
})

describe('repeatDraft', () => {
  it('fills Nova Sessão as the Sessão was asked, leaving out what the form asks again', () => {
    expect(
      repeatDraft({
        attendees: ['bruno', 'iara'],
        session: '2026-11-20-1',
        moods: ['leve'],
        count: 5,
        request: null,
        maxDuration: 120,
        noSlow: true,
        minRating: 8,
        minVotes: 10000,
        noViolence: true,
        similar: ['tt1'],
        withPeople: ['Q9000001'],
      }),
    ).toEqual({
      fields: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: ['leve'],
        count: 5,
        maxDuration: 120,
        noSlow: true,
        minRating: 8,
        minVotes: 10000,
        withPeople: ['Q9000001'],
        noViolence: true,
      },
      reading: null,
    })
  })
})

describe('repeatDraft, the tags (#588)', () => {
  it('asks again for the tags the Sessão asked', () => {
    expect(
      repeatDraft({
        attendees: ['bruno'],
        tags: ['heist', 'time loop'],
        onlyTags: ['time loop'],
      }).fields,
    ).toMatchObject({ tags: ['heist', 'time loop'], onlyTags: ['time loop'] })
  })
})

describe('the pages', () => {
  it('find the Session by its id, or say there is none', async () => {
    const { sessions } = fake()
    expect(await sessionPage(SESSION.id, sessions)).toEqual(SESSION)
    expect(await sessionPage('2026-11-19', sessions)).toBe('unknown')
  })

  it('are null, and log why, when the engine cannot run', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { sessions } = fake({ list: failure('missing_database') })
    expect(await sessionList(sessions)).toBeNull()
    expect(await sessionPage(SESSION.id, sessions)).toBeNull()
    expect(await requestOptions(sessions)).toBeNull()
    expect(log).toHaveBeenCalledWith(
      'engine: missing_database: mensagem de missing_database',
    )
    log.mockRestore()
  })
})

const commitAll = (cwd: string) =>
  execFileSync(
    'sh',
    [
      '-c',
      'git init -q -b master && git add -A && ' +
        'git -c user.name=fixture -c user.email=fixture@example.org commit -qm initial',
    ],
    { cwd },
  )

/** The fixture's form options, with the Dono first, and no Session yet. */
const expectFreshFixture = async (sessions: Sessions) => {
  const options = await requestOptions(sessions)
  expect(options?.people[0]).toEqual({
    person: 'bruno',
    name: 'Bruno',
    owner: true,
  })
  expect(options?.people.map((p) => p.person).toSorted()).toEqual([
    'bruno',
    'iara',
    'quim',
    'rosa',
    'teo',
    'vera',
  ])
  expect(options?.moods).toEqual(
    expect.arrayContaining(['leve', 'conhecido', 'desconhecido']),
  )
  // A Clima of popularity has nothing to turn away (#387).
  expect(options?.noMoods).toContain('assustador')
  expect(options?.noMoods).not.toContain('conhecido')
  expect(options?.presets.map((p) => p.name)).toContain('Encontro')
  expect(options?.today).toBeNull()
  // The Painel's sliders, as `panel.toml` gives them (#493).
  expect(options?.sliders.map((s) => s.name)).toContain('popularity')
  // The tags the picker suggests, those of the most Candidatos (#588),
  // without the Climas' tags and the genres (#1097).
  expect(options?.popularTags[0]).toEqual({
    name: 'writers',
    label: 'escritores',
    films: 3,
  })
  expect(await sessionList(sessions)).toEqual([])
}

describe('sessionsFromEngine', () => {
  it('opens a Session with the form’s Restrições, signed by the Dono, and lists it', async () => {
    const fixture = useFixture()
    commitAll(fixture.data)
    const engine = makeEngine(fixture.vars)
    try {
      const invite = vi.fn<Invite>()
      const sessions = sessionsFromEngine(engine, null, invite)
      await expectFreshFixture(sessions)

      const parsed = parseSessionRequest(
        form([
          ['presentes', 'bruno'],
          ['presentes', 'iara'],
          ['quantos', '2'],
          ['duracao', '130'],
          ['climas', 'leve'],
          ['pedido', 'eu e a Iara'],
        ]),
      )
      if (!('ok' in parsed)) throw new Error(parsed.refused)
      const opened = await sessions.open(parsed.ok, 'bruno')
      expect(opened).toEqual({
        exitCode: 0,
        output: { id: '2026-11-20-iara', warnings: expect.any(Array) },
      })
      expect(invite).toHaveBeenCalledWith('2026-11-20-iara', 'bruno')
      const log = execFileSync('git', ['log', '-1', '--format=%an <%ae>|%s'], {
        cwd: fixture.data,
        encoding: 'utf8',
      })
      expect(log.trim()).toBe(
        'Bruno <bruno@example.org>|open session 2026-11-20 (bruno, iara)',
      )

      const page = await sessionPage('2026-11-20-iara', sessions)
      expect(page).toMatchObject({
        id: '2026-11-20-iara',
        request: 'eu e a Iara',
        attendees: [
          { person: 'bruno', name: 'Bruno', owner: true },
          { person: 'iara', name: 'Iara', owner: false },
        ],
        open: true,
        chosen: null,
        moods: ['leve'],
        constraints: ['até 2h10'],
      })
      expect(page !== 'unknown' && page?.recommendation).toHaveLength(2)
    } finally {
      await engine.dispose()
    }
  }, 60_000) // a real git commit: slow on a loaded machine
})

describe('sessionsFromEngine, today’s open Session (#548)', () => {
  it('offers the open Session of today the Dono is in', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const engine = makeEngine(fixture.vars)
    try {
      const options = await requestOptions(sessionsFromEngine(engine, 'bruno'))
      expect(options?.today).toEqual({
        id: opened.session.id,
        // To name it in the offer (#1037).
        openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
        attendees: [
          { person: 'bruno', name: 'Bruno', owner: true },
          { person: 'iara', name: 'Iara', owner: false },
        ],
      })
    } finally {
      await engine.dispose()
    }
  })
})

describe('sessionsFromEngine, the rating mode for each Presente (#571)', () => {
  it('marks who is below the minimum and may be rated for by the Dono who looks', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const people = async (viewer: string | null) =>
        Object.fromEntries(
          (
            (await requestOptions(sessionsFromEngine(engine, viewer)))
              ?.people ?? []
          ).map((p) => [p.person, p.ratingMode ?? false]),
        )
      // Every Pessoa of the fixture has fewer than 20 Notas. A Dono rates
      // only for herself: Vera is no one's to rate for but hers.
      expect(await people('bruno')).toEqual({
        bruno: true,
        iara: true,
        quim: true,
        rosa: true,
        teo: true,
        vera: false,
      })
      expect((await people(null)).bruno).toBe(false)
    } finally {
      await engine.dispose()
    }
  })
})

describe('“Mais alguém?” in sessionRequestAction (#971)', () => {
  /** Posts the form with `fields` as Bruno over the fixture's engine;
   * where it went and the draft it left. */
  async function addPerson(fixture: Fixture, fields: [string, string][]) {
    const engine = makeEngine(fixture.vars)
    const open = vi.fn<Sessions['open']>()
    const notes = new Notes()
    try {
      const response = await sessionRequestAction(
        post(fields),
        BRUNO,
        { ...sessionsFromEngine(engine), open },
        notes,
        ORIGIN,
        undefined,
        peopleFromEngine(engine),
      )
      expect(open).not.toHaveBeenCalled()
      const location = new URL(response.headers.get('Location') ?? '', ORIGIN)
      const token = location.searchParams.get('nota')
      const people = await peopleFromEngine(engine).list('bruno')
      return {
        location,
        draft: newSessionDraft(token ?? undefined, notes),
        people: people.exitCode === 0 ? people.output.map((p) => p.person) : [],
      }
    } finally {
      await engine.dispose()
    }
  }

  it('makes the Pessoa and comes back with her checked, the form as it was', async () => {
    const { location, draft, people } = await addPerson(useFixture(), [
      ...BASIC,
      ['climas', 'leve'],
      ['pessoa-nova', 'Rosana Lima'],
      ['acrescentar-pessoa', 'sim'],
    ])
    expect(location.pathname).toBe('/sessoes/nova')
    expect(location.searchParams.get('pessoa')).toBe('rosana-lima')
    expect(people).toContain('rosana-lima')
    expect(draft?.fields).toMatchObject({
      attendees: ['bruno', 'iara', 'rosana-lima'],
      moods: ['leve'],
    })
  })

  it('with Enter in her field, does the same', async () => {
    const { location } = await addPerson(useFixture(), [
      ...BASIC,
      ['pessoa-nova', 'Rosana Lima'],
      ['tecla', 'enter'],
    ])
    expect(location.searchParams.get('pessoa')).toBe('rosana-lima')
  })

  it('refused, comes back with why and the name typed, making nobody', async () => {
    const { location, draft, people } = await addPerson(useFixture(), [
      ...BASIC,
      ['pessoa-nova', 'Iara'],
      ['acrescentar-pessoa', 'sim'],
    ])
    expect(location.searchParams.get('pessoa-erro')).toMatch(
      /^(existe|nome-usado)$/,
    )
    expect(location.searchParams.get('pessoa-nome')).toBe('Iara')
    expect(draft?.fields.attendees).toEqual(['bruno', 'iara'])
    expect(people.filter((p) => p.startsWith('iara'))).toEqual(['iara'])
  })

  it('without a name, asks for one', async () => {
    const { location } = await addPerson(useFixture(), [
      ...BASIC,
      ['pessoa-nova', '  '],
      ['acrescentar-pessoa', 'sim'],
    ])
    expect(location.searchParams.get('pessoa-erro')).toBe('nome')
  })
})

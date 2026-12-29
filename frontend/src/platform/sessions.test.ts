import { consentingAccounts } from '../../test/consent'
import {
  describe,
  expect,
  it,
  vi,
  afterEach,
  onTestFinished,
  test,
} from 'vite-plus/test'
import { requestInput } from '#/content/session-mutations'
import { command } from '../../test/domain-command'
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  recommendSession,
  REQUEST_READING_MAX_LENGTH,
  type ErrorCode,
  type Outcome,
  TRAKT_REVOKED,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  parseSessionRequest,
  type SessionRequestForm,
} from '#/content/request-form'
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
import { Notes } from './operations'
import { peopleFromEngine } from './people'
import { createHash } from 'node:crypto'
import { Auth } from './owners'
import { appEngine } from './engine'
import { peopleDirectory } from './people-directory'
import { handleServiceRequest, servicesPage } from './service-pages'
import { Trakt, traktConnection } from './trakt'
import { traktLink } from './imports'

describe('sessions', () => {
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
    recommendation: [
      { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    ],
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
    const body = new URLSearchParams()
    for (const [name, value] of fields) body.append(name, value)
    return body
  }

  const post = (fields: [string, string][], origin: string | null = ORIGIN) =>
    command(requestInput, {
      fields: form(fields),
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

  describe('parseSessionRequest, the kind (#3190)', () => {
    it('reads films, Séries, and the Anime of either, which starts at Série', () => {
      const kind = (...fields: [string, string][]) => {
        const read = parse(fields)
        if (!('ok' in read)) throw new Error('refused')
        return [read.ok.kind, read.ok.anime]
      }
      expect(kind(['tipo', 'filme'])).toEqual([undefined, undefined])
      expect(kind(['tipo', 'serie'])).toEqual(['show', undefined])
      expect(kind(['tipo', 'anime'])).toEqual(['show', true])
      expect(kind(['tipo', 'anime'], ['anime', 'filme'])).toEqual([
        undefined,
        true,
      ])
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
  })

  describe('parseSessionRequest combined restrictions', () => {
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

  describe('parseSessionRequest, “Só o que ninguém viu” (#996)', () => {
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
    request: ReturnType<typeof post>,
    sessions: Sessions,
    owner: typeof BRUNO | null = BRUNO,
    notes = new Notes(),
  ) => sessionRequestAction(request, owner, sessions, notes, ORIGIN)

  describe('sessionRequestAction', () => {
    it('opens the Session as the logged-in Dono and goes to its page', async () => {
      const { sessions, open } = fake()
      const response = await act(
        post([...BASIC, ['sem-lento', 'sim']]),
        sessions,
      )
      expect(response.to).toBeDefined()
      expect(response.to).toBe('/sessoes/2026-11-20-iara?feito=aberta')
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
      const location = (await act(post(BASIC), sessions, BRUNO, notes)).to ?? ''
      const token = /&nota=([\w-]+)$/.exec(location)?.[1]
      expect(location).toMatch(
        /^\/sessoes\/2026-11-20-iara\?feito=aberta&nota=/,
      )
      expect(notes.recall(token)).toEqual({ warnings, addition: null })
    })
  })

  describe('sessionPrepareAction (#1583)', () => {
    const prepareAs = (
      request: ReturnType<typeof post>,
      sessions: Sessions,
      owner = BRUNO,
    ) => sessionPrepareAction(request, owner, sessions, ORIGIN)

    it('prepares the request the Recomendar would open, as the Dono', async () => {
      const { sessions, open, prepare } = fake()
      const fields: [string, string][] = [...BASIC, ['sem-lento', 'sim']]

      const response = await prepareAs(post(fields), sessions)
      await act(post(fields), sessions)

      expect(response.status).toBe(204)
      expect(prepare).toHaveBeenCalledWith(
        ...open.mock.calls[0]!,
        expect.any(AbortSignal),
      )
    })

    /** What the log says of the preparation of `request` that ends in `outcome`. */
    const logged = async (
      outcome: Outcome<never> | undefined,
      request = post(BASIC),
    ) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const { sessions, prepare } = fake()
        if (outcome) prepare.mockResolvedValue(outcome)
        const response = await prepareAs(request, sessions)
        expect(response).toEqual({ status: 204 })
        return { said: log.mock.calls, prepare }
      } finally {
        log.mockRestore()
      }
    }

    it('prepares nothing for a form the open would refuse, and logs which', async () => {
      const { said, prepare } = await logged(undefined, post([]))

      expect(said).toEqual([['engine: preparation: presentes']])
      expect(prepare).not.toHaveBeenCalled()
    })

    it('answers the same when it fails or is one too many, and logs only the kind (#4542)', async () => {
      const failed = failure('unknown_person', 'não há “Iara”')

      expect((await logged(failed)).said).toEqual([
        ['engine: preparation: unknown_person'],
      ])
      expect((await logged(failure('rate_limited'))).said).toEqual([
        ['engine: preparation: rate_limited'],
      ])
      expect((await logged(undefined)).said).toEqual([])
    })

    it('stops with the page that gave up, which is no failure', async () => {
      const page = new AbortController()
      const request = post(BASIC)
      const http = new Request(request.http, { signal: page.signal })
      page.abort()

      const { said, prepare } = await logged(failure('internal'), {
        ...request,
        http,
      })

      expect(prepare.mock.calls[0]?.[2].aborted).toBe(true)
      expect(said).toEqual([])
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
      const location = response.to ?? ''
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
      expect((await act(post(BASIC), sessions, null)).to).toBe('/entrar')
      expect(
        (await act(post(BASIC, 'https://evil.example'), sessions)).status,
      ).toBe(403)
      expect(open).not.toHaveBeenCalled()
    })

    it('goes back to the form with what the page refused', async () => {
      const { sessions, open } = fake()
      const response = await act(post([]), sessions)
      expect(response.to).toBe('/sessoes/nova?erro=presentes')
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
    ])(
      'says why the engine refused %s (%s)',
      async (code, message, refusal) => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const { sessions } = fake({ open: failure(code, message) })
        const response = await act(post(BASIC), sessions)
        expect(response.to).toBe(`/sessoes/nova?erro=${refusal}`)
        expect(log.mock.calls.length > 0).toBe(
          refusal === 'indisponivel' || refusal === 'falha',
        )
        log.mockRestore()
      },
    )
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
      const location = response.to ?? ''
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
        [
          'pedido',
          'eu e o Quim, algo leve, dos anos 90, até 2h, 3 filmes, com pipoca, nada de terror',
        ],
      ])

      expect(location).toMatch(/^\/sessoes\/nova\?nota=[\w-]+$/)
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
      expect(response.to).toBe('/sessoes/nova?erro=falha')
      expect(log).toHaveBeenCalledWith(
        'engine: missing_database: mensagem de missing_database',
      )
      log.mockRestore()
    })

    it('sends who is not logged in to the login, and refuses another site', async () => {
      const act = (
        request: ReturnType<typeof post>,
        owner: typeof BRUNO | null = BRUNO,
      ) =>
        sessionRequestAction(
          request,
          owner,
          fake().sessions,
          new Notes(),
          ORIGIN,
        )
      expect((await act(ler([['pedido', 'eu']]), null)).to).toBe('/entrar')
      expect(
        (await act(ler([['pedido', 'eu']], 'https://evil.example'))).status,
      ).toBe(403)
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
        const log = execFileSync(
          'git',
          ['log', '-1', '--format=%an <%ae>|%s'],
          {
            cwd: fixture.data,
            encoding: 'utf8',
          },
        )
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

  describe('sessionsFromEngine, a preparation (#4544)', () => {
    it('sends no Convite, and the open that takes its list sends one', async () => {
      const engine = makeEngine(useFixture().vars)
      onTestFinished(() => engine.dispose())
      const invite = vi.fn<Invite>()
      const sessions = sessionsFromEngine(engine, 'bruno', invite)
      const parsed = parseSessionRequest(
        form([
          ['presentes', 'bruno'],
          ['presentes', 'iara'],
        ]),
      )
      if (!('ok' in parsed)) throw new Error(parsed.refused)
      const page = new AbortController().signal

      const prepared = await sessions.prepare!(parsed.ok, 'bruno', page)

      expect(prepared.exitCode).toBe(0)
      expect(invite).not.toHaveBeenCalled()
      await sessions.open(parsed.ok, 'bruno')
      expect(invite.mock.calls).toEqual([['2026-11-20-iara', 'bruno']])
    })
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
        const options = await requestOptions(
          sessionsFromEngine(engine, 'bruno'),
        )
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
        const location = new URL(response.to ?? '', ORIGIN)
        const token = location.searchParams.get('nota')
        const people = await peopleFromEngine(engine).list('bruno')
        return {
          location,
          draft: newSessionDraft(token ?? undefined, notes),
          people:
            people.exitCode === 0 ? people.output.map((p) => p.person) : [],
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
})

describe('trakt', () => {
  const ORIGIN = 'https://cinema.example'
  const ACCOUNT = { person: 'vera', email: 'vera@example.org' }

  type Clock = { now: number }

  /** Vera, a Dono, signs in with Google and comes to `/trakt`: her
   * browser's cookie and her verified identity. */
  async function signIn(fixture: Fixture, clock: Clock) {
    const databasePath = join(fixture.root, 'auth.sqlite')
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    const auth = new Auth({
      origin: ORIGIN,
      clientId: 'google-test',
      clientSecret: 'google-secret-test',
      databasePath,
      accounts: consentingAccounts(engine),
      now: () => clock.now,
      fetch: async (input) =>
        (input instanceof Request ? input.url : input.toString()).endsWith(
          '/token',
        )
          ? Response.json({ access_token: 'google-access-test' })
          : Response.json({
              sub: 'google-vera',
              email: ACCOUNT.email,
              email_verified: true,
            }),
    })
    const login = await auth.handle(new Request(`${ORIGIN}/auth/google`))
    const state = new URL(login!.headers.get('Location')!).searchParams.get(
      'state',
    )
    const browser = login!.headers.getSetCookie()[0]!.split(';')[0]!
    const authenticated = await auth.handle(
      new Request(`${ORIGIN}/auth/callback?state=${state}&code=google-code`, {
        headers: { Cookie: browser },
      }),
    )
    expect(authenticated?.headers.get('Location')).toBe('/')
    const cookie = authenticated!.headers.getSetCookie()[0]!.split(';')[0]!
    const request = new Request(`${ORIGIN}/trakt`, {
      headers: { Cookie: cookie },
    })
    expect((await auth.current(request))?.person).toBe(ACCOUNT.person)
    const verified = auth.verifiedSession(request)!
    const identity = { ...ACCOUNT, sessionHash: verified.hash }
    return { cookie, identity, databasePath }
  }

  /** The Trakt connection of her identity, with a fake token endpoint;
   * `begin` sends her to Trakt's consent and gives its callback. */
  function traktOf(
    identity: { person: string; email: string; sessionHash: string },
    databasePath: string,
    clock: Clock,
  ) {
    const fetchToken = vi.fn<typeof fetch>()
    const trakt = new Trakt({
      origin: ORIGIN,
      clientId: 'public-test',
      tokenKey: Buffer.alloc(32, 42),
      databasePath,
      fetch: fetchToken,
      now: () => clock.now,
    })
    const post = (
      path: string,
      body: Record<string, string> = {},
      origin = ORIGIN,
    ) =>
      trakt.handle(
        new Request(`${ORIGIN}${path}`, {
          method: 'POST',
          headers: { Origin: origin },
          body: new URLSearchParams(body),
        }),
        identity,
      )
    const begin = async () => {
      const sent = await post('/trakt/conectar', { consentir: 'sim' })
      const url = new URL(sent.headers.get('Location')!)
      expect(url.origin + url.pathname).toBe(
        'https://auth.trakt.tv/oauth/authorize',
      )
      expect(url.searchParams.get('redirect_uri')).toBe(
        `${ORIGIN}/trakt/retorno`,
      )
      expect(url.searchParams.get('code_challenge_method')).toBe('S256')
      return {
        challenge: url.searchParams.get('code_challenge'),
        callback: new Request(
          `${ORIGIN}/trakt/retorno?code=trakt-code&state=${url.searchParams.get('state')}`,
        ),
      }
    }
    return { fetchToken, trakt, post, begin }
  }

  async function setup(fixture: Fixture) {
    const clock = { now: Date.UTC(2026, 10, 20) }
    const { cookie, identity, databasePath } = await signIn(fixture, clock)
    return {
      cookie,
      identity,
      databasePath,
      ...traktOf(identity, databasePath, clock),
      expire: () => {
        clock.now += 86_400_000
      },
    }
  }

  const issued = (version: string) =>
    Response.json({
      access_token: `trakt-access-${version}`,
      refresh_token: `trakt-refresh-${version}`,
      expires_in: 3600,
    })

  /** The callback traded Trakt's code at its token endpoint, with the
   * verifier of the consent's challenge. */
  function expectCodeExchange(
    fetchToken: ReturnType<typeof vi.fn<typeof fetch>>,
    challenge: string | null,
  ) {
    const [url, init] = fetchToken.mock.calls[0]!
    expect(url).toBe('https://auth.trakt.tv/oauth/token')
    // Trakt's Cloudflare refuses fetch's default `node` User-Agent.
    expect(new Headers(init?.headers).get('user-agent')).toBe('filmes')
    const body = JSON.parse(
      typeof init?.body === 'string' ? init.body : '{}',
    ) as Record<string, string>
    expect(body).toMatchObject({
      client_id: 'public-test',
      grant_type: 'authorization_code',
      code: 'trakt-code',
    })
    expect(
      createHash('sha256').update(body.code_verifier!).digest('base64url'),
    ).toBe(challenge)
  }

  /** Expired, the token is renewed once with the refresh token, and the
   * renewed one is kept. */
  async function expectRenewal(
    fetchToken: ReturnType<typeof vi.fn<typeof fetch>>,
    access: () => ReturnType<Trakt['accessToken']>,
    expire: () => void,
  ) {
    expire()
    fetchToken.mockResolvedValueOnce(issued('renewed'))
    expect(await access()).toBe('trakt-access-renewed')
    expect(await access()).toBe('trakt-access-renewed')
    expect(fetchToken).toHaveBeenCalledTimes(2)
    const refreshBody = fetchToken.mock.calls[1]![1]?.body
    expect(
      JSON.parse(typeof refreshBody === 'string' ? refreshBody : '{}'),
    ).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'trakt-refresh-original',
    })
  }

  test('a verified Presente grants consent, refreshes encrypted tokens and can disconnect', async () => {
    const { identity, databasePath, fetchToken, trakt, post, begin, expire } =
      await setup(useFixture())
    const access = () =>
      trakt.accessToken(identity, new AbortController().signal)
    expect(await access()).toBeNull()
    expect((await post('/trakt/conectar')).headers.get('Location')).toBe(
      '/servicos?servico=trakt&erro=consentimento',
    )
    expect(
      (
        await post(
          '/trakt/conectar',
          { consentir: 'sim' },
          'https://other.example',
        )
      ).status,
    ).toBe(403)
    const { challenge, callback } = await begin()
    expect(trakt.connected(identity)).toBe(false)
    expect(
      (
        await trakt.handle(callback, {
          ...identity,
          sessionHash: 'different-browser',
        })
      ).headers.get('Location'),
    ).toBe('/servicos?servico=trakt&erro=servico')
    expect(fetchToken).not.toHaveBeenCalled()
    fetchToken.mockResolvedValueOnce(issued('original'))
    expect(
      (await trakt.handle(callback, identity)).headers.get('Location'),
    ).toBe('/servicos?servico=trakt')
    expectCodeExchange(fetchToken, challenge)
    expect(
      (await trakt.handle(callback, identity)).headers.get('Location'),
    ).toBe('/servicos?servico=trakt&erro=servico')
    expect(await access()).toBe('trakt-access-original')
    expect(
      await trakt.accessToken(
        { ...identity, email: 'another@example.org' },
        new AbortController().signal,
      ),
    ).toBeNull()
    expect(readFileSync(databasePath).includes('trakt-access-original')).toBe(
      false,
    )
    expect(readFileSync(databasePath).includes('trakt-refresh-original')).toBe(
      false,
    )

    await expectRenewal(fetchToken, access, expire)
    await post('/trakt/desconectar')
    expect(trakt.connected(identity)).toBe(false)
    expect(await access()).toBeNull()
    // The disconnect also revokes the token on Trakt.
    const [revokeUrl, revokeInit] = fetchToken.mock.calls[2]!
    expect(revokeUrl).toBe('https://api.trakt.tv/oauth/revoke')
    expect(
      JSON.parse(typeof revokeInit?.body === 'string' ? revokeInit.body : '{}'),
    ).toEqual({
      token: 'trakt-access-renewed',
      client_id: 'public-test',
    })
  })

  test('a disconnect goes through when Trakt does not take the revoke', async () => {
    const { identity, fetchToken, trakt, post, begin } =
      await setup(useFixture())
    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    fetchToken.mockRejectedValueOnce(new Error('no network'))
    expect((await post('/trakt/desconectar')).headers.get('Location')).toBe(
      '/servicos?servico=trakt',
    )
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(trakt.connected(identity)).toBe(false)
  })

  test('a refresh token Trakt refuses drops the grant, so the Pessoa reconnects', async () => {
    const { identity, fetchToken, trakt, begin, expire } =
      await setup(useFixture())
    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    expire()
    fetchToken.mockResolvedValueOnce(
      Response.json({ error: 'invalid_grant' }, { status: 401 }),
    )
    const access = () =>
      trakt.accessToken(identity, new AbortController().signal)
    expect(await access()).toBe(TRAKT_REVOKED)
    expect(trakt.connected(identity)).toBe(false)
    expect(await access()).toBeNull()
    expect(fetchToken).toHaveBeenCalledTimes(2)
  })

  test('another error on refresh keeps the grant for the next try', async () => {
    const { identity, fetchToken, trakt, begin, expire } =
      await setup(useFixture())
    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    expire()
    fetchToken.mockResolvedValueOnce(new Response('busy', { status: 503 }))
    const access = () =>
      trakt.accessToken(identity, new AbortController().signal)
    await expect(access()).rejects.toThrow('Trakt OAuth exchange failed')
    expect(trakt.connected(identity)).toBe(true)
    fetchToken.mockResolvedValueOnce(issued('renewed'))
    expect(await access()).toBe('trakt-access-renewed')
  })

  test('tokens renewed after the lease ran out are kept, not dropped', async () => {
    const { identity, fetchToken, trakt, begin, expire } =
      await setup(useFixture())
    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    expire()
    const access = () =>
      trakt.accessToken(identity, new AbortController().signal)
    const slow = Promise.withResolvers<Response>()
    fetchToken.mockReturnValueOnce(slow.promise)
    const first = access()
    // The first refresh outlives its lease, and another process claims it.
    expire()
    const late = Promise.withResolvers<Response>()
    fetchToken.mockReturnValueOnce(late.promise)
    const second = access()
    slow.resolve(issued('renewed'))
    expect(await first).toBe('trakt-access-renewed')
    late.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 }))
    await expect(second).rejects.toThrow('Trakt grant has changed')
    expect(trakt.connected(identity)).toBe(true)
    expect(await access()).toBe('trakt-access-renewed')
  })

  test('disconnect invalidates a callback that is exchanging its code', async () => {
    const { identity, fetchToken, trakt, post, begin } =
      await setup(useFixture())
    const { callback } = await begin()
    const token = Promise.withResolvers<Response>()
    fetchToken.mockReturnValueOnce(token.promise)
    const pending = trakt.handle(callback, identity)
    expect(fetchToken).toHaveBeenCalledOnce()
    await post('/trakt/desconectar')
    token.resolve(issued('late'))
    expect((await pending).headers.get('Location')).toBe(
      '/servicos?servico=trakt&erro=servico',
    )
    expect(trakt.connected(identity)).toBe(false)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  test('a request with no verified login or the wrong method changes nothing', async () => {
    const { identity, fetchToken, trakt, begin } = await setup(useFixture())
    const connect = new Request(`${ORIGIN}/trakt/conectar`, {
      method: 'POST',
      headers: { Origin: ORIGIN },
      body: new URLSearchParams({ consentir: 'sim' }),
    })
    expect((await trakt.handle(connect, null)).headers.get('Location')).toBe(
      '/servicos?servico=trakt',
    )
    expect(
      (await trakt.handle(new Request(`${ORIGIN}/trakt/conectar`), identity))
        .status,
    ).toBe(405)
    const { callback } = await begin()
    const state = new URL(callback.url).searchParams.get('state')
    expect(
      (
        await trakt.handle(
          new Request(`${ORIGIN}/trakt/retorno?state=${state}`),
          identity,
        )
      ).headers.get('Location'),
    ).toBe('/servicos?servico=trakt&erro=servico')
    expect(fetchToken).not.toHaveBeenCalled()
    expect(trakt.connected(identity)).toBe(false)
  })

  test.each([
    ['an error status', () => new Response('nope', { status: 401 })],
    ['a body that is not an object', () => Response.json(null)],
    [
      'no refresh token',
      () => Response.json({ access_token: 'a', expires_in: 3600 }),
    ],
    [
      'a lifetime that is not positive',
      () =>
        Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 0 }),
    ],
  ])(
    'Trakt answering with %s leaves the Pessoa disconnected',
    async (_, answer) => {
      const { identity, fetchToken, trakt, begin } = await setup(useFixture())
      const { callback } = await begin()
      fetchToken.mockResolvedValueOnce(answer())
      expect(
        (await trakt.handle(callback, identity)).headers.get('Location'),
      ).toBe('/servicos?servico=trakt&erro=servico')
      expect(trakt.connected(identity)).toBe(false)
    },
  )

  test('a refresh token is spent once, and a disconnect during the refresh keeps nothing', async () => {
    const { identity, fetchToken, trakt, post, begin, expire } =
      await setup(useFixture())
    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    expire()
    const renewed = Promise.withResolvers<Response>()
    fetchToken.mockReturnValueOnce(renewed.promise)
    const access = () =>
      trakt.accessToken(identity, new AbortController().signal)
    const first = access()
    await expect(access()).rejects.toThrow('Trakt grant has changed')
    await post('/trakt/desconectar')
    renewed.resolve(issued('renewed'))
    expect(await first).toBeNull()
    // The code, the refresh and the disconnect's revoke.
    expect(fetchToken).toHaveBeenCalledTimes(3)
    expect(trakt.connected(identity)).toBe(false)
  })

  /** The app's environment with Google and Trakt on. */
  const appEnv = (fixture: Fixture, databasePath: string) => ({
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-test',
    GOOGLE_CLIENT_SECRET: 'google-secret-test',
    AUTH_DATABASE_PATH: databasePath,
    DATA_REPO_PATH: fixture.data,
    FILMES_CONFIG: fixture.config,
    FILMES_DATABASE: fixture.database,
    FILMES_TRAKT_CLIENT_ID: 'public-test',
    FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
  })

  test('the app reads Trakt from its environment and only for a verified Pessoa', async () => {
    // The app's own instances read the clock and the global fetch.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 10, 20))
    vi.stubGlobal('fetch', () =>
      Promise.reject(new Error('no network in tests')),
    )
    const fixture = useFixture()
    const { cookie, databasePath, identity, fetchToken, trakt, begin } =
      await setup(fixture)
    const env = appEnv(fixture, databasePath)
    const stub = (variables: Partial<typeof env>) => {
      vi.unstubAllEnvs()
      for (const [name, value] of Object.entries({ ...env, ...variables }))
        vi.stubEnv(name, value)
    }
    const page = (headers: HeadersInit = { Cookie: cookie }) =>
      servicesPage(new Request(`${ORIGIN}/servicos`, { headers }))
    /** Whether Trakt is on the page, and connected. */
    const shown = async () => {
      const found = await page()
      if (found.status !== 'open') return found.status
      const view = found.services.find(({ service }) => service === 'trakt')
      return view?.connected
    }
    const connect = (headers: Record<string, string> = { Cookie: cookie }) =>
      handleServiceRequest(
        new Request(`${ORIGIN}/trakt/conectar`, {
          method: 'POST',
          headers: { Origin: ORIGIN, ...headers },
          body: new URLSearchParams({ consentir: 'sim' }),
        }),
      )

    for (const off of [
      { FILMES_TRAKT_CLIENT_ID: '' },
      { FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(16).toString('base64') },
      { APP_ORIGIN: 'http://cinema.example' },
      { GOOGLE_CLIENT_ID: '' },
    ]) {
      stub(off)
      expect(await shown()).toBe(
        'GOOGLE_CLIENT_ID' in off || 'APP_ORIGIN' in off ? 'off' : undefined,
      )
      expect(await connect()).toBeNull()
      await expectNoToken({ ...env, ...off }, 'FILMES_TRAKT_CLIENT_ID' in off)
    }

    stub({})
    expect(
      await handleServiceRequest(new Request(`${ORIGIN}/trakt`)),
    ).toBeNull()
    expect(await page({})).toEqual({ status: 'login' })
    expect((await connect({}))?.headers.get('Location')).toBe(
      '/servicos?servico=trakt',
    )
    expect(await shown()).toBe(false)
    expect(new URL((await connect())!.headers.get('Location')!).origin).toBe(
      'https://auth.trakt.tv',
    )

    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    expect(await shown()).toBe(true)

    await expectTokens(env)

    await expectTraktLinks(env)
  })

  /** With part of its environment off, the app has no Pessoa's token. The
   * client id alone still reads public profiles (#269): only without it
   * (`noClient`) has the engine no Trakt. */
  async function expectNoToken(env: NodeJS.ProcessEnv, noClient: boolean) {
    const engine = traktConnection(env, () => peopleDirectory(appEngine()))
    expect(engine === undefined).toBe(noClient)
    const token = await engine?.accessToken(
      'vera',
      new AbortController().signal,
    )
    expect(token ?? null).toBeNull()
  }

  /** The engine's Trakt gives Vera's token, once she connected, and no one
   * else's. */
  async function expectTokens(env: NodeJS.ProcessEnv) {
    const engine = traktConnection(env, () => peopleDirectory(appEngine()))!
    expect(engine.clientId).toBe('public-test')
    const signal = new AbortController().signal
    expect(await engine.accessToken('vera', signal)).toBe(
      'trakt-access-original',
    )
    expect(await engine.accessToken('bruno', signal)).toBeNull()
    expect(await engine.accessToken('ninguem', signal)).toBeNull()
    expect(await engine.accessToken('../people/vera', signal)).toBeNull()
  }

  /** The import page's word (#269), once Vera connected: whether the server
   * reads Trakt at all, and whether she connected hers. */
  async function expectTraktLinks(env: NodeJS.ProcessEnv) {
    expect(await traktLink('vera')).toEqual({
      available: true,
      connected: true,
    })
    expect(await traktLink('bruno', env)).toEqual({
      available: true,
      connected: false,
    })
    expect(
      await traktLink('vera', { ...env, FILMES_TRAKT_TOKEN_KEY: '' }),
    ).toEqual({
      available: true,
      connected: false,
    })
    expect(
      await traktLink('vera', { ...env, FILMES_TRAKT_CLIENT_ID: '' }),
    ).toEqual({
      available: false,
      connected: false,
    })
  }
})

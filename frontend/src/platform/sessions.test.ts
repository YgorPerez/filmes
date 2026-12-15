import { watch } from '../../../packages/engine/test/social/watch.ts'
import {
  describe,
  expect,
  it,
  vi,
  afterEach,
  onTestFinished,
  test,
} from 'vite-plus/test'
import {
  requestInput,
  phoneVotesInput,
  replyInput,
  feedbackActionInput,
  quickReactionInput,
} from '#/content/session-mutations'
import { command } from '../../test/domain-command'
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  recommendSession,
  REQUEST_READING_MAX_LENGTH,
  type ErrorCode,
  type Outcome,
  TRAKT_REVOKED,
  answerSeenCheck,
  billboardModel,
  childBirthYearSet,
  castVotes,
  confirmTonight,
  nominateFilm,
  recordFeedback,
  reopenVotes,
  sessionTonight,
  personView,
  readHouseholdList,
  comment,
  publicComments,
  signIn,
  type Engine,
  listCreate,
  listGet,
  type RunOptions,
  readSession,
  parseYaml,
  yamlToJson,
  type SatisfactionNow,
  type FeedbackResult,
  type ToldFeedback,
  recordedFeedback,
} from '@filmes/engine'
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
  feedbackAction,
  feedbackCorrection,
  type Feedback,
  type FeedbackSession,
} from './sessions'
import { Notes } from './operations'
import { peopleFromEngine } from './people'
import { createHash } from 'node:crypto'
import { Auth, accountsFromEngine, type Owner } from './owners'
import { attemptLimit } from './client-limits'
import { appEngine, peopleDirectory } from './engine'
import { Trakt, traktConnection } from './trakt'
import {
  handleTraktRequest,
  traktLink,
  traktPage,
  guestImportAction,
  guestJoinAction,
  quickReactionAction,
  quickReactionLink,
  quickReactionPage,
} from './imports'
import {
  useFixture as SessionLinkuseFixture,
  type Fixture as SessionLinkFixture,
  useFixture as SessionVotesuseFixture,
  useFixture as HouseholdListuseFixture,
  type Fixture as HouseholdListFixture,
  ROOT,
  useFixture as JoinCodeuseFixture,
  type Fixture as JoinCodeFixture,
  useFixture as FeedbackuseFixture,
  type Fixture as FeedbackFixture,
} from '../../../packages/engine/test/fixture'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import {
  sessionLinkSearch,
  sessionLinkPath,
  guestImportPath,
  guestImportPostPath as importPath,
  guestSagaPostPath,
  quickReactionPath,
  feedbackPath,
  sessionPath,
} from '#/content/paths'
import { askedParts } from '#/ui/billboard-lines'
import {
  closedSessionLink,
  issueSessionLink,
  resolveSessionLink,
} from './session-link'
import {
  votesInput,
  guestJoinInput,
  joinCodeInput,
} from '#/content/session-link'
import { tasteWeights } from '../../../packages/engine/test/recommendation/support'
import {
  pairwiseWaiting,
  filmSheets,
  holding,
  settledWrites,
  voteAction,
  voteDeck,
  phoneDeal,
  phoneVoteAction,
} from './session-votes'
import {
  linkListInput,
  householdListInput,
  moderationActionInput,
  type ListEdit,
} from '#/content/lists'
import {
  householdListAction,
  linkListAction,
  flagsQueuePage,
  moderationAction,
  moderationFromEngine,
  type Moderator,
  cloneAction,
  createAction,
  listEditor,
  myLists,
  publicList,
  saveAction,
} from './lists'
import { linkSagaInput } from '#/content/form-fields'
import { mutation } from '../../test/mutation'
import { zipOf } from '../../../packages/engine/test/imports/zip'
import {
  linkSagaAction,
  linkSagaCards,
  linkSagaFilms,
  joinCodeAction,
  linkPushAction,
  pushSettings,
} from './push'
import { MODEL } from '#/ui/billboard.fixture'
import { cartazPage, replyAction, type Billboards } from './film-page'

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
      const location = new URL(response.to ?? '', ORIGIN)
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
      const token = new URL(response.to ?? '', ORIGIN).searchParams.get('nota')
      expect(newSessionDraft(token ?? undefined, notes)?.reading).toEqual(
        reading,
      )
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
      const location = new URL(response.to ?? '', ORIGIN)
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
      const location = new URL((await search(BASIC)).to ?? '', ORIGIN)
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
      accounts: accountsFromEngine(engine),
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
      '/trakt?erro=consentimento',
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
    ).toBe('/trakt?erro=trakt')
    expect(fetchToken).not.toHaveBeenCalled()
    fetchToken.mockResolvedValueOnce(issued('original'))
    expect(
      (await trakt.handle(callback, identity)).headers.get('Location'),
    ).toBe('/trakt')
    expectCodeExchange(fetchToken, challenge)
    expect(
      (await trakt.handle(callback, identity)).headers.get('Location'),
    ).toBe('/trakt?erro=trakt')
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
      '/trakt',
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
    expect((await pending).headers.get('Location')).toBe('/trakt?erro=trakt')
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
      '/trakt',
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
    ).toBe('/trakt?erro=trakt')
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
      ).toBe('/trakt?erro=trakt')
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
      traktPage(new Request(`${ORIGIN}/trakt`, { headers }))
    const connect = (headers: Record<string, string> = { Cookie: cookie }) =>
      handleTraktRequest(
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
      expect(await page()).toEqual({ status: 'unavailable' })
      expect((await connect())?.headers.get('Location')).toBe('/trakt')
      await expectNoToken({ ...env, ...off }, 'FILMES_TRAKT_CLIENT_ID' in off)
    }

    stub({})
    expect(await handleTraktRequest(new Request(`${ORIGIN}/trakt`))).toBeNull()
    expect(await page({})).toEqual({ status: 'login' })
    expect((await connect({}))?.headers.get('Location')).toBe('/trakt')
    expect(await page()).toEqual({ status: 'disconnected', name: 'Vera' })
    expect(new URL((await connect())!.headers.get('Location')!).origin).toBe(
      'https://auth.trakt.tv',
    )

    const { callback } = await begin()
    fetchToken.mockResolvedValueOnce(issued('original'))
    await trakt.handle(callback, identity)
    expect(await page()).toEqual({ status: 'connected', name: 'Vera' })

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

describe('session-link', () => {
  const ORIGIN = 'https://cinema.example'
  const AS = { owner: 'bruno' }

  /** Bruno's Session for `attendees`, with its link issued. */
  async function openWithLink(
    fixture: SessionLinkFixture,
    attendees: string[],
    count: number,
    asked: { maxDuration?: number; noSad?: boolean } = {},
  ) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees, count, ...asked }),
      {},
      AS,
    )
    const session = opened.session.id
    const issue = (owner: string, site = ORIGIN) =>
      issueSessionLink(session, owner, engine, database, site)
    const url = await issue('bruno')
    if (!url) throw new Error('Expected a Session link')
    const search: Record<string, unknown> = Object.fromEntries(
      new URL(url).searchParams,
    )
    const read = (
      more: Record<string, unknown>,
      viewer: string | null = null,
    ) =>
      resolveSessionLink(
        sessionLinkSearch({ ...search, ...more }),
        engine,
        database,
        viewer,
      )
    return {
      fixture,
      engine,
      database,
      opened,
      session,
      url,
      search,
      issue,
      read,
    }
  }

  type Opened = Awaited<ReturnType<typeof openWithLink>>

  /** `body` on a fresh Session with its link; the engine disposed after. */
  const withLink =
    (attendees: string[], count: number, body: (o: Opened) => Promise<void>) =>
    async () => {
      const opened = await openWithLink(
        SessionLinkuseFixture(),
        attendees,
        count,
      )
      try {
        await body(opened)
      } finally {
        await opened.engine.dispose()
      }
    }

  const BRUNO = { person: 'bruno', name: 'Bruno', initial: 'B', color: 6 }
  const QUIM = { person: 'quim', name: 'Quim', initial: 'Q', color: 4 }

  test(
    'every Dono among the Presentes gets the link, not only the opener (#1076)',
    withLink(['dono', 'vera', 'iara'], 2, async ({ issue, url, read }) => {
      expect(await issue('vera')).toBe(url)
      // A Presente who is not a Dono does not.
      expect(await issue('iara')).toBeNull()
      // Vera votes as herself through it; the link alone never picks Bruno.
      expect((await read({ presente: 'vera' }, 'vera'))?.selected?.person).toBe(
        'vera',
      )
      expect((await read({ presente: 'bruno' }, 'vera'))?.selected).toBeNull()
    }),
  )

  test(
    'the public Session link opens only with its key, at the current version',
    withLink(['dono', 'iara'], 2, async ({ session, url, issue, read }) => {
      expect(await issue('bruno', '')).toBeNull()
      expect(await issue('vera')).toBeNull()
      expect(await issue('bruno')).toBe(url)
      expect(await read({ chave: 'x'.repeat(43) })).toBeNull()
      expect(await read({ chave: ['x'] })).toBeNull()
      expect(await read({ chave: '!'.repeat(43) })).toBeNull()
      expect(await read({ sessao: 'another-session' })).toBeNull()
      expect(await read({})).toEqual({
        session,
        version: 1,
        date: '2026-11-20',
        owner: 'Bruno',
        attendees: [
          { ...BRUNO, owner: true, dono: true },
          {
            person: 'iara',
            name: 'Iara',
            initial: 'I',
            color: 5,
            owner: false,
          },
        ],
        selected: null,
        shelf: [],
        films: [],
        left: { no: [], seen: [] },
        questions: 0,
      })
    }),
  )

  test(
    'the link follows the Session’s next version, with only the public card',
    withLink(['dono', 'iara'], 2, async ({ fixture, session, read }) => {
      const second = await fixture.ok(
        recommendSession({ session, attendees: ['dono', 'quim'], count: 1 }),
        {},
        AS,
      )
      expect(await read({ presente: 'iara' })).toMatchObject({
        version: 2,
        selected: null,
        films: [],
      })
      const film = second.films[0]!
      const quim = { ...QUIM, owner: false }
      const asQuim = await read({ presente: 'quim' })
      expect(asQuim).toMatchObject({
        session,
        version: 2,
        attendees: [{ ...BRUNO, owner: true }, quim],
        selected: quim,
        films: [
          {
            position: 1,
            id: film.id,
            title: film.title,
            mine: null,
            card: expect.objectContaining({ id: film.id }),
          },
        ],
        left: { no: [], seen: [] },
      })
      // Only the public card: no Evidence, Fato or Nota prevista.
      expect(JSON.stringify(asQuim)).not.toMatch(/evidence|utility|predicted/u)
    }),
  )

  test(
    'the opener is chosen only by her login, and Feedback closes the link',
    withLink(['dono', 'quim'], 1, async (o) => {
      const { fixture, engine, database, session, search, issue, read } = o
      const film = o.opened.films[0]!
      // The opener is chosen only by her login (#376): the link alone, or
      // another Dono's login, does not open it as her.
      expect((await read({ presente: 'bruno' }))?.selected).toBeNull()
      expect((await read({ presente: 'bruno' }, 'vera'))?.selected).toBeNull()
      expect(await read({ presente: 'bruno' }, 'bruno')).toMatchObject({
        selected: { ...BRUNO, owner: true },
        films: [{ id: film.id }],
        questions: 0,
      })

      await fixture.ok(recordFeedback({ session, film: null }), {}, AS)
      expect(await issue('bruno')).toBeNull()
      expect(await read({ presente: 'quim' })).toBeNull()
      // The closed Session is told apart from a broken link.
      const closed = (more: Record<string, unknown>) =>
        closedSessionLink(
          sessionLinkSearch({ ...search, ...more }),
          engine,
          database,
        )
      expect(await closed({})).toEqual({ chosen: null })
      expect(await closed({ chave: 'x'.repeat(43) })).toBeNull()
      expect(await closed({ sessao: 'another-session' })).toBeNull()
    }),
  )

  test(
    'a closed Session’s link names the film the night ended with',
    withLink(['dono', 'iara'], 1, async (o) => {
      const { fixture, engine, database, session } = o
      const search = sessionLinkSearch(o.search)
      // Still open: not closed.
      expect(await closedSessionLink(search, engine, database)).toBeNull()
      const film = o.opened.films[0]!
      await fixture.ok(recordFeedback({ session, film: film.id }), {}, AS)
      expect(await closedSessionLink(search, engine, database)).toEqual({
        chosen: film.title,
      })
    }),
  )

  const ATTENDEES = ['dono', 'iara', 'quim']

  test(
    'a Presente who sent only a Vi e gostei has voted (#397)',
    withLink(ATTENDEES, 3, async ({ fixture, session, opened }) => {
      const [a, b] = [opened.films[0]!.id, opened.films[1]!.id]
      await fixture.ok(
        castVotes({
          session,
          person: 'iara',
          version: 1,
          votes: [{ film: a, vote: 'yes' }],
        }),
        {},
        AS,
      )
      await fixture.ok(
        castVotes({
          session,
          person: 'quim',
          version: 1,
          votes: [],
          seen: [{ film: b, reaction: 'like' }],
        }),
        {},
        AS,
      )
      const tonight = await fixture.ok(sessionTonight(session), {}, AS)
      expect(tonight?.waiting).not.toContain('quim')
    }),
  )

  test(
    'Todos toparam shows on the link once every Presente sent a yes to a film (#647)',
    withLink(
      ['dono', 'iara'],
      3,
      async ({ fixture, session, opened, read }) => {
        const [a, b] = opened.films.map((f) => f.id) as [string, string]
        const send = (person: string, yes: string[], no: string[] = []) =>
          fixture.ok(
            castVotes({
              session,
              person,
              version: 1,
              votes: [
                ...yes.map((film) => ({ film, vote: 'yes' as const })),
                ...no.map((film) => ({ film, vote: 'no' as const })),
              ],
            }),
            {},
            AS,
          )
        await send('iara', [b])
        expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()

        // Both said yes to b: the match closes the Votos on it (#1511).
        await send('bruno', [a, b])
        expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()
        expect((await read({ presente: 'iara' }))?.tonight).toMatchObject({
          film: b,
          confirmed: true,
          match: true,
        })

        // A Dono undid it: Todos toparam shows.
        await fixture.ok(reopenVotes({ session }), {}, AS)
        expect((await read({ presente: 'iara' }))?.allYes).toEqual([b])
        expect((await read({ presente: 'bruno' }, 'bruno'))?.allYes).toEqual([
          b,
        ])

        await send('iara', [], [b])
        expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()
      },
    ),
  )
  test('the link labels the request with the Cartaz’s words (#939)', async () => {
    const fixture = SessionLinkuseFixture()
    const { engine, session, read } = await openWithLink(
      fixture,
      ['dono', 'iara'],
      3,
      { maxDuration: 120, noSad: true },
    )
    try {
      const link = await read({ presente: 'iara' })
      const cartaz = await fixture.ok(billboardModel({ session }), {}, AS)
      expect(link?.shelf).toEqual(askedParts(cartaz.request))
      expect(link?.shelf).toEqual(['até 2h', 'nada triste'])
    } finally {
      await engine.dispose()
    }
  })

  test('the link speaks to a child as one and leaves her age off the label (#1222)', async () => {
    const fixture = SessionLinkuseFixture()
    // Fixture Hoje 2026-11-20: Teo, born in 2016, turned 9.
    await fixture.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }))
    const { engine, session, read } = await openWithLink(
      fixture,
      ['dono', 'teo'],
      3,
      { noSad: true },
    )
    try {
      const cartaz = await fixture.ok(billboardModel({ session }), {}, AS)
      expect(askedParts(cartaz.request)).toContain('com criança de 9 anos')
      const link = await read({ presente: 'teo' })
      expect(link?.selected?.child).toBe(true)
      expect(link?.shelf).toEqual(['nada triste'])
      expect(
        link?.attendees.find((p) => p.person === 'bruno')?.child,
      ).toBeUndefined()
    } finally {
      await engine.dispose()
    }
  })

  test('Hoje é este on the link says where to watch it, as its card does (#482)', async () => {
    const fixture = SessionLinkuseFixture()
    const engine = makeEngine({
      ...fixture.vars,
      FILMES_TMDB_CHAVE: 'x',
      FILMES_GRAVACOES: RECORDINGS,
    })
    try {
      const database = join(fixture.root, 'auth.sqlite')
      const { session } = await fixture.ok(
        recommendSession({ attendees: ['dono'] }),
        {},
        AS,
      )
      await fixture.ok(
        confirmTonight({ session: session.id, film: 'tt9000104' }),
        {},
        AS,
      )
      const url = await issueSessionLink(
        session.id,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      const search = Object.fromEntries(new URL(url!).searchParams)
      const view = await resolveSessionLink(
        sessionLinkSearch({ ...search, presente: 'bruno' }),
        engine,
        database,
        'bruno',
      )

      expect(
        view?.tonight?.watchProviders?.flatrate.map((p) => p.name),
      ).toEqual(['Netflix', 'Claro video'])
    } finally {
      await engine.dispose()
    }
  })

  test(
    'the link names who nominated each film, “você” for her (#506, #935)',
    withLink(
      ['dono', 'iara', 'quim'],
      2,
      async ({ fixture, session, opened, read }) => {
        const [first, second] = opened.films.map((film) => film.id)
        await fixture.ok(
          nominateFilm({ session, person: 'iara', film: first! }),
          {},
          AS,
        )
        await fixture.ok(
          nominateFilm({ session, person: 'quim', film: second! }),
          {},
          AS,
        )
        const view = await read({ presente: 'iara' })
        expect(view?.nominated).toBe(2)
        const nominations = Object.fromEntries(
          (view?.films ?? []).map((film) => [film.id, film.nomination]),
        )
        expect(nominations[first!]).toEqual({ by: ['você'], yours: true })
        expect(nominations[second!]).toEqual({ by: ['Quim'], yours: false })
      },
    ),
  )

  test(
    'what she marked in Quem já viu? joins her "já viu" line on the link (#1354)',
    withLink(
      ['dono', 'iara'],
      3,
      async ({ fixture, session, opened, read }) => {
        const [a] = opened.films
        if (!a) throw new Error('Expected a film on the list')
        await fixture.ok(
          answerSeenCheck({ session, person: 'iara', films: [{ film: a.id }] }),
          {},
          AS,
        )
        const view = await read({ presente: 'iara' })
        expect(view?.films.map((f) => f.id)).not.toContain(a.id)
        expect(view?.left.seen).toEqual([a.title])
        expect((await read({ presente: 'bruno' }, 'bruno'))?.left.seen).toEqual(
          [],
        )
      },
    ),
  )
})

describe('session-votes', () => {
  const ORIGIN = 'https://cinema.example'

  /** A Session for the Dono and Iara, opened by Bruno, and its link. */
  async function linkedSession(
    fixture: ReturnType<typeof SessionVotesuseFixture>,
  ) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const first = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)
    /** Her Votos posted from the link; only the logged-in Dono votes as
     * the opener (#376). */
    const post = (presente: string, body: string) =>
      voteAction(
        {
          ...command(votesInput, {
            headers: {
              origin: ORIGIN,
            },
            fields: body,
          }),
          search: sessionLinkSearch({ ...link, presente }),
        },
        engine,
        database,
        ORIGIN,
        presente === 'bruno' ? 'bruno' : null,
      )
    const done = (r: import('./form-post').Result) =>
      new URL(r.to ?? '', ORIGIN).searchParams.get('feito')
    const ids = first.films.map((f) => f.id)
    return { engine, database, session, link, ids, post, done }
  }

  test('a Presente’s no swaps the film and redoes the Session; her yes stays and leaves her deck', async () => {
    const fixture = SessionVotesuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const first = await fixture.ok(
        recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const session = first.session.id
      const [a, b, c] = first.films.map((f) => f.id)
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      if (!url) throw new Error('Expected a Session link')
      const link = Object.fromEntries(new URL(url).searchParams)
      const as = (presente?: string) =>
        presente === undefined ? link : { ...link, presente }
      // The opener votes logged in (#376); the guests, without a login.
      // The link's pages send no referrer, so a browser posts their form
      // with `Origin: null` and says where it came from in `Sec-Fetch-Site`.
      const post = (
        search: Record<string, string>,
        body: string,
        from: Record<string, string> = {
          origin: 'null',
          'sec-fetch-site': 'same-origin',
        },
      ) =>
        voteAction(
          {
            ...command(votesInput, {
              headers: {
                ...from,
              },
              fields: body,
            }),
            search: sessionLinkSearch(search),
          },
          engine,
          database,
          ORIGIN,
          search.presente === 'bruno' ? 'bruno' : null,
        )
      const deck = (presente: string) =>
        voteDeck(
          sessionLinkSearch(as(presente)),
          engine,
          database,
          presente === 'bruno' ? 'bruno' : null,
        )
      const films = async () =>
        (
          await resolveSessionLink(
            sessionLinkSearch(as('bruno')),
            engine,
            database,
            'bruno',
          )
        )?.films.map((f) => f.id)

      const refused = (from: Record<string, string>) =>
        post(as('iara'), `versao=1&nao=${b}`, from).then((r) => r.status)
      expect(
        await refused({ origin: 'null', 'sec-fetch-site': 'cross-site' }),
      ).toBe(403)
      expect(await refused({ origin: 'https://evil.example' })).toBe(403)
      expect(await refused({ origin: 'null' })).toBe(403)
      const anonymous = await post(as(), `versao=1&nao=${b}`)
      expect(anonymous.to).toBeDefined()
      expect(anonymous.to).toMatch(/^\/participar\?/)
      expect(await films()).toEqual([a, b, c])

      expect(await deck('iara')).toMatchObject({
        version: 1,
        films: first.films.map(({ position, id, title }) => ({
          position,
          id,
          title,
          mine: null,
          card: expect.objectContaining({ id, year: expect.any(Number) }),
        })),
        left: { no: [], seen: [] },
      })

      const nowhere = await post({}, `versao=1&nao=${b}`)
      expect(nowhere.to).toBe('/participar')
      const refusedVersion = await post(as('iara'), `versao=9&nao=${b}`)
      expect(
        new URL(refusedVersion.to ?? '', ORIGIN).searchParams.get('erro'),
      ).toBe('indisponivel')
      expect(await films()).toEqual([a, b, c])

      const voted = await post(as('iara'), `versao=1&sim=${a}&nao=${b}`)
      expect(voted.to).toBeDefined()
      const back = new URL(voted.to ?? '', ORIGIN)
      expect(back.pathname).toBe('/participar/votar')
      expect(Object.fromEntries(back.searchParams)).toEqual({
        ...as('iara'),
        feito: 'regerada',
      })
      const now = await films()
      expect(now).toHaveLength(3)
      expect(now).toContain(a)
      expect(now).toContain(c)
      expect(now).not.toContain(b)

      // Her yes stands on the film that stayed; her no took the other out.
      const mine = await deck('iara')
      expect(mine?.version).toBe(2)
      expect(mine?.films.map((f) => f.id)).toEqual(now)
      expect(
        mine?.films.filter((f) => f.mine).map((f) => [f.id, f.mine]),
      ).toEqual([[a, 'yes']])
      expect(mine?.left).toEqual({ no: [first.films[1]?.title], seen: [] })
      // The film her no brought in came after her last Voto: new to her
      // (#380). Bruno has not voted yet, so nothing is new to him.
      const came = now?.filter((film) => film !== a && film !== c)
      expect(mine?.films.filter((f) => f.new).map((f) => f.id)).toEqual(came)
      const brunos = await deck('bruno')
      expect(brunos?.films.map((f) => f.id)).toEqual(now)
      expect(brunos?.films.some((f) => f.new)).toBe(false)

      // His yes on c and the newcomer moves nothing: there is no Ordem
      // (#1529), and no redo. A yes on a, hers too, would be the match
      // (#1511): he leaves it out.
      const newcomer = now?.find((film) => film !== a && film !== c)
      expect((await deck('bruno'))?.films.find((f) => f.id === a)?.match).toBe(
        true,
      )
      const his = [c, newcomer].map((film) => `sim=${film}`).join('&')
      const yes = await post(as('bruno'), `versao=2&${his}`, {
        origin: ORIGIN,
      })
      expect(new URL(yes.to ?? '', ORIGIN).searchParams.get('feito')).toBe(
        'votado',
      )
      expect(await films()).toEqual(now)
      expect((await deck('bruno'))?.version).toBe(2)

      // His yes on a, hers too, is the match (#1511): the Votos close on it,
      // and the post goes back to the link's list.
      const matched = await post(as('bruno'), `versao=2&sim=${a}`, {
        origin: ORIGIN,
      })
      expect(new URL(matched.to ?? '', ORIGIN).pathname).toBe('/participar')
      expect((await deck('iara'))?.closed).toBe(true)

      await fixture.ok(
        recordFeedback({ session, film: null }),
        {},
        { owner: 'bruno' },
      )
      const closed = await post(as('iara'), `versao=2&nao=${c}`)
      expect(closed.to).toMatch(/^\/participar\?/)
      expect(await deck('iara')).toBeNull()
    } finally {
      await engine.dispose()
    }
  })

  test('two Presentes posting at once both count', async () => {
    const fixture = SessionVotesuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const first = await fixture.ok(
        recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const session = first.session.id
      const [a, b, c] = first.films.map((f) => f.id)
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      if (!url) throw new Error('Expected a Session link')
      const link = Object.fromEntries(new URL(url).searchParams)
      const post = (presente: string, body: string) =>
        voteAction(
          {
            ...command(votesInput, {
              headers: {
                origin: ORIGIN,
              },
              fields: body,
            }),
            search: sessionLinkSearch({ ...link, presente }),
          },
          engine,
          database,
          ORIGIN,
          presente === 'bruno' ? 'bruno' : null,
        )

      const answers = await Promise.all([
        post('iara', `versao=1&nao=${a}`),
        post('bruno', `versao=1&nao=${c}`),
      ])

      expect(
        answers.map((r) =>
          new URL(r.to ?? '', ORIGIN).searchParams.get('feito'),
        ),
      ).toEqual(['regerada', 'regerada'])
      const films = (
        await resolveSessionLink(
          sessionLinkSearch({ ...link, presente: 'bruno' }),
          engine,
          database,
          'bruno',
        )
      )?.films.map((f) => f.id)
      expect(films).toHaveLength(3)
      expect(films).toContain(b)
      expect(films).not.toContain(a)
      expect(films).not.toContain(c)
    } finally {
      await engine.dispose()
    }
  })

  test('a sim from an older deck on a film that already left is named on the deck', async () => {
    const fixture = SessionVotesuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const first = await fixture.ok(
        recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const session = first.session.id
      const [a, b] = first.films.map((f) => f.id)
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      if (!url) throw new Error('Expected a Session link')
      const link = Object.fromEntries(new URL(url).searchParams)
      const post = (presente: string, body: string) =>
        voteAction(
          {
            ...command(votesInput, {
              headers: {
                origin: ORIGIN,
              },
              fields: body,
            }),
            search: sessionLinkSearch({ ...link, presente }),
          },
          engine,
          database,
          ORIGIN,
          presente === 'bruno' ? 'bruno' : null,
        )
      const where = (r: import('./form-post').Result) =>
        new URL(r.to ?? '', ORIGIN).searchParams

      await post('iara', `versao=1&nao=${b}`)
      // Bruno's deck still showed version 1: his sim on b came too late.
      const late = where(await post('bruno', `versao=1&sim=${a}&sim=${b}`))
      expect(late.get('fora')).toBe(b)
      const deck = await voteDeck(
        sessionLinkSearch({ ...link, presente: 'bruno' }),
        engine,
        database,
        'bruno',
      )
      expect(deck?.version).toBe(2)
      expect(deck?.stale).toBeUndefined()
      const told = await voteDeck(
        {
          ...sessionLinkSearch({ ...link, presente: 'bruno' }),
          fora: `${b},${a},zz`,
        },
        engine,
        database,
        'bruno',
      )
      // Only a film the Session showed and no longer shows is named.
      expect(told?.stale).toEqual([first.films[1]?.title])

      const onTime = where(await post('iara', `versao=2&sim=${a}`))
      expect(onTime.get('fora')).toBeNull()
    } finally {
      await engine.dispose()
    }
  })

  test('only the logged-in Dono votes as the opener; a visitor with the link cannot', async () => {
    const fixture = SessionVotesuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const first = await fixture.ok(
        recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const session = first.session.id
      const [a, b, c] = first.films.map((f) => f.id)
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      if (!url) throw new Error('Expected a Session link')
      // The Votar button's address: the link's swipe, as the opener.
      const asOpener = {
        ...Object.fromEntries(new URL(url).searchParams),
        presente: 'bruno',
      }
      const post = (viewer: string | null, body: string) =>
        voteAction(
          {
            ...command(votesInput, {
              headers: {
                origin: ORIGIN,
              },
              fields: body,
            }),
            search: sessionLinkSearch(asOpener),
          },
          engine,
          database,
          ORIGIN,
          viewer,
        )
      const films = async () =>
        (
          await resolveSessionLink(
            sessionLinkSearch(asOpener),
            engine,
            database,
            'bruno',
          )
        )?.films.map((f) => f.id)

      // Logged out, or logged in as another Dono: the link does not open as
      // her, and nothing is recorded.
      for (const viewer of [null, 'vera']) {
        expect(
          (
            await resolveSessionLink(
              sessionLinkSearch(asOpener),
              engine,
              database,
              viewer,
            )
          )?.selected,
        ).toBeNull()
        expect(
          await voteDeck(sessionLinkSearch(asOpener), engine, database, viewer),
        ).toBeNull()
        const refused = await post(viewer, `versao=1&nao=${b}`)
        expect(refused.to).toBeDefined()
        expect(refused.to).toMatch(/^\/participar\?/)
        expect(await films()).toEqual([a, b, c])
      }

      // Logged in as her: her deck, and her no swaps the film as a guest's.
      expect(
        (await voteDeck(sessionLinkSearch(asOpener), engine, database, 'bruno'))
          ?.films,
      ).toHaveLength(3)
      const voted = await post('bruno', `versao=1&sim=${a}&nao=${b}`)
      expect(new URL(voted.to ?? '', ORIGIN).searchParams.get('feito')).toBe(
        'regerada',
      )
      const now = await films()
      expect(now).toContain(a)
      expect(now).not.toContain(b)
    } finally {
      await engine.dispose()
    }
  })

  test('the deck’s sheet has the public facts and only her own Evidence and Nota prevista; the Dono’s has everyone’s', async () => {
    const fixture = SessionVotesuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const opened = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
        tasteWeights(fixture, 3, 5),
        {
          owner: 'bruno',
        },
      )
      const session = opened.session.id
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      if (!url) throw new Error('Expected a Session link')
      const link = Object.fromEntries(new URL(url).searchParams)
      const film = opened.films.find((f) => f.title === 'Pequenos Milagres')!

      const teo = await voteDeck(
        sessionLinkSearch({ ...link, presente: 'teo' }),
        engine,
        database,
        null,
      )
      const owner = await filmSheets(engine, session, 'all')

      expect(teo?.people.map((p) => [p.slug, p.label])).toEqual([
        ['teo', 'Você'],
      ])
      const sheet = teo?.films.find((f) => f.id === film.id)?.sheet
      expect(sheet).toMatchObject({
        imdbUrl: expect.stringContaining(film.id),
        votesText: expect.any(String),
        predictedRatings: [],
      })
      for (const f of teo?.films ?? []) {
        expect(f.sheet?.lines.flatMap((l) => l.people) ?? []).not.toContain(
          'bruno',
        )
        expect(f.sheet?.predictedRatings).toEqual([])
      }
      expect(owner.people.map((p) => [p.slug, p.label])).toEqual([
        ['bruno', 'Você'],
        ['teo', 'Teo'],
      ])
      expect(
        owner.sheets.get(film.id)?.predictedRatings.map((p) => p.person),
      ).toEqual(['bruno'])
    } finally {
      await engine.dispose()
    }
  })

  test('the Dono who opens the deck by her login sees everyone’s Evidence and Nota prevista, as on the Cartaz', async () => {
    const fixture = SessionVotesuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const opened = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'iara'], count: 50 }),
        tasteWeights(fixture, 3, 5),
        {
          owner: 'bruno',
        },
      )
      const session = opened.session.id
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      if (!url) throw new Error('Expected a Session link')
      const link = Object.fromEntries(new URL(url).searchParams)

      // Votar on her Cartaz (#376): the opener, chosen by her login.
      const dono = await voteDeck(
        sessionLinkSearch({ ...link, presente: 'bruno' }),
        engine,
        database,
        'bruno',
      )
      const cartaz = await filmSheets(engine, session, 'all')

      expect(dono?.people.map((p) => [p.slug, p.label])).toEqual([
        ['bruno', 'Você'],
        ['iara', 'Iara'],
      ])
      expect(
        dono?.films.flatMap(
          (f) => f.sheet?.lines.flatMap((l) => l.people) ?? [],
        ),
      ).toContain('iara')
      // In the fixture only bruno has a Nota prevista; the sheets are the
      // Cartaz's, Nota prevista included.
      for (const f of dono?.films ?? [])
        expect(f.sheet).toEqual(cartaz.sheets.get(f.id))
    } finally {
      await engine.dispose()
    }
  })

  test('a guest’s vi takes the film out and waits for the Dono; the Dono’s lands at once', async () => {
    const fixture = SessionVotesuseFixture()
    const { engine, database, session, link, ids, post, done } =
      await linkedSession(fixture)
    const [a, b, c] = ids
    try {
      const films = async () =>
        (
          await resolveSessionLink(
            sessionLinkSearch({ ...link, presente: 'bruno' }),
            engine,
            database,
            'bruno',
          )
        )?.films.map((f) => f.id)

      expect(done(await post('iara', `versao=1&sim=${a}&naogostei=${b}`))).toBe(
        'regerada',
      )
      expect(await films()).not.toContain(b)
      // The end screen names the film her "vi" took out, apart from her
      // não (#420, #1288).
      const iaras = await resolveSessionLink(
        sessionLinkSearch({ ...link, presente: 'iara' }),
        engine,
        database,
        null,
      )
      expect(iaras?.left).toEqual({ no: [], seen: [expect.any(String)] })
      expect(await pairwiseWaiting(session, engine)).toEqual([
        expect.objectContaining({
          person: 'iara',
          seen: [
            { film: expect.objectContaining({ id: b }), reaction: 'dislike' },
          ],
        }),
      ])

      expect(done(await post('bruno', `versao=2&gostei=${c}`))).toBe('regerada')
      expect(await films()).not.toContain(c)
      expect(await pairwiseWaiting(session, engine)).toHaveLength(1)
      const bruno = await fixture.ok(personView('bruno'))
      expect(bruno.stated).toContainEqual(
        expect.objectContaining({ target: c, reaction: 'like' }),
      )
    } finally {
      await engine.dispose()
    }
  })

  test('a guest’s Nunca mais takes the film out and vetoes it on her at once (#400)', async () => {
    const fixture = SessionVotesuseFixture()
    const { engine, database, link, ids, post, done } =
      await linkedSession(fixture)
    const [a, b] = ids
    try {
      expect(done(await post('iara', `versao=1&sim=${a}&nuncamais=${b}`))).toBe(
        'regerada',
      )
      const shown = await resolveSessionLink(
        sessionLinkSearch({ ...link, presente: 'bruno' }),
        engine,
        database,
        'bruno',
      )
      expect(shown?.films.map((f) => f.id)).not.toContain(b)
      const iara = await fixture.ok(personView('iara'))
      expect(iara.vetoes).toEqual([
        expect.objectContaining({ text: 'nunca mais', target: b }),
      ])
    } finally {
      await engine.dispose()
    }
  })

  test('a guest’s Já vi, mas reveria waits for the Dono and the film stays (#401)', async () => {
    const { engine, session, ids, post, done } = await linkedSession(
      SessionVotesuseFixture(),
    )
    const [a] = ids
    try {
      expect(done(await post('iara', `versao=1&sim=${a}&reveria=${a}`))).toBe(
        'votado',
      )
      expect(await pairwiseWaiting(session, engine)).toEqual([
        expect.objectContaining({
          person: 'iara',
          seen: [
            { film: expect.objectContaining({ id: a }), reaction: 'rewatch' },
          ],
        }),
      ])
    } finally {
      await engine.dispose()
    }
  })

  test('her round is the engine’s deck, the others’ sins first; a round of nãos asks for more (#1530)', async () => {
    const { engine, database, link, ids, post, done } = await linkedSession(
      SessionVotesuseFixture(),
    )
    const [a, b, c] = ids
    const round = async (presente: string) =>
      (
        await voteDeck(
          sessionLinkSearch({ ...link, presente }),
          engine,
          database,
          null,
        )
      )?.round.map((f) => f.id)
    try {
      expect(await round('iara')).toEqual(ids)
      expect(
        done(
          await post('bruno', `versao=1&deck=${a}&deck=${b}&sim=${b}&nao=${a}`),
        ),
      ).toBe('regerada')
      const next = await round('iara')
      expect(next?.[0]).toBe(b)
      expect(next).not.toContain(a)
      expect(done(await post('iara', `versao=2&deck=${c}&nao=${c}`))).toBe(
        'mais',
      )
    } finally {
      await engine.dispose()
    }
  })

  // The same-phone hand-off does not wait for the save (#1584): a read of
  // the Session waits for the posts in flight, the failed one too.
  test('a read of the Session waits for its posts in flight, and only for its own', async () => {
    const gate = Promise.withResolvers<void>()
    const failing = Promise.withResolvers<void>()
    const post = holding('s1', () => gate.promise)
    const refused = holding('s1', () => failing.promise)
    const read = settledWrites('s1').then(() => 'read')
    const now = (p: Promise<string>) =>
      Promise.race([p, Promise.resolve('now')])
    expect(await now(read)).toBe('now')
    await settledWrites('s2')
    gate.resolve()
    await post
    expect(await now(read)).toBe('now')
    failing.reject(new Error('refused'))
    await expect(refused).rejects.toThrow('refused')
    expect(await read).toBe('read')
    await settledWrites('s1')
  })
})

describe('household-list', () => {
  const ORIGIN = 'https://cinema.example'
  const CASA = 'casa-do-bruno'
  const JARDIM = 'tt9000301'

  const owner = (person: string): Owner => ({
    person,
    name: person,
    email: `${person}@example.org`,
    admin: false,
  })
  const BRUNO = owner('bruno')
  const VERA = owner('vera')

  const engineFor = (fixture: HouseholdListFixture) => {
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    return engine
  }

  const post = (
    path: string,
    fields: Record<string, string>,
    origin = ORIGIN,
  ) =>
    command(path === '/participar/lista' ? linkListInput : householdListInput, {
      search: new URL(path, ORIGIN).searchParams,
      headers: { origin },
      fields: new URLSearchParams(fields),
    })

  const act = (
    fixture: HouseholdListFixture,
    fields: Record<string, string>,
    who: Owner | null = BRUNO,
    origin = ORIGIN,
  ) =>
    householdListAction(
      post(`/casas/${CASA}/lista`, fields, origin),
      CASA,
      who,
      engineFor(fixture),
      ORIGIN,
    )

  describe('POST /casas/<slug>/lista, refused', () => {
    it('refuses a form that is not one, a film not in the Catálogo and a stranger', async () => {
      const fixture = HouseholdListuseFixture()
      expect((await act(fixture, { acao: 'x', filme: JARDIM })).to).toBe(
        `/casas/${CASA}?lista=falha`,
      )
      // "Pôr na lista" with no film picked from the search (#938).
      expect((await act(fixture, { acao: 'por', filme: '' })).to).toBe(
        `/casas/${CASA}?lista=filme`,
      )
      expect(
        (await act(fixture, { acao: 'por', filme: 'tt0000000', volta: '/s' }))
          .to,
      ).toBe(`/casas/${CASA}?lista=falha`)
      expect(
        (await act(fixture, { acao: 'por', filme: JARDIM }, VERA)).to,
      ).toBe('/casas?erro=casa')
      expect(
        (await act(fixture, { acao: 'por', filme: JARDIM }, null)).to,
      ).toBe('/entrar')
      expect(
        (await act(fixture, { acao: 'por', filme: JARDIM }, BRUNO, 'https://x'))
          .status,
      ).toBe(403)
    })
  })

  /** An open Session of the Casa, Bruno's, with Teo and Iara, and its link. */
  async function casaSession(
    fixture: HouseholdListFixture,
    household?: string,
  ) {
    const engine = engineFor(fixture)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['dono', 'teo', 'iara'],
        count: 2,
        ...(household !== undefined && { household }),
      }),
      {},
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const { sessao, chave } = Object.fromEntries(new URL(url).searchParams) as {
      sessao: string
      chave: string
    }
    return { engine, database, session, link: { sessao, chave } }
  }

  describe('the Lista da Casa on the Link da Sessão (2)', () => {
    it('lets her put a film on the list from the link, signed by the Dono', async () => {
      const fixture = HouseholdListuseFixture()
      const setup = await casaSession(fixture, CASA)
      const view = await resolveSessionLink(
        { ...setup.link, presente: 'teo' },
        setup.engine,
        setup.database,
        null,
      )
      expect(view?.wanted?.list.household).toBe(CASA)

      const send = (fields: Record<string, string>, origin = ORIGIN) =>
        linkListAction(
          post(
            '/participar/lista',
            { ...setup.link, presente: 'teo', ...fields },
            origin,
          ),
          setup.engine,
          setup.database,
          ORIGIN,
          null,
        )
      const home = sessionLinkPath(setup.session, setup.link.chave, 'teo')
      const done = await send({ acao: 'por', filme: JARDIM })
      expect(done.to).toBe(home)
      const [entry] = (
        await fixture.ok(readHouseholdList({ household: CASA }), undefined, {
          owner: 'bruno',
        })
      ).films
      expect(entry).toMatchObject({ film: JARDIM, addedBy: 'teo' })

      expect(
        (
          await send({
            acao: 'tirar',
            filme: JARDIM,
            volta: '/participar/votar',
          })
        ).to,
      ).toBe('/participar/votar')
      expect((await send({ acao: 'x', filme: JARDIM })).to).toBe(
        `${home}&lista=falha`,
      )
      expect((await send({ acao: 'por', filme: 'tt0000000' })).to).toBe(
        `${home}&lista=falha`,
      )
      expect(
        (await send({ acao: 'por', filme: JARDIM }, 'https://x')).status,
      ).toBe(403)
    })
  })

  describe('the Lista da Casa on the Link da Sessão, more', () => {
    it('sends a Session without a Casa back to the link’s start', async () => {
      const fixture = HouseholdListuseFixture()
      const setup = await casaSession(fixture)
      const done = await linkListAction(
        post('/participar/lista', {
          ...setup.link,
          presente: 'teo',
          acao: 'por',
          filme: JARDIM,
        }),
        setup.engine,
        setup.database,
        ORIGIN,
        null,
      )
      expect(done.to).toBe('/participar')
    })
  })

  const MODERATION_ORIGIN = 'http://localhost'

  const moderationPost = (
    fields: Record<string, string>,
    origin = MODERATION_ORIGIN,
  ) => {
    const body = new URLSearchParams(fields)
    return command(moderationActionInput, {
      fields: body,
      headers: { origin },
    })
  }

  type User = { owner: Moderator; account: string }

  const signUp = async (
    fixture: HouseholdListFixture,
    sub: string,
    name: string,
  ) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return {
      owner: { person: result.login.person, admin: false },
      account: result.account,
    }
  }

  const makeAdmin = (fixture: HouseholdListFixture, user: User): User => {
    const path = `people/${user.owner.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    return { ...user, owner: { ...user.owner, admin: true } }
  }

  /** The engine as `user`'s Conta, as the app runs each request. */
  const as = async <A>(
    fixture: HouseholdListFixture,
    user: User | null,
    task: (moderation: ReturnType<typeof moderationFromEngine>) => Promise<A>,
  ) => {
    const base = makeEngine(fixture.vars)
    const engine: Engine = {
      run: (effect, options) =>
        base.run(effect, { account: user?.account ?? null, ...options }),
      dispose: base.dispose,
    }
    try {
      return await task(moderationFromEngine(engine))
    } finally {
      await base.dispose()
    }
  }

  const moderationAct = (
    fixture: HouseholdListFixture,
    user: User,
    fields: Record<string, string>,
    origin = MODERATION_ORIGIN,
  ) =>
    as(fixture, user, (m) =>
      moderationAction(
        moderationPost(fields, origin),
        user.owner,
        m,
        MODERATION_ORIGIN,
      ),
    )

  const location = (response: import('./form-post').Result) => response.to

  it('refuse a reason "outro" without a text, a gone Perfil, and the admins’ forms to anyone else', async () => {
    const fixture = HouseholdListuseFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')

    const noText = await moderationAct(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:beto',
      motivo: 'other',
      voltar: '/u/beto',
    })
    const nobody = await moderationAct(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:ninguem',
      motivo: 'spam',
      voltar: '/u/ninguem',
    })
    const own = await moderationAct(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:ana',
      motivo: 'spam',
    })
    const notAdmin = await moderationAct(fixture, ana, {
      acao: 'manter',
      denuncia: '000001',
    })
    const unknown = await moderationAct(fixture, ana, { acao: 'apagar' })

    expect(location(noText)).toBe('/u/beto?moderacao-erro=texto')
    expect(location(nobody)).toBe('/u/ninguem?moderacao-erro=sumiu')
    expect(location(own)).toBe('/meu-gosto?moderacao-erro=pedido')
    expect(notAdmin.status).toBe(403)
    expect(location(unknown)).toBe('/meu-gosto?moderacao-erro=pedido')
    expect(await as(fixture, ana, (m) => flagsQueuePage(m))).toBeNull()
  })

  /** Ana's public entry, with Beto's comment on it. */
  const commented = async (fixture: HouseholdListFixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    const byAna = { account: ana.account, owner: 'ana' }
    const entry = await fixture.ok(
      watch('ana', { film: 'tt9000101', text: 'O farol.' }),
      {},
      byAna,
    )
    const said = await fixture.ok(
      comment({ target: entry.target, text: 'Chato demais.' }),
      {},
      { account: beto.account, owner: 'beto' },
    )
    return { ana, beto, carla, back: '/u/ana/viu/tt9000101', said }
  }

  describe('an admin’s Ocultar of a Comentário público', () => {
    it('an admin hides it at once, resolving its Denúncia; no one else may', async () => {
      const fixture = HouseholdListuseFixture()
      const { carla, back, said } = await commented(fixture)
      const dora = makeAdmin(fixture, await signUp(fixture, 'dora', 'Dora'))
      await moderationAct(fixture, carla, {
        acao: 'denunciar',
        alvo: `comment:${said.id}`,
        motivo: 'spam',
      })
      const hide = {
        acao: 'ocultar-item',
        alvo: `comment:${said.id}`,
        motivo: 'harassment',
        voltar: back,
      }

      const refused = await moderationAct(fixture, carla, hide)
      const hidden = await moderationAct(fixture, dora, hide)

      expect(refused.status).toBe(403)
      expect(location(hidden)).toBe(
        `${back}?moderacao=item-ocultado#comentarios`,
      )
      expect(await as(fixture, dora, (m) => flagsQueuePage(m))).toEqual([])
      const thread = (user: User) =>
        fixture.ok(
          publicComments({ target: said.target, viewer: user.owner.person }),
          {},
          { account: user.account, owner: user.owner.person },
        )
      expect((await thread(carla)).comments).toEqual([])
      expect((await thread(dora)).comments).toEqual([
        expect.objectContaining({
          id: said.id,
          hidden: { on: '2026-11-20', reason: 'Assédio' },
        }),
      ])
    })
  })

  it('takes only a form of this site, and sends no login to /entrar', async () => {
    const fixture = HouseholdListuseFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    const foreign = await moderationAct(
      fixture,
      ana,
      { acao: 'bloquear', perfil: 'beto' },
      'https://evil.example',
    )
    const anonymous = await as(fixture, null, (m) =>
      moderationAction(
        moderationPost({ acao: 'bloquear' }),
        null,
        m,
        MODERATION_ORIGIN,
      ),
    )

    expect(foreign.status).toBe(403)
    expect(location(anonymous)).toBe('/entrar')
  })
})

describe('lists', () => {
  const ORIGIN = 'http://localhost'

  /** A new Conta and her own Pessoa, as her first login makes them. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    const owner: Owner = {
      person: result.login.person,
      name,
      email: `${sub}@example.org`,
      admin: false,
    }
    return { as, owner }
  }

  const withEngine = async <A>(
    fixture: Fixture,
    task: (engine: Engine) => Promise<A>,
  ): Promise<A> => {
    const engine = makeEngine(fixture.vars)
    try {
      return await task(engine)
    } finally {
      await engine.dispose()
    }
  }

  const command = <T>(data: T, origin = ORIGIN) => {
    const http = new Request('http://localhost/_serverFn/test', {
      method: 'POST',
      headers: { origin },
    })
    return { http, headers: http.headers, data }
  }

  const location = (response: import('./form-post').Result) => response.to

  const draft = (id: string, changes: Partial<ListEdit> = {}): ListEdit => ({
    id,
    title: 'Faróis',
    description: 'Os do mar.',
    ranked: false,
    visibility: 'private',
    items: [],
    query: '',
    ...changes,
  })

  it("is unknown for someone else's Lista, and so is her save", async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const bia = await signUp(fixture, 'bia', 'Bia')
    const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
    await withEngine(fixture, async (engine) => {
      expect(await listEditor(engine, bia.owner, list.id)).toBe('unknown')
      expect(await listEditor(engine, bia.owner, 'nenhuma')).toBe('unknown')
      const response = await saveAction(
        command(draft(list.id)),
        bia.owner,
        engine,
        ORIGIN,
      )
      expect(location(response)).toBe(`/listas/${list.id}?erro=falha`)
      const kept = await listEditor(engine, ana.owner, list.id)
      expect(kept !== null && kept !== 'unknown' && kept.description).toBe(null)
    })
  })

  it('is unknown when private, to anyone but her', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const list = await fixture.ok(
      listCreate({ title: 'Só minha', visibility: 'private' }),
      {},
      ana.as,
    )
    await withEngine(fixture, async (engine) => {
      expect(await publicList(engine, 'ana', list.id, null)).toBe('unknown')
      expect(await publicList(engine, 'ana', 'nenhuma', null)).toBe('unknown')
      expect(await publicList(engine, 'ninguem', list.id, null)).toBe('unknown')
      expect(await publicList(engine, 'ana', list.id, 'ana')).toMatchObject({
        viewer: 'owner',
      })
      const refused = await cloneAction(
        command({ id: list.id }),
        { person: 'bruno', name: 'Bruno', email: 'b@x.org', admin: false },
        engine,
        ORIGIN,
      )
      expect(location(refused)).toBe('/listas?erro=falha')
    })
  })

  it('is null when the engine cannot answer', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
    const engine = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
    try {
      expect(await publicList(engine, 'ana', list.id, null)).toBeNull()
      expect(await listEditor(engine, ana.owner, list.id)).toBeNull()
      expect(await myLists(engine, ana.owner)).toBeNull()
      const failed = await createAction(
        command({ title: 'Faróis' }),
        ana.owner,
        engine,
        ORIGIN,
      )
      // The app's rule for an error with no reason of its own (`failureOf`).
      expect(location(failed)).toBe('/listas?erro=indisponivel')
    } finally {
      await engine.dispose()
    }
    // What the broken engine did not do.
    expect(
      (await fixture.ok(listGet({ id: list.id, viewer: 'ana' }))).title,
    ).toBe('Faróis')
  })
})

describe('join-code', () => {
  const ORIGIN = 'https://cinema.example'
  const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

  const post = (
    path: string,
    body: FormData | URLSearchParams,
    headers: Record<string, string> = SAME,
  ) =>
    mutation({
      search: new URL(path, ORIGIN).searchParams,
      headers,
      fields: body,
    })

  async function linkSession(fixture: JoinCodeFixture) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams) as {
      sessao: string
      chave: string
    }
    return { fixture, engine, database, session, link }
  }

  const joinAs = (
    setup: Awaited<ReturnType<typeof linkSession>>,
    fields: Record<string, string>,
    headers?: Record<string, string>,
  ) =>
    guestJoinAction(
      command(guestJoinInput, {
        fields: new URLSearchParams({ ...setup.link, ...fields }),
        headers: headers ?? SAME,
      }),
      setup.engine,
      setup.database,
      ORIGIN,
    )

  type Setup = Awaited<ReturnType<typeof linkSession>>

  /** A Session with its link, given to `body` and disposed after it. */
  const withLink = (body: (setup: Setup) => Promise<void>) => async () => {
    const setup = await linkSession(JoinCodeuseFixture())
    try {
      await body(setup)
    } finally {
      await setup.engine.dispose()
    }
  }

  test(
    '"Não estou na lista" makes her a Presente and opens her taste step first',
    withLink(async (setup) => {
      const { engine, database, session, link } = setup
      const joined = await joinAs(setup, { nome: 'Marina' })
      expect(joined.to).toBeDefined()
      // "Traga o seu gosto" before anything else (#1490).
      expect(joined.to).toBe(
        guestImportPath(session, link.chave, 'marina', { start: true }),
      )
      const view = await resolveSessionLink(
        sessionLinkSearch({ ...link, presente: 'marina' }),
        engine,
        database,
        null,
      )
      expect(view?.selected).toMatchObject({
        person: 'marina',
        name: 'Marina',
        guest: true,
      })
      expect(view?.version).toBe(2)
      expect(view?.questions).toBeGreaterThan(0)
    }),
  )

  test(
    'a name the link refuses goes back to the names with why',
    withLink(async (setup) => {
      const { session, link } = setup
      expect(
        (
          await joinAs(
            setup,
            { nome: 'Marina' },
            { origin: 'https://x.example' },
          )
        ).status,
      ).toBe(403)
      const names = sessionLinkPath(session, link.chave)
      for (const [nome, refusal] of [
        // Iara is in filmes, not in this Session.
        ['Iara', 'existe'],
        ['', 'nome'],
        ['x'.repeat(41), 'longo'],
      ] as const)
        expect((await joinAs(setup, { nome })).to).toBe(
          `${names}&entrada=${refusal}`,
        )
      // A Presente's name, any case, says whose (#1099).
      expect((await joinAs(setup, { nome: '  teo ' })).to).toBe(
        `${names}&entrada=presente&quem=teo`,
      )
      // A key that does not open the Session creates no one.
      const forged = await joinAs(setup, {
        nome: 'Rita',
        chave: 'x'.repeat(43),
      })
      expect(forged.to).toBe(sessionLinkPath(session, 'x'.repeat(43)))
    }),
  )

  const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

  const olgaZip = () =>
    zipOf(
      readdirSync(OLGA)
        .filter((name) => name.endsWith('.csv'))
        .sort()
        .map((name) => [name, readFileSync(join(OLGA, name))] as const),
    )

  const upload = (content: Uint8Array, name: string) => {
    const form = new FormData()
    form.set('acao', 'arquivo')
    form.set('arquivo', new File([Buffer.from(content)], name))
    return form
  }

  const OLGA_ZIP = 'letterboxd-olga-2026-11-20-utc.zip'

  /** Olga joined by the link; `send` posts an import as `person`. */
  const asGuest = (body: (setup: Setup, send: Send) => Promise<void>) =>
    withLink(async (setup) => {
      await joinAs(setup, { nome: 'Olga' })
      const { session, link, engine, database } = setup
      const send: Send = async (person, form) =>
        new URL(
          (
            await guestImportAction(
              post(importPath(session, link.chave, person), form),
              engine,
              database,
              ORIGIN,
            )
          ).to!,
          ORIGIN,
        )
      await body(setup, send)
    })

  type Send = (person: string, form: FormData) => Promise<URL>

  test(
    'the link imports nothing for someone the Dono invited',
    asGuest(async ({ session, link }, send) => {
      const teo = await send('teo', upload(olgaZip(), OLGA_ZIP))
      expect(`${teo.pathname}${teo.search}`).toBe(
        sessionLinkPath(session, link.chave, 'teo'),
      )
      const wrong = await send('olga', upload(new Uint8Array([1, 2]), 'a.zip'))
      expect(wrong.searchParams.get('erro')).toBe('origem')
    }),
  )

  test(
    'a guest says she saw a Saga: recorded with its Fonte, the Session redone (#1490)',
    asGuest(async ({ fixture, session, link, engine, database }) => {
      const olga = sessionLinkSearch({ ...link, presente: 'olga' })
      const cards = await linkSagaCards(olga, null, engine, database)
      expect(cards?.map((c) => c.label)).toContain('Trilogia do Cais')
      // Only the link's guest reads them.
      const teo = sessionLinkSearch({ ...link, presente: 'teo' })
      expect(await linkSagaCards(teo, null, engine, database)).toBeNull()
      const cais = await linkSagaFilms(olga, 'Q9016501', engine, database)
      expect(cais?.films.map((f) => f.id)).toEqual([
        'tt9016501',
        'tt9016502',
        'tt9016503',
        'tt9016504',
      ])
      // The sheet shows each film's cover (#1513): a poster or none.
      expect(cais?.films.every((f) => f.poster !== undefined)).toBe(true)
      const form = new FormData()
      form.set('saga', 'Q9016501')
      form.append('filme', 'tt9016501')
      form.append('filme', 'tt9016502')
      form.set('nota-tt9016502', '8')
      const sent = await linkSagaAction(
        command(linkSagaInput, {
          headers: SAME,
          fields: form,
          search: new URL(
            guestSagaPostPath(session, link.chave, 'olga'),
            ORIGIN,
          ).searchParams,
        }),
        engine,
        database,
        ORIGIN,
      )
      const back = new URL(sent.to!, ORIGIN)
      expect(back.pathname).toBe('/participar')
      expect(back.searchParams.get('trouxe')).toBe('saga')
      expect(back.searchParams.get('filmes')).toBe('2')
      expect(back.searchParams.get('notas')).toBe('1')
      const seen = await linkSagaFilms(olga, 'Q9016501', engine, database)
      expect(seen?.films.map((f) => f.seen)).toEqual([true, true, false, false])
      const front = (await fixture.ok(readSession(session))).frontmatter
      expect((front.get('versions') as unknown[]).length).toBe(2)
    }),
  )

  async function setup(fixture: JoinCodeFixture) {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const text = readFileSync(
      join(fixture.data, 'sessions', `${session}.md`),
      'utf8',
    )
    const front = yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as { join_code: string }
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const limit = attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 })
    const type = (
      code: string,
      now = 0,
      headers: Record<string, string> = SAME,
    ) =>
      joinCodeAction(
        command(joinCodeInput, {
          headers: { ...headers, 'x-forwarded-for': '203.0.113.7' },
          fields: new URLSearchParams({ codigo: code }),
        }),
        engine,
        database,
        ORIGIN,
        limit,
        now,
      )
    return { fixture, engine, database, session, code: front.join_code, type }
  }

  test('the code typed in lower case lands on the Session link', async () => {
    const { engine, database, session, code, type } =
      await setup(JoinCodeuseFixture())
    try {
      const answer = await type(code.toLowerCase())

      expect(answer.to).toBeDefined()
      const location = answer.to ?? ''
      expect(location).toMatch(/^\/participar\?sessao=/u)
      const search = Object.fromEntries(new URL(location, ORIGIN).searchParams)
      const link = await resolveSessionLink(
        sessionLinkSearch(search),
        engine,
        database,
        null,
      )
      expect(link?.session).toBe(session)
    } finally {
      await engine.dispose()
    }
  })

  test('a told Session and an unknown code go back to the field, saying which', async () => {
    const { engine, session, code, type } = await setup(JoinCodeuseFixture())
    try {
      expect((await type('ZZZZZZ')).to).toBe('/participar?codigo=inexistente')
      const told = await engine.run(recordFeedback({ session, film: null }))
      expect(told.exitCode).toBe(0)
      expect((await type(code)).to).toBe('/participar?codigo=contada')
    } finally {
      await engine.dispose()
    }
  })

  test('after five wrong codes in a minute, even the right one waits', async () => {
    const { engine, code, type } = await setup(JoinCodeuseFixture())
    try {
      for (let n = 0; n < 4; n++) await type('ZZZZZZ', n * 1000)
      // The fifth wrong code says the wait at once (#1425).
      expect((await type('ZZZZZZ', 4000)).to).toBe(
        '/participar?codigo=espera&segundos=60',
      )

      expect((await type(code, 6000)).to).toBe(
        '/participar?codigo=espera&segundos=58',
      )
      expect((await type(code, 4000 + 60_000)).to).toMatch(
        /^\/participar\?sessao=/u,
      )
    } finally {
      await engine.dispose()
    }
  })

  test('a form of another site is refused', async () => {
    const { engine, code, type } = await setup(JoinCodeuseFixture())
    try {
      const answer = await type(code, 0, {
        origin: 'https://other.example',
        'sec-fetch-site': 'cross-site',
      })
      expect(answer.status).toBe(403)
    } finally {
      await engine.dispose()
    }
  })

  // The push opt-in of the Session link (#583, map #457): a Presente the
  // link chose subscribes this browser for herself, signed as the Session's
  // Dono, through `/participar/avisos`; the link never subscribes anyone
  // else.

  const ANDROID =
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
  const PHONE = {
    endpoint: 'https://push.example/phone',
    keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
  }

  const linkPushPost = (body: unknown, origin = ORIGIN) =>
    new Request(`${ORIGIN}/participar/avisos`, {
      method: 'POST',
      headers: {
        origin,
        'content-type': 'application/json',
        'user-agent': ANDROID,
      },
      body: JSON.stringify(body),
    })

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })

  async function linkPushLinkSession(fixture: JoinCodeFixture) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 1 }),
      {},
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const { sessao, chave } = Object.fromEntries(new URL(url).searchParams)
    const act = (body: Record<string, unknown>, origin?: string) =>
      linkPushAction(
        linkPushPost({ sessao, chave, ...body }, origin),
        engine,
        database,
        ORIGIN,
      )
    return { engine, act }
  }

  test('the chosen Presente subscribes this browser for herself, signed as the Dono', async () => {
    const fixture = JoinCodeuseFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(
      fixture.data,
      '-c',
      'user.name=x',
      '-c',
      'user.email=x@x',
      'commit',
      '--quiet',
      '-m',
      'initial',
    )
    const { engine, act } = await linkPushLinkSession(fixture)
    const status = {
      action: 'status',
      presente: 'teo',
      endpoint: PHONE.endpoint,
    }

    expect(await (await act(status)).json()).toEqual({ subscribed: false })
    const on = await act({
      action: 'subscribe',
      presente: 'teo',
      subscription: PHONE,
    })
    expect(on.status).toBe(200)
    expect(await on.json()).toEqual({ subscribed: true })
    expect((await pushSettings('teo', engine))?.devices).toEqual([
      {
        endpoint: PHONE.endpoint,
        device: 'Chrome no Android',
        createdOn: '2026-11-20',
        kinds: null,
      },
    ])
    expect(git(fixture.data, 'log', '-1', '--format=%an|%s').trim()).toBe(
      'Bruno|push subscribe teo',
    )
    expect(await (await act(status)).json()).toEqual({ subscribed: true })
  })

  test('the link subscribes no one it did not choose', async () => {
    const { engine, act } = await linkPushLinkSession(JoinCodeuseFixture())
    const subscribe = (presente: string) =>
      act({ action: 'subscribe', presente, subscription: PHONE })

    // Iara is not among this Session's Presentes; the Dono who opened it is
    // never chosen by the link alone.
    expect((await subscribe('iara')).status).toBe(404)
    expect((await subscribe('bruno')).status).toBe(404)
    expect(
      (
        await linkPushAction(
          linkPushPost({
            sessao: 'other',
            chave: 'x'.repeat(43),
            presente: 'teo',
            action: 'subscribe',
            subscription: PHONE,
          }),
          engine,
          join(JoinCodeuseFixture().root, 'auth.sqlite'),
          ORIGIN,
        )
      ).status,
    ).toBe(404)
    expect((await pushSettings('iara', engine))?.devices).toEqual([])
    expect((await pushSettings('bruno', engine))?.devices).toEqual([])
  })

  test('refuses another site and a body it cannot read', async () => {
    const { engine, act } = await linkPushLinkSession(JoinCodeuseFixture())
    const body = { action: 'subscribe', presente: 'teo', subscription: PHONE }
    expect((await act(body, 'https://evil.example')).status).toBe(403)
    expect(
      (await act({ ...body, subscription: { endpoint: 'x' } })).status,
    ).toBe(400)
    expect((await act({ action: 'status', presente: 'teo' })).status).toBe(400)
    expect((await pushSettings('teo', engine))?.devices).toEqual([])
  })

  test('answers it is unavailable when her file cannot be read', async () => {
    const fixture = JoinCodeuseFixture()
    const { act } = await linkPushLinkSession(fixture)
    rmSync(join(fixture.data, 'people', 'teo.md'))
    const status = {
      action: 'status',
      presente: 'teo',
      endpoint: PHONE.endpoint,
    }
    expect((await act(status)).status).toBe(503)
    const on = { action: 'subscribe', presente: 'teo', subscription: PHONE }
    expect((await act(on)).status).toBe(503)
  })

  test('a Session with no Dono on file still subscribes her, from a browser that does not say what it is', async () => {
    const fixture = JoinCodeuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 1 }),
    )
    const url = await issueSessionLink(
      opened.session.id,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const { sessao, chave } = Object.fromEntries(new URL(url).searchParams)
    const response = await linkPushAction(
      new Request(`${ORIGIN}/participar/avisos`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({
          sessao,
          chave,
          presente: 'teo',
          action: 'subscribe',
          subscription: PHONE,
        }),
      }),
      engine,
      database,
      ORIGIN,
    )
    expect(await response.json()).toEqual({ subscribed: true })
    expect((await pushSettings('teo', engine))?.devices).toHaveLength(1)
  })

  const START = { after: null, again: false, away: [] }

  test('the Dono’s phone deals turns from her, the others’ sins first; a não swaps the film; other forms are refused', async () => {
    const fixture = JoinCodeuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const first = await fixture.ok(
        recommendSession({ attendees: ['iara', 'bruno'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const session = first.session.id
      // The link's key, which the phone signs her link with.
      await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
      const deal = await phoneDeal(session, 'bruno', START, engine, database)
      expect(deal?.turns.map((p) => p.person)).toEqual(['bruno', 'iara'])
      expect(deal?.person).toBe('bruno')
      const [a, b] = deal?.films.map((f) => f.id) ?? []
      if (!a || !b) throw new Error('Expected two films')
      const post = (body: string[][], origin = ORIGIN) =>
        phoneVoteAction(
          command(phoneVotesInput, {
            headers: {
              origin,
            },
            fields: new URLSearchParams(body).toString(),
          }),
          { person: 'bruno' },
          session,
          engine,
          database,
          ORIGIN,
        )
      const bruno = [
        ['presente', 'bruno'],
        ['nao', a],
        ['sim', b],
      ]
      expect((await post(bruno, 'https://x')).status).toBe(403)
      expect(
        (
          await post([
            ['presente', 'lara'],
            ['nao', a],
          ])
        ).status,
      ).toBe(404)
      expect((await post(bruno)).status).toBe(204)

      // Iara's turn starts with Bruno's sim; his não is out of every deck.
      const next = await phoneDeal(
        session,
        'bruno',
        { after: 'bruno', again: false, away: [] },
        engine,
        database,
      )
      expect(next?.person).toBe('iara')
      expect(next?.films[0]).toMatchObject({ id: b, yes: ['bruno'] })
      expect(next?.films.map((f) => f.id)).not.toContain(a)

      // Iara away: Bruno is the one here, and his sim is the match.
      const alone = await phoneDeal(
        session,
        'bruno',
        { after: 'iara', again: false, away: ['iara'] },
        engine,
        database,
      )
      expect(alone?.person).toBe('bruno')
      expect(alone?.films.map((f) => f.id)).not.toContain(b)
    } finally {
      await engine.dispose()
    }
  })
})

describe('feedback', () => {
  const BRUNO = { person: 'bruno' }
  const ORIGIN = 'http://localhost'
  const ID = '2026-11-20-iara'

  const failure = (code: ErrorCode, message = `mensagem de ${code}`) =>
    ({ exitCode: 1, output: { error: { code, message } } }) as Outcome<never>

  const SESSION: SessionItem = {
    id: ID,
    date: '2026-11-20',
    request: null,
    attendees: [],
    recommendation: [],
    open: true,
    chosen: null,
    moods: [],
    constraints: [],
    version: 1,
    toTell: true,
    additions: [],
  }

  const sessions = (list: Outcome<SessionItem[]>): Sessions => ({
    list: async () => list,
    options: async () => failure('missing_database'),
    presets: async () => failure('missing_database'),
    open: async () => failure('missing_database'),
    read: async () => failure('missing_database'),
  })

  function fake(answer?: Awaited<ReturnType<Billboards['answer']>>) {
    const answered = vi.fn<Billboards['answer']>(
      async () =>
        answer ?? {
          exitCode: 0,
          output: { regenerated: true, note: { warnings: [], addition: null } },
        },
    )
    const billboards: Billboards = {
      model: async () => ({
        exitCode: 0,
        output: { model: MODEL, warnings: ['sem chave do TMDB'] },
      }),
      answer: answered,
    }
    return { billboards, answered }
  }

  const post = (text: string | null, origin = ORIGIN) => {
    const body = new URLSearchParams()
    if (text !== null) body.append('texto', text)
    return command(replyInput, {
      fields: body,
      headers: { origin },
    })
  }

  const MARKED = `#cartaz ${ID} v2\n1 tt9000104 · trocar\n`

  /** `replyAction` on the Session `ID`, as `owner` (Bruno by default). */
  const act = (
    request: ReturnType<typeof post>,
    billboards: Billboards,
    notes = new Notes(),
    owner: typeof BRUNO | null = BRUNO,
  ) => replyAction(request, owner, ID, billboards, notes, ORIGIN)

  describe('replyAction refusing', () => {
    it('sends nothing with no mark, and only for a Dono of this site', async () => {
      const { billboards, answered } = fake()
      for (const text of [null, `#cartaz ${ID} v2\n`])
        expect((await act(post(text), billboards)).to).toBe(
          `/sessoes/${ID}?erro=nada`,
        )
      expect((await act(post(MARKED), billboards, new Notes(), null)).to).toBe(
        '/entrar',
      )
      expect(
        (await act(post(MARKED, 'https://evil.example'), billboards)).status,
      ).toBe(403)
      expect(answered).not.toHaveBeenCalled()
    })

    it.each<[ErrorCode, 'answer' | 'redo', string, boolean]>([
      ['invalid_usage', 'answer', 'texto', false],
      ['closed_session', 'answer', 'fechada', false],
      ['unknown_session', 'answer', 'indisponivel', true],
      ['invalid_usage', 'redo', 'regerar', true],
      ['closed_session', 'redo', 'fechada', false],
    ])('says why: %s at %s', async (code, stage, refusal, logged) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { billboards } = fake({ ...failure(code), stage })
      expect((await act(post(MARKED), billboards)).to).toBe(
        `/sessoes/${ID}?erro=${refusal}`,
      )
      expect(log.mock.calls.length > 0).toBe(logged)
      log.mockRestore()
    })
  })

  describe('cartazPage', () => {
    it('has the Session, its Cartaz, the note’s reading, and the note’s and the sources’ warnings once', async () => {
      const notes = new Notes()
      const reading = {
        understood: [],
        notUnderstood: ['Ana'],
        ambiguities: [],
      }
      const token = notes.remember({
        warnings: ['só 1 passou', 'sem chave do TMDB'],
        addition: 'chegou a Ana',
        reading,
      })
      expect(
        await cartazPage(
          ID,
          token,
          sessions({ exitCode: 0, output: [SESSION] }),
          fake().billboards,
          notes,
        ),
      ).toEqual({
        session: SESSION,
        billboard: MODEL,
        warnings: ['só 1 passou', 'sem chave do TMDB'],
        addition: 'chegou a Ana',
        reading,
      })
    })
  })

  describe('cartazPage when the engine says no', () => {
    it('is unknown, null, or without a Cartaz (logged) when the engine says so', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { billboards } = fake()
      const notes = new Notes()
      expect(
        await cartazPage(
          'x',
          undefined,
          sessions({ exitCode: 0, output: [SESSION] }),
          billboards,
          notes,
        ),
      ).toBe('unknown')
      expect(
        await cartazPage(
          ID,
          undefined,
          sessions(failure('missing_database')),
          billboards,
          notes,
        ),
      ).toBeNull()
      const broken: Billboards = {
        ...billboards,
        model: async () => failure('invalid_data'),
      }
      expect(
        await cartazPage(
          ID,
          'gone',
          sessions({ exitCode: 0, output: [SESSION] }),
          broken,
          notes,
        ),
      ).toEqual({
        session: SESSION,
        billboard: null,
        warnings: [],
        addition: null,
      })
      expect(log).toHaveBeenCalledWith(
        'engine: invalid_data: mensagem de invalid_data',
      )
      log.mockRestore()
    })
  })

  describe('Notes', () => {
    it('keep nothing to say, and forget after half an hour', () => {
      let now = 0
      const notes = new Notes(() => now)
      expect(notes.remember({ warnings: [], addition: null })).toBeUndefined()
      const token = notes.remember({ warnings: ['a'], addition: null })
      now = 29 * 60 * 1000
      expect(notes.recall(token)).toEqual({ warnings: ['a'], addition: null })
      now = 31 * 60 * 1000
      expect(notes.recall(token)).toBeNull()
      expect(notes.recall(undefined)).toBeNull()
    })

    it('keep at most 200, forgetting the oldest', () => {
      const notes = new Notes(() => 0)
      const first = notes.remember({ warnings: ['0'], addition: null })
      for (let i = 1; i <= 201; i++)
        notes.remember({ warnings: [String(i)], addition: null })
      expect(notes.recall(first)).toBeNull()
    })
  })

  const FEEDBACK_OWNER: Owner = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }

  const feedbackFailure = (code: ErrorCode): Outcome<never> => ({
    exitCode: 1,
    output: { error: { code, message: `mensagem de ${code}` } },
  })

  const FEEDBACK_SESSION: FeedbackSession = {
    id: '2026-11-20-quim',
    date: '2026-11-20',
    request: null,
    attendees: [
      { person: 'bruno', name: 'Bruno', owner: true },
      { person: 'quim', name: 'Quim', owner: false },
    ],
    recommendation: [
      { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    ],
    moods: [],
    constraints: [],
    additions: [],
    stars: {},
    earlier: [],
  }

  const TOLD: ToldFeedback = {
    session: FEEDBACK_SESSION.id,
    chosen: 'tt9000101',
    reactions: [
      { person: 'bruno', rating: 9, report: null, comment: 'lindo' },
      { person: 'quim', rating: null, report: 'disliked', comment: null },
    ],
  }

  const RECORDED: FeedbackResult = {
    session: {
      id: FEEDBACK_SESSION.id,
      file: `sessions/${FEEDBACK_SESSION.id}.md`,
    },
    chosen: null,
    facts: [],
    withoutReaction: [],
  }

  /** A Feedback that answers from fixed outcomes, and remembers what it was
   * asked to record. */
  function feedbackFake(
    outcomes: {
      sessions?: Outcome<FeedbackSession[]>
      satisfaction?: Outcome<SatisfactionNow>
      record?: Outcome<FeedbackResult>
      told?: Outcome<ToldFeedback | null>
    } = {},
  ) {
    const record = vi.fn<Feedback['record']>(
      async () => outcomes.record ?? { exitCode: 0, output: RECORDED },
    )
    const feedback: Feedback = {
      sessions: async () =>
        outcomes.sessions ?? { exitCode: 0, output: [FEEDBACK_SESSION] },
      told: async () => outcomes.told ?? { exitCode: 0, output: TOLD },
      satisfaction: async (attendees) =>
        outcomes.satisfaction ?? {
          exitCode: 0,
          output: {
            people: attendees.map((person) => ({
              person,
              satisfaction: null,
              line: null,
            })),
            disagreement: null,
          },
        },
      episodes: async () => ({ exitCode: 0, output: { shows: {} } }),
      record,
    }
    return { feedback, record }
  }

  const feedbackPost = (
    fields: Record<string, string>,
    origin: string | null = ORIGIN,
  ) => {
    const body = new URLSearchParams(fields)
    return command(feedbackActionInput, {
      fields: body,
      headers: origin === null ? {} : { origin },
    })
  }

  const FORM = { filme: 'tt9000101', 'reacao.bruno': 'nota:8' }

  /** `feedbackAction` on the Session, as `owner` (Bruno by default). */
  const feedbackAct = (
    request: ReturnType<typeof feedbackPost>,
    feedback: Feedback,
    owner: Owner | null = FEEDBACK_OWNER,
  ) =>
    feedbackAction(
      request,
      FEEDBACK_SESSION.id,
      owner,
      feedback,
      new Notes(),
      ORIGIN,
    )

  describe('feedbackAction', () => {
    it('carries a Trakt warning to the closed Session', async () => {
      const warnings = ['Não foi possível concluir o envio ao Trakt.']
      const notes = new Notes()
      const { feedback } = feedbackFake({
        record: { exitCode: 0, output: { ...RECORDED, warnings } },
      })
      const response = await feedbackAction(
        feedbackPost(FORM),
        FEEDBACK_SESSION.id,
        FEEDBACK_OWNER,
        feedback,
        notes,
        ORIGIN,
      )
      const location = new URL(response.to!, ORIGIN)
      expect(location.searchParams.get('feito')).toBe('contada')
      expect(
        notes.recall(location.searchParams.get('nota') ?? undefined)?.warnings,
      ).toEqual(warnings)
    })
  })

  describe('feedbackAction refusing', () => {
    it('goes back to the form with what the page refused', async () => {
      const { feedback, record } = feedbackFake()
      const response = await feedbackAct(
        feedbackPost({ 'comentario.quim': 'x' }),
        feedback,
      )
      expect(response.to).toBe(
        '/sessoes/2026-11-20-quim/contar?erro=comentario',
      )
      expect(record).not.toHaveBeenCalled()
    })

    it('refuses an episode that is not an IMDb id (#523)', async () => {
      const { feedback, record } = feedbackFake()
      const response = await feedbackAct(
        feedbackPost({ filme: 'tt9050701', 'episodio.tt9050701': 'T1E2' }),
        feedback,
      )
      expect(response.to).toBe('/sessoes/2026-11-20-quim/contar?erro=pedido')
      expect(record).not.toHaveBeenCalled()
    })

    it.each<[ErrorCode, string]>([
      ['closed_session', '/sessoes/2026-11-20-quim?feito=ja-contada'],
      ['unknown_film', '/sessoes/2026-11-20-quim/contar?erro=desconhecido'],
      ['ambiguous_film', '/sessoes/2026-11-20-quim/contar?erro=ambiguo'],
      ['invalid_usage', '/sessoes/2026-11-20-quim/contar?erro=pedido'],
      ['unknown_person', '/sessoes/2026-11-20-quim/contar?erro=pedido'],
      ['unknown_session', '/sessoes/2026-11-20-quim'],
      ['missing_database', '/sessoes/2026-11-20-quim/contar?erro=falha'],
    ])('says why the engine refused %s', async (code, location) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { feedback } = feedbackFake({ record: feedbackFailure(code) })
      const response = await feedbackAct(feedbackPost(FORM), feedback)
      expect(response.to).toBe(location)
      expect(log.mock.calls.length > 0).toBe(code === 'missing_database')
      log.mockRestore()
    })
  })

  /** The feedback form posted with `fields`, as Bruno, on a fake. */
  const search = (fields: Record<string, string>, notes = new Notes()) => {
    const { feedback, record } = feedbackFake()
    const response = feedbackAction(
      feedbackPost(fields),
      FEEDBACK_SESSION.id,
      FEEDBACK_OWNER,
      feedback,
      notes,
      ORIGIN,
    )
    return { response, record }
  }
  const searched = (location: string | undefined) =>
    new URL(location ?? '', ORIGIN)

  describe('the Catálogo search in feedbackAction, with Enter', () => {
    it('Enter with a title not searched yet searches instead of recording', async () => {
      const { response, record } = search({
        filme: 'outro',
        busca: 'fronteira',
        buscado: '',
        tecla: 'enter',
        'reacao.bruno': 'nota:8',
      })
      const location = searched((await response).to)
      expect(location.searchParams.get('buscar')).toBe('fronteira')
      expect(record).not.toHaveBeenCalled()
    })

    it('Enter with the title already searched, or a click on the button, records', async () => {
      const enter = search({
        filme: 'outro',
        busca: 'Café Amargo',
        buscado: 'Café Amargo',
        tecla: 'enter',
        'reacao.bruno': 'nota:8',
      })
      expect((await enter.response).to).toBe(
        '/sessoes/2026-11-20-quim?feito=contada',
      )
      const click = search({
        filme: 'outro',
        busca: 'Café Amargo',
        buscado: '',
        'reacao.bruno': 'nota:8',
      })
      expect((await click.response).to).toBe(
        '/sessoes/2026-11-20-quim?feito=contada',
      )
    })
  })

  describe('correcting a told Session (#344)', () => {
    it('fills the form with what was told, for a Dono who was there', async () => {
      const { feedback } = feedbackFake()
      const correction = await feedbackCorrection(FEEDBACK_SESSION.id, feedback)
      expect(correction).toMatchObject({
        page: { id: FEEDBACK_SESSION.id },
        film: 'tt9000101',
        draft: {
          bruno: { reaction: 'nota:9', comment: 'lindo' },
          quim: { reaction: 'relato:nao-gostou' },
        },
      })
    })

    it('a Feedback only Como foi wrote is partial, each reaction her own (#1074)', async () => {
      const { feedback } = feedbackFake()
      const told = await feedback.told(FEEDBACK_SESSION.id)
      if (told.exitCode !== 0 || told.output === null) throw new Error('told')
      const { feedback: partial } = feedbackFake({
        told: { exitCode: 0, output: { ...told.output, partial: true } },
      })
      const correction = await feedbackCorrection(FEEDBACK_SESSION.id, partial)
      expect(correction).toMatchObject({
        partial: true,
        page: { theirOwn: ['bruno', 'quim'], partialFilm: told.output.chosen },
      })
      expect(
        await feedbackCorrection(FEEDBACK_SESSION.id, feedback),
      ).not.toHaveProperty('partial')
    })

    it('is unknown to a Dono who was not there, or while the Session is open', async () => {
      const away = {
        ...FEEDBACK_SESSION,
        attendees: FEEDBACK_SESSION.attendees.map((a) => ({
          ...a,
          owner: false,
        })),
      }
      const { feedback: other } = feedbackFake({
        sessions: { exitCode: 0, output: [away] },
      })
      expect(await feedbackCorrection(FEEDBACK_SESSION.id, other)).toBe(
        'unknown',
      )
      const { feedback: open } = feedbackFake({
        told: { exitCode: 0, output: null },
      })
      expect(await feedbackCorrection(FEEDBACK_SESSION.id, open)).toBe(
        'unknown',
      )
    })

    it('records it as a correction and says so on the Session', async () => {
      const { feedback, record } = feedbackFake()
      const response = await feedbackAct(
        feedbackPost({ ...FORM, corrigir: 'sim' }),
        feedback,
      )
      expect(record.mock.calls[0]?.[1]).toMatchObject({ correct: true })
      expect(response.to).toBe(
        `/sessoes/${FEEDBACK_SESSION.id}?feito=corrigida`,
      )
    })

    it('a refused correction goes back to the correction’s form', async () => {
      const { feedback } = feedbackFake({
        record: feedbackFailure('invalid_usage'),
      })
      const response = await feedbackAct(
        feedbackPost({ ...FORM, corrigir: 'sim' }),
        feedback,
      )
      expect(response.to).toBe(
        `/sessoes/${FEEDBACK_SESSION.id}/contar?erro=pedido&corrigir=sim`,
      )
    })
  })

  const QUICK_REACTION_ORIGIN = 'https://cinema.example'
  const AS = { owner: 'bruno' }

  const quickReactionPost = (
    session: string,
    person: string,
    fields: Record<string, string>,
    headers: Record<string, string> = { origin: QUICK_REACTION_ORIGIN },
  ) =>
    command(quickReactionInput, {
      search: new URL(
        `${QUICK_REACTION_ORIGIN}${quickReactionPath(session, person)}/enviar`,
      ).searchParams,
      headers,
      fields: new URLSearchParams(fields),
    })

  /** Bruno's open Session with Teo, and the Como foi link of each. */
  async function opened(fixture: FeedbackFixture) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
      {},
      AS,
    )
    const keyOf = async (person: string) => {
      const url = await quickReactionLink(
        session.id,
        person,
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      if (url === null) throw new Error('Expected a Como foi link')
      const parsed = new URL(url)
      expect(parsed.pathname).toBe(quickReactionPath(session.id, person))
      return parsed.searchParams.get('chave')!
    }
    /** Bruno confirms the suggested film for tonight. */
    const confirm = async () => {
      const suggested = await fixture.ok(sessionTonight(session.id))
      return fixture.ok(
        confirmTonight({ session: session.id, film: suggested!.film }),
        {},
        AS,
      )
    }
    return { engine, database, id: session.id, keyOf, confirm }
  }

  test('the Como foi link gives one Presente her Nota in one tap', async () => {
    const fixture = FeedbackuseFixture()
    const { engine, database, id, keyOf, confirm } = await opened(fixture)
    try {
      const teo = await keyOf('teo')
      const page = (person: string, chave: string, on = engine) =>
        quickReactionPage({ session: id, person, chave }, on, database)

      // No film yet: the Dono goes to Contar como foi, Teo waits, with
      // the way back to the Link da Sessão as her (#939).
      const waiting = await page('teo', teo)
      expect(waiting).toMatchObject({ state: 'noFilm', tell: null })
      expect(waiting.state === 'noFilm' && waiting.link).toMatch(
        new RegExp(`^/participar\\?sessao=${id}&chave=.+&presente=teo$`, 'u'),
      )
      expect(await page('bruno', await keyOf('bruno'))).toEqual({
        state: 'noFilm',
        tell: feedbackPath(id),
        link: null,
      })

      const { film, title } = await confirm()
      expect(await page('teo', teo)).toMatchObject({
        state: 'film',
        name: 'Teo',
        film: { id: film, title },
        rating: null,
        session: null,
        // Teo was on the list from the start: no guest's Trazer gosto.
        taste: null,
      })

      const sent = await quickReactionAction(
        quickReactionPost(id, 'teo', { chave: teo, nota: '8' }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(sent.to).toBeDefined()
      expect(sent.to).toBe(`${quickReactionPath(id, 'teo')}?chave=${teo}`)
      expect(await page('teo', teo)).toMatchObject({ state: 'film', rating: 8 })
      expect(await fixture.ok(recordedFeedback(id))).toMatchObject({
        chosen: film,
        reactions: [{ person: 'teo', rating: 8 }],
      })
      // A Dono sees the way to the Session.
      expect(await page('bruno', await keyOf('bruno'))).toMatchObject({
        state: 'film',
        rating: null,
        session: sessionPath(id),
      })

      // Mudar: another Nota replaces hers.
      await quickReactionAction(
        quickReactionPost(id, 'teo', { chave: teo, nota: '6' }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(await page('teo', teo)).toMatchObject({ rating: 6 })
    } finally {
      await engine.dispose()
    }
  })

  test('a tampered, borrowed or old key is refused', async () => {
    const fixture = FeedbackuseFixture()
    const { engine, database, id, keyOf } = await opened(fixture)
    try {
      const teo = await keyOf('teo')
      const page = (person: string, chave: string, on = engine) =>
        quickReactionPage({ session: id, person, chave }, on, database)
      const expired = { state: 'expired' }
      expect(await page('teo', `${teo.slice(0, -1)}x`)).toEqual(expired)
      expect(await page('bruno', teo)).toEqual(expired)
      expect(await page('teo', 'x')).toEqual(expired)
      expect(
        await quickReactionPage(
          { session: 'nada', person: 'teo', chave: teo },
          engine,
          database,
        ),
      ).toEqual(expired)

      // Valid 14 days from the day it was issued (the fixture's 2026-11-20).
      const on = (day: string) =>
        makeEngine({ ...fixture.vars, FILMES_HOJE: day })
      const later = on('2026-12-04')
      const tooLate = on('2026-12-05')
      try {
        expect(await page('teo', teo, later)).toMatchObject({
          state: 'noFilm',
          tell: null,
        })
        expect(await page('teo', teo, tooLate)).toEqual(expired)
      } finally {
        await later.dispose()
        await tooLate.dispose()
      }

      // A refused key, or another site's form, records nothing.
      const refused = await quickReactionAction(
        quickReactionPost(id, 'teo', {
          chave: `${teo.slice(0, -1)}x`,
          nota: '8',
        }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(refused.to).toBeDefined()
      expect(refused.to).toBe(
        `${quickReactionPath(id, 'teo')}?chave=${teo.slice(0, -1)}x`,
      )
      const elsewhere = await quickReactionAction(
        quickReactionPost(
          id,
          'teo',
          { chave: teo, nota: '8' },
          {
            origin: 'https://elsewhere.example',
          },
        ),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(elsewhere.status).toBe(403)
      expect(await fixture.ok(recordedFeedback(id))).toBeNull()
    } finally {
      await engine.dispose()
    }
  })

  test('Não vi records nothing, and a Nota without a film is refused', async () => {
    const fixture = FeedbackuseFixture()
    const { engine, database, id, keyOf, confirm } = await opened(fixture)
    try {
      const teo = await keyOf('teo')
      const send = (nota: string) =>
        quickReactionAction(
          quickReactionPost(id, 'teo', { chave: teo, nota }),
          id,
          'teo',
          engine,
          database,
          QUICK_REACTION_ORIGIN,
        )
      const back = `${quickReactionPath(id, 'teo')}?chave=${teo}`
      // No film yet: nothing to rate.
      expect((await send('8')).to).toBe(`${back}&erro=1`)
      expect((await send('nao-vi')).to).toBe(`${back}&erro=1`)
      await confirm()
      expect((await send('nao-vi')).to).toBe(`${back}&nao-vi=1`)
      expect((await send('11')).to).toBe(`${back}&erro=1`)
      expect(await fixture.ok(recordedFeedback(id))).toBeNull()
    } finally {
      await engine.dispose()
    }
  })
})

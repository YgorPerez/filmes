import { describe, expect, it, vi, test, onTestFinished } from 'vite-plus/test'
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { forgetAddonAnswers } from '../../server/sources'
import { forgetSubtitles } from '../../server/subtitles/index'
import {
  progress,
  tvPosition,
  pairTv,
  readPeople,
  makeEngine,
  type Engine,
  signIn,
  type ErrorCode,
  type Outcome,
  computePredictions,
  recommendSession,
  recordFeedback,
  childBirthYearSet,
  type SetupGuide,
  castVotes,
  type ErrorReason,
  type CsvPreview,
  type Vars,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
  ROOT,
} from '../../../packages/engine/test/fixture.ts'
import {
  appEngine,
  asRequestAccount,
  asSessionLink,
  engineReady,
  engineVars,
  reloadOnStart,
  warmOnStart,
  peopleDirectory,
} from './engine'
import { setRequestAccount, withRequestScope } from './server-env'
import { appFilmPage } from './film-page'
import { healthAnswer } from './operations'
import { personActionInput } from '#/content/people-mutations'
import { command, submitted } from '../../test/domain-command'
import { execFileSync } from 'node:child_process'
import {
  parseAction,
  type PersonAction,
  type NewPersonForm,
} from '#/content/person-action'
import type { Owner } from './owners'
import {
  tvOrigin,
  tvCasa,
  tvOwner,
  householdRequests,
  tvPairingSetup,
  pairedDevice,
  pairedEpisodes,
  protectedPair,
  playback,
  direct,
  sources,
  personalPlayback,
  episodeReport,
  recordedEpisode,
  offlinePlayback,
  groupEpisode,
  episodeResolver,
  seriesWithTwoHouses,
  premiumizePlayback,
  phoneResolutions,
  deviceLogin,
  ambiguousEpisode,
  protectedPositions,
  setFinderPin,
  removeIara,
  saveDebrid,
} from '../../test/finder'
import {
  ownerAuthor,
  peopleFromEngine,
  peopleList,
  personAction,
  personPage,
  type People,
  galleryPage,
  type GalleryPage,
} from './people'
import {
  type GallerySearch,
  MAX_UPLOAD_BYTES,
  parseImport,
  parseQueue,
  type ImportAction,
  type ImportRun,
  type QueueAction,
} from '#/content/gallery-search'
import { requestInput } from '#/content/session-mutations'
import { Notes } from './operations'
import {
  sessionEditPage,
  sessionEditsFromEngine,
  type SessionEdits,
  tvPairing,
  tvRequest,
} from './households'
import { sessionEditAction, homeData, type LatestSession } from './sessions'
import { linkSeenCheckInput } from '#/content/form-fields'
import {
  useFixture as SeenCheckuseFixture,
  type Fixture as SeenCheckFixture,
} from '../../../packages/engine/test/fixture'
import { loginBack, sessionLinkPath, sessionLinkSearch } from '#/content/paths'
import {
  linkSeenCheck,
  linkSeenCheckAction,
  sessionSeenCheck,
} from './session-votes'
import { issueSessionLink } from './session-link'
import { queueActionInput } from '#/content/operations'
import { mutation } from '../../test/mutation'
import { zipOf } from '../../../packages/engine/test/imports/zip.ts'
import {
  importAction,
  type ImportDone,
  type Imports,
  type QueueDone,
} from './imports'

describe('engine', () => {
  describe('engineVars', () => {
    it('points the engine at the login folder and the live database', () => {
      const vars = engineVars({
        FILMES_CONFIG: '/app/config',
        DATA_REPO_PATH: '/data/filmes-dados',
        FILMES_DATABASE: '/data/db/20261124-120000.sqlite',
        FILMES_DADOS: '/somewhere/else',
      })
      expect(vars).toMatchObject({
        FILMES_CONFIG: '/app/config',
        FILMES_DADOS: '/data/filmes-dados',
        FILMES_BANCO: '/data/db/20261124-120000.sqlite',
      })
    })

    it('leaves the database unset before the first publish', () => {
      const vars = engineVars({})
      expect(vars.FILMES_DADOS).toBe('/data/filmes-dados')
      expect(vars.FILMES_BANCO).toBeUndefined()
    })
  })

  describe('appEngine', () => {
    it('is one engine per process, which answers even when misconfigured', async () => {
      const engine = appEngine()
      expect(appEngine()).toBe(engine)
      const outcome = await engine.run(readPeople)
      // Its result depends on the shell's FILMES_*; it answers, never throws.
      expect(outcome).toHaveProperty('exitCode')
    })
  })

  describe('reloadOnStart', () => {
    it('reloads filmes-dados into the database before the app serves', async () => {
      const fixture = useFixture()
      // A Pessoa the VPS wrote after the database was built.
      writeFileSync(
        join(fixture.data, 'people', 'olga.md'),
        '---\nname: Olga\n---\n',
      )
      const engine = makeEngine(fixture.vars)
      const lines: string[] = []
      try {
        await reloadOnStart(engine, fixture.database, (line) =>
          lines.push(line),
        )
      } finally {
        await engine.dispose()
      }
      const db = new DatabaseSync(fixture.database, { readOnly: true })
      const olga = db
        .prepare("SELECT nome FROM pessoas WHERE slug = 'olga'")
        .get()
      db.close()
      expect(olga).toEqual({ nome: 'Olga' })
      expect(lines).toEqual([
        expect.stringMatching(
          /^engine: reloaded 7 Pessoas and 0 Sessions in \d+ms$/,
        ),
      ])
    })

    it('logs the engine error and still lets the app serve', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'none.sqlite')
      const engine = makeEngine({ ...fixture.vars, FILMES_BANCO: missing })
      const lines: string[] = []
      try {
        await reloadOnStart(engine, missing, (line) => lines.push(line))
      } finally {
        await engine.dispose()
      }
      expect(lines).toEqual([
        expect.stringMatching(/^engine: reload: missing_database: /),
      ])
    })

    it('has nothing to reload before the first db:publish', async () => {
      const lines: string[] = []
      await reloadOnStart(appEngine(), undefined, (line) => lines.push(line))
      expect(lines).toEqual([
        'engine: no FILMES_DATABASE yet, nothing to reload',
      ])
    })
  })

  describe('warmOnStart', () => {
    it('reads what the Galeria’s count reads and the seed grids, and logs how long each took', async () => {
      const fixture = useFixture()
      const engine = makeEngine(fixture.vars)
      const lines: string[] = []
      try {
        await warmOnStart(engine, (line) => lines.push(line))
      } finally {
        await engine.dispose()
      }
      expect(lines).toEqual([
        expect.stringMatching(/^engine: warmed the Galeria in \d+ms$/),
        expect.stringMatching(/^engine: warmed \d+ seed grids in \d+ms$/),
      ])
    })

    it('logs the engine error and never rejects', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'none.sqlite')
      const engine = makeEngine({ ...fixture.vars, FILMES_BANCO: missing })
      const lines: string[] = []
      try {
        await warmOnStart(engine, (line) => lines.push(line))
      } finally {
        await engine.dispose()
      }
      expect(lines).toEqual([
        expect.stringMatching(/^engine: warm: missing_database: /),
        expect.stringMatching(/^engine: warm: missing_database: /),
      ])
    })
  })

  describe('/saude while the engine warms up', () => {
    const answer = async (vars: Vars, warmed: boolean) => {
      const engine = makeEngine(vars)
      try {
        const response = await healthAnswer(engine, warmed)
        return { status: response.status, word: await response.text() }
      } finally {
        await engine.dispose()
      }
    }

    it('says aquecendo until the warm-up is over, so the swap keeps the old container', async () => {
      const fixture = useFixture()
      expect(await answer(fixture.vars, false)).toEqual({
        status: 503,
        word: 'aquecendo\n',
      })
      expect(await answer(fixture.vars, true)).toEqual({
        status: 200,
        word: 'ok\n',
      })
    })

    it('still names a database it cannot serve from while warming up', async () => {
      const fixture = useFixture()
      const missing = join(fixture.root, 'none.sqlite')
      expect(
        await answer({ ...fixture.vars, FILMES_BANCO: missing }, false),
      ).toEqual({ status: 503, word: 'sem-banco\n' })
    })
  })

  describe('engineReady', () => {
    it('reloads once per process', async () => {
      const ready = engineReady()
      expect(engineReady()).toBe(ready)
      await expect(ready).resolves.toBeUndefined()
    })
  })

  describe("the request's Conta (#516)", () => {
    /** An engine that answers with the options it was run with. */
    const echo: Engine = {
      run: async (_effect, options) =>
        ({ exitCode: 0, output: options }) as never,
      dispose: async () => {},
    }
    const optionsOf = async (engine: Engine) =>
      (await engine.run(readPeople)).output

    it('runs every operation of a request as the Conta its login found', async () => {
      const engine = asRequestAccount(echo)

      const seen = await withRequestScope(async () => {
        const before = await optionsOf(engine)
        setRequestAccount('conta-a')
        return [before, await optionsOf(engine)]
      })

      expect(seen).toEqual([undefined, { account: 'conta-a' }])
      expect(await optionsOf(engine)).toBeUndefined()
    })

    it('keeps one request’s Conta from another running at the same time', async () => {
      const engine = asRequestAccount(echo)
      const request = (account: string) =>
        withRequestScope(async () => {
          setRequestAccount(account)
          await Promise.resolve()
          return optionsOf(engine)
        })

      const [a, b] = await Promise.all([request('conta-a'), request('conta-b')])

      expect([a, b]).toEqual([{ account: 'conta-a' }, { account: 'conta-b' }])
    })

    it('runs the links seeing their Session, whoever is logged in', async () => {
      const engine = asSessionLink(echo)

      const seen = await withRequestScope(async () => {
        setRequestAccount('conta-a')
        return optionsOf(engine)
      })

      expect(seen).toEqual({ account: null })
    })
  })
})

describe('people', () => {
  const BRUNO: Owner = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }

  const ORIGIN = 'http://localhost'

  const failure = (code: ErrorCode): Outcome<never> => ({
    exitCode: 1,
    output: { error: { code, message: `mensagem de ${code}` } },
  })

  const form = (fields: Record<string, string>) => {
    const data = new URLSearchParams(fields)
    return data
  }

  /** Each form of a Pessoa page and the action it asks. */
  const ACTION_FORMS: [Record<string, string>, PersonAction][] = [
    [
      { acao: 'declarar', texto: ' adora suspense ' },
      {
        kind: 'state',
        text: 'adora suspense',
        target: undefined,
        reaction: undefined,
        source: undefined,
      },
    ],
    [
      {
        acao: 'relatar',
        texto: 'odeia',
        alvo: 'Q9001801',
        reacao: 'hate',
        fonte: 'jantar',
      },
      {
        kind: 'report',
        text: 'odeia',
        target: 'Q9001801',
        reaction: 'hate',
        source: 'jantar',
      },
    ],
    [
      { acao: 'visto', filme: 'tt9000602', nota: '4,5', fonte: '' },
      { kind: 'seen', film: 'tt9000602', rating: '4,5', source: undefined },
    ],
    [
      { acao: 'visto', filme: 'tt9000602', nota: '' },
      { kind: 'seen', film: 'tt9000602', rating: undefined, source: undefined },
    ],
    [
      { acao: 'vetar', texto: 'nunca terror', alvo: 'Q9001801', grupo: '' },
      { kind: 'veto', text: 'nunca terror', target: 'Q9001801', group: false },
    ],
    [
      { acao: 'vetar', texto: 'nada bobo', alvo: '', grupo: 'silly_comedy' },
      { kind: 'veto', text: 'nada bobo', target: 'silly_comedy', group: true },
    ],
    // Without the phrase, the Veto says "nunca mais", as on the film's page
    // (#1275).
    [
      { acao: 'vetar', texto: '', alvo: 'Q9001801' },
      { kind: 'veto', text: 'nunca mais', target: 'Q9001801', group: false },
    ],
    [
      { acao: 'pular', texto: 'curte terror?', assunto: 'Q9001801' },
      { kind: 'skip', text: 'curte terror?', subject: 'Q9001801' },
    ],
    [
      { acao: 'pular', texto: 'curte terror?' },
      { kind: 'skip', text: 'curte terror?', subject: undefined },
    ],
    [
      {
        acao: 'responder',
        pergunta: 'perguntas_abertas:1',
        texto: 'sim',
        reacao: 'like',
      },
      {
        kind: 'answer',
        question: 'perguntas_abertas:1',
        text: 'sim',
        reaction: 'like',
      },
    ],
    [
      { acao: 'remover', tipo: 'veto', id: 'vetos:abc' },
      { kind: 'remove', what: 'veto', id: 'vetos:abc' },
    ],
    [
      {
        acao: 'editar',
        tipo: 'stated',
        id: 'declarados:abc',
        texto: 'adoro terror',
        alvo: '',
        reacao: '',
        fonte: 'questionário',
      },
      {
        kind: 'edit',
        what: 'stated',
        id: 'declarados:abc',
        text: 'adoro terror',
        target: null,
        reaction: null,
        source: 'questionário',
      },
    ],
    [
      {
        acao: 'editar',
        tipo: 'veto',
        id: 'vetos:abc',
        texto: 'x',
        grupo: 'slow',
      },
      {
        kind: 'edit',
        what: 'veto',
        id: 'vetos:abc',
        text: 'x',
        target: 'slow',
      },
    ],
    [
      {
        acao: 'editar',
        tipo: 'seen',
        id: 'vistos:abc',
        nota: '',
        fonte: 'cinema',
      },
      {
        kind: 'edit',
        what: 'seen',
        id: 'vistos:abc',
        rating: null,
        source: 'cinema',
      },
    ],
    [
      { acao: 'dar-acesso', email: ' iara@example.org ' },
      { kind: 'grant', email: 'iara@example.org' },
    ],
    [
      { acao: 'tirar-cuidador', cuidador: 'bruno' },
      { kind: 'dropKeeper', keeper: 'bruno' },
    ],
    [{ acao: 'tirar-acesso' }, { kind: 'revoke' }],
    [
      { acao: 'renomear', nome: ' Iara Melo ' },
      { kind: 'rename', name: 'Iara Melo' },
    ],
  ]

  describe('parseAction', () => {
    it.each(ACTION_FORMS)('reads the form %j', (fields, action) => {
      expect(parseAction(submitted(personActionInput, form(fields)))).toEqual(
        action,
      )
    })
  })

  describe('parseAction', () => {
    it.each<Record<string, string>>([
      {},
      { acao: 'apagar-tudo' },
      { acao: 'declarar', texto: '   ' },
      { acao: 'declarar', texto: 'x', alvo: 'terror' },
      { acao: 'declarar', texto: 'x', reacao: 'love' },
      { acao: 'visto', filme: 'Q9001801' },
      { acao: 'visto', filme: 'tt1', nota: '7' },
      { acao: 'vetar', texto: 'x', alvo: '' },
      { acao: 'vetar', texto: 'x', alvo: 'Q1', grupo: 'slow' },
      { acao: 'pular' },
      { acao: 'responder', texto: 'sim' },
      { acao: 'remover', tipo: 'open_question', id: 'x' },
      { acao: 'editar', tipo: 'stated', texto: 'x' },
      { acao: 'editar', tipo: 'veto', id: 'vetos:1', texto: '' },
      { acao: 'editar', tipo: 'seen', id: 'vistos:1', nota: '7' },
      { acao: 'dar-acesso', email: '  ' },
      { acao: 'tirar-cuidador' },
      { acao: 'tirar-cuidador', cuidador: '../bruno' },
      { acao: 'renomear', nome: '  ' },
    ])('refuses the form %j', (fields) => {
      expect(parseAction(submitted(personActionInput, form(fields)))).toBeNull()
    })
  })

  /** A `People` whose every action answers `outcome`. */
  function fakePeople(
    outcome: Outcome<'gravado' | 'removida'> = {
      exitCode: 0,
      output: 'gravado',
    },
  ) {
    const acted: { person: string; action: PersonAction; owner: Owner }[] = []
    const created: { input: NewPersonForm; owner: Owner }[] = []
    const people: People = {
      list: async () => ({
        exitCode: 0,
        output: [
          {
            person: 'bruno',
            name: 'Bruno',
            aliases: [],
            owner: true,
            ratings: 11,
            vetoes: 0,
          },
        ],
      }),
      view: async () => failure('unknown_person'),
      sessions: async () => ({
        exitCode: 0,
        output: { total: 0, recent: [], satisfaction: null },
      }),
      taste: async () => failure('unknown_person'),
      compatibility: async () => failure('unknown_person'),
      progress: async () => failure('unknown_person'),
      tagGroups: async () => ({ exitCode: 0, output: [] }),
      email: async () => ({ exitCode: 0, output: null }),
      keepers: async () => ({ exitCode: 0, output: [] }),
      act: async (person, action, owner) => {
        acted.push({ person, action, owner })
        return outcome
      },
      create: async (input, owner) => {
        created.push({ input, owner })
        return outcome.exitCode === 0
          ? { exitCode: 0, output: 'luana-reis' }
          : outcome
      },
    }
    return { people, acted, created }
  }

  const post = (
    fields: Record<string, string>,
    origin: string | null = ORIGIN,
  ) =>
    command(personActionInput, {
      headers: origin ? { Origin: origin } : {},
      fields: form(fields),
    })

  const VETO = { acao: 'vetar', texto: 'nunca terror', alvo: 'Q9001801' }

  describe('personAction', () => {
    it('runs the action as the logged-in Dono and goes back saying so', async () => {
      const { people, acted } = fakePeople()
      const response = await personAction(
        post(VETO),
        'iara',
        BRUNO,
        people,
        ORIGIN,
      )
      expect(response.to).toBeDefined()
      // Back to the ficha that posted (#273): the query and the fragment.
      expect(response.to).toBe('/pessoas/iara?feito=gravado&em=vetos#vetos')
      expect(acted).toEqual([
        {
          person: 'iara',
          action: {
            kind: 'veto',
            text: 'nunca terror',
            target: 'Q9001801',
            group: false,
          },
          owner: BRUNO,
        },
      ])
    })

    it('sends whoever is not a Dono to the login, without acting', async () => {
      const { people, acted } = fakePeople()
      const response = await personAction(
        post(VETO),
        'iara',
        null,
        people,
        ORIGIN,
      )
      expect(response.to).toBe('/entrar')
      expect(acted).toEqual([])
    })

    it.each([null, 'https://elsewhere.example'])(
      'refuses a form from another origin (%s)',
      async (origin) => {
        const { people, acted } = fakePeople()
        const response = await personAction(
          post(VETO, origin),
          'iara',
          BRUNO,
          people,
          ORIGIN,
        )
        expect(response.status).toBe(403)
        expect(acted).toEqual([])
      },
    )
  })

  describe('personAction', () => {
    it('goes back with the reason when the form is incomplete', async () => {
      const { people, acted } = fakePeople()
      const response = await personAction(
        post({ acao: 'vetar', texto: 'x' }),
        'iara',
        BRUNO,
        people,
        ORIGIN,
      )
      // The field it lacks, for the page to mark without the JavaScript.
      expect(response.to).toBe(
        '/pessoas/iara?erro=pedido&campo=alvo%3Atarget&em=vetos#vetos',
      )
      expect(acted).toEqual([])
    })

    it('names the field a form without the JavaScript lacked', async () => {
      const { people, acted } = fakePeople()
      const response = await personAction(
        post({ acao: 'vetar', texto: 'x', alvo: '', grupo: '' }),
        'iara',
        BRUNO,
        people,
        ORIGIN,
      )
      expect(response.to).toBe(
        '/pessoas/iara?erro=pedido&campo=alvo%3Atarget&em=vetos#vetos',
      )
      expect(acted).toEqual([])
    })

    it('goes to the list once she was taken out', async () => {
      const { people, acted } = fakePeople({ exitCode: 0, output: 'removida' })
      const response = await personAction(
        post({ acao: 'remover-pessoa' }),
        'iara',
        BRUNO,
        people,
        ORIGIN,
      )
      expect(response.to).toBe('/pessoas?feito=removida')
      expect(acted.map((a) => a.action)).toEqual([{ kind: 'delete' }])
    })
  })

  describe('personAction', () => {
    it.each<[ErrorCode, string]>([
      ['unknown_target', '/pessoas/iara?erro=alvo&em=vetos#vetos'],
      ['invalid_usage', '/pessoas/iara?erro=pedido&em=vetos#vetos'],
      ['unknown_veto', '/pessoas/iara?erro=item&em=vetos#vetos'],
      ['ambiguous_stated', '/pessoas/iara?erro=item&em=vetos#vetos'],
      ['unknown_person', '/pessoas?erro=pessoa'],
      ['missing_database', '/pessoas/iara?erro=falha&em=vetos#vetos'],
    ])('says why the engine refused: %s', async (code, location) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { people } = fakePeople(failure(code))
      const response = await personAction(
        post(VETO),
        'iara',
        BRUNO,
        people,
        ORIGIN,
      )
      expect(response.to).toBe(location)
      // Only what the Dono cannot fix goes to the server log.
      expect(log.mock.calls).toEqual(
        code === 'missing_database'
          ? [['engine: missing_database: mensagem de missing_database']]
          : [],
      )
      log.mockRestore()
    })
  })

  describe('the pages', () => {
    it('lists the Pessoas, or null when the engine cannot run', async () => {
      const { people } = fakePeople()
      expect(await peopleList(people)).toEqual([
        {
          person: 'bruno',
          name: 'Bruno',
          aliases: [],
          owner: true,
          ratings: 11,
          vetoes: 0,
        },
      ])
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      expect(
        await peopleList({
          ...people,
          list: async () => failure('missing_config'),
        }),
      ).toBeNull()
      expect(
        await personPage(
          'bruno',
          { ...people, view: async () => failure('missing_config') },
          BRUNO,
        ),
      ).toBeNull()
      log.mockRestore()
      expect(await personPage('ninguem', people, BRUNO)).toBe('unknown')
    })

    it('takes the author from the Dono', () => {
      expect(ownerAuthor(BRUNO)).toEqual({
        name: 'Bruno',
        email: 'bruno@example.org',
      })
    })
  })

  // --- the real engine -----------------------------------------------------------

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })

  /** The fixture's data folder as a git repo with one commit, as the engine's
   * writes need: each one commits on top. */
  const commitFixture = (data: string) => {
    git(data, 'init', '--quiet', '-b', 'master')
    git(data, 'add', '--all')
    git(
      data,
      '-c',
      'user.name=fixture',
      '-c',
      'user.email=fixture@example.org',
      'commit',
      '--quiet',
      '-m',
      'initial',
    )
  }

  const ADMIN: Owner = { ...BRUNO, admin: true }

  /** The fixture as a git repo and the page's form, posted as `owner`. */
  const useAccessForm = () => {
    const fixture = useFixture()
    commitFixture(fixture.data)
    const engine = makeEngine(fixture.vars)
    const people = peopleFromEngine(engine)
    const send = async (
      owner: Owner,
      person: string,
      fields: Record<string, string>,
    ) => {
      const request = command(personActionInput, {
        headers: { Origin: ORIGIN },
        fields: form(fields),
      })
      const response = await personAction(
        request,
        person,
        owner,
        people,
        ORIGIN,
      )
      return response.to ?? response.status
    }
    const directory = peopleDirectory(engine)
    const owners = {
      ownerByEmail: (email: string) => directory.byEmail(email, true),
    }
    return { fixture, engine, people, send, owners }
  }

  describe('access (#166)', () => {
    it('lets an admin make a Pessoa a Dono, who is not admin', async () => {
      const { fixture, engine, send, owners } = useAccessForm()
      try {
        expect(await owners.ownerByEmail('quim@example.org')).toBeNull()
        expect(
          await send(ADMIN, 'quim', {
            acao: 'dar-acesso',
            email: 'Quim@Example.org',
          }),
        ).toBe('/pessoas/quim?feito=acesso-dado&em=acesso#acesso')
        expect(await owners.ownerByEmail('quim@example.org')).toEqual({
          person: 'quim',
          name: 'Quim',
          email: 'quim@example.org',
          admin: false,
        })
      } finally {
        await engine.dispose()
      }
      expect(
        git(fixture.data, 'log', '-1', '--format=%an <%ae>|%s').trim(),
      ).toBe('Bruno <bruno@example.org>|pessoa dar acesso quim')
    }, 60_000)

    it('refuses an e-mail another Pessoa has, a bad one and a Dono already', async () => {
      const { engine, send, owners } = useAccessForm()
      try {
        const grant = (person: string, email: string) =>
          send(ADMIN, person, { acao: 'dar-acesso', email })
        expect(await grant('quim', 'VERA@example.org')).toBe(
          '/pessoas/quim?erro=email-usado&em=acesso#acesso',
        )
        expect(await grant('quim', 'quim@x')).toBe(
          '/pessoas/quim?erro=email&em=acesso#acesso',
        )
        expect(await grant('vera', 'v@example.org')).toBe(
          '/pessoas/vera?erro=ja-dono&em=acesso#acesso',
        )
        expect(await owners.ownerByEmail('quim@x')).toBeNull()
        expect(await owners.ownerByEmail('v@example.org')).toBeNull()
      } finally {
        await engine.dispose()
      }
    }, 60_000)
  })

  describe('access (#166)', () => {
    it('refuses a Dono who is not admin', async () => {
      const { engine, send, owners } = useAccessForm()
      try {
        expect(
          await send(BRUNO, 'quim', {
            acao: 'dar-acesso',
            email: 'quim@example.org',
          }),
        ).toBe(403)
        expect(await send(BRUNO, 'vera', { acao: 'tirar-acesso' })).toBe(403)
        expect(await owners.ownerByEmail('quim@example.org')).toBeNull()
        expect((await owners.ownerByEmail('vera@example.org'))?.person).toBe(
          'vera',
        )
      } finally {
        await engine.dispose()
      }
    }, 60_000)

    it('takes it away and keeps her, but never the admin her own', async () => {
      const { engine, people, send, owners } = useAccessForm()
      try {
        expect(await send(ADMIN, 'bruno', { acao: 'tirar-acesso' })).toBe(
          '/meu-gosto?erro=proprio-acesso&em=acesso#acesso',
        )
        expect((await owners.ownerByEmail('bruno@example.org'))?.person).toBe(
          'bruno',
        )
        expect(await send(ADMIN, 'vera', { acao: 'tirar-acesso' })).toBe(
          '/pessoas/vera?feito=acesso-tirado&em=acesso#acesso',
        )
        expect(await owners.ownerByEmail('vera@example.org')).toBeNull()
        const page = await personPage('vera', people, ADMIN)
        expect(page).toMatchObject({ owner: false, access: { email: null } })
      } finally {
        await engine.dispose()
      }
    }, 60_000)

    it('shows her e-mail only to an admin', async () => {
      const { engine, people } = useAccessForm()
      try {
        expect(await personPage('vera', people, ADMIN)).toMatchObject({
          access: { email: 'vera@example.org' },
        })
        expect(await personPage('vera', people, BRUNO)).not.toHaveProperty(
          'access',
        )
      } finally {
        await engine.dispose()
      }
    }, 60_000)
  })

  const IARA_OWNER: Owner = {
    person: 'iara',
    name: 'Iara',
    email: 'iara@example.org',
    admin: false,
  }

  describe('her keepers (#518)', () => {
    it('shows them on her own page only, and takes one away', async () => {
      const { engine, people, send } = useAccessForm()
      try {
        const signUp = (sub: string, email: string) =>
          engine.run(signIn({ sub, email, name: null }))
        await signUp('g-bruno', 'bruno@example.org')
        expect(
          (await signUp('g-iara', 'iara@example.org')).output,
        ).toMatchObject({ kind: 'account', login: { person: 'iara' } })

        expect(await personPage('iara', people, IARA_OWNER)).toMatchObject({
          keepers: [{ person: 'bruno', name: 'Bruno' }],
        })
        expect(await personPage('iara', people, BRUNO)).not.toHaveProperty(
          'keepers',
        )
        expect(
          await send(IARA_OWNER, 'iara', {
            acao: 'tirar-cuidador',
            cuidador: 'bruno',
          }),
        ).toBe('/meu-gosto/conta?feito=cuidador-tirado&em=cuidam#cuidam')
        expect(
          await send(IARA_OWNER, 'iara', {
            acao: 'tirar-cuidador',
            cuidador: 'bruno',
          }),
        ).toBe('/meu-gosto/conta?feito=igual&em=cuidam#cuidam')
        expect(await personPage('iara', people, IARA_OWNER)).toMatchObject({
          keepers: [],
        })
      } finally {
        await engine.dispose()
      }
    }, 60_000)

    it('leaves them out when the engine cannot say', async () => {
      const engine = makeEngine(useFixture().vars)
      const people = peopleFromEngine(engine)
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const page = await personPage(
          'iara',
          { ...people, keepers: async () => failure('missing_config') },
          IARA_OWNER,
        )
        expect(page).not.toBeNull()
        expect(page).not.toHaveProperty('keepers')
        expect(log).toHaveBeenCalledTimes(1)
      } finally {
        log.mockRestore()
        await engine.dispose()
      }
    })
  })

  describe('the pages, when part of the engine fails', () => {
    it('gives no page when the tag groups or her Sessões cannot be read', async () => {
      const engine = makeEngine(useFixture().vars)
      const people = peopleFromEngine(engine)
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        for (const broken of [
          { tagGroups: async () => failure('missing_config') },
          { sessions: async () => failure('missing_config') },
        ])
          expect(
            await personPage('iara', { ...people, ...broken }, BRUNO),
          ).toBeNull()
        expect(log).toHaveBeenCalledTimes(2)
      } finally {
        log.mockRestore()
        await engine.dispose()
      }
    })

    it('goes back to the top of her page for an action it does not know', async () => {
      const { people, acted } = fakePeople()
      const response = await personAction(
        post({ acao: 'nada' }),
        'iara',
        BRUNO,
        people,
        ORIGIN,
      )
      expect(response.to).toBe('/pessoas/iara?erro=pedido')
      expect(acted).toEqual([])
    })
  })
})

const RECORDINGS = new URL('../../../tests/fixture/gravacoes', import.meta.url)
  .pathname

describe('setup-guide', () => {
  async function withEngine<A>(
    vars: Record<string, string | undefined>,
    task: (engine: Engine) => Promise<A>,
  ) {
    const engine = makeEngine(vars)
    try {
      return await task(engine)
    } finally {
      await engine.dispose()
    }
  }

  const tmdb = (vars: Record<string, string | undefined>) => ({
    ...vars,
    FILMES_GRAVACOES: RECORDINGS,
    FILMES_TMDB_CHAVE: 'chave-de-teste',
  })

  /** The first `count` pages, each from the cursor the one before gave, as
   * the app's infinite query asks for them. */
  async function pagesOf(
    engine: Engine,
    search: GallerySearch,
    count = Number.POSITIVE_INFINITY,
  ): Promise<GalleryPage[]> {
    const pages: GalleryPage[] = []
    let cursor: string | undefined
    while (pages.length < count) {
      const page = await galleryPage(engine, 'bruno', search, { cursor })
      if (page === null) throw new Error('no page')
      pages.push(page)
      if (page.next === null) break
      cursor = page.next
    }
    return pages
  }

  const filmsOf = (pages: ReadonlyArray<GalleryPage>) =>
    pages.flatMap((page) => page.films)

  // galleryPage:
  it('shows the first 24 of the whole Catálogo, and each cursor the next page', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const first = await galleryPage(engine, 'bruno', {})
      const all = await pagesOf(engine, {})

      expect(first?.total).toBe(120)
      expect(first?.films).toHaveLength(24)
      expect(first?.next).not.toBeNull()
      expect(first?.options).toBeDefined()
      expect(all[0]?.films).toEqual(first?.films)
      // The filters' choices come on the first page only.
      expect(all[1]?.options).toBeUndefined()
      expect(all[1]?.total).toBe(120)
      expect(all).toHaveLength(5)
      expect(filmsOf(all)).toHaveLength(120)
      expect(new Set(filmsOf(all).map((f) => f.id)).size).toBe(120)
      expect(all.at(-1)?.next).toBeNull()
    })
  })

  it('under a service, says how far it looked and that it may look further (#559)', async () => {
    const fixture = useFixture()
    const reach = fixture.root + '/weights-reach.toml'
    writeFileSync(
      reach,
      readFileSync(
        new URL('../../../config/weights.toml', import.meta.url),
        'utf8',
      ).replace('reach = 200', 'reach = 10'),
    )
    await withEngine(
      tmdb({ ...fixture.vars, FILMES_PESOS: reach }),
      async (engine) => {
        const [first, second] = await pagesOf(engine, { servico: '8' }, 2)

        expect(first?.films).toEqual([])
        expect(first?.streaming).toEqual({ looked: 10, stopped: true })
        expect(first?.next).not.toBeNull()
        // The cursor carries how far the pages looked.
        expect(second?.films.map((f) => f.id)).toEqual(['tt9000104'])
        expect(second?.streaming).toEqual({ looked: 20, stopped: true })
      },
    )
  })

  it('is null when the engine cannot run here, and says why in the log', async () => {
    const fixture = useFixture()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const page = await withEngine(
        { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
        (engine) => galleryPage(engine, 'bruno', {}),
      )

      expect(page).toBeNull()
      expect(log).toHaveBeenCalledWith(
        expect.stringMatching(/^engine: missing_database: /),
      )
    } finally {
      log.mockRestore()
    }
  })

  const ORIGIN = 'http://localhost'
  const BRUNO = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }

  const open = async (fixture: Fixture, attendees: string[]) =>
    (
      await fixture.ok(
        recommendSession({
          attendees,
          count: 3,
          request: 'algo bom',
          maxDuration: 150,
        }),
        {},
        { owner: 'bruno' },
      )
    ).session.id

  const post = (fields: [string, string][], origin = ORIGIN) => {
    const body = new URLSearchParams()
    for (const [name, value] of fields) body.append(name, value)
    return command(requestInput, {
      fields: body,
      headers: { origin },
    })
  }

  /** Runs `task` with the edits over the fixture's engine. */
  async function withEdits<A>(
    fixture: Fixture,
    task: (edits: ReturnType<typeof sessionEditsFromEngine>) => Promise<A>,
  ) {
    const engine = makeEngine(fixture.vars)
    try {
      return await task(sessionEditsFromEngine(engine))
    } finally {
      await engine.dispose()
    }
  }

  /** A Session of Bruno and Iara, open, and one of Bruno and Quim, told. */
  async function openAndTold(fixture: Fixture) {
    const id = await open(fixture, ['bruno', 'iara'])
    const told = await open(fixture, ['bruno', 'quim'])
    await fixture.ok(recordFeedback({ session: told, film: null }))
    return { id, told }
  }

  describe('sessionEditPage when editing is unavailable', () => {
    it('says why there is no form', async () => {
      const fixture = useFixture()
      const { id, told } = await openAndTold(fixture)
      const pages = await withEdits(fixture, async (edits) => [
        await sessionEditPage(id, 'vera', edits),
        await sessionEditPage(told, 'bruno', edits),
        await sessionEditPage('2026-01-01-ninguem', 'bruno', edits),
      ])
      expect(pages).toEqual(['absent', 'closed', 'unknown'])
    })
  })

  /** Posts `fields` to Session `id`'s edit as `person`; gives where it went. */
  const sendEdit = (
    edits: ReturnType<typeof sessionEditsFromEngine>,
    id: string,
    fields: [string, string][],
    person = 'bruno',
  ) =>
    sessionEditAction(
      post(fields),
      id,
      { person, name: person, email: `${person}@example.org`, admin: false },
      edits,
      new Notes(),
      ORIGIN,
    )

  describe('sessionEditAction refusals', () => {
    it('goes back to the form saying why not', async () => {
      const fixture = useFixture()
      const { id, told } = await openAndTold(fixture)
      const where = (response: import('./form-post').Result) => response.to
      const locations = await withEdits(fixture, async (edits) => [
        where(await sendEdit(edits, id, [['duracao', 'muito']])),
        where(await sendEdit(edits, id, [['parecido', 'tt0000001']])),
        where(await sendEdit(edits, id, [['duracao', '90']], 'vera')),
        where(await sendEdit(edits, told, [['duracao', '90']])),
        where(await sendEdit(edits, id, [['presentes-campo', 'sim']])),
      ])
      expect(locations).toEqual([
        `/sessoes/${id}/pedido?erro=duracao`,
        `/sessoes/${id}/pedido?erro=parecido`,
        `/sessoes/${id}/pedido?erro=ausente`,
        `/sessoes/${told}/pedido?erro=fechada`,
        `/sessoes/${id}/pedido?erro=presentes`,
      ])
    })
  })

  describe('sessionEditPage, when the engine fails', () => {
    const failed = async (): Promise<Outcome<never>> => ({
      exitCode: 1,
      output: { error: { code: 'internal', message: 'falhou' } },
    })
    const draft: SessionEdits['draft'] = async () => ({
      exitCode: 0,
      output: { moods: [], attendees: ['bruno'] },
    })
    const stub = (over: Partial<SessionEdits>): SessionEdits => ({
      draft,
      moods: async () => ({
        exitCode: 0,
        output: { moods: [], noMoods: [], moodGenres: {} },
      }),
      people: async () => ({ exitCode: 0, output: [] }),
      ours: async () => ({ household: null, offered: null }),
      panel: async () => ({
        exitCode: 0,
        output: { sliders: [], popularTags: [] },
      }),
      filters: async () => ({}),
      edit: failed,
      ...over,
    })

    it('gives null when the draft, the Climas, the Pessoas or the Painel fail', async () => {
      const pages = [
        await sessionEditPage('s', 'bruno', stub({ draft: failed })),
        await sessionEditPage('s', 'bruno', stub({ moods: failed })),
        await sessionEditPage('s', 'bruno', stub({ people: failed })),
        await sessionEditPage('s', 'bruno', stub({ panel: failed })),
      ]
      expect(pages).toEqual([null, null, null, null])
    })
  })

  describe('sessionEditAction, who may post', () => {
    it('takes a form only from a Dono of this site', async () => {
      const fixture = useFixture()
      const id = await open(fixture, ['bruno', 'iara'])
      const [anyone, elsewhere] = await withEdits(fixture, async (edits) => [
        await sessionEditAction(post([]), id, null, edits, new Notes(), ORIGIN),
        await sessionEditAction(
          post([], 'https://outro.example'),
          id,
          BRUNO,
          edits,
          new Notes(),
          ORIGIN,
        ),
      ])
      expect(anyone?.to).toBe('/entrar')
      expect(elsewhere?.status).toBe(403)
    })
  })

  type Source = Parameters<typeof homeData>[1]

  const DOWN: Outcome<never> = {
    exitCode: 1,
    output: { error: { code: 'missing_data', message: 'sem dados' } },
  }

  const STEPS: SetupGuide['steps'] = [
    { step: 'taste', done: true, skipped: false },
    { step: 'import', done: false, skipped: true },
    { step: 'connector', done: false, skipped: false },
  ]

  /** A guide that answers `guide` and records the steps it is asked to
   * skip. */
  function fakeSource(complete = false, outcome?: Outcome<never>) {
    const skipped: string[] = []
    const source: Source = {
      guide: async () =>
        outcome ?? {
          exitCode: 0,
          output: {
            person: 'bruno',
            steps: STEPS,
            ratings: 4,
            needed: 20,
            fewRatings: true,
            complete,
          },
        },
      skip: async (_owner, step) => {
        skipped.push(step)
        return { exitCode: 0, output: { person: 'bruno', step, new: true } }
      },
    }
    return { source, skipped }
  }

  const session = (id: string, attendees: string[]): LatestSession => ({
    id,
    date: id.slice(0, 10),
    request: null,
    attendees: attendees.map((person) => ({
      person,
      name: person,
      owner: false,
    })),
    recommendation: [],
    open: true,
    chosen: null,
    moods: [],
    constraints: [],
    version: 1,
    toTell: false,
    additions: [],
  })

  describe('homeData, on the shelf and a failing engine', () => {
    it('asks the shelf for her stale Sessões (#546)', async () => {
      const stale = [
        {
          id: '2026-11-18-1',
          date: '2026-11-18',
          attendees: ['bruno'],
          tonight: null,
        },
      ]
      const people: string[] = []
      const home = await homeData(BRUNO, fakeSource().source, [], ORIGIN, {
        today: async () => '2026-11-20',
        covers: async () => ({}),
        stale: async (person) => {
          people.push(person)
          return stale
        },
      })
      expect(people).toEqual(['bruno'])
      expect(home.stale).toEqual(stale)
    })

    it('asks the shelf for today and for the covers of the latest Sessão only', async () => {
      const asked: string[][] = []
      const home = await homeData(
        BRUNO,
        fakeSource().source,
        [session('2026-11-19-1', ['bruno'])],
        ORIGIN,
        {
          today: async () => '2026-11-20',
          covers: async (films) => {
            asked.push([...films])
            return { tt1: 'https://image.example/tt1.jpg' }
          },
          stale: async () => [],
        },
      )
      expect(home.today).toBe('2026-11-20')
      expect(home.covers).toEqual({ tt1: 'https://image.example/tt1.jpg' })
      expect(asked).toEqual([home.latest?.recommendation.map((f) => f.id)])
    })
  })

  describe('homeData when the engine fails', () => {
    it('shows no guide and no Sessão when the engine cannot run', async () => {
      const home = await homeData(
        BRUNO,
        fakeSource(false, DOWN).source,
        null,
        undefined,
      )
      expect(home).toEqual({
        person: 'bruno',
        setup: null,
        latest: null,
        mcpUrl: null,
        today: null,
        covers: {},
        stale: [],
      })
    })
  })
})

describe('seen-check', () => {
  const ORIGIN = 'https://cinema.example'

  const post = (
    path: string,
    fields: ReadonlyArray<[string, string]>,
    headers: Record<string, string> = { origin: ORIGIN },
  ) =>
    command(linkSeenCheckInput, {
      search: new URL(path, ORIGIN).searchParams,
      headers,
      fields: new URLSearchParams([...fields]),
    })

  async function openSession(fixture: SeenCheckFixture) {
    const engine = makeEngine(fixture.vars)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    return {
      engine,
      session: opened.session.id,
      shown: opened.films.map((f) => f.id),
    }
  }

  test('the Quem já viu? of an open Session, by Presente, and none once told', async () => {
    const fixture = SeenCheckuseFixture()
    const { engine, session } = await openSession(fixture)
    try {
      const before = await sessionSeenCheck(session, engine)
      const teo = before.find((p) => p.person === 'teo')!
      expect(teo.name).toBe('Teo')
      expect(teo.films[0]).toHaveProperty('poster')
      await fixture.ok(
        recordFeedback({ session, film: null }),
        {},
        { owner: 'bruno' },
      )
      expect(await sessionSeenCheck(session, engine)).toEqual([])
    } finally {
      await engine.dispose()
    }
  })

  test('on the Session link, Teo marks his own and only his own', async () => {
    const fixture = SeenCheckuseFixture()
    const { engine, session, shown } = await openSession(fixture)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      const link = Object.fromEntries(new URL(url!).searchParams) as {
        sessao: string
        chave: string
      }
      const search = (presente?: string) =>
        sessionLinkSearch({ ...link, ...(presente && { presente }) })
      expect(await linkSeenCheck(search(), engine, database)).toBeNull()
      expect(
        await linkSeenCheck({ ...search('teo'), chave: 'x' }, engine, database),
      ).toBeNull()
      const mine = await linkSeenCheck(search('teo'), engine, database)
      expect(mine?.person).toBe('teo')
      expect(mine!.films.map((f) => f.id)).toContain(shown[0])

      const home = sessionLinkPath(session, link.chave, 'teo')
      const send = (
        fields: ReadonlyArray<[string, string]>,
        headers?: Record<string, string>,
      ) =>
        linkSeenCheckAction(
          post('/participar/vistos', fields, headers),
          engine,
          database,
          ORIGIN,
        )
      const fields: Array<[string, string]> = [
        ['sessao', link.sessao],
        ['chave', link.chave],
        ['presente', 'teo'],
        ['filme', shown[0]!],
        [`nota-${shown[0]!}`, '7'],
      ]
      expect(
        (await send(fields, { origin: 'https://elsewhere.example' })).status,
      ).toBe(403)
      expect(
        (
          await send([
            ...fields.slice(0, 1),
            ['chave', 'x'.repeat(43)],
            ...fields.slice(2),
          ])
        ).to,
      ).toBe('/participar')
      expect(
        (
          await send([
            ['filme', 'nope'],
            ['nota-nope', '7'],
            ...fields.slice(0, 3),
          ])
        ).to,
      ).toBe(`${home}&vistos=erro`)
      // A film marked without its Nota is not recorded (#1542).
      expect((await send(fields.slice(0, 4))).to).toBe(`${home}&vistos=feito`)
      expect(
        (await linkSeenCheck(search('teo'), engine, database))!.films.map(
          (f) => f.id,
        ),
      ).toContain(shown[0])

      const done = await send(fields)
      // The marked film was on her list: one left it (#1226).
      expect(done.to).toBe(`${home}&vistos=feito&saiu=1`)
      const left = await linkSeenCheck(search('teo'), engine, database)
      expect(left!.films.map((f) => f.id)).not.toContain(shown[0])
    } finally {
      await engine.dispose()
    }
  })

  test('on the Session link, the films Teo voted on are not asked again', async () => {
    const fixture = SeenCheckuseFixture()
    const { engine, session, shown } = await openSession(fixture)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const url = await issueSessionLink(
        session,
        'bruno',
        engine,
        database,
        ORIGIN,
      )
      const search = sessionLinkSearch({
        ...Object.fromEntries(new URL(url!).searchParams),
        presente: 'teo',
      })
      const before = await linkSeenCheck(search, engine, database)
      expect(before!.films.map((f) => f.id)).toContain(shown[0])
      // His sim says what he thinks of it: Quem já viu? asks the rest.
      await fixture.ok(
        castVotes({
          session,
          person: 'teo',
          version: 1,
          votes: [{ film: shown[0]!, vote: 'yes' }],
        }),
      )
      const after = await linkSeenCheck(search, engine, database)
      const ids = after!.films.map((f) => f.id)
      expect(ids).not.toContain(shown[0])
      expect(ids.length).toBe(before!.films.length - 1)
    } finally {
      await engine.dispose()
    }
  })
})

describe('imports', () => {
  const BRUNO = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }
  const ORIGIN = 'http://localhost'

  const failure = (code: ErrorCode): Outcome<never> => ({
    exitCode: 1,
    output: { error: { code, message: `mensagem de ${code}` } },
  })

  const form = (fields: Record<string, string | Blob>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
  }

  const zipFile = (name = 'export.zip', bytes = [80, 75, 3, 4]) =>
    new File([new Uint8Array(bytes)], name, { type: 'application/zip' })

  const csvFile = new File(['a\n'], 'notas.csv', { type: 'text/csv' })

  const letterboxdZip = new File(
    [new Uint8Array(zipOf([['letterboxd/ratings.csv', 'Date,Name,Year\n']]))],
    'letterboxd.zip',
  )
  const traktZip = new File(
    [new Uint8Array(zipOf([['trakt/ratings-movies.json', '[]']]))],
    'trakt.zip',
  )
  const tvtimeZip = new File(
    [
      new Uint8Array(
        zipOf([['gdpr-data/tracking-prod-records.csv', 'uuid,type\n']]),
      ),
    ],
    'gdpr-data.zip',
  )
  const netflixCsv = new File(
    [
      readFileSync(
        join(ROOT, 'tests/fixture/netflix/NetflixViewingHistory.csv'),
      ),
    ],
    'NetflixViewingHistory.csv',
    {
      type: 'text/csv',
    },
  )
  const imdbCsv = new File(
    [readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))],
    'ratings.csv',
    { type: 'text/csv' },
  )
  const imdbWatchlist = new File(
    [readFileSync(join(ROOT, 'tests/fixture/imdb/teo-watchlist.csv'))],
    'WATCHLIST.csv',
    {
      type: 'text/csv',
    },
  )
  const simklJson = new File(
    [readFileSync(join(ROOT, 'tests/fixture/simkl/SimklBackup.json'))],
    'SimklBackup.json',
    {
      type: 'application/json',
    },
  )
  const simklZip = new File(
    [
      new Uint8Array(
        zipOf([
          [
            'SimklBackup.json',
            readFileSync(join(ROOT, 'tests/fixture/simkl/SimklBackup.json')),
          ],
        ]),
      ),
    ],
    'SimklBackup.zip',
  )

  describe('parseImport', () => {
    it('reads an upload with its name and bytes, of either service', async () => {
      expect(
        await parseImport(form({ acao: 'arquivo', arquivo: zipFile() })),
      ).toEqual({
        kind: 'upload',
        original: 'export.zip',
        content: new Uint8Array([80, 75, 3, 4]),
      })
    })

    it.each([
      'ygorperez',
      '@ygorperez',
      'https://letterboxd.com/ygorperez/',
      'http://www.letterboxd.com/ygorperez',
      'letterboxd.com/ygorperez/films/',
      ' https://Letterboxd.com/ygorperez/rss/ ',
    ])('reads the Letterboxd user out of %o', async (typed) => {
      expect(
        await parseImport(
          form({ acao: 'rss', usuario: typed, consentimento: 'sim' }),
        ),
      ).toEqual({
        kind: 'rss',
        user: 'ygorperez',
      })
    })

    it('asks no consent on the Dono’s own page', async () => {
      expect(
        await parseImport(form({ acao: 'rss', usuario: 'ygorperez' }), true),
      ).toEqual({ kind: 'rss', user: 'ygorperez' })
    })
  })

  describe('parseImport', () => {
    it.each<[Record<string, string | Blob>, ImportAction | string]>([
      [{ acao: 'arquivo' }, 'arquivo'],
      [{ acao: 'arquivo', arquivo: zipFile('vazio.zip', []) }, 'arquivo'],
      [
        { acao: 'rss', usuario: 'olga_farol', consentimento: 'sim' },
        { kind: 'rss', user: 'olga_farol' },
      ],
      [{ acao: 'rss', usuario: 'olga_farol' }, 'consentimento'],
      [{ acao: 'rss', usuario: 'olga farol', consentimento: 'sim' }, 'usuario'],
      [{ acao: 'rss', usuario: '@', consentimento: 'sim' }, 'usuario'],
      [
        {
          acao: 'rss',
          usuario: 'https://trakt.tv/users/olga_farol',
          consentimento: 'sim',
        },
        'usuario',
      ],
      [{ acao: 'rss', consentimento: 'sim' }, 'usuario'],
      [
        { acao: 'remover', arquivo: ' imports/teo/trakt-1.zip ' },
        { kind: 'remove', file: 'imports/teo/trakt-1.zip' },
      ],
      [{ acao: 'remover' }, 'pedido'],
      [{ acao: 'outra' }, 'pedido'],
      // Another CSV, with its mapping (#645).
      [
        {
          acao: 'csv',
          arquivo: csvFile,
          tipo: 'notas',
          'col-titulo': 'Título',
          'col-ano': 'Ano',
          'col-nota': 'Nota',
          escala: '10',
        },
        {
          kind: 'csv',
          original: 'notas.csv',
          content: new Uint8Array([97, 10]),
          mapping: {
            kind: 'ratings',
            title: 'Título',
            year: 'Ano',
            rating: 'Nota',
            scale: 10,
          },
        },
      ],
      [{ acao: 'csv', tipo: 'notas' }, 'arquivo'],
      [{ acao: 'csv', arquivo: csvFile, tipo: 'outro' }, 'pedido'],
      [
        { acao: 'csv', arquivo: csvFile, tipo: 'vistos', escala: '7' },
        'pedido',
      ],
      // Her Trakt (#269): her connection or the username of before, a public
      // profile by its name, @name or address, and another Pessoa's yes.
      [{ acao: 'trakt' }, { kind: 'trakt-sync', user: null }],
      [
        {
          acao: 'trakt',
          usuario: 'https://trakt.tv/users/olga-f',
          consentimento: 'sim',
        },
        { kind: 'trakt-sync', user: 'olga-f' },
      ],
      [
        { acao: 'trakt', usuario: '@olga', consentimento: 'sim' },
        { kind: 'trakt-sync', user: 'olga' },
      ],
      [{ acao: 'trakt', usuario: 'olga' }, 'consentimento'],
      [
        { acao: 'trakt', usuario: 'olga f', consentimento: 'sim' },
        'trakt-usuario',
      ],
    ])('%o → %o', async (fields, expected) => {
      expect(await parseImport(form(fields))).toEqual(expected)
    })
  })

  describe('parseQueue', () => {
    it.each<[Record<string, string>, QueueAction | null]>([
      [
        { acao: 'confirmar', id: 'x-1', filme: ' tt9000303 ' },
        { kind: 'confirm', id: 'x-1', film: 'tt9000303' },
      ],
      [{ acao: 'confirmar', id: 'x-1', filme: '' }, null],
      [
        { acao: 'descartar', id: 'x-1', motivo: 'não é filme' },
        { kind: 'discard', id: 'x-1', reason: 'não é filme' },
      ],
      [
        { acao: 'descartar', id: 'x-1', motivo: '  ' },
        { kind: 'discard', id: 'x-1', reason: 'ignorar' },
      ],
      [{ acao: 'descartar' }, null],
      [{ acao: 'reprocessar' }, { kind: 'reprocess' }],
      [{ acao: 'outra', id: 'x' }, null],
    ])('%o → %o', (fields, expected) => {
      expect(parseQueue(queueActionInput.read(form(fields)))).toEqual(expected)
    })
  })

  // --- the routes' logic, on a stand-in engine ------------------------------------

  function fakeImports(
    result: Outcome<ImportDone> = {
      exitCode: 0,
      output: { notice: 'letterboxd', facts: 12 },
    },
    decided: Outcome<QueueDone> = {
      exitCode: 0,
      output: { notice: 'confirmado' },
    },
    preview: Outcome<CsvPreview> = failure('invalid_usage'),
  ) {
    const calls: unknown[] = []
    const imports: Imports = {
      page: async (person) =>
        person === 'teo'
          ? failure('missing_database')
          : failure('unknown_person'),
      queue: async () => failure('outdated_database'),
      run: async (person, action, author) => {
        calls.push({ person, action, author })
        return result
      },
      decide: async (action, author) => {
        calls.push({ action, author })
        return decided
      },
      preview: async (request) => {
        calls.push(request)
        return preview
      },
    }
    return { imports, calls }
  }

  const post = (
    path: string,
    fields: Record<string, string | Blob>,
    headers: Record<string, string> = { Origin: ORIGIN },
  ) =>
    mutation({
      search: new URL(path, ORIGIN).searchParams,
      headers,
      fields: form(fields),
    })

  const RSS = { acao: 'rss', usuario: 'olga_farol', consentimento: 'sim' }

  describe('importAction', () => {
    it('runs the import as the logged-in Dono and says what came in', async () => {
      const { imports, calls } = fakeImports()
      const response = await importAction(
        post('/importar/teo/acao', RSS),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBeDefined()
      expect(response.to).toBe('/pessoas/teo/importar?feito=letterboxd')
      expect(calls).toEqual([
        {
          person: 'teo',
          action: { kind: 'rss', user: 'olga_farol' },
          author: { name: 'Bruno', email: 'bruno@example.org' },
        },
      ])
    })
  })

  describe('importAction', () => {
    it('tells Letterboxd, Trakt and Simkl by what the ZIP holds, IMDb by its ratings or Watchlist CSV, Netflix by its history CSV and Simkl by its JSON', async () => {
      const { imports, calls } = fakeImports()
      const upload = (file: File) =>
        importAction(
          post('/importar/teo/acao', { acao: 'arquivo', arquivo: file }),
          'teo',
          BRUNO,
          imports,
          ORIGIN,
        )
      await upload(letterboxdZip)
      await upload(traktZip)
      await upload(imdbCsv)
      await upload(imdbWatchlist)
      await upload(simklJson)
      await upload(simklZip)
      await upload(tvtimeZip)
      await upload(netflixCsv)
      expect(
        calls.map((call) => {
          const { action } = call as { action: ImportRun }
          return action.kind
        }),
      ).toEqual([
        'letterboxd',
        'trakt',
        'imdb',
        'imdb',
        'simkl',
        'simkl',
        'tvtime',
        'netflix',
      ])
      const neither = await upload(
        new File([new Uint8Array(zipOf([['notas.csv', 'x']]))], 'outro.zip'),
      )
      expect(neither.to).toBe('/pessoas/teo/importar?erro=origem')
      const notZip = await upload(zipFile())
      expect(notZip.to).toBe('/pessoas/teo/importar?erro=origem')
      const otherCsv = await upload(
        new File(['Date,Name,Year\n'], 'ratings.csv', { type: 'text/csv' }),
      )
      expect(otherCsv.to).toBe('/pessoas/teo/importar?erro=origem')
      expect(calls).toHaveLength(8)
    })
  })

  describe('importAction', () => {
    it('names the form a refusal came from, so the page shows it there', async () => {
      const { imports } = fakeImports()
      const refused = await importAction(
        post('/importar/teo/acao?de=outro', {
          acao: 'arquivo',
          arquivo: new File(['x'], 'nada.txt'),
        }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(refused.to).toBe('/pessoas/teo/importar?erro=origem&de=outro')
      const profile = await importAction(
        post('/importar/teo/acao?de=perfil', { acao: 'rss', usuario: 'a b' }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(profile.to).toBe('/pessoas/teo/importar?erro=usuario&de=perfil')
    })

    it('brings “Enviar tudo ao Trakt” back to Levar daqui (#1421)', async () => {
      const { imports, calls } = fakeImports()
      const response = await importAction(
        post('/importar/bruno/acao?de=trakt', { acao: 'trakt-enviar' }),
        'bruno',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toMatch(/^\/meu-gosto\/levar\?/)
      expect(calls).toMatchObject([{ action: { kind: 'trakt-send' } }])
    })

    it('takes the RSS without the consent box on the Dono’s own page', async () => {
      const { imports, calls } = fakeImports()
      const response = await importAction(
        post('/importar/bruno/acao', { acao: 'rss', usuario: '@olga_farol' }),
        'bruno',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBe('/meu-gosto/importar?feito=letterboxd')
      expect(calls).toMatchObject([
        { action: { kind: 'rss', user: 'olga_farol' } },
      ])
    })
  })

  describe('importAction', () => {
    it('sends whoever is not a Dono to the login, and refuses another site', async () => {
      const { imports, calls } = fakeImports()
      const anonymous = await importAction(
        post('/importar/teo/acao', RSS),
        'teo',
        null,
        imports,
        ORIGIN,
      )
      expect(anonymous.to).toBe('/entrar')
      const elsewhere = await importAction(
        post('/importar/teo/acao', RSS, {
          Origin: 'https://elsewhere.example',
        }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(elsewhere.status).toBe(403)
      expect(calls).toEqual([])
    })

    it('refuses the RSS without her consent, and a file too big, before the engine', async () => {
      const { imports, calls } = fakeImports()
      const noConsent = await importAction(
        post('/importar/teo/acao', { acao: 'rss', usuario: 'olga_farol' }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(noConsent.to).toBe('/pessoas/teo/importar?erro=consentimento')
      const big = await importAction(
        post('/importar/teo/acao', RSS, {
          Origin: ORIGIN,
          'Content-Length': String(MAX_UPLOAD_BYTES + 1),
        }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(big.to).toBe('/pessoas/teo/importar?erro=grande')
      expect(calls).toEqual([])
    })
  })

  describe('importAction', () => {
    it.each<[ErrorCode, ErrorReason | undefined, string]>([
      ['invalid_usage', 'trakt_user_missing', 'trakt-usuario'],
      ['source_unavailable', 'trakt_private', 'trakt-privado'],
      ['invalid_usage', 'trakt_not_linked', 'trakt-sem'],
      ['source_unavailable', 'trakt_off', 'trakt-off'],
      ['source_unavailable', undefined, 'trakt-fonte'],
    ])('says why her Trakt was not read: %s %s', async (code, reason, erro) => {
      const { imports, calls } = fakeImports({
        exitCode: 1,
        output: {
          error: {
            code,
            message: 'x',
            ...(reason !== undefined && { reason }),
          },
        },
      })
      const response = await importAction(
        post('/importar/teo/acao', { acao: 'trakt' }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBe(`/pessoas/teo/importar?erro=${erro}`)
      expect(calls).toHaveLength(1)
    })

    it.each<[ErrorCode, string]>([
      ['invalid_file', '/pessoas/teo/importar?erro=arquivo'],
      ['invalid_usage', '/pessoas/teo/importar?erro=pedido'],
      ['missing_rss', '/pessoas/teo/importar?erro=rss'],
      ['source_unavailable', '/pessoas/teo/importar?erro=fonte'],
      ['unknown_import', '/pessoas/teo/importar?erro=item'],
      ['quota_exceeded', '/pessoas/teo/importar?erro=limite-imports'],
      ['unknown_person', '/pessoas?erro=pessoa'],
      ['outdated_database', '/pessoas/teo/importar?erro=falha'],
    ])('says why the engine refused: %s', async (code, location) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { imports } = fakeImports(failure(code))
      const response = await importAction(
        post('/importar/teo/acao', RSS),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBe(location)
      expect(log.mock.calls.length).toBe(code === 'outdated_database' ? 1 : 0)
      log.mockRestore()
    })
  })
})

describe('Finder shared Casa login', () => {
  const password = 'uma senha da fixture'
  const saved = '/casas/casa-do-bruno?feito=acesso'

  test('a Dono can reset Casa credentials while shared sign-in is throttled on the same IP', async () => {
    const post = householdRequests(useFixture(), '192.0.2.1')
    expect(await post('salvar', password)).toBe(saved)
    for (let i = 0; i < 10; i++)
      expect(await post('entrar', 'senha incorreta')).toBe(
        '/perfis?erro=entrada',
      )
    expect(await post('entrar', password)).toBe('/perfis?erro=limite')
    const replacement = 'outra senha da fixture'
    expect(await post('salvar', replacement)).toBe(saved)
    expect(await post('entrar', replacement)).toBe('/perfis?erro=limite')
    expect(await post('entrar', replacement, '192.0.2.2')).toBe('/perfis')
  })

  test('successful Casa sign-ins do not consume the failed login allowance', async () => {
    const post = householdRequests(useFixture(), '192.0.2.3')
    expect(await post('salvar', password)).toBe(saved)
    for (let i = 0; i < 11; i++)
      expect(await post('entrar', password)).toBe('/perfis')
  })
})

test('Finder TV: only a same-origin Dono member approves a code, only the polling secret collects it, once', async () => {
  const fixture = useFixture()
  const { engine, api, start, act } = tvPairingSetup(fixture)
  const { code, pollToken, url, qrSvg } = await start()
  expect(url).toBe(tvOrigin + '/tv?codigo=' + code)
  expect(loginBack(new URL(url).pathname + new URL(url).search)).toBe(
    '/tv?codigo=' + code,
  )
  expect(loginBack('/tv?codigo=' + code + '&voltar=//bad')).toBeUndefined()
  expect(qrSvg).toContain('<svg')
  expect((await api('token', code)).status).toBe(410)
  expect(await act(code, null)).toEqual({ to: '/entrar' })
  expect(await act(code, tvOwner, 'https://other.example')).toMatchObject({
    status: 403,
  })
  expect(await act(code, { ...tvOwner, person: 'vera' })).toEqual({
    to: '/tv?erro=casa',
  })
  expect((await api('token', pollToken)).status).toBe(202)
  const answers = await Promise.all([act(code), act(code)])
  expect(answers).toContainEqual({ to: '/tv?erro=codigo' })
  expect(answers).toContainEqual({ to: '/casas/' + tvCasa + '?feito=tv' })
  const { deviceToken, id } = (await (
    await api('token', pollToken)
  ).json()) as { deviceToken: string; id: string }
  expect((await api('token', pollToken)).status).toBe(410)
  expect((await api('perfis')).status).toBe(401)
  expect((await api('perfis', pollToken)).status).toBe(401)
  expect(await (await api('debrid', deviceToken)).json()).toEqual({
    debrid: null,
  })
  const key = 'fake-debrid-key-for-tests'
  await saveDebrid(engine, 'torbox', key)
  expect(await (await api('debrid', deviceToken)).json()).toEqual({
    debrid: { service: 'torbox', key },
  })
  const keyless = makeEngine(fixture.vars)
  onTestFinished(keyless.dispose)
  const request = new Request(tvOrigin + '/api/tv/debrid', {
    headers: { Authorization: 'Bearer ' + deviceToken },
  })
  expect(
    (await tvRequest(request, 'debrid', keyless, tvPairing(), tvOrigin)).status,
  ).toBe(503)
  const profiles = await api('perfis', deviceToken)
  expect(profiles.headers.get('cache-control')).toContain('no-store')
  expect(await profiles.json()).toMatchObject({ household: tvCasa })
  expect(await act('', tvOwner, tvOrigin, id)).toEqual({
    to: '/casas/' + tvCasa + '?feito=desconectada',
  })
  expect((await api('perfis', deviceToken)).status).toBe(401)
  expect((await api('debrid', deviceToken)).status).toBe(401)
})

test('Finder TV: an expired code cannot be approved or exchanged', async () => {
  const { api, start, act, expire } = tvPairingSetup(useFixture())
  const { code, pollToken } = await start()
  expire()
  expect(await act(code)).toEqual({ to: '/tv?erro=codigo' })
  expect((await api('token', pollToken)).status).toBe(410)
})

test('Finder discovery matches Explorar for genres, exclusions and empty results', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  for (const filters of [
    {
      genero: 'Drama,Comedy',
      'sem-genero': 'Horror',
      visto: 'sim',
      ordem: 'nota',
    },
    { tipo: 'serie', q: 'Vila Serena' },
    { q: 'zzzzzz' },
  ] as const) {
    const page = await galleryPage(engine, 'bruno', filters)
    expect(page).not.toBeNull()
    const response = await explore(filters)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      films: page!.films.map(({ id }) => ({ id })),
      total: page!.total,
    })
  }
})

test('Finder discovery offers gallery filters and credit lookup', async () => {
  const { api, deviceToken, explore } = await pairedDevice(useFixture())
  const menu = (await (await explore({})).json()) as {
    groups: { key: string; options: { label: string }[] }[]
  }
  const keys = menu.groups.map((group) => group.key)
  const expected = [
    'genero clima decada servico pais idioma premio curadoria tag com',
    'saga compositor estudio ordem nota votos classificacao visto lista',
    'maior_nota ano tipo oferta',
  ]
    .join(' ')
    .split(' ')
  expect(keys).toEqual(expect.arrayContaining(expected))
  const labels = (key: string) =>
    menu.groups.find((g) => g.key === key)?.options.map((o) => o.label)
  expect(labels('nota')).toEqual(expect.arrayContaining(['9', '9,5']))
  expect(labels('votos')).toContain('50.000')
  expect(menu.groups.find((g) => g.key === 'genero')?.options).toContainEqual({
    label: 'Drama',
    value: 'Drama',
  })
  const names = await api('explorar', deviceToken, {
    person: 'bruno',
    field: 'com',
    query: 'Helena',
  })
  expect(await names.json()).toMatchObject({
    options: expect.arrayContaining([
      expect.objectContaining({ label: 'Helena Prado' }),
    ]),
  })
})

test('Finder: a child profile explores and plays only what her age allows (#1957)', async () => {
  const { engine, api, deviceToken, explore } = await pairedDevice(useFixture())
  // Born in 2013: 12 on the fixture's day; "Classificação até 12".
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const ids = async (filters: object, person: string) =>
    (
      (await (await explore(filters, person)).json()) as {
        films: { id: string }[]
      }
    ).films
      .map((film) => film.id)
      .sort()
  const allowed = await galleryPage(engine, 'teo', { classificacao: 12 })
  const expected = allowed!.films.map((film) => film.id).sort()
  expect(expected.length).toBeGreaterThan(0)
  expect(await ids({}, 'teo')).toEqual(expected)
  expect(await ids({ classificacao: '16' }, 'teo')).toEqual(expected)
  expect(await ids({}, 'bruno')).toContain('tt9000401')
  const attendees = ['bruno', 'teo']
  sources({ ...direct, film: 'tt9000401' }, { ...direct, film: 'tt9000104' })
  const play = (film: string, people = attendees) =>
    api('resolver', deviceToken, { ...playback, attendees: people, film })
  const blocked = await play('tt9000401')
  expect(blocked.status).toBe(403)
  expect(await blocked.json()).toEqual({ error: 'age_rating' })
  expect((await play('tt9000104')).status).toBe(200)
  expect((await play('tt9000401', ['bruno'])).status).toBe(200)
})

test('Finder discovery warns when streaming is unavailable and never counts unfiltered titles', async () => {
  const { explore } = await pairedDevice(useFixture())
  for (const grupo of ['', 'iara']) {
    expect(await (await explore({ grupo, servico: '8' })).json()).toMatchObject(
      {
        total: null,
        warnings: expect.arrayContaining([
          expect.stringContaining('filtro de streaming não vale'),
        ]),
      },
    )
  }
})

test('Finder discovery reports the provisional prediction order', async () => {
  const { engine, explore } = await pairedDevice(useFixture(), {
    predictions: () => {},
  })
  const read = async () => (await explore({ ordem: 'prevista' })).json()
  expect(await read()).toMatchObject({ computing: true })
  expect(
    (await engine.run(computePredictions({ person: 'bruno' }))).exitCode,
  ).toBe(0)
  expect(await read()).not.toHaveProperty('computing')
})

test('Finder discovery ranks groups like a new Session', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  for (const thresholds of [
    {},
    { minRating: 9 },
    { minRating: 9.5 },
    { minVotes: 50000 },
    { unseen: false },
    { filters: { include: { genres: ['Drama'] } } },
  ]) {
    const group = await engine.run(
      recommendSession({
        attendees: ['bruno', 'iara'],
        household: tvCasa,
        ...thresholds,
      }),
      { owner: 'bruno' },
    )
    if (group.exitCode !== 0) throw new Error(group.output.error.message)
    const page = await (
      await explore({
        grupo: 'iara',
        genero: thresholds.filters?.include.genres.join(','),
        visto: thresholds.unseen === false ? 'todos' : undefined,
        nota: thresholds.minRating,
        votos: thresholds.minVotes,
      })
    ).json()
    expect(page).toMatchObject({
      films: group.output.films.map(({ id }) => ({ id })),
    })
  }
})

test('Finder discovery restricts attendees to paired profiles', async () => {
  const { api, explore } = await pairedDevice(useFixture())
  expect((await explore({ grupo: 'iara,iara' })).status).toBe(400)
  expect((await explore({ grupo: 'bruno' })).status).toBe(400)
  expect((await explore({ grupo: 'vera' })).status).toBe(400)
  expect((await explore({}, 'vera')).status).toBe(400)
  expect(
    (await api('explorar', 'invalid', { person: 'bruno', filters: {} })).status,
  ).toBe(401)
})

test('Finder TV: a paired member searches films and shows outside shelves', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const search = (query: string, person = 'iara', token = deviceToken) =>
    api('buscar', token, { person, query })
  expect(await (await search('farol')).json()).toMatchObject({
    films: [
      { id: 'tt9000101', kind: 'film' },
      { id: 'tt9053502', kind: 'film' },
    ],
  })
  expect(await (await search('Vila Serena')).json()).toMatchObject({
    films: [{ id: 'tt9050701', title: 'Vila Serena', kind: 'show' }],
  })
  expect(await (await search('zzzzzz')).json()).toEqual({ films: [] })
  expect((await search('farol', 'vera')).status).toBe(400)
  expect((await search('farol', 'iara', 'invalid')).status).toBe(401)
})

test('Finder TV: the bearer opens shelves and a session, confirms the film and records the selected viewers', async () => {
  const { api, deviceToken: token } = await pairedDevice(useFixture())
  expect((await api('nada', token, {})).status).toBe(404)
  expect((await api('prateleiras', token)).status).toBe(400)
  expect((await api('prateleiras', token, { person: 1 })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'vera' })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'iara' })).status).toBe(200)
  expect((await api('sessao', token, { attendees: [{}] })).status).toBe(400)
  const response = await api('sessao', token, {
    attendees: ['bruno', 'iara'],
  })
  const { session, films } = (await response.json()) as {
    session: string
    films: { id: string }[]
  }
  const film = films[0]!.id
  expect((await api('hoje', token, { session })).status).toBe(400)
  expect((await api('hoje', token, { session, film })).status).toBe(200)
  const watch = (viewers: unknown[], day?: unknown) =>
    api('assistida', token, { film, viewers, day })
  expect((await watch([null])).status).toBe(400)
  expect((await watch([{ person: 'vera' }])).status).toBe(400)
  const both = [{ person: 'iara', rating: 8 }, { person: 'bruno' }]
  expect((await watch(both)).status).toBe(200)
  const iara = [{ person: 'iara' }]
  for (const day of [20261119, '2026-11-21'])
    expect((await watch(iara, day)).status).toBe(400)
  const queued = await watch(iara, '2026-11-19')
  expect(await queued.json()).toEqual({ film, watched: '2026-11-19' })
})

test('Finder TV: one client cannot keep requesting codes or guessing them', async () => {
  const { api, act, expire } = tvPairingSetup(useFixture())
  for (let i = 0; i < 5; i++) await act('INVALID')
  expect(await act('INVALID')).toEqual({ to: '/tv?erro=limite' })
  for (let i = 0; i < 10; i++) expect((await api('codigo')).status).toBe(200)
  expect((await api('codigo')).status).toBe(429)
  expire()
  expect((await api('codigo')).status).toBe(200)
})

test('Finder playback: cutover blocks a paired device from collecting the Casa key', async () => {
  const { api, deviceToken, engine } = await pairedDevice(useFixture())
  await saveDebrid(engine, 'torbox', 'fixture-service-key')
  sources()
  const legacy = await api('debrid', deviceToken)
  expect(legacy.status).toBe(410)
  expect(await legacy.text()).not.toContain('fixture-service-key')
})

test('Finder playback: a phone can switch between authorized resolutions of this film', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { low } = phoneResolutions()
  const resolve = (resolution?: number) =>
    api('resolver', deviceToken, { ...playback, qualities: true, resolution })
  expect(await (await resolve()).json()).toMatchObject({
    url: direct.url,
    resolution: 1080,
    qualities: [1080, 480],
  })
  expect(await (await resolve(480)).json()).toMatchObject({
    url: low,
    next: 3,
    resolution: 480,
  })
  expect((await resolve(720)).status).toBe(404)
  expect((await resolve(360)).status).toBe(404)
  expect((await resolve(9000)).status).toBe(400)
})

test('Finder playback: fallback stays within the title and Casa, rechecking viewers and the device on each retry', async () => {
  const { api, act, deviceToken, id } = await pairedDevice(useFixture())
  sources(
    { ...direct, household: 'other' },
    { ...direct, film: 'tt0000002' },
    { ...direct, url: 'http://unsafe.example' },
    direct,
    { ...direct, quality: 720, url: 'https://media.example/backup.mp4' },
  )
  const resolve = (changes: object = {}) =>
    api('resolver', deviceToken, { ...playback, ...changes })
  for (const quality of [
    null,
    '720',
    0,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect((await resolve({ quality })).status).toBe(400)
  }
  expect((await resolve({ quality: 1080 })).status).toBe(404)
  expect(await (await resolve({ quality: 720 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 1,
  })
  const filtered = await resolve({ quality: 720, sources: true })
  expect(await filtered.json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 1,
    sources: [1],
  })
  const first = await resolve()
  expect(first.status).toBe(200)
  expect(first.headers.get('cache-control')).toContain('no-store')
  expect(await first.json()).toEqual({ url: direct.url, next: 2 })
  expect(await (await resolve({ sources: true, from: 2 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 3,
    sources: [2, 3],
  })
  expect(await (await resolve({ from: 2 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 3,
  })
  expect((await resolve({ from: 3 })).status).toBe(404)
  expect(
    (await resolve({ attendees: ['bruno', 'vera'], unlocked: true })).status,
  ).toBe(400)
  expect((await resolve({ household: 'other' })).status).toBe(401)
  await act('', tvOwner, tvOrigin, id)
  expect((await resolve({ from: 2 })).status).toBe(401)
})

test('Finder playback: a same-origin personal session resolves only its own profile and the requested episode', async () => {
  const target = { ...playback, season: 1, episode: 2 }
  const { post } = personalPlayback(useFixture(), target)
  const url = 'https://media.example/s01e02.mp4'
  sources(direct, { ...direct, season: 1, episode: 2, url })
  const resolve = (owner = tvOwner, origin = tvOrigin, attendees = ['bruno']) =>
    post('resolver', { attendees }, { origin }, owner)
  expect(await (await resolve()).json()).toEqual({ url, next: 1 })
  expect((await resolve(tvOwner, 'https://other.example')).status).toBe(403)
  expect(
    (await resolve({ ...tvOwner, person: 'vera' }, tvOrigin, ['vera'])).status,
  ).toBe(401)
  expect((await resolve(tvOwner, tvOrigin, ['iara'])).status).toBe(401)
})

const point = (position: number, ...revisions: number[]) => ({
  position,
  revisions,
})

test('Finder playback: a TV saves pause and completion for every viewer in either order', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9000102'
  const position = async (attendees: string[], update = {}) =>
    (await api('posicao', deviceToken, { film, attendees, ...update })).json()
  const group = ['bruno', 'iara']
  await position(['bruno'], { position: 500, revisions: [0] })
  expect(await position(group)).toMatchObject(point(500, 1, 0))
  expect(await position([...group].reverse())).toMatchObject(point(0, 0, 1))
  await position([...group].reverse(), { position: 7500, revisions: [0, 1] })
  for (const viewer of group)
    expect(await position([viewer])).toMatchObject({ position: 7500 })
  await position(group, { position: 0, revisions: [2, 1] })
  for (const viewer of group)
    expect(await position([viewer])).toMatchObject({ position: 0 })
})

test('personal playback rejects a delayed pause after completion', async () => {
  const film = 'tt9000301'
  const { post } = personalPlayback(useFixture(), { household: tvCasa, film })
  sources({ ...direct, film })
  const position = { person: 'bruno', position: 0, revisions: [0] }
  expect((await post('posicao', position)).ok).toBe(true)
  const report = { viewers: [{ person: 'bruno' }] }
  expect((await post('assistida', report)).ok).toBe(true)
  const pause = { ...position, position: 15000 }
  expect((await post('posicao', pause)).status).toBe(400)
})

test('Finder playback: only the signed-in member can report their own viewing and position', async () => {
  const film = 'tt9000102'
  const target = { household: tvCasa, film }
  const { post, engine } = personalPlayback(useFixture(), target)
  await setFinderPin(engine, 'bruno', '0123')
  sources({ ...direct, film })
  const position = { person: 'bruno', position: 15000, revisions: [0] }
  const report = { viewers: [{ person: 'bruno' }] }
  const origin = 'https://other.example'
  const authorization = 'Bearer invalid'
  expect((await post('posicao', position, { origin })).status).toBe(403)
  expect((await post('assistida', report, { authorization })).status).toBe(401)
  const forged = { ...position, person: 'iara' }
  const viewers = [...report.viewers, { person: 'iara' }]
  const other = { ...report, household: 'other' }
  expect((await post('posicao', forged)).ok).toBe(false)
  expect((await post('assistida', { viewers })).ok).toBe(false)
  expect((await post('assistida', other)).ok).toBe(false)
  const saved = { film, position: 15000, revisions: [1] }
  const read = async () => (await post('posicao', { person: 'bruno' })).json()
  expect(await (await post('posicao', position)).json()).toEqual(saved)
  expect((await post('posicao', position)).ok).toBe(false)
  expect(await read()).toEqual(saved)
  const watched = await post('assistida', report)
  expect(await watched.json()).toEqual({ film, watched: '2026-11-20' })
  expect((await post('assistida', report)).ok).toBe(true)
  expect(await read()).toEqual(saved)
})

test('Finder playback: an ambiguous episode number cannot mark either episode', async () => {
  const { report } = ambiguousEpisode(useFixture())
  expect((await report()).ok).toBe(false)
})

test('Finder playback: retrying an episode marks only that episode for the signed-in viewer', async () => {
  const { report, engine, target } = episodeReport(useFixture())
  const film = 'tt9000102'
  const access = { household: tvCasa }
  const session = { owner: 'bruno' }
  const paused = await engine.run(
    tvPosition(access, ['bruno'], film, 18000, [0]),
    session,
  )
  expect(paused.output).toEqual({ film, position: 18000, revisions: [1] })
  expect((await report({ viewers: [{ person: 'iara' }] })).ok).toBe(false)
  expect((await report({ season: 1 })).ok).toBe(false)
  expect((await report({}, { ...tvOwner, person: 'vera' })).ok).toBe(false)
  expect((await report()).ok).toBe(true)
  expect((await report()).ok).toBe(true)
  const resumed = await engine.run(tvPosition(access, ['bruno'], film), session)
  expect(resumed.output).toEqual(paused.output)
  const read = await engine.run(progress({ person: 'bruno' }))
  expect(read.output).toMatchObject({
    finished: expect.arrayContaining([
      expect.objectContaining({
        show: target.film,
        watched: 1,
        date: '2026-11-20',
        last: expect.objectContaining({ episode: 'tt9050733' }),
      }),
    ]),
  })
})

test('Finder playback: only verified Premiumize files resolve, skipping links that expose the service key', async () => {
  const { api, deviceToken, engine, provider, key, link } =
    await premiumizePlayback(useFixture())
  const resolved = await api('resolver', deviceToken, playback)
  expect(await resolved.json()).toEqual({ url: link, next: 5 })
  provider.mockRejectedValue(new Error(key))
  expect(await (await api('resolver', deviceToken, playback)).json()).toEqual({
    error: 'no_source',
  })
  const pin = (value: string | null) => setFinderPin(engine, 'iara', value)
  provider.mockImplementationOnce(async () => {
    await pin('0042')
    return new Response(null, { status: 503 })
  })
  expect((await api('resolver', deviceToken, playback)).status).toBe(403)
  expect((await api('perfis', deviceToken)).ok).toBe(true)
  await pin(null)
  provider.mockImplementationOnce(async () => {
    await removeIara(engine)
    return Response.json({
      status: 'success',
      content: [{ id: 'unsafe', type: 'file', link }],
    })
  })
  const stale = await api('resolver', deviceToken, playback)
  expect(stale.status).toBe(400)
  expect(await stale.json()).toEqual({ error: 'invalid_request' })
})

test('a stale group cannot play or report before the paired device refreshes profiles', async () => {
  const { engine, api, deviceToken, act, id } = await pairedDevice(useFixture())
  const group = { ...playback, film: 'tt9000102' }
  const resolve = (body: object) =>
    api('resolver', deviceToken, { ...body, title: true })
  sources({ ...direct, film: group.film })
  const position = (body: object) => api('posicao', deviceToken, body)
  const saved = await position({ ...group, position: 500, revisions: [0, 0] })
  expect(await saved.json()).toMatchObject(point(500, 1, 1))
  await removeIara(engine)
  const update = { ...group, position: 900, revisions: [1, 1] }
  const viewers = group.attendees.map((person) => ({ person }))
  for (const reply of [
    await position(group),
    await position(update),
    await resolve(group),
    await api('assistida', deviceToken, { film: group.film, viewers }),
  ]) {
    expect(reply.status).toBe(400)
    expect(await reply.json()).toEqual({ error: 'invalid_request' })
  }
  const solo = { ...group, attendees: ['bruno'] }
  expect(await (await position(solo)).json()).toMatchObject(point(500, 1))
  const resume = { ...solo, position: 900, revisions: [1] }
  expect(await (await position(resume)).json()).toMatchObject(point(900, 2))
  expect(await (await resolve(solo)).json()).toMatchObject({
    url: direct.url,
    title: 'Maré Baixa',
  })
  await act('', tvOwner, tvOrigin, id)
  expect((await position(group)).status).toBe(401)
  expect((await position(update)).status).toBe(401)
  expect((await resolve(solo)).status).toBe(401)
})

test('Casa device credentials grant viewing and ratings without cookies or a legacy service key', async () => {
  const { api, act, credentials } = await deviceLogin(useFixture())
  expect(
    (await api('entrar', undefined, { ...credentials, password: 'errada' }))
      .status,
  ).toBe(401)
  const login = await api('entrar', undefined, credentials)
  expect(login.status).toBe(200)
  expect(login.headers.has('set-cookie')).toBe(false)
  expect(login.headers.get('cache-control')).toContain('no-store')
  const grant = (await login.json()) as { deviceToken: string; id: string }
  expect(Object.keys(grant).sort()).toEqual(['deviceToken', 'id'])
  const token = grant.deviceToken
  expect((await api('debrid', token)).status).toBe(401)
  sources({ ...direct, quality: 720 })
  const download = () => api('resolver', token, { ...playback, quality: 720 })
  expect(await (await download()).json()).toEqual({ url: direct.url, next: 1 })
  const viewing = {
    film: 'tt9000102',
    viewers: [{ person: 'iara', rating: 8 }],
  }
  expect((await api('assistida', token, viewing)).status).toBe(200)
  const progress = { film: viewing.film, attendees: ['iara', 'bruno'] }
  const pause = { ...progress, position: 8000, revisions: [0, 0] }
  expect((await api('posicao', token, pause)).ok).toBe(true)
  expect(await (await api('posicao', token, progress)).json()).toMatchObject(
    point(8000, 1, 1),
  )
  const other = (await (
    await api('entrar', undefined, credentials)
  ).json()) as typeof grant
  expect((await api('sair', token, { id: other.id })).status).toBe(200)
  expect((await api('assistida', token, viewing)).status).toBe(401)
  expect((await api('posicao', token, progress)).status).toBe(401)
  expect((await download()).status).toBe(401)
  expect((await api('sair', token)).status).toBe(401)
  expect((await api('perfis', other.deviceToken)).status).toBe(200)
  await act('', tvOwner, tvOrigin, other.id)
  expect((await api('perfis', other.deviceToken)).status).toBe(401)
})

test('Finder TV: only a paired member can list and report episodes', async () => {
  const { deviceToken, show, shelves, list, report, series, saveNext } =
    await pairedEpisodes(useFixture())
  const film = expect.objectContaining({ id: show, kind: 'show' })
  const films = expect.arrayContaining([film])
  const row = expect.objectContaining({ slug: 'series', films })
  expect(await shelves.json()).toMatchObject({
    shelves: expect.arrayContaining([row]),
  })
  expect((await list('iara', 'invalid')).status).toBe(401)
  expect((await list('vera')).status).toBe(400)
  expect(await (await list('iara')).json()).toMatchObject({
    show,
    episodes: expect.arrayContaining([
      expect.objectContaining({ episode: 'tt9050713', season: 2, number: 1 }),
    ]),
  })
  expect((await report(['iara'], 'invalid')).status).toBe(401)
  expect((await report(['iara', 'vera'])).status).toBe(400)
  const wrong = await report(['iara'], deviceToken, 'tt9000301')
  expect(wrong.status).toBe(400)
  expect(await series('iara')).toBeUndefined()
  const checkPosition = await saveNext()
  for (let i = 0; i < 2; i++)
    expect((await report(['iara', 'bruno'])).status).toBe(200)
  await checkPosition()
  for (const person of ['iara', 'bruno'])
    expect(await series(person)).toMatchObject({
      watched: 1,
      last: { episode: 'tt9050713' },
      next: { episode: 'tt9050714' },
    })
  expect(await series('teo')).toBeUndefined()
})

test('a revoked phone can confirm the current downloads PIN without receiving a grant', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const person = 'iara'
  await setFinderPin(engine, person, '0042')
  const roster = (await (await api('perfis', deviceToken)).json()) as {
    profiles: { person: string; recovery: string }[]
  }
  const key = roster.profiles.find((p) => p.person === person)!.recovery
  expect(key).toMatch(/^local\./)
  expect((await api('sair', deviceToken, {})).ok).toBe(true)
  const check = (pin: string) => api('desbloquear', key, { person, pin })
  expect((await check('0041')).ok).toBe(false)
  expect(await (await check('0042')).json()).toEqual({ confirmed: true })
  expect((await api('perfis', key)).ok).toBe(false)
  await setFinderPin(engine, person, '0066')
  expect((await check('0066')).ok).toBe(false)
})

test('a QR pairing cannot bypass a profile PIN for a group, legacy TV, resolution or activity', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  await setFinderPin(engine, 'iara', '0042')
  expect((await api('debrid', deviceToken)).ok).toBe(false)
  sources(direct)
  const person = 'iara'
  const viewing = {
    film: 'tt9000102',
    viewers: [{ person }, { person: 'bruno' }],
  }
  for (const [path, data] of Object.entries({
    prateleiras: { person },
    sessao: playback,
    assistida: viewing,
    posicao: { person, film: viewing.film, position: 42, revisions: [0] },
    buscar: { person, query: 'Sal' },
  }))
    expect((await api(path, deviceToken, data)).ok).toBe(false)
  expect((await api('resolver', deviceToken, playback)).status).toBe(403)
  expect(
    (await api('desbloquear', deviceToken, { person, pin: '0022' })).ok,
  ).toBe(false)
  const response = await api('desbloquear', deviceToken, {
    person,
    pin: '0042',
  })
  expect(response.status).toBe(200)
  const { unlock } = (await response.json()) as { unlock: string }
  const bearer = deviceToken + '.' + unlock
  expect((await api('resolver', bearer, playback)).status).toBe(200)
  expect((await api('assistida', bearer, viewing)).status).toBe(200)
  expect((await api('sessao', bearer, playback)).status).toBe(200)
})

test('group resume checks every PIN before reading or committing revisions', async () => {
  const { api, protect, partial, complete, film, read, locked, group } =
    await protectedPositions(useFixture())
  await locked(partial, [0, 0])
  const both = await complete('0456')
  const confirmed = await read(both)
  expect(confirmed).toMatchObject(point(0, 0, 0))
  await protect('iara', '9876')
  await locked(both, confirmed.revisions)
  const renewed = await complete('9876')
  expect(await read(renewed)).toEqual(confirmed)
  const retry = { position: 500, revisions: confirmed.revisions }
  expect((await group(renewed, retry)).status).toBe(200)
  const saved = await read(renewed)
  expect(saved).toMatchObject(point(500, 1, 1))
  const solo = { film, person: 'iara' }
  const competing = { ...solo, position: 900, revisions: [1] }
  expect((await api('posicao', renewed, competing)).status).toBe(200)
  const second = await group(renewed, { chooser: 'iara' })
  expect(await second.json()).toMatchObject(point(900, 1, 2))
  expect((await group(renewed, { chooser: 'vera' })).status).toBe(400)
  const stale = { position: 0, revisions: saved.revisions }
  expect((await group(renewed, stale)).status).toBe(400)
  expect(await read(renewed)).toMatchObject(point(500, 1, 2))
  expect(await (await api('posicao', renewed, solo)).json()).toMatchObject(
    point(900, 2),
  )
})

test('Finder discovery checks each profile proof on every filter and lookup', async () => {
  const { api, protect, partial, complete } = await protectedPair(useFixture())
  const group = { person: 'bruno', filters: { grupo: 'iara', genero: 'Drama' } }
  const individual = {
    person: 'iara',
    filters: { visto: 'sim', ordem: 'prevista' },
  }
  const lookup = { person: 'iara', field: 'com', query: 'Helena' }
  expect(
    (await api('explorar', partial, { person: 'bruno', filters: {} })).status,
  ).toBe(200)
  const both = await complete('0456')
  for (const body of [group, individual, lookup]) {
    expect((await api('explorar', partial, body)).status).toBe(403)
    expect((await api('explorar', both, body)).status).toBe(200)
  }
  await protect('iara', '9876')
  for (const body of [group, individual, lookup])
    expect((await api('explorar', both, body)).status).toBe(403)
  expect((await api('perfis', both)).status).toBe(200)
})

test('Finder playback: after completion the series page skips a Casa without an authorized source', async () => {
  const { film, household } = await seriesWithTwoHouses(useFixture())
  expect(await appFilmPage(film, tvOwner)).toMatchObject({
    viewer: { episodePlayback: { households: { '2:1': household } } },
  })
})

test('Finder playback: a Casa without Real-Debrid still offers the film, through torrents', async () => {
  householdRequests(useFixture(), '127.0.0.1')
  expect(await appFilmPage('tt9000102', tvOwner)).toMatchObject({
    viewer: { playbackPosition: { household: tvCasa } },
  })
})

test('Finder playback: episode checkpoints bind the canonical ID to the authorized viewer and ordinals', async () => {
  const { post } = episodeReport(useFixture())
  const read = { person: 'bruno', episodeId: 'tt9050733' }
  const pause = { ...read, position: 23000, revisions: [0] }
  const send = (data: object) => post('posicao', data)
  const current = async () => (await send(read)).json()
  for (const change of [
    { episodeId: 'tt9050731' },
    { person: 'iara' },
    { episodeId: undefined },
    { attendees: ['bruno', 'iara'] },
  ])
    expect((await send({ ...pause, ...change })).ok).toBe(false)
  const previous = crypto.randomUUID()
  expect((await send({ ...pause, checkpoint: previous })).ok).toBe(true)
  expect((await send({ ...pause, previous: crypto.randomUUID() })).ok).toBe(
    false,
  )
  expect(await current()).toMatchObject(point(23000, 1))
  expect((await send(pause)).ok).toBe(false)
  const other = { ...pause, position: 7000, revisions: [1] }
  expect((await send(other)).ok).toBe(true)
  expect((await send({ ...pause, previous })).status).toBe(400)
  expect(await current()).toMatchObject(point(7000, 2))
})

test('Finder TV: completion skips unavailable episodes and rejects a stale reconnect for the group', async () => {
  const { film, send, shelf, removeSource } = await groupEpisode(useFixture())
  const pause = { position: 14000, revisions: [0, 0] }
  expect((await send(pause)).ok).toBe(true)
  const finish = {
    position: 0,
    completed: true,
    revisions: [1],
    attendees: ['iara'],
  }
  expect((await send(finish)).ok).toBe(true)
  expect((await send(finish)).status).toBe(400)
  expect(
    (await send({ ...pause, revisions: [1, 1], position: 18000 })).status,
  ).toBe(400)
  expect(await (await send({})).json()).toMatchObject(point(14000, 1, 2))
  expect(await (await send({ chooser: 'iara' })).json()).toMatchObject(
    point(0, 1, 2),
  )
  const episode = { episode: 'tt9050714', code: 'T2E2' }
  const unfinished = [{ id: film, position: 0, episode }]
  expect(await shelf()).toMatchObject({ unfinished })
  removeSource()
  expect(await shelf()).toMatchObject({ unfinished: [] })
})

test.each([true, false])(
  'personal completion checks Trakt consent once across replay (consent %s)',
  async (consent) => {
    const { sample, accessToken } = recordedEpisode(useFixture(), consent)
    for (const [revision, done] of [true, false, true].entries()) {
      const reply = await sample(revision, done)
      expect(await reply.json()).toEqual({
        film: 'tt9050701',
        position: 0,
        revisions: [revision + 1],
      })
    }
    expect(accessToken).toHaveBeenCalledTimes(1)
    expect(accessToken).toHaveBeenCalledWith('bruno', expect.anything())
  },
)

test('Casa administration returns only to the personal Conta and PIN destinations', () => {
  expect(loginBack('/meu-gosto/conta')).toBe('/meu-gosto/conta')
  expect(loginBack('/meu-gosto/audio#pin')).toBe('/meu-gosto/audio#pin')
  expect(loginBack('/meu-gosto/conta?voltar=//bad')).toBeUndefined()
})

test('Finder casting offers the same safe episodes on phone and web and skips another Casa for Next', async () => {
  const f = useFixture()
  const { api, deviceToken } = await pairedDevice(f)
  const { post } = personalPlayback(f)
  const film = 'tt9050703'
  const first = { film, season: 1, episode: 1 }
  const target = { household: tvCasa, attendees: ['bruno'] }
  sources(
    { ...direct, ...first },
    { ...direct, ...first, episode: 2, household: 'other' },
    { ...direct, ...first, season: 2 },
  )
  const phone = (attendees: string[]) =>
    api('transmitir', deviceToken, { ...target, attendees })
  const nextEpisode = {
    episode: 'tt9050733',
    season: 2,
    number: 1,
    code: 'T2E1',
    title: 'Linha Nova',
  }
  for (const response of [
    await phone(['bruno']),
    await post('transmitir', target),
  ]) {
    const titles = (await response.json()) as unknown[]
    expect(titles).toHaveLength(2)
    expect(titles[1]).toEqual({
      film,
      title: 'Estação Norte',
      item: nextEpisode,
    })
  }
  expect((await phone(['vera'])).ok).toBe(false)
  const body = { ...target, ...first, episodeId: 'tt9050731', successor: true }
  const resolved = await api('resolver', deviceToken, body)
  expect(await resolved.json()).toEqual({
    url: direct.url,
    next: 1,
    nextEpisode,
  })
})

test('offline playback requires a current device and membership and validates the viewing', async () => {
  const { send, read, signOut } = await offlinePlayback(useFixture())
  expect((await send({})).status).toBe(200)
  expect((await send({})).status).toBe(200)
  for (const change of [
    { day: '2026-11-21' },
    { day: '2026-13-12' },
    { id: 'broken' },
    { membership: 'removed' },
    { person: 'vera' },
    { episodeId: 'tt9050712' },
    { rating: 9 },
  ])
    expect((await send(change)).status).toBe(400)
  expect(await read()).toMatchObject(point(2480, 1))
  expect((await signOut()).ok).toBe(true)
  expect((await send({})).status).toBe(401)
})

test('Finder TV: the resolver offers only the next authorized episode across seasons', async () => {
  const { resolve, first, last } = await episodeResolver(useFixture())
  expect(await resolve(first)).toMatchObject({
    nextEpisode: { episode: 'tt9050714', code: 'T2E2' },
  })
  expect(await resolve(last)).not.toHaveProperty('nextEpisode')
})

/** Torrentio lists one torrent; the other addons are down, and the list
 * still comes. */
const addonTracker = 'udp://tracker.opentrackr.org:1337/announce'
function addonReply(url: URL) {
  return url.host === 'torrentio.strem.fun'
    ? Response.json({
        streams: [
          {
            name: 'Torrentio 1080p',
            infoHash: 'a'.repeat(40),
            fileIdx: 1,
            sources: ['tracker:' + addonTracker, 'dht:' + 'a'.repeat(40)],
          },
        ],
      })
    : new Response(null, { status: 503 })
}

/** The account: Premium once valid, and no torrent held yet. */
function accountReply(url: URL, valid: boolean) {
  if (url.pathname.endsWith('/torrents')) return Response.json([])
  if (url.pathname.endsWith('/user'))
    return valid
      ? Response.json({ type: 'premium' })
      : new Response(null, { status: 401 })
}

function stubRealDebrid(key: string) {
  const calls: string[] = []
  const account = { valid: false }
  let ready = false
  let selected = ''
  let addonHeaders: HeadersInit | undefined
  const provider = async (input: string, init: RequestInit) => {
    const url = new URL(input)
    calls.push(url.pathname)
    expect(url.href).not.toContain(key)
    if (url.host !== 'api.real-debrid.com') {
      addonHeaders ??= init.headers
      return addonReply(url)
    }
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    const about = accountReply(url, account.valid)
    if (about) return about
    if (url.pathname.endsWith('/addMagnet')) return Response.json({ id: 'ABC' })
    if (url.pathname.endsWith('/info/ABC'))
      return Response.json({
        status: ready ? 'downloaded' : 'waiting_files_selection',
        files: [
          { id: 3, path: '/sample.mp4', selected: 0 },
          { id: 7, path: '/film.mp4', selected: ready ? 1 : 0 },
        ],
        links: ['https://real-debrid.com/d/FILE'],
      })
    if (url.pathname.endsWith('/selectFiles/ABC')) {
      selected = (init.body as URLSearchParams).toString()
      ready = true
      return new Response(null, { status: 204 })
    }
    expect(url.pathname).toContain('unrestrict/link')
    expect((init.body as URLSearchParams).get('remote')).toBe('0')
    return Response.json({ download: 'https://cdn.example/movie.mp4' })
  }
  forgetAddonAnswers()
  vi.stubGlobal('fetch', provider)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return {
    calls,
    account,
    selected: () => selected,
    addonHeaders: () => addonHeaders,
  }
}

test('Finder validates the Casa key before enabling Torrentio and keeps the bearer off the addon and the player', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'private-real-debrid-fixture'
  const { household } = playback
  const film = 'tt9000102'
  await saveDebrid(engine, 'real-debrid', key)
  const request = { household, film, attendees: ['bruno'] }
  const verify = () => post('verificar', { household, enabled: true })
  const resolve = () => post('resolver', request)
  const { calls, account, selected, addonHeaders } = stubRealDebrid(key)
  // Before Real-Debrid is on, the Casa gets the torrents to hand off.
  const torrents = await resolve()
  expect(torrents.status).toBe(422)
  expect(await torrents.json()).toEqual({
    error: 'torrent_only',
    torrents: [
      {
        next: 1,
        magnet:
          'magnet:?xt=urn:btih:' +
          'a'.repeat(40) +
          '&tr=' +
          encodeURIComponent(addonTracker),
        resolution: 1080,
        audio: ['en'],
      },
    ],
  })
  // The app, with its own torrent engine, gets the torrent to play.
  const engineReply = await post('resolver', { ...request, torrents: true })
  expect(engineReply.status).toBe(200)
  expect(await engineReply.json()).toEqual({
    torrent: { infoHash: 'a'.repeat(40), fileIdx: 1, trackers: [addonTracker] },
    next: 1,
    audio: ['en'],
  })
  const exhausted = await post('resolver', {
    ...request,
    torrents: true,
    from: 1,
  })
  expect(exhausted.status).toBe(404)
  expect(await (await verify()).json()).toEqual({ status: 'invalid_key' })
  account.valid = true
  expect(await (await verify()).json()).toEqual({ status: 'valid' })
  expect(await (await resolve()).json()).toEqual({
    url: 'https://cdn.example/movie.mp4',
    manualFallback: true,
    next: 1,
    audio: ['en'],
  })
  expect(selected()).toBe('files=7')
  expect(addonHeaders()).toBeUndefined()
  expect(calls).toContainEqual(
    expect.stringMatching(new RegExp('/stream/movie/' + film + '\\.json$')),
  )
  expect((await resolve()).status).toBe(200)
  expect(calls.filter((path) => path.endsWith('/addMagnet'))).toHaveLength(1)
  const linked = await engine.run(pairTv(household), { owner: 'bruno' })
  if (linked.exitCode !== 0) throw new Error('pairing')
  const bearer = linked.output.deviceToken
  const deviceRequest = (action: string) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/' + action, {
        method: action === 'resolver' ? 'POST' : 'GET',
        headers: { authorization: 'Bearer ' + bearer },
        body: action === 'resolver' ? JSON.stringify(request) : undefined,
      }),
      action,
      engine,
      tvPairing(),
      tvOrigin,
    )
  expect((await deviceRequest('debrid')).status).toBe(403)
  expect((await deviceRequest('resolver')).status).toBe(200)
  const episode = { ...request, film: 'tt9050701', season: 1, episode: 2 }
  expect((await post('resolver', { ...episode, episode: 999 })).status).toBe(
    400,
  )
  expect((await post('resolver', episode)).status).toBe(200)
  expect(calls).toContainEqual(
    expect.stringMatching(/\/stream\/series\/tt9050701:1:2\.json$/),
  )
  expect((await post('verificar', { household, enabled: false })).ok).toBe(true)
  expect((await deviceRequest('resolver')).status).toBe(422)
  expect((await verify()).ok).toBe(true)
  await saveDebrid(engine, 'real-debrid', 'another-fixture')
  expect((await resolve()).status).toBe(422)
})

test('Finder subtitles: the player gets the pt-BR subtitles of the file it reads, by its hash, for whoever may play it (#1942)', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(new URL(input).pathname)
    const recording = input.includes('videoHash') ? '-hash' : ''
    return new Response(
      readFileSync(
        new URL(
          `../../../tests/fixture/gravacoes/legendas/opensubtitles-v3-movie-tt0816692${recording}.json`,
          import.meta.url,
        ),
      ),
    )
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
  }
  const file = { hash: '8e245d9679d31e12', size: 12909756 }

  const found = await post('legendas', { ...request, ...file })
  expect(found.status).toBe(200)
  const { subtitles } = (await found.json()) as {
    subtitles: { url: string; match: string; language: string }[]
  }
  expect(subtitles[0]).toMatchObject({ match: 'hash', language: 'pt-BR' })
  expect(subtitles[0]!.url).toMatch(/^\/api\/legendas\/[0-9a-f]{32}\.vtt$/)
  expect(asked).toEqual([
    '/subtitles/movie/tt9000102/videoHash=8e245d9679d31e12&videoSize=12909756.json',
  ])
  const byTitle = await post('legendas', request)
  expect(await byTitle.json()).toMatchObject({
    subtitles: expect.arrayContaining([
      expect.objectContaining({ match: 'imdb' }),
    ]),
  })
  for (const wrong of [
    { hash: 'not-a-hash', size: 1 },
    { hash: file.hash },
    { language: 'tlh' },
    { season: 1, episode: 999.5 },
  ])
    expect((await post('legendas', { ...request, ...wrong })).status).toBe(400)
  expect(
    (await post('legendas', { ...request, attendees: ['iara'] })).status,
  ).not.toBe(200)
})

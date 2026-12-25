import { describe, expect, it, vi } from 'vite-plus/test'
import {
  favoritesSet,
  personSeen,
  makeEngine,
  type ErrorCode,
  type Outcome,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import { peopleDirectory } from './people-directory'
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
  ownerAuthor,
  peopleFromEngine,
  peopleList,
  personAction,
  personPage,
  tagMenu,
  type Acting,
  type People,
} from './people'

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

  it('reads the tags of Dar notas by what its Pessoa has not seen (#3371)', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    const search = { q: 'Escrever Cartas', visto: 'nao' } as const
    const total = async (subject: string) =>
      (await tagMenu(engine, { person: 'bruno', search, subject }, {}))?.total
    try {
      expect(await total('iara')).toBeGreaterThan(0)
      const seen = personSeen({ person: 'iara', film: 'tt9006701' })
      await engine.run(seen, { owner: 'bruno' })
      expect(await total('iara')).toBe(0)
      expect(await total('bruno')).toBeGreaterThan(0)
    } finally {
      await engine.dispose()
    }
  })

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
    const acted: { person: string; action: PersonAction; owner: Acting }[] = []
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
      withPosters: async () => [],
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
      // The field it lacks, for the page to mark after a plain post.
      expect(response.to).toBe(
        '/pessoas/iara?erro=pedido&campo=alvo%3Atarget&em=vetos#vetos',
      )
      expect(acted).toEqual([])
    })

    it('names the field a plain form post lacked', async () => {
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

  it('gives her Favoritos in her order with their posters, null where TMDB has none', async () => {
    const engine = makeEngine(useFixture().vars)
    try {
      const films = ['tt9000101', 'tt9000102']
      await engine.run(favoritesSet({ person: 'bruno', films }))
      const page = await personPage('bruno', peopleFromEngine(engine), BRUNO)
      expect(page).toMatchObject({
        favorites: films.map((film) => ({ film, poster: null })),
      })
    } finally {
      await engine.dispose()
    }
  }, 60_000)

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
          engine.run(signedUp({ sub, email, name: null }))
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

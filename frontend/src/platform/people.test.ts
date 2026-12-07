import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  signIn,
  type ErrorCode,
  type ErrorReason,
  type Outcome,
} from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { parseAction, type PersonAction } from '#/content/person-action'
import type { NewPersonForm } from '#/content/person-create'
import type { Owner } from './owners'
import { peopleDirectory } from './people-directory'
import {
  ownerAuthor,
  peopleFromEngine,
  peopleList,
  personAction,
  personCreateAction,
  personPage,
  setupGuideFromEngine,
  type People,
} from './people'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const VERA: Owner = {
  person: 'vera',
  name: 'Vera',
  email: 'vera@example.org',
  admin: false,
}

const ORIGIN = 'http://localhost'

const failure = (code: ErrorCode): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code, message: `mensagem de ${code}` } },
})

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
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
  [
    { acao: 'ajustar', elo: 'cast', nivel: 'none' },
    { kind: 'adjust', link: 'cast', level: 'none' },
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
    { kind: 'edit', what: 'veto', id: 'vetos:abc', text: 'x', target: 'slow' },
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
    expect(parseAction(form(fields))).toEqual(action)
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
    { acao: 'vetar', texto: '', alvo: 'Q1' },
    { acao: 'vetar', texto: 'x', alvo: 'Q1', grupo: 'slow' },
    { acao: 'ajustar', elo: 'cast', nivel: 'muito' },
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
    expect(parseAction(form(fields))).toBeNull()
  })
})

/** A `People` whose every action answers `outcome`. */
function fakePeople(
  outcome: Outcome<'gravado' | 'removida'> = { exitCode: 0, output: 'gravado' },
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

const post = (fields: Record<string, string>, origin: string | null = ORIGIN) =>
  new Request(`${ORIGIN}/pessoas/iara/acao`, {
    method: 'POST',
    headers: origin ? { Origin: origin } : {},
    body: form(fields),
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
    expect(response.status).toBe(303)
    // Back to the ficha that posted (#273): the query and the fragment.
    expect(response.headers.get('Location')).toBe(
      '/pessoas/iara?feito=gravado&em=vetos#vetos',
    )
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
    expect(response.headers.get('Location')).toBe('/entrar')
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
    expect(response.headers.get('Location')).toBe(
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
    expect(response.headers.get('Location')).toBe(
      '/pessoas/iara?erro=pedido&campo=alvo%3Atarget&em=vetos#vetos',
    )
    expect(acted).toEqual([])
  })

  it('goes back to the Ajuste that changed', async () => {
    const { people } = fakePeople()
    const response = await personAction(
      post({ acao: 'ajustar', elo: 'cast', nivel: 'low' }),
      'iara',
      BRUNO,
      people,
      ORIGIN,
    )
    expect(response.headers.get('Location')).toBe(
      '/pessoas/iara?feito=gravado&em=ajuste-cast#ajuste-cast',
    )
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
    expect(response.headers.get('Location')).toBe('/pessoas?feito=removida')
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
    expect(response.headers.get('Location')).toBe(location)
    // Only what the Dono cannot fix goes to the server log.
    expect(log.mock.calls).toEqual(
      code === 'missing_database'
        ? [['engine: missing_database: mensagem de missing_database']]
        : [],
    )
    log.mockRestore()
  })
})

const postNew = (
  fields: Record<string, string>,
  origin: string | null = ORIGIN,
) =>
  new Request(`${ORIGIN}/pessoas/nova/enviar`, {
    method: 'POST',
    headers: origin ? { Origin: origin } : {},
    body: form(fields),
  })

const LUANA = { nome: 'Luana Reis', apelidos: 'Lu' }

describe('personCreateAction', () => {
  it('creates the Pessoa as the logged-in Dono and opens her page', async () => {
    const { people, created } = fakePeople()
    const response = await personCreateAction(
      postNew(LUANA),
      BRUNO,
      people,
      ORIGIN,
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(
      '/pessoas/luana-reis?feito=criada',
    )
    expect(created).toEqual([
      {
        input: { name: 'Luana Reis', aliases: ['Lu'], owner: false },
        owner: BRUNO,
      },
    ])
  })

  it('sends whoever is not a Dono to the login, and refuses another site', async () => {
    const { people, created } = fakePeople()
    const login = await personCreateAction(postNew(LUANA), null, people, ORIGIN)
    expect(login.headers.get('Location')).toBe('/entrar')
    const other = await personCreateAction(
      postNew(LUANA, 'https://elsewhere.example'),
      BRUNO,
      people,
      ORIGIN,
    )
    expect(other.status).toBe(403)
    expect(created).toEqual([])
  })

  it('goes back to the list with the reason and what was typed', async () => {
    const { people, created } = fakePeople()
    const response = await personCreateAction(
      postNew({ nome: 'Farias', dono: 'sim', email: '' }),
      BRUNO,
      people,
      ORIGIN,
    )
    expect(response.headers.get('Location')).toBe(
      '/pessoas?erro=email&nome=Farias&dono=sim',
    )
    expect(created).toEqual([])
  })
})

describe('personCreateAction', () => {
  // By the engine's reason, never its wording: the message here says
  // nothing the app could read.
  it.each<[ErrorCode, ErrorReason | undefined, string]>([
    ['person_exists', 'slug_taken', 'existe'],
    ['person_exists', 'name_taken', 'nome-usado'],
    ['invalid_usage', 'invalid_slug', 'nome'],
    ['invalid_usage', 'reserved_name', 'reservado'],
    ['invalid_usage', 'email_required', 'email'],
    ['invalid_usage', 'invalid_email', 'email'],
    ['invalid_usage', 'email_not_owner', 'email'],
    ['invalid_usage', 'email_taken', 'email-usado'],
    ['quota_exceeded', 'people_quota', 'limite-pessoas'],
    ['rate_limited', undefined, 'indisponivel'],
    ['invalid_usage', undefined, 'indisponivel'],
    ['missing_database', undefined, 'falha'],
  ])('says why the engine refused: %s %s', async (code, reason, refusal) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { people } = fakePeople({
      exitCode: 1,
      output: { error: { code, message: 'recusado', reason } },
    })
    const response = await personCreateAction(
      postNew(LUANA),
      BRUNO,
      people,
      ORIGIN,
    )
    expect(response.headers.get('Location')).toBe(
      `/pessoas?erro=${refusal}&nome=Luana+Reis&apelidos=Lu`,
    )
    expect(log.mock.calls.length).toBe(
      refusal === 'indisponivel' || refusal === 'falha' ? 1 : 0,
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

describe('peopleFromEngine', () => {
  it('lists the fixture Pessoas and shows one with her Notas', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const people = peopleFromEngine(engine)
      const list = await peopleList(people)
      expect(list?.map((p) => p.person)).toEqual([
        'bruno',
        'iara',
        'quim',
        'rosa',
        'teo',
        'vera',
      ])
      expect(list?.[0]).toEqual({
        person: 'bruno',
        name: 'Bruno',
        aliases: ['eu'],
        owner: true,
        ratings: 11,
        vetoes: 0,
      })
      const page = await personPage('quim', people, BRUNO)
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.openQuestions.map((q) => q.label)).toEqual(['Helena Prado'])
      expect(page.ratings?.length).toBe(4)
      expect(page.tagGroups.map((g) => g.key)).toEqual([
        'silly_comedy',
        'slow',
        'violent',
      ])
      expect(page).not.toHaveProperty('imports')
      expect(page.imported).toBe(false)
      expect(page.likes?.person).toBe('quim')
      expect(page.likes?.liked).toBeTypeOf('number')
      // Quim shares 4 films with Bruno, fewer than the minimum of 10.
      expect(page.compatibility).toEqual({
        person: 'quim',
        minShared: 10,
        others: [],
      })
      expect(page.sessions).toEqual({
        total: 0,
        recent: [],
        satisfaction: null,
      })
      expect(page.viewer).toEqual({
        person: 'bruno',
        name: 'Bruno',
        admin: false,
      })
      // Quim has 4 Notas, fewer than 20, and is no Dono (#571).
      expect(page.ratingMode).toBe(true)
      // Vera is a Dono, who rates for herself; Bruno's own page is Meu gosto.
      const vera = await personPage('vera', people, BRUNO)
      expect(vera !== null && vera !== 'unknown' && vera.ratingMode).toBe(false)
      const own = await personPage('bruno', people, BRUNO)
      expect(own !== null && own !== 'unknown' && own.ratingMode).toBe(false)
    } finally {
      await engine.dispose()
    }
  })
})

describe('peopleFromEngine', () => {
  it('takes a Relato about another Dono, never about the logged-in one', async () => {
    const fixture = useFixture()
    commitFixture(fixture.data)
    const engine = makeEngine(fixture.vars)
    try {
      const people = peopleFromEngine(engine)
      const report = { kind: 'report', text: 'adora suspense' } as const
      expect(await people.act('vera', report, BRUNO)).toEqual({
        exitCode: 0,
        output: 'gravado',
      })
      const own = await people.act('bruno', report, BRUNO)
      expect(own.exitCode === 0 ? null : own.output.error.code).toBe(
        'invalid_usage',
      )
      // Vera sees on her page what Bruno told of her taste.
      const page = await personPage('vera', people, VERA)
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.reports.map((r) => [r.text, r.source])).toEqual([
        ['adora suspense', 'descrição de Bruno'],
      ])
    } finally {
      await engine.dispose()
    }
    const log = git(fixture.data, 'log', '--format=%an <%ae>|%s').trim()
    expect(log.split('\n')[0]).toMatch(/^Bruno <bruno@example\.org>\|pessoa /)
    expect(log.split('\n')).toHaveLength(2)
  }, 30_000)
})

type Act = (action: PersonAction) => Promise<unknown>

/** A Veto twice, a group's Veto, an Ajuste, a Declarado, a Relato, a Já
 * visto and two questions skipped. */
async function writeFacts(act: Act) {
  expect(
    await act({
      kind: 'veto',
      text: 'nunca terror',
      target: 'Q9001801',
      group: false,
    }),
  ).toBe('gravado')
  expect(
    await act({
      kind: 'veto',
      text: 'nunca terror',
      target: 'Q9001801',
      group: false,
    }),
  ).toBe('igual')
  expect(
    await act({
      kind: 'veto',
      text: 'nada bobo',
      target: 'silly_comedy',
      group: true,
    }),
  ).toBe('gravado')
  expect(await act({ kind: 'adjust', link: 'cast', level: 'none' })).toBe(
    'ajustado',
  )
  expect(
    await act({
      kind: 'state',
      text: 'adoro os filmes dela',
      target: 'Q9000018',
      reaction: 'love',
    }),
  ).toBe('gravado')
  expect(await act({ kind: 'report', text: 'odeia filme lento' })).toBe(
    'gravado',
  )
  expect(await act({ kind: 'seen', film: 'tt9000602', rating: '4,5' })).toBe(
    'gravado',
  )
  expect(
    await act({
      kind: 'skip',
      text: 'a Iara curte terror?',
      subject: 'Q9001801',
    }),
  ).toBe('pulada')
  expect(
    await act({
      kind: 'skip',
      text: 'curte comédia boba?',
      subject: 'silly_comedy',
    }),
  ).toBe('pulada')
}

/** Her file holds what `writeFacts` wrote. */
function expectWritten(file: () => string) {
  const text = file()
  expect(text).toContain('nunca terror')
  expect(text).toContain('silly_comedy')
  expect(text).toContain('link: cast')
  expect(text).toContain(
    '2026-11-20 · conversa com o Dono · específico · ama Sofia Rangel (Q9000018) · "adoro os filmes dela"',
  )
  expect(text).toContain(
    '2026-11-20 · descrição de Bruno · genérico · "odeia filme lento"',
  )
  expect(text).toContain('Casa Cheia (tt9000602) · nota 4,5')
}

/** An open question answered (twice: the second refused), a Veto taken
 * out and a question skipped for good. */
async function answerAndRemove(people: People, act: Act, file: () => string) {
  const page = await personPage('iara', people, BRUNO)
  if (page === null || page === 'unknown') throw new Error(String(page))
  expect(page.openQuestions).toHaveLength(2)
  const terror = page.openQuestions.find((q) => q.subject === 'Q9001801')!
  expect(
    await act({
      kind: 'answer',
      question: terror.factId,
      text: 'não gosta',
      reaction: 'dislike',
    }),
  ).toBe('respondida')
  // Answered, it is no longer open.
  const again = await people.act(
    'iara',
    { kind: 'answer', question: terror.factId, text: 'de novo' },
    BRUNO,
  )
  expect(again.exitCode).toBe(1)

  const after = await personPage('iara', people, BRUNO)
  if (after === null || after === 'unknown') throw new Error(String(after))
  expect(after.openQuestions.map((q) => q.subject)).toEqual(['silly_comedy'])
  expect(
    after.stated.map((s) => [s.text, s.reaction, s.target]),
  ).toContainEqual(['não gosta', 'dislike', 'Q9001801'])
  const removed = await people.act(
    'iara',
    { kind: 'remove', what: 'veto', id: after.vetoes[0]!.factId },
    BRUNO,
  )
  expect(removed).toEqual({ exitCode: 0, output: 'removido' })
  expect(file()).not.toContain('nunca terror')
  const skipped = await people.act(
    'iara',
    { kind: 'skip', text: 'curte comédia boba?', subject: 'silly_comedy' },
    BRUNO,
  )
  expect(skipped).toEqual({ exitCode: 0, output: 'saiu' })
}

describe('peopleFromEngine', () => {
  it('writes each action to her file, one commit signed by the Dono', async () => {
    const fixture = useFixture()
    commitFixture(fixture.data)
    const engine = makeEngine(fixture.vars)
    const file = () =>
      readFileSync(join(fixture.data, 'people/iara.md'), 'utf8')
    try {
      const people = peopleFromEngine(engine)
      const act = async (action: PersonAction) => {
        const outcome = await people.act('iara', action, BRUNO)
        if (outcome.exitCode !== 0)
          throw new Error(JSON.stringify(outcome.output))
        return outcome.output
      }
      await writeFacts(act)
      expectWritten(file)
      await answerAndRemove(people, act, file)
    } finally {
      await engine.dispose()
    }

    const log = git(fixture.data, 'log', '--format=%an <%ae>|%s')
      .trim()
      .split('\n')
    expect(log.at(-1)).toBe('fixture <fixture@example.org>|initial')
    const writes = log.slice(0, -1)
    // Every write but the repeated Veto (nothing changed) and the second
    // answer (refused), one commit each;
    // the answer is two (the Declarado, then the question out).
    expect(writes).toHaveLength(12)
    for (const line of writes)
      expect(line).toMatch(/^Bruno <bruno@example\.org>\|pessoa /)
  }, 60_000) // twelve real git commits: slow on a loaded machine
})

/** What the engine refuses comes back to the list with its reason and
 * what was typed. */
async function expectCreateRefusals(
  send: (fields: Record<string, string>) => Promise<string | null>,
) {
  expect(await send({ nome: 'Iara' })).toBe('/pessoas?erro=existe&nome=Iara')
  expect(await send({ nome: 'Lia', apelidos: 'eu' })).toBe(
    '/pessoas?erro=nome-usado&nome=Lia&apelidos=eu',
  )
  expect(await send({ nome: 'Dono' })).toBe('/pessoas?erro=reservado&nome=Dono')
  expect(await send({ nome: '!!!' })).toBe('/pessoas?erro=nome&nome=%21%21%21')
  expect(await send({ nome: 'Ana', dono: 'sim', email: 'ana@x' })).toBe(
    '/pessoas?erro=email&nome=Ana&dono=sim&email=ana%40x',
  )
  expect(
    await send({ nome: 'Ana', dono: 'sim', email: 'BRUNO@example.org' }),
  ).toBe(
    '/pessoas?erro=email-usado&nome=Ana&dono=sim&email=BRUNO%40example.org',
  )
}

describe('peopleFromEngine', () => {
  it('creates a Pessoa and a Dono from the form, one commit each signed by the Dono', async () => {
    const fixture = useFixture()
    commitFixture(fixture.data)
    const engine = makeEngine(fixture.vars)
    try {
      const people = peopleFromEngine(engine)
      const send = async (fields: Record<string, string>) =>
        (
          await personCreateAction(postNew(fields), BRUNO, people, ORIGIN)
        ).headers.get('Location')
      expect(await send({ nome: 'Luana Reis', apelidos: 'Lu, Luana' })).toBe(
        '/pessoas/luana-reis?feito=criada',
      )
      expect(
        await send({
          nome: 'Farias',
          dono: 'sim',
          email: 'Farias@Example.org',
        }),
      ).toBe('/pessoas/farias?feito=criada')
      // The new Pessoas are in the database at once: no reload.
      expect((await peopleList(people))?.map((p) => p.person)).toContain(
        'luana-reis',
      )
      const page = await personPage('luana-reis', people, BRUNO)
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.aliases).toEqual(['Lu', 'Luana'])
      expect(
        readFileSync(join(fixture.data, 'people/farias.md'), 'utf8'),
      ).toMatch(/owner: true[\s\S]*email: farias@example\.org/)

      await expectCreateRefusals(send)
    } finally {
      await engine.dispose()
    }
    const log = git(fixture.data, 'log', '--format=%an <%ae>|%s')
      .trim()
      .split('\n')
    expect(log).toEqual([
      'Bruno <bruno@example.org>|pessoa criar Farias',
      'Bruno <bruno@example.org>|pessoa criar Luana Reis',
      'fixture <fixture@example.org>|initial',
    ])
  }, 60_000)
})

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
    const request = new Request(`${ORIGIN}/pessoas/${person}/acao`, {
      method: 'POST',
      headers: { Origin: ORIGIN },
      body: form(fields),
    })
    const response = await personAction(request, person, owner, people, ORIGIN)
    return response.status === 303
      ? response.headers.get('Location')
      : response.status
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
    expect(git(fixture.data, 'log', '-1', '--format=%an <%ae>|%s').trim()).toBe(
      'Bruno <bruno@example.org>|pessoa dar acesso quim',
    )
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
      expect((await signUp('g-iara', 'iara@example.org')).output).toMatchObject(
        { kind: 'account', login: { person: 'iara' } },
      )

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
      ).toBe('/meu-gosto?feito=cuidador-tirado&em=cuidam#cuidam')
      expect(
        await send(IARA_OWNER, 'iara', {
          acao: 'tirar-cuidador',
          cuidador: 'bruno',
        }),
      ).toBe('/meu-gosto?feito=igual&em=cuidam#cuidam')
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

describe('her name (#926)', () => {
  it('changes on Meu gosto and from the guide, and refuses another’s', async () => {
    const { engine, people, send } = useAccessForm()
    try {
      await engine.run(
        signIn({ sub: 'g-iara', email: 'iara@example.org', name: null }),
      )
      expect(
        await send(IARA_OWNER, 'iara', { acao: 'renomear', nome: 'Iara M' }),
      ).toBe('/meu-gosto?feito=gravado&em=nome#nome')
      expect(
        await send(IARA_OWNER, 'iara', {
          acao: 'renomear',
          nome: 'Iara Melo',
          voltar: 'inicio',
        }),
      ).toBe('/?feito=gravado&em=nome#guia')
      expect(await personPage('iara', people, IARA_OWNER)).toMatchObject({
        person: 'iara',
        name: 'Iara Melo',
      })
      expect(
        await send(IARA_OWNER, 'iara', { acao: 'renomear', nome: 'Bruno' }),
      ).toBe('/meu-gosto?erro=nome-usado&em=nome#nome')
      expect(
        await send(IARA_OWNER, 'iara', { acao: 'renomear', nome: ' ' }),
      ).toBe('/meu-gosto?erro=pedido&campo=nome%3Arequired&em=nome#nome')
    } finally {
      await engine.dispose()
    }
  }, 60_000)
})
describe('setupGuideFromEngine', () => {
  it('asks whether the Claude app connected with her email', async () => {
    const fixture = useFixture()
    const asked: string[] = []
    const guide = setupGuideFromEngine(makeEngine(fixture.vars), (email) => {
      asked.push(email)
      return true
    })

    const vera = await guide.guide(VERA)

    expect(asked).toEqual(['vera@example.org'])
    expect(vera).toEqual({
      exitCode: 0,
      output: {
        person: 'vera',
        steps: [
          { step: 'taste', done: false, skipped: false },
          { step: 'import', done: false, skipped: false },
          { step: 'connector', done: true, skipped: false },
        ],
        ratings: 0,
        needed: 20,
        fewRatings: true,
        complete: false,
      },
    })
  })

  it('keeps a skipped step in her file, in a commit she signs', async () => {
    const fixture = useFixture()
    commitFixture(fixture.data)
    const guide = setupGuideFromEngine(makeEngine(fixture.vars), () => false)

    expect(await guide.skip(VERA, 'import')).toEqual({
      exitCode: 0,
      output: { person: 'vera', step: 'import', new: true },
    })

    expect(
      readFileSync(join(fixture.data, 'people', 'vera.md'), 'utf8'),
    ).toContain('skipped_setup: [import]')
    expect(git(fixture.data, 'log', '-1', '--format=%an <%ae>|%s').trim()).toBe(
      'Vera <vera@example.org>|pessoa pular passo vera: import',
    )
  }, 60_000)
})

describe('peopleFromEngine, writes that change nothing', () => {
  it('says the same Ajuste or access again is the same, and answers a tag group’s question without a reaction', async () => {
    const fixture = useFixture()
    commitFixture(fixture.data)
    const engine = makeEngine(fixture.vars)
    try {
      const people = peopleFromEngine(engine)
      const act = (person: string, action: PersonAction) =>
        people.act(person, action, BRUNO)
      const adjust = { kind: 'adjust', link: 'cast', level: 'low' } as const
      expect(await act('iara', adjust)).toEqual({
        exitCode: 0,
        output: 'ajustado',
      })
      expect(await act('iara', adjust)).toEqual({
        exitCode: 0,
        output: 'igual',
      })
      // Quim is no Dono: there is no access to take.
      expect(await act('quim', { kind: 'revoke' })).toEqual({
        exitCode: 0,
        output: 'igual',
      })
      const lost = await act('ninguem', {
        kind: 'answer',
        question: 'x',
        text: 'y',
      })
      expect(lost.exitCode).toBe(1)
      expect(await act('rosa', { kind: 'delete' })).toEqual({
        exitCode: 0,
        output: 'removida',
      })
      const text = 'curte comédia boba?'
      await act('iara', { kind: 'skip', text, subject: 'silly_comedy' })
      const page = await personPage('iara', people, BRUNO)
      if (page === null || page === 'unknown') throw new Error(String(page))
      const question = page.openQuestions.find(
        (q) => q.subject === 'silly_comedy',
      )
      expect(
        await act('iara', {
          kind: 'answer',
          question: String(question?.factId),
          text: 'não curte',
          reaction: 'dislike',
        }),
      ).toEqual({ exitCode: 0, output: 'respondida' })
      const after = await personPage('iara', people, BRUNO)
      if (after === null || after === 'unknown') throw new Error(String(after))
      // A tag group is no Catálogo entity: the Declarado is about nothing.
      expect(after.stated.find((s) => s.text === 'não curte')).toMatchObject({
        target: null,
        reaction: null,
      })
    } finally {
      await engine.dispose()
    }
  }, 60_000)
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
    expect(response.headers.get('Location')).toBe('/pessoas/iara?erro=pedido')
    expect(acted).toEqual([])
  })
})

describe('peopleFromEngine', () => {
  it('sets her Favoritos and her page shows them in her order (#660)', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const people = peopleFromEngine(engine)
      const films = ['tt9000103', 'tt9000101']
      expect(
        await people.act('iara', { kind: 'favorites', films }, BRUNO),
      ).toEqual({ exitCode: 0, output: 'gravado' })
      const page = await personPage('iara', people, BRUNO)
      if (page === null || page === 'unknown') throw new Error(String(page))
      expect(page.favorites.map((f) => f.film)).toEqual(films)
    } finally {
      await engine.dispose()
    }
  }, 30_000)
})

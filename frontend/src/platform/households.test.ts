import {
  householdCreateInput,
  householdActionInput,
} from '#/content/household-inputs'
import { command } from '../../test/domain-command'
import {
  makeEngine,
  recommendSession,
  recordFeedback,
  signIn,
  type Outcome,
  type Vars,
} from '@filmes/engine'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support.ts'
import {
  householdAction,
  householdCreateAction,
  householdPage,
  householdsFromEngine,
  householdsList,
  newHouseholdPage,
  type Households,
} from './households'
import type { Owner } from './owners'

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

const post = <T>(
  input: { read(form: FormData): T; decode(value: T): T },
  path: string,
  fields: [string, string][],
  origin: string = ORIGIN,
) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return command(input, {
    search: new URL(path, ORIGIN).searchParams,
    headers: { origin },
    fields: body,
  })
}

const locationOf = (response: import('./form-post').Result) => response.to

/** The Casas over a fresh engine on a copy of the fixture, disposed of
 * when the test ends. */
const useFixtureHouseholds = (vars: Vars = {}): Households => {
  const engine = makeEngine({ ...useFixture().vars, ...vars })
  onTestFinished(() => engine.dispose())
  return householdsFromEngine(engine)
}

describe('the Casa pages over the engine', () => {
  it('lists the Casas the Dono is in, with the members by name', async () => {
    const households = useFixtureHouseholds()
    expect(await householdsList(households, BRUNO)).toEqual([
      {
        household: 'casa-do-bruno',
        name: 'Casa do Bruno',
        members: [
          { person: 'bruno', name: 'Bruno', owner: true },
          { person: 'iara', name: 'Iara', owner: false },
          { person: 'teo', name: 'Teo', owner: false },
        ],
      },
    ])
    expect(await householdsList(households, VERA)).toEqual([])
  })

  it('shows a Casa to a member, and none to a Dono outside it', async () => {
    const households = useFixtureHouseholds()
    const page = await householdPage('casa-do-bruno', households, BRUNO)
    expect(page).toMatchObject({
      name: 'Casa do Bruno',
      createdBy: 'Bruno',
      createdOn: '2026-11-01',
      others: [
        { person: 'quim', name: 'Quim', owner: false },
        { person: 'rosa', name: 'Rosa', owner: false },
        { person: 'vera', name: 'Vera', owner: true },
      ],
    })
    expect(await householdPage('casa-do-bruno', households, VERA)).toBe(
      'unknown',
    )
    expect(await householdPage('nenhuma', households, BRUNO)).toBe('unknown')
  })

  it('offers every Pessoa but the Dono for a new Casa', async () => {
    const households = useFixtureHouseholds()
    expect(
      (await newHouseholdPage(households, BRUNO))?.map((p) => p.person),
    ).toEqual(['iara', 'quim', 'rosa', 'teo', 'vera'])
  })

  it('offers no Pessoa of another Conta to put in (#920)', async () => {
    const engine = makeEngine(useFixture().vars)
    onTestFinished(() => engine.dispose())
    const signedUp = await engine.run(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )
    expect(signedUp.exitCode).toBe(0)
    const households = householdsFromEngine(engine)

    const page = await householdPage('casa-do-bruno', households, BRUNO)
    const fresh = await newHouseholdPage(households, BRUNO)

    expect(
      page === 'unknown' ? null : page?.others.map((p) => p.person),
    ).toEqual(['quim', 'rosa', 'vera'])
    expect(fresh?.map((p) => p.person)).not.toContain('ana')
  })

  it('creates, renames, changes the members and deletes a Casa', async () => {
    const households = useFixtureHouseholds()
    const created = await householdCreateAction(
      post(householdCreateInput, '/casas/nova/enviar', [
        ['nome', ' Vôlei '],
        ['pessoas', 'quim'],
        ['pessoas', 'iara'],
      ]),
      VERA,
      households,
      ORIGIN,
    )
    expect(locationOf(created)).toBe('/casas/volei?feito=criada')
    const act = async (fields: [string, string][], owner = VERA) =>
      locationOf(
        await householdAction(
          post(householdActionInput, '/casas/volei/acao', fields),
          'volei',
          owner,
          households,
          ORIGIN,
        ),
      )
    expect(
      await act([
        ['acao', 'renomear'],
        ['nome', 'Vôlei de domingo'],
      ]),
    ).toBe('/casas/volei?feito=renomeada')
    expect(
      await act([
        ['acao', 'por'],
        ['pessoa', 'bruno'],
      ]),
    ).toBe('/casas/volei?feito=posta')
    expect(
      await act([
        ['acao', 'tirar'],
        ['pessoa', 'quim'],
      ]),
    ).toBe('/casas/volei?feito=tirada')
    const page = await householdPage('volei', households, BRUNO)
    expect(page).toMatchObject({
      name: 'Vôlei de domingo',
      members: [
        { person: 'vera', name: 'Vera', owner: true },
        { person: 'iara', name: 'Iara', owner: false },
        { person: 'bruno', name: 'Bruno', owner: true },
      ],
    })
    // Taking herself out leaves her nothing to see there: the list.
    expect(
      await act([
        ['acao', 'tirar'],
        ['pessoa', 'vera'],
      ]),
    ).toBe('/casas')
    expect(await act([['acao', 'excluir']], BRUNO)).toBe(
      '/casas?feito=excluida',
    )
    expect(await householdsList(households, BRUNO)).toHaveLength(1)
  })
})

describe('the Casa pages over the engine, more', () => {
  it('says why the engine refused, by its reason', async () => {
    const households = useFixtureHouseholds()
    const act = async (fields: [string, string][], owner = BRUNO) =>
      locationOf(
        await householdAction(
          post(householdActionInput, '/casas/casa-do-bruno/acao', fields),
          'casa-do-bruno',
          owner,
          households,
          ORIGIN,
        ),
      )
    expect(
      await act([
        ['acao', 'tirar'],
        ['pessoa', 'bruno'],
      ]),
    ).toBe('/casas/casa-do-bruno?erro=ultimo-dono')
    expect(
      await act([
        ['acao', 'tirar'],
        ['pessoa', 'quim'],
      ]),
    ).toBe('/casas/casa-do-bruno?erro=fora')
    expect(
      await act([
        ['acao', 'por'],
        ['pessoa', 'ninguem'],
      ]),
    ).toBe('/casas/casa-do-bruno?erro=pessoa')
    expect(
      await act([
        ['acao', 'renomear'],
        ['nome', 'x'.repeat(61)],
      ]),
    ).toBe('/casas/casa-do-bruno?erro=nome-longo')
    expect(await act([['acao', 'renomear']])).toBe(
      '/casas/casa-do-bruno?erro=nome',
    )
    // "Pôr na Casa" with no one picked (#938).
    expect(await act([['acao', 'por']])).toBe('/casas/casa-do-bruno?erro=quem')
    expect(await act([['acao', 'tirar']])).toBe(
      '/casas/casa-do-bruno?erro=pessoa',
    )
    expect(await act([['acao', 'mudar']])).toBe(
      '/casas/casa-do-bruno?erro=acao',
    )
    // A Casa she is not in is gone, to her.
    expect(await act([['acao', 'excluir']], VERA)).toBe('/casas?erro=casa')
  })
})

describe('new Casa validation', () => {
  it('brings the new-Casa form back with why and the name typed', async () => {
    const households = useFixtureHouseholds()
    const create = async (fields: [string, string][]) =>
      locationOf(
        await householdCreateAction(
          post(householdCreateInput, '/casas/nova/enviar', fields),
          BRUNO,
          households,
          ORIGIN,
        ),
      )
    expect(await create([['nome', '  ']])).toBe('/casas/nova?erro=nome')
    expect(await create([['nome', 'x'.repeat(61)]])).toBe(
      `/casas/nova?erro=nome-longo&nome=${'x'.repeat(61)}`,
    )
    expect(
      await create([
        ['nome', 'Praia'],
        ['pessoas', 'ninguem'],
      ]),
    ).toBe('/casas/nova?erro=pessoa&nome=Praia')
  })
})

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
const act = (households: Households, fields: [string, string][]) =>
  householdAction(
    post(householdActionInput, '/casas/casa-do-bruno/acao', [
      ['acao', 'servicos'],
      ...fields,
    ]),
    'casa-do-bruno',
    BRUNO,
    households,
    ORIGIN,
  ).then(locationOf)

describe('a Casa’s Serviços (#494)', () => {
  it('offers TMDB’s services of Brazil and saves the ones marked', async () => {
    const households = useFixtureHouseholds(TMDB)
    const before = await householdPage('casa-do-bruno', households, BRUNO)
    expect(before === null || before === 'unknown').toBe(false)
    if (before === null || before === 'unknown') return
    expect(before.services.chosen).toEqual([])
    expect(before.services.offered?.slice(0, 2).map((s) => s.name)).toEqual([
      'Netflix',
      'Amazon Prime Video',
    ])

    expect(
      await act(households, [
        ['servico', '307'],
        ['servico', '8'],
      ]),
    ).toBe('/casas/casa-do-bruno?feito=servicos')
    const after = await householdPage('casa-do-bruno', households, BRUNO)
    expect(after).toMatchObject({
      services: {
        chosen: [
          { id: 307, name: 'Globoplay' },
          { id: 8, name: 'Netflix' },
        ],
      },
    })
    // Nothing marked takes them all out.
    expect(await act(households, [])).toBe(
      '/casas/casa-do-bruno?feito=servicos',
    )
    expect(
      (await households.read('casa-do-bruno', BRUNO)).output,
    ).toMatchObject({ services: [] })
  })
})

describe('a Casa’s Serviços (#494), more', () => {
  it('refuses a service not on the list, and a new one without it', async () => {
    expect(await act(useFixtureHouseholds(TMDB), [['servico', '9999']])).toBe(
      '/casas/casa-do-bruno?erro=servico',
    )
    expect(
      await act(useFixtureHouseholds(TMDB), [['servico', 'netflix']]),
    ).toBe('/casas/casa-do-bruno?erro=servico')
    const offline = useFixtureHouseholds({ FILMES_TMDB_CHAVE: undefined })
    expect(await act(offline, [['servico', '8']])).toBe(
      '/casas/casa-do-bruno?erro=servicos-fora',
    )
  })

  it('without the list, shows the Casa’s by id and nothing to pick', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const households = useFixtureHouseholds(TMDB)
    await act(households, [['servico', '8']])
    const offline = useFixtureHouseholds({ FILMES_TMDB_CHAVE: undefined })
    expect(await householdPage('casa-do-bruno', offline, BRUNO)).toMatchObject({
      services: { chosen: [], offered: null },
    })
    const down: Outcome<never> = {
      exitCode: 1,
      output: { error: { code: 'internal', message: 'cache quebrado' } },
    }
    const broken: Households = { ...households, services: async () => down }
    expect(await householdPage('casa-do-bruno', broken, BRUNO)).toMatchObject({
      services: { chosen: [{ id: 8, name: null, logo: null }], offered: null },
    })
    expect(log).toHaveBeenCalledWith('engine: internal: cache quebrado')
    log.mockRestore()
  })
})

describe('the Casa’s Sessões (#492)', () => {
  it('lists the Sessions started from it, with the film and the reactions by name, and each member’s Satisfação there', async () => {
    const engine = makeEngine(useFixture().vars)
    onTestFinished(() => engine.dispose())
    const as = { owner: 'bruno' }
    const opened = await engine.run(
      recommendSession({ attendees: [], household: 'casa-do-bruno', count: 3 }),
      as,
    )
    if (opened.exitCode !== 0) throw new Error(JSON.stringify(opened))
    const session = opened.output.session.id
    await engine.run(
      recordFeedback({
        session,
        film: 'Pequenos Milagres',
        ratings: ['bruno=1', 'iara=5'],
        reports: ['teo=gostou'],
      }),
      as,
    )
    const households = householdsFromEngine(engine)

    const page = await householdPage('casa-do-bruno', households, BRUNO)

    expect(page).toMatchObject({
      history: {
        sessions: [
          {
            id: session,
            date: '2026-11-20',
            open: false,
            film: 'Pequenos Milagres',
            reactions: [
              { name: 'Bruno', rating: 2, report: null },
              { name: 'Iara', rating: 10, report: null },
              { name: 'Teo', rating: null, report: 'liked' },
            ],
          },
        ],
        satisfaction: [
          { person: 'bruno', name: 'Bruno', value: 0.1111, sessions: 1 },
          { person: 'iara', name: 'Iara', value: 1, sessions: 1 },
          { person: 'teo', name: 'Teo', value: 1, sessions: 1 },
        ],
      },
    })
  })
})

describe('the Casa’s Sessões (#492), the Satisfação', () => {
  it('shows the rest of the page when the history does not open', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const households = useFixtureHouseholds()
    const broken: Households = {
      ...households,
      history: async () => ({
        exitCode: 1,
        output: { error: { code: 'internal', message: 'sem sessões' } },
      }),
    }
    expect(await householdPage('casa-do-bruno', broken, BRUNO)).toMatchObject({
      name: 'Casa do Bruno',
      history: null,
    })
    expect(log).toHaveBeenCalledWith('engine: internal: sem sessões')
    log.mockRestore()
  })
})

describe('the Casa forms', () => {
  const never: Households = {
    people: () => Promise.reject(new Error('not called')),
    pickable: () => Promise.reject(new Error('not called')),
    services: () => Promise.reject(new Error('not called')),
    history: () => Promise.reject(new Error('not called')),
    list: () => Promise.reject(new Error('not called')),
    read: () => Promise.reject(new Error('not called')),
    create: () => Promise.reject(new Error('not called')),
    act: () => Promise.reject(new Error('not called')),
  }

  it('send whoever is not a Dono to the login, and refuse another site', async () => {
    const request = () =>
      post(householdCreateInput, '/casas/nova/enviar', [['nome', 'Praia']])
    expect(
      locationOf(await householdCreateAction(request(), null, never, ORIGIN)),
    ).toBe('/entrar')
    const other = post(
      householdActionInput,
      '/casas/x/acao',
      [['acao', 'excluir']],
      'https://elsewhere.example',
    )
    expect(
      (await householdAction(other, 'x', BRUNO, never, ORIGIN)).status,
    ).toBe(403)
  })

  it('say a failure the log explains, and show no page', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const down: Outcome<never> = {
      exitCode: 1,
      output: { error: { code: 'missing_database', message: 'sem banco' } },
    }
    const broken: Households = {
      people: async () => down,
      pickable: async () => down,
      services: async () => down,
      history: async () => down,
      list: async () => down,
      read: async () => down,
      create: async () => down,
      act: async () => down,
    }
    expect(await householdsList(broken, BRUNO)).toBeNull()
    expect(await newHouseholdPage(broken, BRUNO)).toBeNull()
    expect(await householdPage('x', broken, BRUNO)).toBeNull()
    const created = await householdCreateAction(
      post(householdCreateInput, '/casas/nova/enviar', [['nome', 'Praia']]),
      BRUNO,
      broken,
      ORIGIN,
    )
    expect(locationOf(created)).toBe('/casas/nova?erro=falha&nome=Praia')
    expect(log).toHaveBeenCalledWith('engine: missing_database: sem banco')
    log.mockRestore()
  })
})

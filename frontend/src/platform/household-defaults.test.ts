// A Casa's Padrões (#489): the form's post sets the defaults as the Dono,
// over the engine on the fixture.
import { makeEngine, readHousehold, type Outcome } from '@filmes/engine'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  householdDefaultsSearch,
  parseHouseholdDefaults,
} from '#/content/household-defaults'
import {
  defaultsChoices,
  householdDefaultsAction,
  householdDefaultsFromEngine,
  type HouseholdDefaultsPort,
} from './household-defaults'
import type { Owner } from './owners'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const VERA: Owner = { ...BRUNO, person: 'vera', name: 'Vera' }

const ORIGIN = 'http://localhost'

const form = (fields: [string, string][]) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return body
}

const post = (fields: [string, string][], origin = ORIGIN) =>
  new Request(`${ORIGIN}/casas/casa-do-bruno/padroes`, {
    method: 'POST',
    headers: { origin },
    body: form(fields),
  })

const useEngine = () => {
  const engine = makeEngine(useFixture().vars)
  onTestFinished(() => engine.dispose())
  return engine
}

const send = (
  port: HouseholdDefaultsPort,
  fields: [string, string][],
  owner: Owner | null = BRUNO,
  origin = ORIGIN,
) =>
  householdDefaultsAction(
    post(fields, origin),
    'casa-do-bruno',
    owner,
    port,
    ORIGIN,
  ).then((r) => r.headers.get('Location'))

describe('the Padrões form', () => {
  it('saves the defaults as the Dono and goes back to the Casa saying so', async () => {
    const engine = useEngine()
    const port = householdDefaultsFromEngine(engine)
    expect(
      await send(port, [
        ['climas', 'leve'],
        ['climas', 'pra rir'],
        ['sem-climas', 'assustador'],
        ['crianca', '0'],
        ['duracao', '110'],
        ['desde', '1990'],
        ['idioma', 'pt'],
        ['sem-tristeza', 'sim'],
        ['sem-lento', 'sim'],
        ['sem-ja-visto', 'sim'],
      ]),
    ).toBe('/casas/casa-do-bruno?padroes=salvos#padroes')
    const read = await engine.run(
      readHousehold({ household: 'casa-do-bruno' }),
      { owner: 'bruno' },
    )
    expect(read.exitCode === 0 && read.output.defaults).toEqual({
      moods: ['leve', 'pra rir'],
      noMoods: ['assustador'],
      child: 0,
      maxDuration: 110,
      since: 1990,
      language: 'pt',
      unseen: true,
      noSlow: true,
      noSad: true,
    })
    // Nothing marked: no defaults.
    expect(await send(port, [])).toBe(
      '/casas/casa-do-bruno?padroes=salvos#padroes',
    )
  })

  it('saves Só o que temos as the Casa’s services, with none of its own (#500)', async () => {
    const engine = useEngine()
    const port = householdDefaultsFromEngine(engine)
    await send(port, [
      ['so-o-que-temos', 'sim'],
      ['servico', '8'],
    ])
    const read = await engine.run(
      readHousehold({ household: 'casa-do-bruno' }),
      { owner: 'bruno' },
    )
    expect(read.exitCode === 0 && read.output.defaults).toEqual({
      onlyOurs: {},
    })
  })

  it('saves the Painel’s steps off the default (#505)', async () => {
    const engine = useEngine()
    expect(
      await send(householdDefaultsFromEngine(engine), [
        ['painel-popularity', '4'],
        ['painel-popularity-padrao', '3'],
        ['painel-tone', '3'],
        ['painel-tone-padrao', '3'],
        ['painel-era', '5'],
        ['painel-era-padrao', '3'],
      ]),
    ).toBe('/casas/casa-do-bruno?padroes=salvos#padroes')
    const read = await engine.run(
      readHousehold({ household: 'casa-do-bruno' }),
      { owner: 'bruno' },
    )
    expect(read.exitCode === 0 && read.output.defaults).toEqual({
      panel: { popularity: 4, era: 5 },
    })
  })
})

describe('the Padrões form, refused', () => {
  it('refuses what Nova Sessão refuses, and what the engine refuses', async () => {
    const port = householdDefaultsFromEngine(useEngine())
    expect(await send(port, [['duracao', 'muito']])).toBe(
      '/casas/casa-do-bruno?padroes-erro=duracao#padroes',
    )
    expect(
      await send(port, [
        ['desde', '2000'],
        ['ate', '1990'],
      ]),
    ).toBe('/casas/casa-do-bruno?padroes-erro=anos#padroes')
    expect(await send(port, [['climas', 'inventado']])).toBe(
      '/casas/casa-do-bruno?padroes-erro=pedido#padroes',
    )
  })

  it('sends a Dono outside the Casa to the list, and refuses who is not logged in', async () => {
    const port = householdDefaultsFromEngine(useEngine())
    expect(await send(port, [['climas', 'leve']], VERA)).toBe(
      '/casas?erro=casa',
    )
    expect(await send(port, [['climas', 'leve']], null)).toMatch(/^\/entrar/)
  })

  it('says the engine failed, and logs why', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken: HouseholdDefaultsPort = {
      choices: async () =>
        ({
          exitCode: 1,
          output: { error: { code: 'missing_database', message: 'sem banco' } },
        }) as Outcome<never>,
      set: async () =>
        ({
          exitCode: 1,
          output: { error: { code: 'invalid_data', message: 'quebrado' } },
        }) as Outcome<never>,
    }
    expect(await send(broken, [['climas', 'leve']])).toMatch(
      /^\/casas\/casa-do-bruno\?padroes-erro=(falha|indisponivel)#padroes$/,
    )
    expect(await defaultsChoices(broken)).toBeNull()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('offers every Clima, and the ones "Nada de" can turn away', async () => {
    const choices = await defaultsChoices(
      householdDefaultsFromEngine(useEngine()),
    )
    expect(choices?.moods).toContain('conhecido')
    expect(choices?.noMoods).toContain('assustador')
    expect(choices?.noMoods).not.toContain('conhecido')
    expect(choices?.sliders.map((s) => s.name)).toContain('popularity')
  })
})

describe('the Padrões’ form and query', () => {
  it('reads a refusal of a field the form does not have as the request’s', () => {
    expect(parseHouseholdDefaults(form([['quantos', 'x']]))).toEqual({
      refused: 'pedido',
    })
    expect(parseHouseholdDefaults(form([['crianca', '40']]))).toEqual({
      refused: 'crianca',
    })
  })

  it('keeps only what it knows of the query', () => {
    expect(
      householdDefaultsSearch({ padroes: 'salvos', 'padroes-erro': 'anos' }),
    ).toEqual({ padroes: 'salvos', 'padroes-erro': 'anos' })
    expect(
      householdDefaultsSearch({ padroes: 'x', 'padroes-erro': 'x' }),
    ).toEqual({ padroes: undefined, 'padroes-erro': undefined })
  })
})

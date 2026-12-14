import { householdCollectionInput } from '#/content/household-inputs'
import { command } from '../../test/domain-command'
// A Casa's Coleção (#656): the page reads it as the Dono, and the forms'
// posts put a film in and take it out, over the engine on the fixture.
import { makeEngine } from '@filmes/engine'
import { expect, onTestFinished, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { householdCollectionSearch } from '#/content/household-collection'
import {
  collectionOf,
  householdCollectionAction,
  householdCollectionFromEngine,
  type HouseholdCollectionPort,
} from './household-collection'
import type { Owner } from './owners'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const VERA: Owner = { ...BRUNO, person: 'vera', name: 'Vera' }

const ORIGIN = 'http://localhost'
const SAL = 'tt9000105'

const post = (fields: [string, string][], origin = ORIGIN) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return command(householdCollectionInput, {
    headers: { origin },
    fields: body,
  })
}

const usePort = () => {
  const engine = makeEngine(useFixture().vars)
  onTestFinished(() => engine.dispose())
  return householdCollectionFromEngine(engine)
}

const send = (
  port: HouseholdCollectionPort,
  fields: [string, string][],
  owner: Owner | null = BRUNO,
  origin = ORIGIN,
) =>
  householdCollectionAction(
    post(fields, origin),
    'casa-do-bruno',
    owner,
    port,
    ORIGIN,
  ).then((r) => r.to)

test('puts a film in with its format and takes it out', async () => {
  const port = usePort()
  expect(
    await send(port, [
      ['acao', 'por'],
      ['filme', SAL],
      ['formato', 'disco'],
    ]),
  ).toBe('/casas/casa-do-bruno?colecao=posto#colecao')
  expect(await collectionOf(port, 'casa-do-bruno', BRUNO)).toEqual([
    { film: SAL, title: 'Sal e Ferrugem', year: 2023, format: 'disc' },
  ])

  expect(
    await send(port, [
      ['acao', 'tirar'],
      ['filme', SAL],
    ]),
  ).toBe('/casas/casa-do-bruno?colecao=tirado#colecao')
  expect(await collectionOf(port, 'casa-do-bruno', BRUNO)).toEqual([])
})

test('says why a film did not go in', async () => {
  const port = usePort()
  expect(await send(port, [['acao', 'por']])).toBe(
    '/casas/casa-do-bruno?colecao-erro=filme#colecao',
  )
  expect(
    await send(port, [
      ['acao', 'por'],
      ['filme', SAL],
      ['formato', 'vhs'],
    ]),
  ).toBe('/casas/casa-do-bruno?colecao-erro=formato#colecao')
  expect(
    await send(port, [
      ['acao', 'por'],
      ['filme', 'tt0000001'],
      ['formato', 'arquivo'],
    ]),
  ).toBe('/casas/casa-do-bruno?colecao-erro=catalogo#colecao')
})

test('a Dono outside the Casa goes to the list, and has no Coleção to read', async () => {
  const port = usePort()
  expect(
    await send(
      port,
      [
        ['acao', 'por'],
        ['filme', SAL],
        ['formato', 'disco'],
      ],
      VERA,
    ),
  ).toBe('/casas?erro=casa')
  expect(await collectionOf(port, 'casa-do-bruno', VERA)).toBeNull()
})

test('refuses a post from another site or with no Dono', async () => {
  const port = usePort()
  const fields: [string, string][] = [
    ['acao', 'tirar'],
    ['filme', SAL],
  ]
  const foreign = await householdCollectionAction(
    post(fields, 'https://elsewhere.example'),
    'casa-do-bruno',
    BRUNO,
    port,
    ORIGIN,
  )
  expect(foreign.status).toBe(403)
  const nobody = await householdCollectionAction(
    post(fields),
    'casa-do-bruno',
    null,
    port,
    ORIGIN,
  )
  expect(nobody.to).toBe('/entrar')
})

test('an engine failure says so', async () => {
  const port: HouseholdCollectionPort = {
    read: () =>
      Promise.resolve({
        exitCode: 1,
        output: { error: { code: 'missing_database', message: 'x' } },
      }),
    act: () =>
      Promise.resolve({
        exitCode: 1,
        output: { error: { code: 'missing_database', message: 'x' } },
      }),
  }
  expect(
    await send(port, [
      ['acao', 'tirar'],
      ['filme', SAL],
    ]),
  ).toMatch(/colecao-erro=(falha|indisponivel)#colecao$/)
  expect(await collectionOf(port, 'casa-do-bruno', BRUNO)).toBeNull()
})

test('the page keeps only a notice or refusal it knows', () => {
  expect(
    householdCollectionSearch({ colecao: 'posto', 'colecao-erro': 'x' }),
  ).toEqual({ colecao: 'posto', 'colecao-erro': undefined })
  expect(householdCollectionSearch({ 'colecao-erro': 'catalogo' })).toEqual({
    colecao: undefined,
    'colecao-erro': 'catalogo',
  })
})

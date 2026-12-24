import {
  addHouseholdMember,
  createHousehold,
  removeHouseholdMember,
  setHouseholdLogin,
  signInHousehold,
  pairSignedIn,
  type Engine,
} from '@filmes/engine'
import { randomBytes } from 'node:crypto'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import { tvCasa, tvOrigin, tvOwner, tvPairingSetup } from '../../test/finder'
import { personalRequest } from './finder-personal'

// Entrar na Casa on the phone (#3206): the password and the Link da Casa go
// only to a Dono member's own Conta. What the link does is the engine's
// (`households/share.test.ts`).

const PASSWORD = 'uma senha da fixture'
const HIDDEN = /uma senha|sala-bruno|entrar-na-casa|#/
const ACTS = ['senha', 'compartilhar', 'cancelar'] as const
const vera = {
  person: 'vera',
  name: 'Vera',
  email: 'vera@example.org',
  admin: false,
}

async function phone(fixture: Fixture) {
  const setup = tvPairingSetup(fixture)
  const { engine } = setup
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  await engine.run(signedUp({ ...vera, sub: 'vera' }))
  const saved = await engine.run(
    setHouseholdLogin(tvCasa, 'sala-bruno', PASSWORD),
    { owner: 'bruno' },
  )
  expect(saved.exitCode).toBe(0)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => {
    log.mockRestore()
  })
  const tokens = new Map([
    ['bruno', tvOwner],
    ['vera', vera],
    // In the Casa, without a Conta of her own.
    ['iara', { ...tvOwner, person: 'iara', name: 'Iara' }],
  ])
  const scopes = new Map([['mcp', ['mcp']]])
  tokens.set('mcp', tvOwner)
  const ask = (
    acao: unknown,
    token: string | null = 'bruno',
    casa: unknown = tvCasa,
    using: Engine = engine,
  ) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/casa', {
        method: 'POST',
        headers: token ? { authorization: 'Bearer ' + token } : {},
        body: JSON.stringify({ acao, casa }),
      }),
      'casa',
      {
        verify: async (given) => {
          const owner = tokens.get(given)
          if (!owner) throw new Error('invalid token')
          return {
            token: given,
            clientId: 'phone',
            scopes: scopes.get(given) ?? ['finder'],
            extra: { account: owner.person, owner },
          }
        },
        engine: using,
        reads: { waiting: () => false, count: () => {} },
        writes: { waiting: () => false, count: () => {} },
        cursorKey: randomBytes(32),
      },
    )
  return { ...setup, tokens, ask, log }
}

test('a Dono member on her own Conta reads the password, shares the link and cancels it', async () => {
  const { ask } = await phone(useFixture())
  const state = await ask('estado')
  expect(state.headers.get('cache-control')).toBe('private, no-store')
  expect(await state.json()).toEqual({
    access: {
      identifier: 'sala-bruno',
      configuredOn: '20 nov 2026',
      password: true,
    },
  })
  const shown = await ask('senha')
  expect(shown.headers.get('cache-control')).toBe('private, no-store')
  expect(await shown.json()).toEqual({
    identifier: 'sala-bruno',
    password: PASSWORD,
  })
  const link = (await (await ask('compartilhar')).json()) as object
  expect(link).toEqual({
    path: expect.stringMatching(/^\/entrar-na-casa#[\w-]{43}$/),
    until: '27 nov 2026',
  })
  expect(await (await ask('estado')).json()).toMatchObject({
    access: { linkUntil: '27 nov 2026' },
  })
  expect((await ask('cancelar')).status).toBe(200)
  expect(await (await ask('estado')).json()).not.toMatchObject({
    access: { linkUntil: expect.anything() },
  })
})

test('everyone signed in who may not gets one refusal, the same for a Casa that does not exist', async () => {
  const { ask, engine, log } = await phone(useFixture())
  const other = await engine.run(createHousehold({ name: 'Sala da Vera' }), {
    owner: 'vera',
  })
  if (other.exitCode !== 0) throw new Error('no Casa')
  const veras = other.output.household
  await engine.run(setHouseholdLogin(veras, 'sala-vera', PASSWORD), {
    owner: 'vera',
  })
  const answers = new Set<string>()
  for (const acao of ['estado', ...ACTS])
    for (const [token, casa] of [
      ['vera', tvCasa],
      ['iara', tvCasa],
      ['bruno', veras],
      ['bruno', 'nenhuma'],
      ['bruno', '../' + tvCasa],
    ]) {
      const refused = await ask(acao, token, casa)
      answers.add(refused.status + (await refused.text()))
    }
  expect([...answers]).toEqual(['403{"error":"forbidden"}'])
  expect(JSON.stringify(log.mock.calls)).not.toMatch(HIDDEN)
})

test('a former Dono of the Casa, a visitor, a revoked, a device and an MCP token are refused', async () => {
  const { ask, engine, tokens, pair } = await phone(useFixture())
  const signed = await engine.run(signInHousehold('sala-bruno', PASSWORD))
  if (signed.exitCode !== 0) throw new Error('no access')
  const shared = await engine.run(pairSignedIn(signed.output))
  if (shared.exitCode !== 0) throw new Error('no device')
  const refused = async (token: string | null) => {
    for (const acao of ACTS) {
      const answer = await ask(acao, token)
      expect([401, 403]).toContain(answer.status)
      expect(await answer.text()).not.toMatch(HIDDEN)
    }
  }
  await refused(null)
  await refused('mcp')
  await refused((await pair()).deviceToken)
  await refused(shared.output.deviceToken)
  tokens.delete('bruno')
  await refused('bruno')
  tokens.set('bruno', tvOwner)
  const added = await engine.run(
    addHouseholdMember({ household: tvCasa, person: 'vera' }),
    { owner: 'bruno' },
  )
  const left = await engine.run(
    removeHouseholdMember({ household: tvCasa, person: 'bruno' }),
    { owner: 'vera' },
  )
  expect([added.exitCode, left.exitCode]).toEqual([0, 0])
  await refused('bruno')
  expect((await ask('senha', 'vera')).status).toBe(200)
})

test('a token revoked while the password was being read gets nothing', async () => {
  const { ask, engine, tokens } = await phone(useFixture())
  for (const acao of ['senha', 'compartilhar'] as const) {
    tokens.set('bruno', tvOwner)
    let runs = 0
    const slow: Engine = {
      ...engine,
      run: async (effect, options) => {
        const done = await engine.run(effect, options)
        if (++runs === 2) tokens.delete('bruno')
        return done
      },
    }
    const answer = await ask(acao, 'bruno', tvCasa, slow)
    expect(answer.status).toBe(401)
    expect(await answer.text()).not.toMatch(HIDDEN)
  }
})

test('a body that asks for nothing known is refused before the Casa is read', async () => {
  const { ask } = await phone(useFixture())
  expect((await ask('abrir')).status).toBe(400)
  expect((await ask('senha', 'bruno', 7)).status).toBe(400)
})

test('a Casa with no password to show: only a Dono of it hears so', async () => {
  const { ask, engine } = await phone(useFixture())
  const made = await engine.run(createHousehold({ name: 'Praia' }), {
    owner: 'bruno',
  })
  if (made.exitCode !== 0) throw new Error('no Casa')
  const beach = made.output.household
  expect((await ask('senha', 'bruno', beach)).status).toBe(409)
  expect((await ask('senha', 'vera', beach)).status).toBe(403)
})

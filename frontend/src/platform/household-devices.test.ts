import { householdTvs, setHouseholdLogin } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { onAccessChange, onNewcomer } from '../../server/access-changes'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  householdRequests,
  tvCasa,
  tvOrigin,
  tvOwner,
  tvPairingSetup,
} from '../../test/finder'
import { runHouseholdAction, tvAction, tvRequest } from './households'

// The Aparelhos and the services of a Casa's Ajustes técnicos (#3204): the
// header a phone says who it is with, and where each form hears back.

const PHONE = 'c'.repeat(64)
const PASSWORD = 'uma senha de teste'
const technical = `/casas/${tvCasa}?ajustes=`

function phones(fixture: Fixture) {
  const { engine, pairing, act } = tvPairingSetup(fixture)
  const bruno = { owner: 'bruno' }
  const ask = (action: string, init: RequestInit, installation = PHONE) => {
    const headers = new Headers(init.headers)
    headers.set('x-finder-installation', installation)
    const request = new Request(`${tvOrigin}/api/tv/${action}`, {
      method: 'POST',
      ...init,
      headers,
    })
    return tvRequest(request, action, engine, pairing, tvOrigin)
  }
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
  return {
    engine,
    pairing,
    bruno,
    ask,
    open: (token: string) =>
      ask('perfis', { method: 'GET', headers: bearer(token) }),
    async byCode(installation?: string) {
      const started = await ask('codigo', {}, installation)
      const { code, pollToken } = (await started.json()) as {
        code: string
        pollToken: string
      }
      await act(code)
      const reply = await ask('token', { headers: bearer(pollToken) })
      return (await reply.json()) as { deviceToken: string; id: string }
    },
    list: async () => {
      const read = await engine.run(householdTvs(tvCasa), bruno)
      if (read.exitCode !== 0) throw new Error('no devices')
      return read.output
    },
  }
}

test('a phone that enters again, by code or by the Casa’s password, leaves one entry, with the day it was used', async () => {
  const phone = phones(useFixture())
  const first = await phone.byCode()
  const second = await phone.byCode()
  expect((await phone.open(first.deviceToken)).status).toBe(401)
  expect(await phone.list()).toMatchObject([{ id: second.id }])
  expect((await phone.open(second.deviceToken)).status).toBe(200)
  expect(await phone.list()).toMatchObject([
    { id: second.id, usedOn: '2026-11-20' },
  ])

  await phone.engine.run(
    setHouseholdLogin(tvCasa, 'sala-azul', PASSWORD),
    phone.bruno,
  )
  const entered = await phone.ask('entrar', {
    body: JSON.stringify({ identifier: 'sala-azul', password: PASSWORD }),
  })
  const { id } = (await entered.json()) as { id: string }
  expect(await phone.list()).toMatchObject([{ id }])

  // What is not a phone's name for itself is ignored, not refused.
  await phone.byCode('anything else')
  expect(await phone.list()).toHaveLength(2)
})

test('Limpar disconnects only the devices it listed, for a Dono of the Casa, from this site', async () => {
  const fixture = useFixture()
  const old = phones({
    ...fixture,
    vars: { ...fixture.vars, FILMES_HOJE: '2027-01-02' },
  })
  const { id, deviceToken } = await old.byCode()
  const later = phones({
    ...fixture,
    vars: { ...fixture.vars, FILMES_HOJE: '2027-03-02' },
  })
  const clean = (owner = tvOwner, origin = tvOrigin) =>
    tvAction(
      {
        headers: new Headers({ origin }),
        data: { household: tvCasa, unused: id },
      },
      owner,
      tvOrigin,
      later.engine,
      later.pairing,
    )
  expect(await clean(tvOwner, 'https://other.example')).toMatchObject({
    status: 403,
  })
  expect(await clean({ ...tvOwner, person: 'vera' })).toEqual({
    to: '/tv?erro=casa',
  })
  expect(await later.list()).toMatchObject([{ id, unused: true }])
  const told: string[] = []
  onAccessChange((household) => told.push(household))
  expect(await clean()).toEqual({ to: technical + 'tecnicos&feito=limpos' })
  expect(told).toEqual([tvCasa])
  expect((await later.open(deviceToken)).status).toBe(401)
  // Asked again, there is nothing left to disconnect, and it says nothing.
  expect(await clean()).toEqual({ to: technical + 'tecnicos' })
})

test('a device disconnected on its page has its live connection checked then', async () => {
  const { pairing, engine, open, ...phone } = phones(useFixture())
  const { id, deviceToken } = await phone.byCode()
  const told: string[] = []
  onAccessChange((household) => told.push(household))
  const disconnect = (owner: typeof tvOwner) =>
    tvAction(
      {
        headers: new Headers({ origin: tvOrigin }),
        data: { household: tvCasa, device: id },
      },
      owner,
      tvOrigin,
      engine,
      pairing,
    )
  await disconnect({ ...tvOwner, person: 'vera' })
  expect(told).toEqual([])
  await disconnect(tvOwner)
  expect(told).toEqual([tvCasa])
  expect((await open(deviceToken)).status).toBe(401)
})

test('a Pessoa put in the Casa is news for whoever sends the Avisos (#3671)', async () => {
  householdRequests(useFixture(), '203.0.113.9')
  let told = 0
  onNewcomer(() => told++)
  const post = (action: string, person: string) =>
    runHouseholdAction(
      {
        headers: new Headers({ origin: tvOrigin }),
        data: { action, person },
      } as Parameters<typeof runHouseholdAction>[0],
      tvCasa,
      tvOwner,
      tvOrigin,
    )
  await post('tirar', 'iara')
  expect(told).toBe(0)
  await post('por', 'iara')
  expect(told).toBe(1)
})

test('a service’s refused form goes back to that service, and a removed one to the list', async () => {
  householdRequests(useFixture(), '203.0.113.9')
  const post = (data: object) =>
    runHouseholdAction(
      { headers: new Headers({ origin: tvOrigin }), data } as Parameters<
        typeof runHouseholdAction
      >[0],
      tvCasa,
      tvOwner,
      tvOrigin,
    )
  expect(
    await post({ action: 'debrid', debridService: ['torbox'], key: '' }),
  ).toEqual({
    to: technical + 'debrid&erro=chave-debrid',
  })
  expect(await post({ action: 'deepl', key: '' })).toEqual({
    to: technical + 'deepl&erro=chave-deepl',
  })
  expect(await post({ action: 'opensubtitles' })).toEqual({
    to: technical + 'opensubtitles&erro=login-opensubtitles',
  })
  expect(await post({ action: 'deepl-remover' })).toEqual({
    to: technical + 'tecnicos&feito=deepl-removido',
  })
})

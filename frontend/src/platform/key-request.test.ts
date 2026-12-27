import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  createHousehold,
  makeEngine,
  requestPlatformKey,
  subscribePush,
} from '@filmes/engine'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { onKeyRequest } from '../../server/access-changes'
import {
  approvedDevice,
  householdRequests,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import {
  householdsFromEngine,
  keyRequestPlaces,
  runHouseholdAction,
} from './households'
import { tellKeyRequest } from './operations'
import { pushSettings } from './push'

// The Pedido da Chave do Finder (#4022) from the Casa's page and from the
// app, and the Aviso the admins get. The push service is a stub.

const day = '2026-11-20'

function listening() {
  const told: string[] = []
  onKeyRequest((household) => void told.push(household))
  return told
}

test('the Casa page asks once, and shows the day it asked', async () => {
  const fixture = useFixture()
  householdRequests(fixture, '203.0.113.19')
  const told = listening()
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const households = householdsFromEngine(engine)
  const places = () => keyRequestPlaces(households, tvOwner)
  const casa = { household: tvCasa, name: 'Casa do Bruno' }
  expect(await places()).toEqual([casa])
  const asked = () => households.keyRequest(tvCasa, tvOwner)
  expect(await asked()).toMatchObject({ output: { requestedOn: null } })
  const post = (owner = tvOwner) =>
    runHouseholdAction(
      {
        headers: new Headers({ origin: tvOrigin }),
        data: { action: 'debrid-pedir', debridService: [], services: [] },
      } as unknown as Parameters<typeof runHouseholdAction>[0],
      tvCasa,
      owner,
      tvOrigin,
    )
  // Who is not in the Casa asks nothing for it.
  await post({ ...tvOwner, person: 'vera' })
  expect(told).toEqual([])

  const page = `/casas/${tvCasa}?ajustes=debrid`
  for (let tap = 0; tap < 2; tap++)
    expect(await post()).toEqual({ to: `${page}&feito=debrid-pedido` })
  expect(told).toEqual([tvCasa])
  expect(await asked()).toMatchObject({ output: { requestedOn: day } })
  // The guide leads only a Casa that has yet to ask.
  expect(await places()).toEqual([])
})

test('the app asks on its approved page, and reads the day back', async () => {
  const device = await approvedDevice(useFixture())
  const told = listening()
  let { proof } = device
  const send = async (action: string) => {
    const answer = await device.send({ action, proof })
    const page = (await answer.json()) as { proof: string }
    proof = page.proof
    return page
  }
  expect(await send('open')).toMatchObject({
    keyRequest: { requestedOn: null },
  })
  for (let tap = 0; tap < 2; tap++)
    expect(await send('debrid-pedir')).toMatchObject({
      saved: true,
      keyRequest: { requestedOn: day },
    })
  expect(told).toEqual([tvCasa])
})

async function newRequest(fixture: Fixture) {
  const admin = await asAdmin(fixture)
  const bruno = { owner: 'bruno' }
  const casa = await fixture.ok(createHousehold({ name: 'Praia' }), {}, bruno)
  await fixture.ok(requestPlatformKey(casa), {}, bruno)
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const logged: string[] = []
  for (const level of ['log', 'warn', 'error'] as const) {
    const spy = vi.spyOn(console, level).mockImplementation((...line) => {
      logged.push(line.map(String).join(' '))
    })
    onTestFinished(() => spy.mockRestore())
  }
  const ecdh = createECDH('prime256v1')
  const subscribe = () =>
    fixture.ok(
      subscribePush(String(admin.owner), {
        endpoint: 'https://push.test/admin',
        keys: {
          p256dh: ecdh.generateKeys('base64url'),
          auth: randomBytes(16).toString('base64url'),
        },
        device: 'Chrome no Android',
      }),
    )
  const tell = async (
    push: () => Promise<Response>,
    env: Record<string, string> = {
      APP_ORIGIN: tvOrigin,
      FILMES_VAPID_CHAVE: generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
      })
        .privateKey.export({ type: 'pkcs8', format: 'der' })
        .toString('base64'),
    },
  ) => {
    await tellKeyRequest(casa.household, engine, env, push)
    return logged.splice(0).join('\n')
  }
  return { engine, admin, subscribe, tell }
}

test('why no admin got the Aviso is logged, without the Casa', async () => {
  const { subscribe, tell } = await newRequest(useFixture())
  const push = vi.fn<() => Promise<Response>>(
    async () => new Response(null, { status: 201 }),
  )
  expect(await tell(push, {})).toContain('no VAPID key or APP_ORIGIN')
  const nobody = await tell(push)
  expect(nobody).toContain('no admin has a browser that takes it')
  expect(nobody).not.toMatch(/praia/i)
  expect(push).not.toHaveBeenCalled()

  await subscribe()
  expect(
    await tell(push, { APP_ORIGIN: tvOrigin, FILMES_VAPID_CHAVE: 'c2VjcmV0' }),
  ).toContain('keyRequest not sent, could not be signed or sealed')
  expect(push).not.toHaveBeenCalled()
  expect(await tell(push)).toBe('')
  expect(push).toHaveBeenCalledTimes(1)
  expect(await tell(async () => new Response(null, { status: 503 }))).toContain(
    'keyRequest not sent, the push service answered 503',
  )
  expect(await tell(() => Promise.reject(new Error('offline')))).toContain(
    'keyRequest not sent, the push service did not answer',
  )
})

test('only an admin chooses whether to get this Aviso', async () => {
  const { engine, admin } = await newRequest(useFixture())
  const kinds = async (isAdmin: boolean) =>
    (await pushSettings(String(admin.owner), engine, isAdmin))?.kinds
  expect(await kinds(true)).toContain('keyRequest')
  expect(await kinds(false)).not.toContain('keyRequest')
})

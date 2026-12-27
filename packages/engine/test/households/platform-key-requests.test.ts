import { expect, test } from 'vite-plus/test'
import {
  approvePlatformKeyRequest,
  createHousehold,
  deleteHousehold,
  householdPlatformKey,
  playbackGate,
  playbackHouseholds,
  platformKeyRequest,
  refusePlatformKeyRequest,
  requestPlatformKey,
  sendPlatformKeyRequest,
  setHouseholdDebrid,
  setHouseholdPlatformKey,
  setHouseholdPlayback,
  setPlatformKey,
  subscribePush,
  type Notification,
  type NotificationSend,
  type RunOptions,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The Pedido da Chave do Finder (#4022, spec #4020): a Dono member asks with
// one tap, and an admin approves or refuses it in Operações.

const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const AS_BRUNO = { owner: 'bruno' }

async function newCasa(f: Fixture, name = 'Casa Nova') {
  const { household } = await f.ok(createHousehold({ name }), ENV, AS_BRUNO)
  return { household }
}
const ask = (f: Fixture, casa: { household: string }) =>
  f.ok(requestPlatformKey(casa), ENV, AS_BRUNO)
const requestOf = (f: Fixture, casa: { household: string }) =>
  f.ok(platformKeyRequest(casa), ENV, AS_BRUNO)
const listed = async (
  f: Fixture,
  as: RunOptions,
  { household }: { household: string },
) =>
  (await f.ok(playbackHouseholds, ENV, as)).find(
    (casa) => casa.household === household,
  )
async function reasonOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  return result.exitCode === 0 ? null : result.output.error.reason
}

test('a Dono member asks once: a second tap keeps the first day and is no new request', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const casa = await newCasa(f)
  expect(await requestOf(f, casa)).toEqual({ requestedOn: null })

  expect(await ask(f, casa)).toEqual({ requestedOn: '2026-11-20', fresh: true })
  expect(
    await f.ok(
      requestPlatformKey(casa),
      { ...ENV, FILMES_HOJE: '2026-11-22' },
      AS_BRUNO,
    ),
  ).toEqual({ requestedOn: '2026-11-20', fresh: false })

  expect(await requestOf(f, casa)).toEqual({ requestedOn: '2026-11-20' })
  expect(await listed(f, as, casa)).toMatchObject({
    keyRequestedOn: '2026-11-20',
  })
})

test('approving turns on playback and the key, and the request is gone', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  await f.ok(setPlatformKey({ service: 'torbox', key: 'fake-key' }), ENV, as)
  const casa = await newCasa(f)
  await ask(f, casa)
  expect(await f.ok(playbackGate(casa.household))).toBe('off')

  await f.ok(approvePlatformKeyRequest(casa), ENV, as)

  expect(await f.ok(playbackGate(casa.household))).toBe('open')
  expect(await f.ok(householdPlatformKey(casa), ENV, AS_BRUNO)).toBe(true)
  expect(await listed(f, as, casa)).toMatchObject({
    enabledOn: '2026-11-20',
    platformKeyOn: '2026-11-20',
    keyRequestedOn: null,
  })
  expect(await requestOf(f, casa)).toBeNull()
})

test('refusing removes the request, turns on nothing, and the Casa may ask again', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const casa = await newCasa(f)
  await ask(f, casa)
  await f.ok(refusePlatformKeyRequest(casa), ENV, as)
  expect(await listed(f, as, casa)).toMatchObject({
    enabledOn: null,
    platformKeyOn: null,
    keyRequestedOn: null,
  })
  expect(await ask(f, casa)).toMatchObject({ fresh: true })
})

test('a request someone already answered is not answered again', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const casa = await newCasa(f)
  await ask(f, casa)
  await f.ok(refusePlatformKeyRequest(casa), ENV, as)
  for (const answer of [approvePlatformKeyRequest, refusePlatformKeyRequest])
    expect(await reasonOf(f.run(answer(casa), ENV, as))).toBe(
      'key_request_answered',
    )
  expect(await f.ok(playbackGate(casa.household))).toBe('off')
})

test('only an admin sees or answers a request', async () => {
  const f = useFixture()
  await asAdmin(f)
  const casa = await newCasa(f)
  await ask(f, casa)
  const other = await signUp(f, 'other-sub', 'Outra Pessoa')
  for (const as of [other.as, AS_BRUNO])
    for (const action of [
      playbackHouseholds,
      approvePlatformKeyRequest(casa),
      refusePlatformKeyRequest(casa),
    ])
      expect(await reasonOf(f.run(action as never, ENV, as))).toBe('not_admin')
  expect(await requestOf(f, casa)).toEqual({ requestedOn: '2026-11-20' })
})

test('whoever is not a Dono member neither asks nor reads', async () => {
  const f = useFixture()
  const casa = await newCasa(f)
  const other = await signUp(f, 'other-sub', 'Outra Pessoa')
  for (const action of [requestPlatformKey, platformKeyRequest]) {
    const outcome = await f.run(action(casa) as never, ENV, other.as)
    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_household' },
    })
  }
  expect(await requestOf(f, casa)).toEqual({ requestedOn: null })
})

test('a Casa with its own key, or let use the Chave do Finder, has nothing to ask', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const own = await newCasa(f, 'Com Chave')
  await f.ok(
    setHouseholdDebrid({ ...own, service: 'torbox', key: 'fake-key' }),
    ENV,
    AS_BRUNO,
  )
  const lent = await newCasa(f, 'Autorizada')
  await ask(f, lent)
  await f.ok(setHouseholdPlayback({ ...lent, enabled: true }), ENV, as)
  // Playing alone answers no request; the key does.
  expect(await requestOf(f, lent)).toEqual({ requestedOn: '2026-11-20' })
  await f.ok(setHouseholdPlatformKey({ ...lent, enabled: true }), ENV, as)
  for (const casa of [own, lent]) {
    expect(await requestOf(f, casa)).toBeNull()
    expect(await reasonOf(f.run(requestPlatformKey(casa), ENV, AS_BRUNO))).toBe(
      'key_not_needed',
    )
    expect(await listed(f, as, casa)).toMatchObject({ keyRequestedOn: null })
  }
})

test('a deleted Casa leaves no request to the next one of its name', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const casa = await newCasa(f, 'Passageira')
  await ask(f, casa)
  await f.ok(deleteHousehold(casa), ENV, AS_BRUNO)
  const again = await newCasa(f, 'Passageira')
  expect(again).toEqual(casa)
  expect(await listed(f, as, again)).toMatchObject({ keyRequestedOn: null })
})

test('the Aviso of a request goes to the admins alone, and says how many took it', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const casa = await newCasa(f)
  await ask(f, casa)
  const got: Notification[] = []
  const send: NotificationSend = (notification) => {
    got.push(notification)
    return Promise.resolve('sent')
  }
  expect(await f.ok(sendPlatformKeyRequest(casa.household, send))).toEqual({
    sent: 0,
    dropped: 0,
    failed: 0,
  })
  for (const person of [String(admin.owner), 'bruno'])
    await f.ok(
      subscribePush(person, {
        endpoint: `https://push/${person}`,
        keys: { p256dh: 'key', auth: 'auth' },
        device: 'Chrome no Android',
      }),
    )
  expect(
    await f.ok(sendPlatformKeyRequest(casa.household, send)),
  ).toMatchObject({ sent: 1 })
  expect(got).toEqual([
    {
      kind: 'keyRequest',
      session: null,
      person: admin.owner,
      title: 'Casa Nova pede a Chave do Finder',
      body: 'Aprove ou recuse em Operações.',
      target: 'keyRequests',
      tag: `keyRequest:${casa.household}`,
    },
  ])
})

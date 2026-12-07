// Meu gosto's "Avisos neste aparelho" (#582, map #457): the logged-in
// Pessoa subscribes her browser, lists her devices, takes one out and
// picks the Aviso kinds each takes, through `/avisos/inscricao`.
import { makeEngine, NOTIFICATION_KINDS } from '@filmes/engine'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { PUSH_SETTINGS } from '#/ui/push-settings.copy'
import { pushAction, pushSettings } from './push'

const ORIGIN = 'https://cinema.example'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const PHONE = {
  endpoint: 'https://push.example/phone',
  keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/avisos/inscricao`, {
    method: 'POST',
    headers: {
      origin: ORIGIN,
      'content-type': 'application/json',
      'user-agent': ANDROID,
      ...headers,
    },
    body: JSON.stringify(body),
  })

function usePushFixture() {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const act = (body: unknown, headers?: Record<string, string>) =>
    pushAction(post(body, headers), engine, { person: 'iara' }, ORIGIN)
  return { fixture, engine, act }
}

// the push opt-in of Meu gosto:
test('subscribing stores her browser with its device label, and taking it out removes it', async () => {
  const { engine, act } = usePushFixture()
  expect(await pushSettings('iara', engine)).toEqual({
    ready: false,
    kinds: ['reminder', 'invite', 'arrival'],
    devices: [],
  })

  const on = await act({ action: 'subscribe', subscription: PHONE })
  expect(on.status).toBe(200)
  const device = {
    endpoint: PHONE.endpoint,
    device: 'Chrome no Android',
    createdOn: '2026-11-20',
    kinds: null,
  }
  expect(await on.json()).toEqual({
    ready: false,
    kinds: ['reminder', 'invite', 'arrival'],
    devices: [device],
  })
  expect(await pushSettings('iara', engine)).toEqual({
    ready: false,
    kinds: ['reminder', 'invite', 'arrival'],
    devices: [device],
  })

  const off = await act({ action: 'unsubscribe', endpoint: PHONE.endpoint })
  expect(off.status).toBe(200)
  expect((await pushSettings('iara', engine))?.devices).toEqual([])
})

afterEach(() => vi.unstubAllEnvs())

test('says whether the server can send Avisos: it has the VAPID key', async () => {
  const { engine } = usePushFixture()
  vi.stubEnv('FILMES_VAPID_CHAVE', '')
  expect((await pushSettings('iara', engine))?.ready).toBe(false)
  vi.stubEnv('FILMES_VAPID_CHAVE', 'a-key')
  expect((await pushSettings('iara', engine))?.ready).toBe(true)
})

test('sets the Aviso kinds of one of her devices', async () => {
  const { engine, act } = usePushFixture()
  await act({ action: 'subscribe', subscription: PHONE })
  const none = await act({
    action: 'kinds',
    endpoint: PHONE.endpoint,
    kinds: [],
  })
  expect(none.status).toBe(200)
  expect((await pushSettings('iara', engine))?.devices[0]?.kinds).toEqual([])
  await act({ action: 'kinds', endpoint: PHONE.endpoint, kinds: null })
  expect((await pushSettings('iara', engine))?.devices[0]?.kinds).toBeNull()
})

test('refuses another site, no Dono, a malformed body and an unknown kind', async () => {
  const { engine, act } = usePushFixture()
  const body = { action: 'subscribe', subscription: PHONE }
  expect((await act(body, { origin: 'https://evil.example' })).status).toBe(403)
  const anonymous = await pushAction(post(body), engine, null, ORIGIN)
  expect(anonymous.status).toBe(401)
  expect((await act({ action: 'subscribe' })).status).toBe(400)
  expect((await act({ action: 'x' })).status).toBe(400)
  const unknown = await act({
    action: 'kinds',
    endpoint: PHONE.endpoint,
    kinds: ['nope'],
  })
  expect(unknown.status).toBe(400)
  expect(
    (
      await pushAction(
        new Request(`${ORIGIN}/avisos/inscricao`, {
          method: 'POST',
          headers: { origin: ORIGIN },
          body: '{',
        }),
        engine,
        { person: 'iara' },
        ORIGIN,
      )
    ).status,
  ).toBe(400)
  expect((await pushSettings('iara', engine))?.devices).toEqual([])
})

test('a kinds list that is not of names is refused; a browser with no user agent still subscribes', async () => {
  const { engine } = usePushFixture()
  const bare = new Request(`${ORIGIN}/avisos/inscricao`, {
    method: 'POST',
    headers: { origin: ORIGIN },
    body: JSON.stringify({ action: 'subscribe', subscription: PHONE }),
  })
  expect(
    (await pushAction(bare, engine, { person: 'iara' }, ORIGIN)).status,
  ).toBe(200)
  const numbers = await pushAction(
    post({ action: 'kinds', endpoint: PHONE.endpoint, kinds: [1] }),
    engine,
    { person: 'iara' },
    ORIGIN,
  )
  expect(numbers.status).toBe(400)
  expect((await pushSettings('iara', engine))?.devices).toHaveLength(1)
})

test('another Pessoa’s endpoint is not hers to change', async () => {
  const { engine, act } = usePushFixture()
  await act({ action: 'subscribe', subscription: PHONE })
  const bruno = await pushAction(
    post({ action: 'kinds', endpoint: PHONE.endpoint, kinds: [] }),
    engine,
    { person: 'bruno' },
    ORIGIN,
  )
  expect(bruno.status).toBe(404)
  expect((await pushSettings('iara', engine))?.devices[0]?.kinds).toBeNull()
})

test('every Aviso kind the engine knows has its name on Meu gosto', () => {
  expect(
    NOTIFICATION_KINDS.map((kind) => kind.name).filter(
      (name) => PUSH_SETTINGS.kinds[name] === undefined,
    ),
  ).toEqual([])
})

import { expect, test } from 'vite-plus/test'
import { householdView, serveHouseholdLogin } from './households'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  tvOrigin,
  tvOwner,
  pairedDevice,
  playback,
  direct,
  sources,
  deviceLogin,
  protectedPositions,
  setFinderPin,
  removeIara,
  point,
  casaBrowser,
} from '../../test/finder'

test('a stale group cannot play or report before the paired device refreshes profiles', async () => {
  const { engine, api, deviceToken, act, id } = await pairedDevice(useFixture())
  const group = { ...playback, film: 'tt9000102' }
  const resolve = (body: object) =>
    api('resolver', deviceToken, { ...body, title: true })
  sources({ ...direct, film: group.film })
  const position = (body: object) => api('posicao', deviceToken, body)
  const saved = await position({ ...group, position: 500, revisions: [0, 0] })
  expect(await saved.json()).toMatchObject(point(500, 1, 1))
  await removeIara(engine)
  const update = { ...group, position: 900, revisions: [1, 1] }
  const viewers = group.attendees.map((person) => ({ person }))
  for (const reply of [
    await position(group),
    await position(update),
    await resolve(group),
    await api('assistida', deviceToken, { film: group.film, viewers }),
  ]) {
    expect(reply.status).toBe(400)
    expect(await reply.json()).toEqual({ error: 'invalid_request' })
  }
  const solo = { ...group, attendees: ['bruno'] }
  expect(await (await position(solo)).json()).toMatchObject(point(500, 1))
  const resume = { ...solo, position: 900, revisions: [1] }
  expect(await (await position(resume)).json()).toMatchObject(point(900, 2))
  expect(await (await resolve(solo)).json()).toMatchObject({
    url: direct.url,
    title: 'Maré Baixa',
  })
  await act('', tvOwner, tvOrigin, id)
  expect((await position(group)).status).toBe(401)
  expect((await position(update)).status).toBe(401)
  expect((await resolve(solo)).status).toBe(401)
})

test('Casa device credentials grant viewing and ratings without cookies', async () => {
  const { api, act, credentials } = await deviceLogin(useFixture())
  expect(
    (await api('entrar', undefined, { ...credentials, password: 'errada' }))
      .status,
  ).toBe(401)
  const login = await api('entrar', undefined, credentials)
  expect(login.status).toBe(200)
  expect(login.headers.has('set-cookie')).toBe(false)
  expect(login.headers.get('cache-control')).toContain('no-store')
  const grant = (await login.json()) as { deviceToken: string; id: string }
  expect(Object.keys(grant).sort()).toEqual(['deviceToken', 'id'])
  const token = grant.deviceToken
  sources({ ...direct, quality: 720 })
  const download = () => api('resolver', token, { ...playback, quality: 720 })
  expect(await (await download()).json()).toEqual({ url: direct.url, next: 1 })
  const viewing = {
    film: 'tt9000102',
    viewers: [{ person: 'iara', rating: 8 }],
  }
  expect((await api('assistida', token, viewing)).status).toBe(200)
  const progress = { film: viewing.film, attendees: ['iara', 'bruno'] }
  const pause = { ...progress, position: 8000, revisions: [0, 0] }
  expect((await api('posicao', token, pause)).ok).toBe(true)
  expect(await (await api('posicao', token, progress)).json()).toMatchObject(
    point(8000, 1, 1),
  )
  const other = (await (
    await api('entrar', undefined, credentials)
  ).json()) as typeof grant
  expect((await api('sair', token, { id: other.id })).status).toBe(200)
  expect((await api('assistida', token, viewing)).status).toBe(401)
  expect((await api('posicao', token, progress)).status).toBe(401)
  expect((await download()).status).toBe(401)
  expect((await api('sair', token)).status).toBe(401)
  expect((await api('perfis', other.deviceToken)).status).toBe(200)
  await act('', tvOwner, tvOrigin, other.id)
  expect((await api('perfis', other.deviceToken)).status).toBe(401)
})

test('a revoked phone can confirm the current downloads PIN without receiving a grant', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const person = 'iara'
  await setFinderPin(engine, person, '0042')
  const roster = (await (await api('perfis', deviceToken)).json()) as {
    profiles: { person: string; recovery: string }[]
  }
  const key = roster.profiles.find((p) => p.person === person)!.recovery
  expect(key).toMatch(/^local\./)
  expect((await api('sair', deviceToken, {})).ok).toBe(true)
  const check = (pin: string) => api('desbloquear', key, { person, pin })
  expect((await check('0041')).ok).toBe(false)
  expect(await (await check('0042')).json()).toEqual({ confirmed: true })
  expect((await api('perfis', key)).ok).toBe(false)
  await setFinderPin(engine, person, '0066')
  expect((await check('0066')).ok).toBe(false)
})

test('a QR pairing cannot bypass a profile PIN for a group, resolution or activity', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  await setFinderPin(engine, 'iara', '0042')
  sources(direct)
  const person = 'iara'
  const viewing = {
    film: 'tt9000102',
    viewers: [{ person }, { person: 'bruno' }],
  }
  for (const [path, data] of Object.entries({
    prateleiras: { person },
    sessao: playback,
    assistida: viewing,
    posicao: { person, film: viewing.film, position: 42, revisions: [0] },
    buscar: { person, query: 'Sal' },
  }))
    expect((await api(path, deviceToken, data)).ok).toBe(false)
  expect((await api('resolver', deviceToken, playback)).status).toBe(403)
  expect(
    (await api('desbloquear', deviceToken, { person, pin: '0022' })).ok,
  ).toBe(false)
  const response = await api('desbloquear', deviceToken, {
    person,
    pin: '0042',
  })
  expect(response.status).toBe(200)
  const { unlock } = (await response.json()) as { unlock: string }
  const bearer = deviceToken + '.' + unlock
  expect((await api('resolver', bearer, playback)).status).toBe(200)
  expect((await api('assistida', bearer, viewing)).status).toBe(200)
  expect((await api('sessao', bearer, playback)).status).toBe(200)
})

test('group resume checks every PIN before reading or committing revisions', async () => {
  const { api, protect, partial, complete, film, read, locked, group } =
    await protectedPositions(useFixture())
  await locked(partial, [0, 0])
  const both = await complete('0456')
  const confirmed = await read(both)
  expect(confirmed).toMatchObject(point(0, 0, 0))
  await protect('iara', '9876')
  await locked(both, confirmed.revisions)
  const renewed = await complete('9876')
  expect(await read(renewed)).toEqual(confirmed)
  const retry = { position: 500, revisions: confirmed.revisions }
  expect((await group(renewed, retry)).status).toBe(200)
  const saved = await read(renewed)
  expect(saved).toMatchObject(point(500, 1, 1))
  const solo = { film, person: 'iara' }
  const competing = { ...solo, position: 900, revisions: [1] }
  expect((await api('posicao', renewed, competing)).status).toBe(200)
  const second = await group(renewed, { chooser: 'iara' })
  expect(await second.json()).toMatchObject(point(900, 1, 2))
  expect((await group(renewed, { chooser: 'vera' })).status).toBe(400)
  const stale = { position: 0, revisions: saved.revisions }
  expect((await group(renewed, stale)).status).toBe(400)
  expect(await read(renewed)).toMatchObject(point(500, 1, 2))
  expect(await (await api('posicao', renewed, solo)).json()).toMatchObject(
    point(900, 2),
  )
})

test('PINs sent at once are answered up to the limit, and then none', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const person = 'iara'
  await setFinderPin(engine, person, '0042')

  const pins = [...Array.from({ length: 9 }, (_, i) => `100${i}`), '0042']
  const answers = await Promise.all(
    pins.map((pin) => api('desbloquear', deviceToken, { person, pin })),
  )

  const statuses = answers.map(({ status }) => status)
  expect(statuses.at(-1)).toBe(429)
  expect(statuses.filter((status) => status !== 429).length).toBeLessThan(6)
})

const locked = async (fixture: Fixture) => {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  await setFinderPin(engine, 'iara', '0042')
  let last = 0
  /** Each try from a network of its own, so only the profile's limit counts. */
  const tryPin = (pin: string, token = deviceToken, person = 'iara') =>
    api(
      'desbloquear',
      token,
      { person, pin },
      false,
      `198.51.${Math.floor(++last / 250)}.${last % 250}`,
    )
  return { engine, api, deviceToken, tryPin }
}

test('PINs guessed from many networks stop at the limit of the profile, which says how long', async () => {
  const { engine, tryPin } = await locked(useFixture())
  await setFinderPin(engine, 'teo', '0077')
  for (let i = 0; i < 4; i++) {
    const wrong = await tryPin(`200${i}`)
    expect(wrong.status).toBe(403)
    expect(wrong.headers.has('retry-after')).toBe(false)
  }
  for (const pin of ['2004', '0042']) {
    const refused = await tryPin(pin)
    expect(refused.status).toBe(429)
    expect(refused.headers.get('retry-after')).toMatch(/^(60|59)$/)
    const { error, wait } = (await refused.json()) as Record<string, unknown>
    expect(error).toBe('busy')
    expect(wait).toBeGreaterThan(50)
  }
  // Only hers waits.
  expect((await tryPin('0077', undefined, 'teo')).status).toBe(200)
  // Her Conta changes the PIN, and that opens it at once.
  await setFinderPin(engine, 'iara', '0043')
  expect((await tryPin('0043')).status).toBe(200)
})

test('PINs sent at once from as many networks get no more tries', async () => {
  const { tryPin } = await locked(useFixture())
  const answers = await Promise.all(
    Array.from({ length: 30 }, (_, i) => tryPin(String(3000 + i))),
  )
  // The fifth one checked is what starts the wait.
  expect(answers.filter(({ status }) => status === 403)).toHaveLength(4)
  expect(answers.filter(({ status }) => status === 429)).toHaveLength(26)
  expect((await tryPin('0042')).status).toBe(429)
})

test('a device and the browser of the Casa share the wait of the profile, and the page says it', async () => {
  const { engine, tryPin } = await locked(useFixture())
  const { cookie } = await casaBrowser(engine)
  const page = new Request(tvOrigin + '/perfis', { headers: { cookie } })
  expect(await householdView(page, 'iara', '')).toMatchObject({
    locked: { person: 'iara' },
  })
  for (let i = 0; i < 4; i++) await tryPin(`400${i}`)
  const unlock = async (pin: string) => {
    const answer = await serveHouseholdLogin(
      new Request(tvOrigin + '/api/casa/desbloquear', {
        method: 'POST',
        headers: { origin: tvOrigin, cookie, 'x-forwarded-for': '192.0.2.99' },
        body: new URLSearchParams({ pessoa: 'iara', principal: 'iara', pin }),
      }),
      'desbloquear',
    )
    return new URL(answer.headers.get('location')!, tvOrigin).searchParams
  }
  for (const pin of ['4004', '0042']) {
    const query = await unlock(pin)
    expect(query.get('erro')).toBe('limite')
    expect(Number(query.get('espera'))).toBeGreaterThan(50)
  }
  expect((await tryPin('0042')).status).toBe(429)
})

test('the title behind a locked profile answers a paired device with its name and picture at most, and nobody else (#3971)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  await setFinderPin(engine, 'iara', '0042')
  const ask = (body: object, token?: string) => api('perfil-fundo', token, body)
  const answer = await ask({ person: 'iara' }, deviceToken)
  expect(answer.status).toBe(200)
  // The fixture's films have no wide picture.
  expect(await answer.json()).toEqual({})
  expect((await ask({ person: 'vera' }, deviceToken)).status).toBe(400)
  expect((await ask({}, deviceToken)).status).toBe(400)
  expect((await ask({ person: 'iara' })).status).toBe(401)
  expect((await ask({ person: 'iara' }, 'delivery.v1.x')).status).toBe(401)
  // The PIN still guards everything else.
  const shelves = await api('prateleiras', deviceToken, { person: 'iara' })
  expect(shelves.ok).toBe(false)
})

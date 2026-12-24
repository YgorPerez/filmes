import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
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

test('Casa device credentials grant viewing and ratings without cookies or a legacy service key', async () => {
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
  expect((await api('debrid', token)).status).toBe(401)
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

test('a QR pairing cannot bypass a profile PIN for a group, legacy TV, resolution or activity', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  await setFinderPin(engine, 'iara', '0042')
  expect((await api('debrid', deviceToken)).ok).toBe(false)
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

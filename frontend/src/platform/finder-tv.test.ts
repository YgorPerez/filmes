import { expect, test } from 'vite-plus/test'
import { setHouseholdLogin, tvProfiles } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  tvOrigin,
  tvCasa,
  tvOwner,
  tvPairingSetup,
  pairedDevice,
  withRecordings,
  pairedEpisodes,
  sources,
  direct,
  groupEpisode,
  episodeResolver,
  saveDebrid,
  point,
} from '../../test/finder'
import { tvRequest } from './households'
import { loginBack } from '#/content/paths'

test('Finder TV: only a same-origin Dono member approves a code, only the polling secret collects it, once', async () => {
  const { api, start, act } = tvPairingSetup(useFixture())
  const { code, pollToken, url, qrSvg } = await start()
  expect(url).toBe(tvOrigin + '/tv?codigo=' + code)
  expect(loginBack(new URL(url).pathname + new URL(url).search)).toBe(
    '/tv?codigo=' + code,
  )
  expect(loginBack('/tv?codigo=' + code + '&voltar=//bad')).toBeUndefined()
  expect(qrSvg).toContain('<svg')
  expect((await api('token', code)).status).toBe(410)
  expect(await act(code, null)).toEqual({ to: '/entrar' })
  expect(await act(code, tvOwner, 'https://other.example')).toMatchObject({
    status: 403,
  })
  expect(await act(code, { ...tvOwner, person: 'vera' })).toEqual({
    to: '/tv?erro=casa',
  })
  expect((await api('token', pollToken)).status).toBe(202)
  const answers = await Promise.all([act(code), act(code)])
  expect(answers).toContainEqual({ to: '/tv?erro=codigo' })
  expect(answers).toContainEqual({
    to: '/casas/' + tvCasa + '?ajustes=tecnicos&feito=tv',
  })
  const { deviceToken, id } = (await (
    await api('token', pollToken)
  ).json()) as { deviceToken: string; id: string }
  expect((await api('token', pollToken)).status).toBe(410)
  expect((await api('perfis')).status).toBe(401)
  expect((await api('perfis', pollToken)).status).toBe(401)
  const profiles = await api('perfis', deviceToken)
  expect(profiles.headers.get('cache-control')).toContain('no-store')
  expect(await profiles.json()).toMatchObject({ household: tvCasa })
  expect(await act('', tvOwner, tvOrigin, id)).toEqual({
    to: '/casas/' + tvCasa + '?ajustes=tecnicos&feito=desconectada',
  })
  expect((await api('perfis', deviceToken)).status).toBe(401)
})

test.each(['real-debrid', 'torbox', 'alldebrid', 'premiumize'] as const)(
  'Finder TV: the retired debrid route answers 410 to everyone in a Casa with %s, and never the key',
  async (service) => {
    const { api, deviceToken, engine } = await pairedDevice(useFixture())
    const key = 'fake-debrid-key-for-tests'
    const gone = async (token?: string) => {
      const answer = await api('debrid', token)
      expect(answer.status).toBe(410)
      expect(await answer.json()).toEqual({ error: 'retired' })
      expect(JSON.stringify([...answer.headers])).not.toContain(key)
    }
    await gone(deviceToken)
    await saveDebrid(engine, service, key)
    await gone(deviceToken)
    await gone()
    await gone('invalid')
  },
)

test('Finder TV: an expired code cannot be approved or exchanged', async () => {
  const { api, start, act, expire } = tvPairingSetup(useFixture())
  const { code, pollToken } = await start()
  expire()
  expect(await act(code)).toEqual({ to: '/tv?erro=codigo' })
  expect((await api('token', pollToken)).status).toBe(410)
})

test('Finder TV: a paired member searches films and shows outside shelves', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const search = (query: string, person = 'iara', token = deviceToken) =>
    api('buscar', token, { person, query })
  expect(await (await search('farol')).json()).toMatchObject({
    films: [
      { id: 'tt9000101', kind: 'film' },
      { id: 'tt9053502', kind: 'film' },
    ],
  })
  expect(await (await search('Vila Serena')).json()).toMatchObject({
    films: [{ id: 'tt9050701', title: 'Vila Serena', kind: 'show' }],
  })
  expect(await (await search('zzzzzz')).json()).toEqual({ films: [] })
  expect((await search('farol', 'vera')).status).toBe(400)
  expect((await search('farol', 'iara', 'invalid')).status).toBe(401)
})

test('Finder TV: the bearer opens shelves and a session, confirms the film and records the selected viewers', async () => {
  const { api, deviceToken: token } = await pairedDevice(useFixture())
  expect((await api('nada', token, {})).status).toBe(404)
  expect((await api('prateleiras', token)).status).toBe(400)
  expect((await api('prateleiras', token, { person: 1 })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'vera' })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'iara' })).status).toBe(200)
  const shelvesWith = (attendees: unknown) =>
    api('prateleiras', token, { person: 'iara', attendees })
  expect((await shelvesWith('bruno')).status).toBe(400)
  expect((await shelvesWith(['iara', 'vera'])).status).toBe(400)
  expect((await shelvesWith(['iara', 'bruno'])).status).toBe(200)
  expect((await api('sessao', token, { attendees: [{}] })).status).toBe(400)
  const response = await api('sessao', token, {
    attendees: ['bruno', 'iara'],
  })
  const { session, films } = (await response.json()) as {
    session: string
    films: { id: string }[]
  }
  const film = films[0]!.id
  expect((await api('hoje', token, { session })).status).toBe(400)
  expect((await api('hoje', token, { session, film })).status).toBe(200)
  const watch = (viewers: unknown[], day?: unknown) =>
    api('assistida', token, { film, viewers, day })
  expect((await watch([null])).status).toBe(400)
  expect((await watch([{ person: 'vera' }])).status).toBe(400)
  const both = [{ person: 'iara', rating: 8 }, { person: 'bruno' }]
  expect((await watch(both)).status).toBe(200)
  const iara = [{ person: 'iara' }]
  for (const day of [20261119, '2026-11-21'])
    expect((await watch(iara, day)).status).toBe(400)
  const queued = await watch(iara, '2026-11-19')
  expect(await queued.json()).toEqual({ film, watched: '2026-11-19' })
})

test('a TV viewing receipt survives another rating without changing authors', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9000403'
  const person = 'iara'
  const { profiles } = (await (await api('perfis', deviceToken)).json()) as {
    profiles: { person: string; membership: string }[]
  }
  const membership = profiles.find(
    (profile) => profile.person === person,
  )!.membership
  const event = {
    film,
    person,
    membership,
    day: '2026-11-20',
    at: Date.parse('2026-11-20T00:00:00Z'),
    id: crypto.randomUUID(),
    completed: true,
    position: 0,
    rating: 7,
    manual: true,
  }
  const send = (body: object) => api('sincronizar', deviceToken, body)
  for (const invalid of [
    { manual: false },
    { completed: false },
    { episodeId: 'tt9000404' },
  ]) {
    expect((await send({ ...event, ...invalid })).status).toBe(400)
  }
  expect((await send({ ...event, membership: 'revoked' })).ok).toBe(false)
  expect((await send(event)).ok).toBe(true)
  const other = {
    ...event,
    id: crypto.randomUUID(),
    at: event.at + 1,
    rating: 9,
  }
  const held = await send(other)
  expect(held.status).toBe(409)
  expect(await held.json()).toEqual({ saved: false, conflict: 7 })
  expect((await send({ ...other, expectedRating: 7 })).ok).toBe(true)
  expect((await send(event)).ok).toBe(true)
  const title = await api('titulo', deviceToken, { person, film })
  expect(await title.json()).toMatchObject({ you: { watched: true } })
  const resume = await api('posicao', deviceToken, { film, person })
  expect(await resume.json()).toMatchObject(point(0, 0))
})

test('Finder TV: one client cannot keep requesting codes or guessing them', async () => {
  const { api, act, expire } = tvPairingSetup(useFixture())
  for (let i = 0; i < 5; i++) await act('INVALID')
  expect(await act('INVALID')).toEqual({ to: '/tv?erro=limite' })
  for (let i = 0; i < 10; i++) expect((await api('codigo')).status).toBe(200)
  expect((await api('codigo')).status).toBe(429)
  expire()
  expect((await api('codigo')).status).toBe(200)
})

test('Finder TV: only a paired member can list and report episodes', async () => {
  const { deviceToken, show, shelves, list, report, series, saveNext } =
    await pairedEpisodes(useFixture())
  const film = expect.objectContaining({ id: show, kind: 'show' })
  const films = expect.arrayContaining([film])
  const row = expect.objectContaining({ slug: 'series', films })
  expect(await shelves.json()).toMatchObject({
    shelves: expect.arrayContaining([row]),
  })
  expect((await list('iara', 'invalid')).status).toBe(401)
  expect((await list('vera')).status).toBe(400)
  expect(await (await list('iara')).json()).toMatchObject({
    show,
    episodes: expect.arrayContaining([
      expect.objectContaining({ episode: 'tt9050713', season: 2, number: 1 }),
    ]),
  })
  expect((await report(['iara'], 'invalid')).status).toBe(401)
  expect((await report(['iara', 'vera'])).status).toBe(400)
  const wrong = await report(['iara'], deviceToken, 'tt9000301')
  expect(wrong.status).toBe(400)
  expect(await series('iara')).toBeUndefined()
  const checkPosition = await saveNext()
  for (let i = 0; i < 2; i++)
    expect((await report(['iara', 'bruno'])).status).toBe(200)
  await checkPosition()
  for (const person of ['iara', 'bruno'])
    expect(await series(person)).toMatchObject({
      watched: 1,
      last: { episode: 'tt9050713' },
      next: { episode: 'tt9050714' },
    })
  expect(await series('teo')).toBeUndefined()
})

test('Finder TV: completion skips unavailable episodes and rejects a stale reconnect for the group', async () => {
  const { film, send, shelf, removeSource } = await groupEpisode(useFixture())
  const pause = { position: 14000, revisions: [0, 0] }
  expect((await send(pause)).ok).toBe(true)
  const finish = {
    position: 0,
    completed: true,
    revisions: [1],
    attendees: ['iara'],
  }
  expect((await send(finish)).ok).toBe(true)
  expect((await send(finish)).status).toBe(400)
  expect(
    (await send({ ...pause, revisions: [1, 1], position: 18000 })).status,
  ).toBe(400)
  expect(await (await send({})).json()).toMatchObject(point(14000, 1, 2))
  expect(await (await send({ chooser: 'iara' })).json()).toMatchObject(
    point(0, 1, 2),
  )
  const episode = { episode: 'tt9050714', code: 'T2E2' }
  const unfinished = [{ id: film, position: 0, episode }]
  expect(await shelf()).toMatchObject({ unfinished })
  removeSource()
  expect(await shelf()).toMatchObject({ unfinished: [] })
})

test('Finder TV: the resolver offers only the next authorized episode across seasons', async () => {
  const { resolve, first, last } = await episodeResolver(useFixture())
  expect(await resolve(first)).toMatchObject({
    nextEpisode: { episode: 'tt9050714', code: 'T2E2' },
  })
  expect(await resolve(last)).not.toHaveProperty('nextEpisode')
})

test('Finder phone routes the chosen season for the paired profile', async () => {
  const { api, deviceToken } = await pairedDevice(withRecordings(useFixture()))
  const list = async (season: number) =>
    (
      await api('episodios', deviceToken, {
        person: 'iara',
        show: 'tt9050701',
        season,
      })
    ).json() as Promise<{ episodes: unknown[] }>
  expect(await list(2)).toMatchObject({
    show: 'tt9050701',
    episodes: [{ code: 'T2E1' }, { code: 'T2E2' }],
  })
})

test('Finder TV: the season keeps history rows while identifying playable episodes for this Casa', async () => {
  const { list, show } = await pairedEpisodes(useFixture())
  sources({ ...direct, film: show, season: 2, episode: 1 })
  expect(await (await list('iara')).json()).toMatchObject({
    episodes: expect.arrayContaining([
      expect.objectContaining({ episode: 'tt9050711', playable: false }),
      expect.objectContaining({ episode: 'tt9050713', playable: true }),
    ]),
  })
})

test('a TV is one by what it says when it asks for its access, by QR or by password', async () => {
  const fixture = useFixture()
  const { engine, act, pairing } = tvPairingSetup(fixture)
  await engine.run(setHouseholdLogin(tvCasa, 'sala-bruno', 'uma senha'), {
    owner: 'bruno',
  })
  const ask = (action: string, device: string, headers = {}, body = {}) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/' + action, {
        method: 'POST',
        headers: { 'x-finder-device': device, ...headers },
        body: JSON.stringify(body),
      }),
      action,
      engine,
      pairing,
      tvOrigin,
    ).then((reply) => reply.json() as Promise<Record<string, string>>)
  const login = { identifier: 'sala-bruno', password: 'uma senha' }
  const access = new Map<string, Record<string, string>>()
  for (const device of ['android-tv', 'android-phone']) {
    const { code, pollToken } = await ask('codigo', device)
    await act(code)
    const bearer = { authorization: 'Bearer ' + pollToken }
    access.set('QR ' + device, await ask('token', device, bearer))
    access.set('password ' + device, await ask('entrar', device, {}, login))
  }
  for (const [name, { deviceToken }] of access)
    expect([name, (await engine.run(tvProfiles(deviceToken))).output]).toEqual([
      name,
      expect.objectContaining({ target: name.endsWith('android-tv') }),
    ])
  const tv = access.get('password android-tv')!
  const phone = access.get('QR android-phone')!
  const remotes = (body: object) =>
    ask(
      'controles',
      'android-tv',
      { authorization: 'Bearer ' + tv.deviceToken },
      body,
    )
  expect(
    await remotes({ remember: { phone: phone.id, person: 'iara' } }),
  ).toMatchObject({ remotes: [{ id: phone.id, person: 'iara' }] })
  expect(await remotes({})).toMatchObject({ id: tv.id, household: tvCasa })
  expect(
    await remotes({ remember: { phone: phone.id, person: 'vera' } }),
  ).toEqual({ error: 'invalid_request' })
  expect(await remotes({ forget: phone.id })).toMatchObject({ remotes: [] })
})

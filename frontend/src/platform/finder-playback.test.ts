import { expect, vi, test, onTestFinished } from 'vite-plus/test'
import { progress, tvPosition, pairTv } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { appFilmPage } from './film-page'
import {
  tvOrigin,
  tvCasa,
  tvOwner,
  pairedDevice,
  playback,
  direct,
  sources,
  personalPlayback,
  episodeReport,
  recordedEpisode,
  offlinePlayback,
  seriesWithTwoHouses,
  premiumizePlayback,
  phoneResolutions,
  deviceLogin,
  ambiguousEpisode,
  protectedPositions,
  setFinderPin,
  removeIara,
  saveDebrid,
  point,
} from '../../test/finder'
import { tvPairing, tvRequest } from './households'

test('Finder playback: cutover blocks a paired device from collecting the Casa key', async () => {
  const { api, deviceToken, engine } = await pairedDevice(useFixture())
  await saveDebrid(engine, 'torbox', 'fixture-service-key')
  sources()
  const legacy = await api('debrid', deviceToken)
  expect(legacy.status).toBe(410)
  expect(await legacy.text()).not.toContain('fixture-service-key')
})

test('Finder playback: a phone can switch between authorized resolutions of this film', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { low } = phoneResolutions()
  const resolve = (resolution?: number) =>
    api('resolver', deviceToken, { ...playback, qualities: true, resolution })
  expect(await (await resolve()).json()).toMatchObject({
    url: direct.url,
    resolution: 1080,
    qualities: [1080, 480],
  })
  expect(await (await resolve(480)).json()).toMatchObject({
    url: low,
    next: 3,
    resolution: 480,
  })
  expect((await resolve(720)).status).toBe(404)
  expect((await resolve(360)).status).toBe(404)
  expect((await resolve(9000)).status).toBe(400)
})

test('Finder playback: fallback stays within the title and Casa, rechecking viewers and the device on each retry', async () => {
  const { api, act, deviceToken, id } = await pairedDevice(useFixture())
  sources(
    { ...direct, household: 'other' },
    { ...direct, film: 'tt0000002' },
    { ...direct, url: 'http://unsafe.example' },
    direct,
    { ...direct, quality: 720, url: 'https://media.example/backup.mp4' },
  )
  const resolve = (changes: object = {}) =>
    api('resolver', deviceToken, { ...playback, ...changes })
  for (const quality of [
    null,
    '720',
    0,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect((await resolve({ quality })).status).toBe(400)
  }
  expect((await resolve({ quality: 1080 })).status).toBe(404)
  expect(await (await resolve({ quality: 720 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 1,
  })
  const filtered = await resolve({ quality: 720, sources: true })
  expect(await filtered.json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 1,
    sources: [1],
  })
  const first = await resolve()
  expect(first.status).toBe(200)
  expect(first.headers.get('cache-control')).toContain('no-store')
  expect(await first.json()).toEqual({ url: direct.url, next: 2 })
  expect(await (await resolve({ sources: true, from: 2 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 3,
    sources: [2, 3],
  })
  expect(await (await resolve({ from: 2 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 3,
  })
  expect((await resolve({ from: 3 })).status).toBe(404)
  expect(
    (await resolve({ attendees: ['bruno', 'vera'], unlocked: true })).status,
  ).toBe(400)
  expect((await resolve({ household: 'other' })).status).toBe(401)
  await act('', tvOwner, tvOrigin, id)
  expect((await resolve({ from: 2 })).status).toBe(401)
})

test('Finder playback: a same-origin personal session resolves only its own profile and the requested episode', async () => {
  const target = { ...playback, season: 1, episode: 2 }
  const { post } = personalPlayback(useFixture(), target)
  const url = 'https://media.example/s01e02.mp4'
  sources(direct, { ...direct, season: 1, episode: 2, url })
  const resolve = (owner = tvOwner, origin = tvOrigin, attendees = ['bruno']) =>
    post('resolver', { attendees }, { origin }, owner)
  expect(await (await resolve()).json()).toEqual({ url, next: 1 })
  expect((await resolve(tvOwner, 'https://other.example')).status).toBe(403)
  expect(
    (await resolve({ ...tvOwner, person: 'vera' }, tvOrigin, ['vera'])).status,
  ).toBe(401)
  expect((await resolve(tvOwner, tvOrigin, ['iara'])).status).toBe(401)
})

test('Finder playback: a TV saves pause and completion for every viewer in either order', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9000102'
  const position = async (attendees: string[], update = {}) =>
    (await api('posicao', deviceToken, { film, attendees, ...update })).json()
  const group = ['bruno', 'iara']
  await position(['bruno'], { position: 500, revisions: [0] })
  expect(await position(group)).toMatchObject(point(500, 1, 0))
  expect(await position([...group].reverse())).toMatchObject(point(0, 0, 1))
  await position([...group].reverse(), { position: 7500, revisions: [0, 1] })
  for (const viewer of group)
    expect(await position([viewer])).toMatchObject({ position: 7500 })
  await position(group, { position: 0, revisions: [2, 1] })
  for (const viewer of group)
    expect(await position([viewer])).toMatchObject({ position: 0 })
})

test('personal playback rejects a delayed pause after completion', async () => {
  const film = 'tt9000301'
  const { post } = personalPlayback(useFixture(), { household: tvCasa, film })
  sources({ ...direct, film })
  const position = { person: 'bruno', position: 0, revisions: [0] }
  expect((await post('posicao', position)).ok).toBe(true)
  const report = { viewers: [{ person: 'bruno' }] }
  expect((await post('assistida', report)).ok).toBe(true)
  const pause = { ...position, position: 15000 }
  expect((await post('posicao', pause)).status).toBe(400)
})

test('Finder playback: only the signed-in member can report their own viewing and position', async () => {
  const film = 'tt9000102'
  const target = { household: tvCasa, film }
  const { post, engine } = personalPlayback(useFixture(), target)
  await setFinderPin(engine, 'bruno', '0123')
  sources({ ...direct, film })
  const position = { person: 'bruno', position: 15000, revisions: [0] }
  const report = { viewers: [{ person: 'bruno' }] }
  const origin = 'https://other.example'
  const authorization = 'Bearer invalid'
  expect((await post('posicao', position, { origin })).status).toBe(403)
  expect((await post('assistida', report, { authorization })).status).toBe(401)
  const forged = { ...position, person: 'iara' }
  const viewers = [...report.viewers, { person: 'iara' }]
  const other = { ...report, household: 'other' }
  expect((await post('posicao', forged)).ok).toBe(false)
  expect((await post('assistida', { viewers })).ok).toBe(false)
  expect((await post('assistida', other)).ok).toBe(false)
  const saved = { film, position: 15000, revisions: [1] }
  const read = async () => (await post('posicao', { person: 'bruno' })).json()
  expect(await (await post('posicao', position)).json()).toEqual(saved)
  expect((await post('posicao', position)).ok).toBe(false)
  expect(await read()).toEqual(saved)
  const watched = await post('assistida', report)
  expect(await watched.json()).toEqual({ film, watched: '2026-11-20' })
  expect((await post('assistida', report)).ok).toBe(true)
  expect(await read()).toEqual(saved)
})

test('Finder playback: an ambiguous episode number cannot mark either episode', async () => {
  const { report } = ambiguousEpisode(useFixture())
  expect((await report()).ok).toBe(false)
})

test('Finder playback: retrying an episode marks only that episode for the signed-in viewer', async () => {
  const { report, engine, target } = episodeReport(useFixture())
  const film = 'tt9000102'
  const access = { household: tvCasa }
  const session = { owner: 'bruno' }
  const paused = await engine.run(
    tvPosition(access, ['bruno'], film, 18000, [0]),
    session,
  )
  expect(paused.output).toEqual({ film, position: 18000, revisions: [1] })
  expect((await report({ viewers: [{ person: 'iara' }] })).ok).toBe(false)
  expect((await report({ season: 1 })).ok).toBe(false)
  expect((await report({}, { ...tvOwner, person: 'vera' })).ok).toBe(false)
  expect((await report()).ok).toBe(true)
  expect((await report()).ok).toBe(true)
  const resumed = await engine.run(tvPosition(access, ['bruno'], film), session)
  expect(resumed.output).toEqual(paused.output)
  const read = await engine.run(progress({ person: 'bruno' }))
  expect(read.output).toMatchObject({
    finished: expect.arrayContaining([
      expect.objectContaining({
        show: target.film,
        watched: 1,
        date: '2026-11-20',
        last: expect.objectContaining({ episode: 'tt9050733' }),
      }),
    ]),
  })
})

test('Finder playback: only verified Premiumize files resolve, skipping links that expose the service key', async () => {
  const { api, deviceToken, engine, provider, key, link } =
    await premiumizePlayback(useFixture())
  const resolved = await api('resolver', deviceToken, playback)
  expect(await resolved.json()).toEqual({ url: link, next: 5 })
  provider.mockRejectedValue(new Error(key))
  expect(await (await api('resolver', deviceToken, playback)).json()).toEqual({
    error: 'no_source',
  })
  const pin = (value: string | null) => setFinderPin(engine, 'iara', value)
  provider.mockImplementationOnce(async () => {
    await pin('0042')
    return new Response(null, { status: 503 })
  })
  expect((await api('resolver', deviceToken, playback)).status).toBe(403)
  expect((await api('perfis', deviceToken)).ok).toBe(true)
  await pin(null)
  provider.mockImplementationOnce(async () => {
    await removeIara(engine)
    return Response.json({
      status: 'success',
      content: [{ id: 'unsafe', type: 'file', link }],
    })
  })
  const stale = await api('resolver', deviceToken, playback)
  expect(stale.status).toBe(400)
  expect(await stale.json()).toEqual({ error: 'invalid_request' })
})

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

test('Finder playback: after completion the series page skips a Casa without an authorized source', async () => {
  const { film, household } = await seriesWithTwoHouses(useFixture())
  expect(await appFilmPage(film, tvOwner)).toMatchObject({
    viewer: { episodePlayback: { households: { '2:1': household } } },
  })
})

test('Finder playback: episode checkpoints bind the canonical ID to the authorized viewer and ordinals', async () => {
  const { post } = episodeReport(useFixture())
  const read = { person: 'bruno', episodeId: 'tt9050733' }
  const pause = { ...read, position: 23000, revisions: [0] }
  const send = (data: object) => post('posicao', data)
  const current = async () => (await send(read)).json()
  for (const change of [
    { episodeId: 'tt9050731' },
    { person: 'iara' },
    { episodeId: undefined },
    { attendees: ['bruno', 'iara'] },
  ])
    expect((await send({ ...pause, ...change })).ok).toBe(false)
  const previous = crypto.randomUUID()
  expect((await send({ ...pause, checkpoint: previous })).ok).toBe(true)
  expect((await send({ ...pause, previous: crypto.randomUUID() })).ok).toBe(
    false,
  )
  expect(await current()).toMatchObject(point(23000, 1))
  expect((await send(pause)).ok).toBe(false)
  const other = { ...pause, position: 7000, revisions: [1] }
  expect((await send(other)).ok).toBe(true)
  expect((await send({ ...pause, previous })).status).toBe(400)
  expect(await current()).toMatchObject(point(7000, 2))
})

test.each([true, false])(
  'personal completion checks Trakt consent once across replay (consent %s)',
  async (consent) => {
    const { sample, accessToken } = recordedEpisode(useFixture(), consent)
    for (const [revision, done] of [true, false, true].entries()) {
      const reply = await sample(revision, done)
      expect(await reply.json()).toEqual({
        film: 'tt9050701',
        position: 0,
        revisions: [revision + 1],
      })
    }
    expect(accessToken).toHaveBeenCalledTimes(1)
    expect(accessToken).toHaveBeenCalledWith('bruno', expect.anything())
  },
)

test('Finder casting offers the same safe episodes on phone and web and skips another Casa for Next', async () => {
  const f = useFixture()
  const { api, deviceToken } = await pairedDevice(f)
  const { post } = personalPlayback(f)
  const film = 'tt9050703'
  const first = { film, season: 1, episode: 1 }
  const target = { household: tvCasa, attendees: ['bruno'] }
  sources(
    { ...direct, ...first },
    { ...direct, ...first, episode: 2, household: 'other' },
    { ...direct, ...first, season: 2 },
  )
  const phone = (attendees: string[]) =>
    api('transmitir', deviceToken, { ...target, attendees })
  const nextEpisode = {
    episode: 'tt9050733',
    season: 2,
    number: 1,
    code: 'T2E1',
    title: 'Linha Nova',
  }
  for (const response of [
    await phone(['bruno']),
    await post('transmitir', target),
  ]) {
    const titles = (await response.json()) as unknown[]
    expect(titles).toHaveLength(2)
    expect(titles[1]).toEqual({
      film,
      title: 'Estação Norte',
      item: nextEpisode,
    })
  }
  expect((await phone(['vera'])).ok).toBe(false)
  const body = { ...target, ...first, episodeId: 'tt9050731', successor: true }
  const resolved = await api('resolver', deviceToken, body)
  expect(await resolved.json()).toEqual({
    url: direct.url,
    next: 1,
    nextEpisode,
  })
})

test('offline playback requires a current device and membership and validates the viewing', async () => {
  const { send, read, signOut } = await offlinePlayback(useFixture())
  expect((await send({})).status).toBe(200)
  expect((await send({})).status).toBe(200)
  for (const change of [
    { day: '2026-11-21' },
    { day: '2026-13-12' },
    { id: 'broken' },
    { membership: 'removed' },
    { person: 'vera' },
    { episodeId: 'tt9050712' },
    { rating: 9 },
  ])
    expect((await send(change)).status).toBe(400)
  expect(await read()).toMatchObject(point(2480, 1))
  expect((await signOut()).ok).toBe(true)
  expect((await send({})).status).toBe(401)
})

function stubRealDebrid(key: string) {
  const calls: string[] = []
  const account = { valid: false }
  let ready = false
  let selected = ''
  let addonHeaders: HeadersInit | undefined
  const provider = async (input: string, init: RequestInit) => {
    const url = new URL(input)
    calls.push(url.pathname)
    expect(url.href).not.toContain(key)
    if (url.host === 'torrentio.strem.fun') {
      addonHeaders = init.headers
      return Response.json({
        streams: [
          { name: 'Torrentio 1080p', infoHash: 'a'.repeat(40), fileIdx: 1 },
        ],
      })
    }
    expect(url.host).toBe('api.real-debrid.com')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    if (url.pathname.endsWith('/user'))
      return account.valid
        ? Response.json({ type: 'premium' })
        : new Response(null, { status: 401 })
    if (url.pathname.endsWith('/addMagnet')) return Response.json({ id: 'ABC' })
    if (url.pathname.endsWith('/info/ABC'))
      return Response.json({
        status: ready ? 'downloaded' : 'waiting_files_selection',
        files: [
          { id: 3, path: '/sample.mp4', selected: 0 },
          { id: 7, path: '/film.mp4', selected: ready ? 1 : 0 },
        ],
        links: ['https://real-debrid.com/d/FILE'],
      })
    if (url.pathname.endsWith('/selectFiles/ABC')) {
      selected = (init.body as URLSearchParams).toString()
      ready = true
      return new Response(null, { status: 204 })
    }
    expect(url.pathname).toContain('unrestrict/link')
    expect((init.body as URLSearchParams).get('remote')).toBe('0')
    return Response.json({ download: 'https://cdn.example/movie.mp4' })
  }
  vi.stubGlobal('fetch', provider)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return {
    calls,
    account,
    selected: () => selected,
    addonHeaders: () => addonHeaders,
  }
}

test('Finder validates the Casa key before enabling Torrentio and keeps the bearer off the addon and the player', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'private-real-debrid-fixture'
  const { household } = playback
  const film = 'tt9000102'
  await saveDebrid(engine, 'real-debrid', key)
  const request = { household, film, attendees: ['bruno'] }
  const verify = () => post('verificar', { household, enabled: true })
  const resolve = () => post('resolver', request)
  const { calls, account, selected, addonHeaders } = stubRealDebrid(key)
  expect((await resolve()).status).toBe(422)
  expect(await (await verify()).json()).toEqual({ status: 'invalid_key' })
  account.valid = true
  expect(await (await verify()).json()).toEqual({ status: 'valid' })
  expect(await (await resolve()).json()).toEqual({
    url: 'https://cdn.example/movie.mp4',
    manualFallback: true,
    next: 1,
  })
  expect(selected()).toBe('files=7')
  expect(addonHeaders()).toBeUndefined()
  expect(calls).toContain('/lite/stream/movie/' + film + '.json')
  expect((await resolve()).status).toBe(200)
  expect(calls.filter((path) => path.endsWith('/addMagnet'))).toHaveLength(1)
  const linked = await engine.run(pairTv(household), { owner: 'bruno' })
  if (linked.exitCode !== 0) throw new Error('pairing')
  const bearer = linked.output.deviceToken
  const deviceRequest = (action: string) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/' + action, {
        method: action === 'resolver' ? 'POST' : 'GET',
        headers: { authorization: 'Bearer ' + bearer },
        body: action === 'resolver' ? JSON.stringify(request) : undefined,
      }),
      action,
      engine,
      tvPairing(),
      tvOrigin,
    )
  expect((await deviceRequest('debrid')).status).toBe(403)
  expect((await deviceRequest('resolver')).status).toBe(200)
  const episode = { ...request, film: 'tt9050701', season: 1, episode: 2 }
  expect((await post('resolver', { ...episode, episode: 999 })).status).toBe(
    400,
  )
  expect((await post('resolver', episode)).status).toBe(200)
  expect(calls).toContain('/lite/stream/series/tt9050701:1:2.json')
  expect((await post('verificar', { household, enabled: false })).ok).toBe(true)
  expect((await deviceRequest('resolver')).status).toBe(422)
  expect((await verify()).ok).toBe(true)
  await saveDebrid(engine, 'real-debrid', 'another-fixture')
  expect((await resolve()).status).toBe(422)
})

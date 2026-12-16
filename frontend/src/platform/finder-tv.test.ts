import { describe, expect, test, onTestFinished } from 'vite-plus/test'
import {
  makeEngine,
  computePredictions,
  recommendSession,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  tvOrigin,
  tvCasa,
  tvOwner,
  householdRequests,
  tvPairingSetup,
  pairedDevice,
  pairedEpisodes,
  protectedPair,
  groupEpisode,
  episodeResolver,
  saveDebrid,
  point,
} from '../../test/finder'
import { galleryPage } from './people'
import { tvPairing, tvRequest } from './households'
import { loginBack } from '#/content/paths'

describe('Finder shared Casa login', () => {
  const password = 'uma senha da fixture'
  const saved = '/casas/casa-do-bruno?feito=acesso'

  test('a Dono can reset Casa credentials while shared sign-in is throttled on the same IP', async () => {
    const post = householdRequests(useFixture(), '192.0.2.1')
    expect(await post('salvar', password)).toBe(saved)
    for (let i = 0; i < 10; i++)
      expect(await post('entrar', 'senha incorreta')).toBe(
        '/perfis?erro=entrada',
      )
    expect(await post('entrar', password)).toBe('/perfis?erro=limite')
    const replacement = 'outra senha da fixture'
    expect(await post('salvar', replacement)).toBe(saved)
    expect(await post('entrar', replacement)).toBe('/perfis?erro=limite')
    expect(await post('entrar', replacement, '192.0.2.2')).toBe('/perfis')
  })

  test('successful Casa sign-ins do not consume the failed login allowance', async () => {
    const post = householdRequests(useFixture(), '192.0.2.3')
    expect(await post('salvar', password)).toBe(saved)
    for (let i = 0; i < 11; i++)
      expect(await post('entrar', password)).toBe('/perfis')
  })
})

test('Finder TV: only a same-origin Dono member approves a code, only the polling secret collects it, once', async () => {
  const fixture = useFixture()
  const { engine, api, start, act } = tvPairingSetup(fixture)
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
  expect(answers).toContainEqual({ to: '/casas/' + tvCasa + '?feito=tv' })
  const { deviceToken, id } = (await (
    await api('token', pollToken)
  ).json()) as { deviceToken: string; id: string }
  expect((await api('token', pollToken)).status).toBe(410)
  expect((await api('perfis')).status).toBe(401)
  expect((await api('perfis', pollToken)).status).toBe(401)
  expect(await (await api('debrid', deviceToken)).json()).toEqual({
    debrid: null,
  })
  const key = 'fake-debrid-key-for-tests'
  await saveDebrid(engine, 'torbox', key)
  expect(await (await api('debrid', deviceToken)).json()).toEqual({
    debrid: { service: 'torbox', key },
  })
  const keyless = makeEngine(fixture.vars)
  onTestFinished(keyless.dispose)
  const request = new Request(tvOrigin + '/api/tv/debrid', {
    headers: { Authorization: 'Bearer ' + deviceToken },
  })
  expect(
    (await tvRequest(request, 'debrid', keyless, tvPairing(), tvOrigin)).status,
  ).toBe(503)
  const profiles = await api('perfis', deviceToken)
  expect(profiles.headers.get('cache-control')).toContain('no-store')
  expect(await profiles.json()).toMatchObject({ household: tvCasa })
  expect(await act('', tvOwner, tvOrigin, id)).toEqual({
    to: '/casas/' + tvCasa + '?feito=desconectada',
  })
  expect((await api('perfis', deviceToken)).status).toBe(401)
  expect((await api('debrid', deviceToken)).status).toBe(401)
})

test('Finder TV: an expired code cannot be approved or exchanged', async () => {
  const { api, start, act, expire } = tvPairingSetup(useFixture())
  const { code, pollToken } = await start()
  expire()
  expect(await act(code)).toEqual({ to: '/tv?erro=codigo' })
  expect((await api('token', pollToken)).status).toBe(410)
})

test('Finder discovery matches Explorar for genres, exclusions and empty results', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  for (const filters of [
    {
      genero: 'Drama,Comedy',
      'sem-genero': 'Horror',
      visto: 'sim',
      ordem: 'nota',
    },
    { tipo: 'serie', q: 'Vila Serena' },
    { q: 'zzzzzz' },
  ] as const) {
    const page = await galleryPage(engine, 'bruno', filters)
    expect(page).not.toBeNull()
    const response = await explore(filters)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      films: page!.films.map(({ id }) => ({ id })),
      total: page!.total,
    })
  }
})

test('Finder discovery offers gallery filters and credit lookup', async () => {
  const { api, deviceToken, explore } = await pairedDevice(useFixture())
  const menu = (await (await explore({})).json()) as {
    groups: { key: string; options: { label: string }[] }[]
  }
  const keys = menu.groups.map((group) => group.key)
  const expected = [
    'genero clima decada servico pais idioma premio curadoria tag com',
    'saga compositor estudio ordem nota votos classificacao visto lista',
    'maior_nota ano tipo oferta',
  ]
    .join(' ')
    .split(' ')
  expect(keys).toEqual(expect.arrayContaining(expected))
  const labels = (key: string) =>
    menu.groups.find((g) => g.key === key)?.options.map((o) => o.label)
  expect(labels('nota')).toEqual(expect.arrayContaining(['9', '9,5']))
  expect(labels('votos')).toContain('50.000')
  expect(menu.groups.find((g) => g.key === 'genero')?.options).toContainEqual({
    label: 'Drama',
    value: 'Drama',
  })
  const names = await api('explorar', deviceToken, {
    person: 'bruno',
    field: 'com',
    query: 'Helena',
  })
  expect(await names.json()).toMatchObject({
    options: expect.arrayContaining([
      expect.objectContaining({ label: 'Helena Prado' }),
    ]),
  })
})

test('Finder discovery warns when streaming is unavailable and never counts unfiltered titles', async () => {
  const { explore } = await pairedDevice(useFixture())
  for (const grupo of ['', 'iara']) {
    expect(await (await explore({ grupo, servico: '8' })).json()).toMatchObject(
      {
        total: null,
        warnings: expect.arrayContaining([
          expect.stringContaining('filtro de streaming não vale'),
        ]),
      },
    )
  }
})

test('Finder discovery reports the provisional prediction order', async () => {
  const { engine, explore } = await pairedDevice(useFixture(), {
    predictions: () => {},
  })
  const read = async () => (await explore({ ordem: 'prevista' })).json()
  expect(await read()).toMatchObject({ computing: true })
  expect(
    (await engine.run(computePredictions({ person: 'bruno' }))).exitCode,
  ).toBe(0)
  expect(await read()).not.toHaveProperty('computing')
})

test('Finder discovery ranks groups like a new Session', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  for (const thresholds of [
    {},
    { minRating: 9 },
    { minRating: 9.5 },
    { minVotes: 50000 },
    { unseen: false },
    { filters: { include: { genres: ['Drama'] } } },
  ]) {
    const group = await engine.run(
      recommendSession({
        attendees: ['bruno', 'iara'],
        household: tvCasa,
        ...thresholds,
      }),
      { owner: 'bruno' },
    )
    if (group.exitCode !== 0) throw new Error(group.output.error.message)
    const page = await (
      await explore({
        grupo: 'iara',
        genero: thresholds.filters?.include.genres.join(','),
        visto: thresholds.unseen === false ? 'todos' : undefined,
        nota: thresholds.minRating,
        votos: thresholds.minVotes,
      })
    ).json()
    expect(page).toMatchObject({
      films: group.output.films.map(({ id }) => ({ id })),
    })
  }
})

test('Finder discovery restricts attendees to paired profiles', async () => {
  const { api, explore } = await pairedDevice(useFixture())
  expect((await explore({ grupo: 'iara,iara' })).status).toBe(400)
  expect((await explore({ grupo: 'bruno' })).status).toBe(400)
  expect((await explore({ grupo: 'vera' })).status).toBe(400)
  expect((await explore({}, 'vera')).status).toBe(400)
  expect(
    (await api('explorar', 'invalid', { person: 'bruno', filters: {} })).status,
  ).toBe(401)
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

test('Finder discovery checks each profile proof on every filter and lookup', async () => {
  const { api, protect, partial, complete } = await protectedPair(useFixture())
  const group = { person: 'bruno', filters: { grupo: 'iara', genero: 'Drama' } }
  const individual = {
    person: 'iara',
    filters: { visto: 'sim', ordem: 'prevista' },
  }
  const lookup = { person: 'iara', field: 'com', query: 'Helena' }
  expect(
    (await api('explorar', partial, { person: 'bruno', filters: {} })).status,
  ).toBe(200)
  const both = await complete('0456')
  for (const body of [group, individual, lookup]) {
    expect((await api('explorar', partial, body)).status).toBe(403)
    expect((await api('explorar', both, body)).status).toBe(200)
  }
  await protect('iara', '9876')
  for (const body of [group, individual, lookup])
    expect((await api('explorar', both, body)).status).toBe(403)
  expect((await api('perfis', both)).status).toBe(200)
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

test('Casa administration returns only to the personal Conta and PIN destinations', () => {
  expect(loginBack('/meu-gosto/conta')).toBe('/meu-gosto/conta')
  expect(loginBack('/meu-gosto/audio#pin')).toBe('/meu-gosto/audio#pin')
  expect(loginBack('/meu-gosto/conta?voltar=//bad')).toBeUndefined()
})

test('Finder TV: the resolver offers only the next authorized episode across seasons', async () => {
  const { resolve, first, last } = await episodeResolver(useFixture())
  expect(await resolve(first)).toMatchObject({
    nextEpisode: { episode: 'tt9050714', code: 'T2E2' },
  })
  expect(await resolve(last)).not.toHaveProperty('nextEpisode')
})

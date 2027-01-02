import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { expect, onTestFinished, vi } from 'vite-plus/test'
import {
  type DebridService,
  type TraktConnection,
  type Engine,
  acceptPlaybackTerms,
  PLAYBACK_TERMS,
  setHouseholdPlayback,
  tvPosition,
  progress,
  createHousehold,
  addHouseholdMember,
  setHouseholdLogin,
  setHouseholdDebrid,
  removeHouseholdMember,
  makeEngine,
  setProfilePin,
  recommendSession,
  recordFeedback,
  type RunOptions,
} from '@filmes/engine'
import { ROOT, type Fixture } from '../../packages/engine/test/fixture.ts'
import { cookiesOf } from './cookies.ts'
import { signedInAs } from './signed-in.ts'
import { signedUp } from '../../packages/engine/test/consent.ts'
import { asAdmin } from '../../packages/engine/test/data/accounts.ts'
import {
  aggregates,
  forgetPlaybackAggregates,
} from '../server/playback-aggregates'
import * as engines from '#/platform/engine'
import * as owners from '#/platform/owners'
import {
  serveHouseholdLogin,
  tvAction,
  tvConfirmAction,
  tvPairing,
  tvRequest,
} from '#/platform/households'

// Finder TV (#1810): the pairing exchange and the device API, on the
// fixture's Casa do Bruno.
export const tvOrigin = 'https://finder.example'
export const tvCasa = 'casa-do-bruno'
export const tvOwner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

/** The auth.sqlite whose key signs her links, in the fixture's folder. */
export function linkKeys(fixture: Fixture) {
  vi.stubEnv('AUTH_DATABASE_PATH', fixture.root + '/auth.sqlite')
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  return fixture
}

export function householdRequests(fixture: Fixture, ip: string) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  const confirmed = vi.spyOn(owners, 'confirmation').mockReturnValue(null)
  const signOut = signedInAs(null)
  onTestFinished(() => {
    app.mockRestore()
    confirmed.mockRestore()
    signOut()
    vi.unstubAllEnvs()
  })
  return async (action: 'salvar' | 'entrar', senha: string, client = ip) => {
    signedInAs(action === 'salvar' ? tvOwner : null)
    const request = new Request(tvOrigin + '/api/casa/' + action, {
      method: 'POST',
      headers: { origin: tvOrigin, 'x-forwarded-for': client },
      body: new URLSearchParams({
        casa: tvCasa,
        identificador: 'sala-bruno',
        senha,
      }),
    })
    const response = await serveHouseholdLogin(request, action)
    expect(response.status).toBe(303)
    return response.headers.get('location')
  }
}

function tvEngine(
  fixture: Fixture,
  options?: Parameters<typeof makeEngine>[1],
) {
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
    },
    options,
  )
  onTestFinished(engine.dispose)
  return engine
}

function approvalRequest(
  engine: ReturnType<typeof makeEngine>,
  pairing: ReturnType<typeof tvPairing>,
) {
  return (
    code: string,
    device: string,
    owner: typeof tvOwner | null = tvOwner,
    bearer?: string,
    personal?: string,
    keeper = false,
  ) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/aprovar', {
        method: 'POST',
        headers: {
          origin: tvOrigin,
          ...(bearer && { authorization: 'Bearer ' + bearer }),
        },
        body: new URLSearchParams({
          code,
          device,
          household: tvCasa,
          ...(personal && { personal }),
          ...(keeper && { keeper: 'sim' }),
        }),
      }),
      'aprovar',
      engine,
      pairing,
      tvOrigin,
      owner,
    )
}

function deviceApi(
  engine: ReturnType<typeof makeEngine>,
  pairing: ReturnType<typeof tvPairing>,
) {
  return (
    action: string,
    token?: string,
    body?: object,
    delivery = false,
    network?: string,
  ) => {
    const req = new Request(tvOrigin + '/api/tv/' + action, {
      method: action === 'perfis' || action === 'debrid' ? 'GET' : 'POST',
      headers: {
        ...(body instanceof FormData
          ? {}
          : { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(delivery && { 'x-finder-delivery': '1' }),
        ...(network && { 'x-forwarded-for': network }),
      },
      ...(body && {
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
    })
    // As the site runs a device: on the links' engine.
    return tvRequest(
      req,
      action,
      engines.asSessionLink(engine),
      pairing,
      tvOrigin,
    )
  }
}

export function tvPairingSetup(
  fixture: Fixture,
  options?: Parameters<typeof makeEngine>[1],
) {
  const engine = tvEngine(fixture, options)
  let now = 0
  /** One server over the engine, with a pairing exchange of its own. */
  const server = () => {
    const pairing = tvPairing(() => now)
    onTestFinished(pairing.close)
    const api = deviceApi(engine, pairing)
    const start = async () => {
      const response = await api('codigo')
      expect(response.headers.get('cache-control')).toContain('no-store')
      return (await response.json()) as {
        code: string
        pollToken: string
        qrSvg: string
        url: string
      }
    }
    const act = (
      code: string,
      user: typeof tvOwner | null = tvOwner,
      from = tvOrigin,
      device?: string,
    ) => {
      const headers = new Headers({ origin: from })
      const data = { household: tvCasa }
      return device
        ? tvAction(
            { headers, data: { ...data, device } },
            user,
            tvOrigin,
            engine,
          )
        : tvConfirmAction(
            { headers, data: { ...data, code } },
            user,
            tvOrigin,
            engine,
            pairing,
          )
    }
    return { pairing, api, start, act }
  }
  const { pairing, api, start, act } = server()
  return {
    engine,
    server,
    api,
    start,
    act,
    approveSelf: pairing.admin.approveSelf,
    approve: approvalRequest(engine, pairing),
    async pair(this: void) {
      const { code, pollToken } = await start()
      await act(code)
      const reply = await api('token', pollToken)
      expect(reply.status).toBe(200)
      return (await reply.json()) as { deviceToken: string; id: string }
    },
    expire: () => {
      now += 600_001
    },
    pairing,
    advance: (ms: number) => {
      now += ms
    },
  }
}

export async function pairedDevice(
  fixture: Fixture,
  options?: Parameters<typeof makeEngine>[1],
) {
  const { engine, api, pair, act } = tvPairingSetup(fixture, options)
  const { deviceToken, id } = await pair()
  const explore = (filters: object, person = 'bruno') =>
    api('explorar', deviceToken, { person, filters })
  return { engine, api, act, id, deviceToken, explore }
}

export const playback = {
  household: tvCasa,
  attendees: ['bruno', 'iara'],
  film: 'tt0000001',
}
export const direct = {
  household: tvCasa,
  film: playback.film,
  url: 'https://media.example/film.mp4',
}
/** The recorded answers, IntroDB's among them (`server/introdb.ts`). */
const RECORDINGS = fileURLToPath(
  new URL('../../tests/fixture/gravacoes', import.meta.url),
)
export function sources(...entries: object[]) {
  vi.stubEnv('FILMES_PLAYBACK_SOURCES', JSON.stringify(entries))
  // Episode playback asks IntroDB for the markers: never the network here.
  vi.stubEnv('FILMES_GRAVACOES', RECORDINGS)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
}

export function personalPlayback(
  fixture: Fixture,
  target: object = {},
  options?: Parameters<typeof makeEngine>[1],
) {
  const engine = tvEngine(fixture, options)
  const post = (
    action: string,
    data: object,
    headers: Record<string, string> = {},
    owner = tvOwner,
  ) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/' + action, {
        method: 'POST',
        headers: { origin: tvOrigin, ...headers },
        body: JSON.stringify({ ...target, ...data }),
      }),
      action,
      engine,
      tvPairing(),
      tvOrigin,
      owner,
    )
  return { post, engine }
}

export function episodeReport(fixture: Fixture) {
  const target = { household: tvCasa, film: 'tt9050703', season: 2, episode: 1 }
  const { post, engine } = personalPlayback(fixture, target)
  sources({ ...direct, ...target })
  const report = (changes: object = {}, owner = tvOwner) =>
    post(
      'assistida',
      { viewers: [{ person: owner.person }], ...changes },
      {},
      owner,
    )
  return { post, report, engine, target }
}

function premiumizeFixture(key: string, link: string) {
  const provider = vi.fn<(input: URL, init: RequestInit) => Promise<Response>>(
    async (input, init) => {
      if (
        input.href !== 'https://www.premiumize.me/api/folder/list?id=folder' ||
        init.redirect !== 'error' ||
        new Headers(init.headers).get('authorization') !== 'Bearer ' + key
      )
        return new Response(null, { status: 401 })
      return Response.json({
        status: 'success',
        content: [
          {
            type: 'file',
            id: 'unsafe',
            link: 'https://cdn.example/%70rivate-fixture-key',
          },
          { type: 'file', id: 'approved', link },
        ],
        message: key,
      })
    },
  )
  vi.stubGlobal('fetch', provider)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return provider
}

export async function protectedPair(fixture: Fixture) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  const protect = async (person: string, pin: string) => {
    expect(
      (await engine.run(setProfilePin(person, pin), { owner: 'bruno' }))
        .exitCode,
    ).toBe(0)
  }
  const unlock = async (person: string, pin: string) => {
    const reply = await api('desbloquear', deviceToken, { person, pin })
    expect(reply.status).toBe(200)
    return ((await reply.json()) as { unlock: string }).unlock
  }
  await protect('bruno', '0123')
  await protect('iara', '0456')
  const partial = deviceToken + '.' + (await unlock('bruno', '0123'))
  const complete = async (pin: string) =>
    partial + '.' + (await unlock('iara', pin))
  return { api, engine, protect, partial, complete }
}

/** A Session of the Casa's Bruno and Iara, contada: she loved the film and
 * he did not. */
export async function toldSession(engine: Engine, as: RunOptions) {
  const made = await engine.run(
    recommendSession({
      count: 5,
      attendees: ['bruno', 'iara'],
      household: tvCasa,
    }),
    as,
  )
  if (made.exitCode !== 0) throw new Error('no session')
  const told = await engine.run(
    recordFeedback({
      session: made.output.session.id,
      film: 'Pequenos Milagres',
      ratings: ['bruno=1', 'iara=5'],
    }),
    as,
  )
  expect(told.exitCode).toBe(0)
}

export function recordedEpisode(fixture: Fixture, consent: boolean) {
  const accessToken = vi.fn<TraktConnection['accessToken']>(async () =>
    consent ? 'fixture-token' : null,
  )
  const vars = {
    ...fixture.vars,
    FILMES_HOJE: '2026-11-21',
    FILMES_GRAVACOES: ROOT + '/tests/fixture/gravacoes',
  }
  const target = { household: tvCasa, film: 'tt9050701', season: 2, episode: 1 }
  sources({ ...direct, ...target })
  const { post } = personalPlayback({ ...fixture, vars }, target, {
    trakt: { clientId: 'fixture', accessToken },
  })
  const sample = (revision: number, completed: boolean) =>
    post('posicao', {
      person: 'bruno',
      episodeId: 'tt9050713',
      position: 0,
      completed,
      revisions: [revision],
    })
  return { sample, accessToken }
}

function unavailableEpisodes(film: string) {
  const next = { ...direct, film, season: 2, episode: 1 }
  return [
    { ...next, url: 'http://unsafe.example/episode' },
    {
      ...next,
      service: 'premiumize',
      verifiedCrossNetwork: true,
      folder: 'folder',
      file: 'file',
    },
    { ...next, household: 'other' },
  ]
}

export async function seriesWithTwoHouses(fixture: Fixture) {
  const owner = { owner: tvOwner.person }
  const { household } = await fixture.ok(
    createHousehold({ name: 'Sala' }),
    undefined,
    owner,
  )
  // A Casa that plays (#2610), as the fixture's.
  await fixture.ok(
    setHouseholdPlayback({ household, enabled: true }),
    undefined,
    await asAdmin(fixture),
  )
  const film = 'tt9050701'
  const first = { season: 1, number: 2, episode: 'tt9050712', completed: true }
  await fixture.ok(
    tvPosition({ household: tvCasa }, [tvOwner.person], film, 0, [0], first),
    undefined,
    owner,
  )
  householdRequests(fixture, '127.0.0.1')
  sources(...unavailableEpisodes(film), {
    ...direct,
    household,
    film,
    season: 2,
    episode: 1,
  })
  return { film, household }
}

export async function premiumizePlayback(fixture: Fixture) {
  const { api, deviceToken, engine } = await pairedDevice(fixture)
  const key = 'private-fixture-key'
  await saveDebrid(engine, 'premiumize', key)
  const file = {
    household: tvCasa,
    film: playback.film,
    service: 'premiumize',
    folder: 'folder',
    file: 'approved',
    verifiedCrossNetwork: true,
  }
  sources(
    { ...file, service: 'torbox', url: direct.url },
    { ...file, verifiedCrossNetwork: false },
    { ...file, file: 'unsafe' },
    { ...direct, url: 'https://cdn.example/%2570rivate-fixture-key' },
    file,
  )
  const link = 'https://cdn.example/authorized.mp4'
  const provider = premiumizeFixture(key, link)
  return { api, deviceToken, engine, provider, key, link }
}

export function phoneResolutions() {
  const low = 'https://media.example/480.mp4'
  sources(
    { ...direct, resolution: 1080 },
    { ...direct, resolution: 360, url: 'http://media.example/unsafe' },
    { ...direct, resolution: 480, url: low },
    { ...direct, resolution: 1080 },
    { ...direct, resolution: 9000 },
    {
      ...direct,
      resolution: 2160,
      service: 'premiumize',
      verifiedCrossNetwork: true,
    },
    { ...direct, resolution: 720, household: 'other' },
  )
  return { low }
}

export async function deviceLogin(fixture: Fixture) {
  const { engine, api, act } = tvPairingSetup(fixture)
  const credentials = {
    identifier: 'sala-bruno',
    password: 'uma senha da fixture',
  }
  await engine.run(
    setHouseholdLogin(tvCasa, credentials.identifier, credentials.password),
    { owner: 'bruno' },
  )
  return { api, act, credentials }
}

export function ambiguousEpisode(fixture: Fixture) {
  const db = new DatabaseSync(fixture.database)
  try {
    db.exec(
      "INSERT INTO episodios VALUES ('tt9999876', 'tt9050703', 2, 1, 'Outra linha', 2017, 30)",
    )
  } finally {
    db.close()
  }
  const { report } = episodeReport(fixture)
  return { report }
}

export async function protectedPositions(fixture: Fixture) {
  const pair = await protectedPair(fixture)
  const { api } = pair
  const film = 'tt9000102'
  const attendees = ['bruno', 'iara']
  const group = (token: string, update = {}) =>
    api('posicao', token, { film, attendees, ...update })
  const read = async (token: string) => {
    const reply = await group(token)
    expect(reply.status).toBe(200)
    return (await reply.json()) as { position: number; revisions: number[] }
  }
  const locked = async (token: string, revisions: number[]) => {
    for (const update of [{}, { position: 500, revisions }]) {
      const reply = await group(token, update)
      expect(reply.status).toBe(403)
      expect(await reply.json()).toEqual({ error: 'locked' })
    }
    expect((await api('perfis', token)).ok).toBe(true)
  }
  return { ...pair, film, read, locked, group }
}

export async function setFinderPin(
  engine: Engine,
  person: string,
  pin: string | null,
) {
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  // Bruno's Conta now answers for the Casa's profiles: it accepted the
  // Termos de reprodução (#2611), as the Casa played before it.
  const terms = acceptPlaybackTerms({
    household: tvCasa,
    person: 'bruno',
    version: PLAYBACK_TERMS.version,
    token: null,
  })
  expect((await engine.run(terms, { owner: 'bruno' })).exitCode).toBe(0)
  const result = await engine.run(setProfilePin(person, pin), {
    owner: 'bruno',
  })
  expect(result.exitCode).toBe(0)
}

export async function removeIara(engine: Engine) {
  const result = await engine.run(
    removeHouseholdMember({ household: tvCasa, person: 'iara' }),
    { owner: 'bruno' },
  )
  expect(result.exitCode).toBe(0)
}

export async function saveDebrid(
  engine: Engine,
  service: DebridService,
  key: string,
) {
  const saved = await engine.run(
    setHouseholdDebrid({ household: tvCasa, service, key }),
    { owner: 'bruno' },
  )
  expect(saved.exitCode).toBe(0)
}

export const credentials = {
  identifier: 'sala-fixture',
  password: 'uma senha da fixture',
}
export async function approvedDevice(fixture: Fixture, shared = false) {
  const { engine, api, pair, approve, expire } = tvPairingSetup(fixture)
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (shared)
    await engine.run(
      setHouseholdLogin(tvCasa, credentials.identifier, credentials.password),
      { owner: 'bruno' },
    )
  const tv = shared
    ? ((await (await api('entrar', undefined, credentials)).json()) as Awaited<
        ReturnType<typeof pair>
      >)
    : await pair()
  const send = (body: object) => api('administrar', tv.deviceToken, body)
  const { code, proof } = (await (await send({ action: 'start' })).json()) as {
    code: string
    proof: string
  }
  expect((await approve(code, tv.id)).status).toBe(303)
  return {
    engine,
    api,
    tv,
    pair,
    expire,
    send,
    proof,
    post: (body: object) => send({ ...body, proof }),
  }
}

export async function pausePassword(send: () => Promise<Response>) {
  const paused = Promise.withResolvers<() => void>()
  const derive = crypto.scrypt
  const spy = vi
    .spyOn(crypto, 'scrypt')
    .mockImplementationOnce((password, salt, length, options, callback) => {
      derive(password, salt, length, options, (error, key) =>
        paused.resolve(() => callback(error, key)),
      )
    })
  syncBuiltinESMExports()
  try {
    const result = send()
    const release = await Promise.race([
      paused.promise,
      result.then(() => {
        throw new Error('Expected password derivation')
      }),
    ])
    return () => {
      release()
      return result
    }
  } finally {
    spy.mockRestore()
    syncBuiltinESMExports()
  }
}

export function withRecordings(fixture: Fixture, recordings = RECORDINGS) {
  return {
    ...fixture,
    vars: {
      ...fixture.vars,
      FILMES_GRAVACOES: recordings,
      FILMES_TMDB_CHAVE: 'chave-de-teste',
    },
  }
}

export async function rejoin(engine: ReturnType<typeof makeEngine>) {
  const member = { household: tvCasa, person: 'bruno' }
  expect(
    (
      await engine.run(addHouseholdMember({ ...member, person: 'vera' }), {
        owner: 'bruno',
      })
    ).exitCode,
  ).toBe(0)
  const vera = { owner: 'vera' }
  expect((await engine.run(removeHouseholdMember(member), vera)).exitCode).toBe(
    0,
  )
  return engine.run(addHouseholdMember(member), vera)
}

export async function administrationDevices(fixture: Fixture) {
  const { engine, api, pair, approve, expire } = tvPairingSetup(fixture)
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  const tv = await pair()
  const phone = await pair()
  await engine.run(setProfilePin('bruno', '0123'), { owner: 'bruno' })
  const { unlock } = (await (
    await api('desbloquear', tv.deviceToken, { person: 'bruno', pin: '0123' })
  ).json()) as { unlock: string }
  const send = (body: object) =>
    api('administrar', tv.deviceToken + '.' + unlock, body)
  const start = async (personal?: string) =>
    (await send({ action: 'start', personal })).json() as Promise<{
      code: string
      proof: string
    }>
  const confirm = (code: string, person = 'bruno') =>
    approve(code, tv.id, tvOwner, undefined, person)
  return { tv, phone, api, send, start, confirm, approve, expire, engine }
}

export async function episodeResolver(fixture: Fixture) {
  const { api, deviceToken } = await pairedDevice(fixture)
  const film = 'tt9050701'
  const first = { ...direct, film, season: 1, episode: 2 }
  const last = { ...direct, film, season: 2, episode: 2 }
  sources(first, ...unavailableEpisodes(film), last)
  const resolve = async (target: typeof first) =>
    (
      await api('resolver', deviceToken, {
        household: tvCasa,
        film,
        season: target.season,
        episode: target.episode,
        attendees: ['bruno'],
        successor: true,
      })
    ).json()
  return { resolve, first, last }
}

async function saveNextPosition(f: Fixture, token: string, show: string) {
  const both = ['iara', 'bruno']
  const next = { episode: 'tt9050714', season: 2, number: 2 }
  const saved = await f.ok(tvPosition(token, both, show, 23000, [0, 0], next))
  const read = tvPosition(token, both, show, undefined, undefined, next)
  return async () => expect(await f.ok(read)).toEqual(saved)
}

export async function offlinePlayback(fixture: Fixture) {
  const { api, deviceToken } = await pairedDevice(fixture)
  const person = 'iara'
  const film = 'tt9000301'
  const day = '2026-09-14'
  const sample = {
    id: crypto.randomUUID(),
    person,
    film,
    day,
    at: Date.parse(day + 'T17:00Z'),
    position: 2480,
  }
  const send = (body: object) =>
    api('sincronizar', deviceToken, { ...sample, ...body })
  const read = async () =>
    (await api('posicao', deviceToken, { person, film })).json()
  const signOut = () => api('sair', deviceToken, {})
  return { send, read, signOut }
}

export async function groupEpisode(fixture: Fixture) {
  const { api, deviceToken } = await pairedDevice(fixture)
  const film = 'tt9050701'
  const target = { film, season: 1, episode: 2 }
  const blocked = unavailableEpisodes(film)
  sources(...blocked, { ...direct, film, season: 2, episode: 2 })
  const group = {
    ...target,
    episodeId: 'tt9050712',
    attendees: ['bruno', 'iara'],
  }
  const send = (body: object) =>
    api('posicao', deviceToken, { ...group, ...body })
  const shelf = async () =>
    (await api('prateleiras', deviceToken, { person: 'iara' })).json()
  const removeSource = () => sources(...blocked)
  return { film, send, shelf, removeSource }
}

export async function pairedEpisodes(fixture: Fixture) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const show = 'tt9050701'
  const shelves = await api('prateleiras', deviceToken, { person: 'iara' })
  const list = (person: string, token = deviceToken) =>
    api('episodios', token, { show, person })
  const report = (
    attendees: string[],
    token = deviceToken,
    episode = 'tt9050713',
  ) => api('episodio-visto', token, { show, episode, attendees })
  const series = async (person: string) =>
    (await fixture.ok(progress({ person }))).shows.find((s) => s.show === show)
  const saveNext = () => saveNextPosition(fixture, deviceToken, show)
  return {
    engine,
    api,
    deviceToken,
    show,
    shelves,
    list,
    report,
    series,
    saveNext,
  }
}

/** The playback position a TV or phone saved, with the revision of each viewer. */
export const point = (position: number, ...revisions: number[]) => ({
  position,
  revisions,
})

/** A browser signed in with the Casa's Acesso compartilhado, playing
 * a film for Bruno. */
export async function casaBrowser(engine: Engine) {
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.spyOn(engines, 'appLinkEngine').mockReturnValue(engine)
  signedInAs(null)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.restoreAllMocks()
  })
  const { identifier, password } = credentials
  const login = setHouseholdLogin(tvCasa, identifier, password)
  expect((await engine.run(login, { owner: 'bruno' })).exitCode).toBe(0)
  const entered = await serveHouseholdLogin(
    new Request(tvOrigin + '/api/casa/entrar', {
      method: 'POST',
      headers: { origin: tvOrigin, 'x-forwarded-for': '192.0.2.71' },
      body: new URLSearchParams({ identificador: identifier, senha: password }),
    }),
    'entrar',
  )
  const cookie = cookiesOf(entered)
  expect(cookie).toMatch(/^finder_casa=./)
  const casa = (
    action: string,
    body: object,
    headers: Record<string, string> = {},
  ) =>
    serveHouseholdLogin(
      new Request(tvOrigin + '/api/casa/' + action, {
        method: 'POST',
        headers: { origin: tvOrigin, cookie, ...headers },
        body: JSON.stringify(body),
      }),
      action,
    )
  /** Bruno and Iara choose together: the Sessão opened for them. */
  const together = async () => {
    const chosen = await serveHouseholdLogin(
      new Request(tvOrigin + '/api/casa/escolher', {
        method: 'POST',
        headers: { origin: tvOrigin, cookie },
        body: new URLSearchParams([
          ['pessoa', 'bruno'],
          ['pessoa', 'iara'],
          ['escolha', 'bruno'],
        ]),
      }),
      'escolher',
    )
    const to = new URL(chosen.headers.get('location')!, tvOrigin)
    return to.searchParams.get('sessao')!
  }
  const playing = {
    household: tvCasa,
    film: 'tt9000102',
    session: '',
    attendees: ['bruno'],
  }
  return { casa, playing, together, cookie }
}

/** A phone where the debrid played better than the phone's own peers so far:
 * it is asked first. What such a phone says in a request. */
export function debridPlaysBetter() {
  forgetPlaybackAggregates()
  onTestFinished(forgetPlaybackAggregates)
  const context = { device: 'phone', network: 'cellular' } as const
  for (const [route, played] of [
    ['debrid', 19],
    ['torrent', 8],
  ] as const)
    // Nothing is compared with fewer than two providers.
    for (const provider of ['torrentio', 'brazuca'])
      for (let i = 0; i < 20; i++)
        aggregates.record({
          provider,
          route,
          context,
          played: i < played,
          firstFrame: i < played ? 1800 : undefined,
        })
  return { torrents: true, context }
}

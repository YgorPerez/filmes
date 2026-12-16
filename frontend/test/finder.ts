import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { expect, onTestFinished, vi } from 'vite-plus/test'
import {
  makeEngine,
  addHouseholdMember,
  removeHouseholdMember,
  signIn,
  setProfilePin,
  setHouseholdLogin,
} from '@filmes/engine'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import * as engines from '#/platform/engine'
import * as owners from '#/platform/owners'
import {
  serveHouseholdLogin,
  tvAction,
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

export function householdRequests(fixture: Fixture, ip: string) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  const currentOwner = vi.spyOn(owners, 'currentOwner')
  onTestFinished(() => {
    app.mockRestore()
    currentOwner.mockRestore()
    vi.unstubAllEnvs()
  })
  return async (action: 'salvar' | 'entrar', senha: string, client = ip) => {
    currentOwner.mockResolvedValueOnce(action === 'salvar' ? tvOwner : null)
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
  return (action: string, token?: string, body?: object) => {
    const req = new Request(tvOrigin + '/api/tv/' + action, {
      method: action === 'perfis' || action === 'debrid' ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      ...(body && { body: JSON.stringify(body) }),
    })
    return tvRequest(req, action, engine, pairing, tvOrigin)
  }
}

export function tvPairingSetup(
  fixture: Fixture,
  options?: Parameters<typeof makeEngine>[1],
) {
  const engine = tvEngine(fixture, options)
  let now = 0
  const pairing = tvPairing(() => now)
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
  ) =>
    tvAction(
      {
        headers: new Headers({ origin: from }),
        data: { code, household: tvCasa, ...(device && { device }) },
      },
      user,
      tvOrigin,
      engine,
      pairing,
    )
  return {
    engine,
    api,
    start,
    act,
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
export function sources(...entries: object[]) {
  vi.stubEnv('FILMES_PLAYBACK_SOURCES', JSON.stringify(entries))
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
}

export function personalPlayback(fixture: Fixture, target: object = {}) {
  const engine = tvEngine(fixture)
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
  return { report, engine, target }
}

export function premiumizeFixture(key: string, link: string) {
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
  await engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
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
  return { api, protect, partial, complete }
}

export const credentials = {
  identifier: 'sala-fixture',
  password: 'uma senha da fixture',
}
export async function approvedDevice(fixture: Fixture, shared = false) {
  const { engine, api, pair, approve, expire } = tvPairingSetup(fixture)
  await engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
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

export function withRecordings(fixture: Fixture, recordings: string) {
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
  await engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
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

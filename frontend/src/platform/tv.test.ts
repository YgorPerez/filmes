import { expect, onTestFinished, test } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import { useFixture as fixture } from '../../../packages/engine/test/fixture.ts'
import { tvPairing, tvRequest, tvAction } from './tv'
import { loginBack } from '#/content/paths'

const origin = 'https://finder.example'
const casa = 'casa-do-bruno'
const owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

function setup() {
  const engine = makeEngine(fixture().vars)
  onTestFinished(engine.dispose)
  let now = 0
  const pairing = tvPairing(() => now)
  const api = (action: string, token?: string, body?: object) => {
    const req = new Request(origin + '/api/tv/' + action, {
      method: action === 'perfis' || action === 'debrid' ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      ...(body && { body: JSON.stringify(body) }),
    })
    return tvRequest(req, action, engine, pairing, origin)
  }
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
    user: typeof owner | null = owner,
    from = origin,
    device?: string,
  ) =>
    tvAction(
      {
        headers: new Headers({ origin: from }),
        data: { code, household: casa, ...(device && { device }) },
      },
      user,
      origin,
      engine,
      pairing,
    )
  return {
    api,
    start,
    act,
    expire: () => {
      now += 600_001
    },
  }
}

test('only a same-origin Dono member approves a code, only the polling secret collects it, once', async () => {
  const { api, start, act } = setup()
  const { code, pollToken, url, qrSvg } = await start()
  expect(url).toBe(origin + '/tv?codigo=' + code)
  expect(loginBack(new URL(url).pathname + new URL(url).search)).toBe(
    '/tv?codigo=' + code,
  )
  expect(loginBack('/tv?codigo=' + code + '&voltar=//bad')).toBeUndefined()
  expect(qrSvg).toContain('<svg')
  expect((await api('token', code)).status).toBe(410)
  expect(await act(code, null)).toEqual({ to: '/entrar' })
  expect(await act(code, owner, 'https://other.example')).toMatchObject({
    status: 403,
  })
  expect(await act(code, { ...owner, person: 'vera' })).toEqual({
    to: '/tv?erro=casa',
  })
  expect((await api('token', pollToken)).status).toBe(202)
  const answers = await Promise.all([act(code), act(code)])
  expect(answers).toContainEqual({ to: '/tv?erro=codigo' })
  expect(answers).toContainEqual({ to: '/casas/' + casa + '?feito=tv' })
  const { deviceToken, id } = (await (
    await api('token', pollToken)
  ).json()) as { deviceToken: string; id: string }
  expect((await api('token', pollToken)).status).toBe(410)
  expect((await api('perfis')).status).toBe(401)
  expect((await api('perfis', pollToken)).status).toBe(401)
  expect(await (await api('debrid', deviceToken)).json()).toEqual({
    debrid: null,
  })
  const profiles = await api('perfis', deviceToken)
  expect(profiles.headers.get('cache-control')).toContain('no-store')
  expect(await profiles.json()).toMatchObject({ household: casa })
  expect(await act('', owner, origin, id)).toEqual({
    to: '/casas/' + casa + '?feito=desconectada',
  })
  expect((await api('perfis', deviceToken)).status).toBe(401)
  expect((await api('debrid', deviceToken)).status).toBe(401)
})

test('an expired code cannot be approved or exchanged', async () => {
  const { api, start, act, expire } = setup()
  const { code, pollToken } = await start()
  expire()
  expect(await act(code)).toEqual({ to: '/tv?erro=codigo' })
  expect((await api('token', pollToken)).status).toBe(410)
})

test('the bearer opens shelves and a session, confirms the film and records the selected viewers', async () => {
  const { api, start, act } = setup()
  const { code, pollToken } = await start()
  await act(code)
  const { deviceToken: token } = (await (
    await api('token', pollToken)
  ).json()) as { deviceToken: string }
  expect((await api('nada', token, {})).status).toBe(404)
  expect((await api('prateleiras', token)).status).toBe(400)
  expect((await api('prateleiras', token, { person: 1 })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'vera' })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'iara' })).status).toBe(200)
  expect((await api('sessao', token, { attendees: [{}] })).status).toBe(400)
  const response = await api('sessao', token, { attendees: ['bruno', 'iara'] })
  const { session, films } = (await response.json()) as {
    session: string
    films: { id: string }[]
  }
  const film = films[0]!.id
  expect((await api('hoje', token, { session })).status).toBe(400)
  expect((await api('hoje', token, { session, film })).status).toBe(200)
  expect(
    (await api('assistida', token, { film, viewers: [null] })).status,
  ).toBe(400)
  expect(
    (await api('assistida', token, { film, viewers: [{ person: 'vera' }] }))
      .status,
  ).toBe(400)
  expect(
    (
      await api('assistida', token, {
        film,
        viewers: [{ person: 'iara', rating: 8 }, { person: 'bruno' }],
      })
    ).status,
  ).toBe(200)
})

test('one client cannot keep requesting codes or guessing them', async () => {
  const { api, act, expire } = setup()
  for (let i = 0; i < 5; i++) await act('INVALID')
  expect(await act('INVALID')).toEqual({ to: '/tv?erro=limite' })
  for (let i = 0; i < 10; i++) expect((await api('codigo')).status).toBe(200)
  expect((await api('codigo')).status).toBe(429)
  expire()
  expect((await api('codigo')).status).toBe(200)
})

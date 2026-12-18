import { expect, test, onTestFinished } from 'vite-plus/test'
import { history, makeEngine, signIn } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tvOrigin, tvOwner } from '../../test/finder'
import { personalRequest } from './finder-personal'
import { attemptLimit } from './owners'

/** An engine over the fixture where Bruno has his Conta, and the tokens a
 * verifier knows: a phone's (`finder`) and the MCP connector's (`mcp`). */
async function signedIn(
  fixture: Fixture,
  reads = attemptLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const done = await engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const account = done.output.account
  const tokens: Record<string, string[]> = {
    phone: ['finder', 'offline_access'],
    mcp: ['mcp', 'offline_access'],
    orphan: ['finder'],
  }
  const verify = async (token: string) => {
    const scopes = tokens[token]
    if (!scopes) throw new Error('invalid token')
    return {
      token,
      clientId: 'client',
      scopes,
      extra: token === 'orphan' ? {} : { account, owner: tvOwner },
    }
  }
  const ask = (path: string, init: RequestInit = {}) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/' + path, init),
      path.split('?')[0]!,
      { verify, engine, reads },
    )
  const bearer = (token: string) => ({
    headers: { authorization: 'Bearer ' + token },
  })
  return { engine, account, ask, bearer }
}

test('Entrada pessoal: only a live finder token opens her screens; a cookie, an MCP token or another verb do not (#2102)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  expect((await ask('perfil')).status).toBe(401)
  expect(
    (await ask('perfil', { headers: { cookie: '__Host-session=x' } })).status,
  ).toBe(401)
  expect((await ask('perfil', bearer('unknown'))).status).toBe(401)
  expect(
    (await ask('perfil', { headers: { authorization: 'Basic phone' } })).status,
  ).toBe(401)
  expect((await ask('perfil', bearer('orphan'))).status).toBe(401)
  const mcp = await ask('perfil', bearer('mcp'))
  expect(mcp.status).toBe(403)
  expect(await mcp.json()).toEqual({ error: 'insufficient_scope' })
  expect(
    (await ask('perfil', { ...bearer('phone'), method: 'POST' })).status,
  ).toBe(405)
  expect((await ask('listas', bearer('phone'))).status).toBe(404)
})

test('Entrada pessoal: her Perfil and her Histórico, as she sees them, never cached', async () => {
  const { engine, ask, bearer } = await signedIn(useFixture())
  const profile = await ask('perfil', bearer('phone'))
  expect(profile.status).toBe(200)
  expect(profile.headers.get('cache-control')).toBe('private, no-store')
  const body = (await profile.json()) as Record<string, unknown>
  expect(body).toMatchObject({ person: 'bruno', name: 'Bruno' })
  expect(body).not.toHaveProperty('email')

  const mine = await engine.run(
    history({ person: 'bruno', viewer: 'bruno', limit: 20 }),
    { owner: 'bruno' },
  )
  if (mine.exitCode !== 0) throw new Error('no history')
  const page = (await (await ask('historico', bearer('phone'))).json()) as {
    items: { film: string; source: string }[]
    total: number
    next: string | null
  }
  expect(page.total).toBeGreaterThan(0)
  expect(page.total).toBe(mine.output.total)
  expect(page.items.map((item) => item.film)).toEqual(
    mine.output.items.map((item) => item.film),
  )
  expect(page.items[0]).not.toHaveProperty('facts')
  const first = await engine.run(
    history({ person: 'bruno', viewer: 'bruno', limit: 1 }),
    { owner: 'bruno' },
  )
  if (first.exitCode !== 0 || !first.output.next) throw new Error('one page')
  const after = (await (
    await ask(
      'historico?antes=' + encodeURIComponent(first.output.next),
      bearer('phone'),
    )
  ).json()) as { items: { film: string }[] }
  expect(after.items.map((item) => item.film)).toEqual(
    mine.output.items.slice(1).map((item) => item.film),
  )
  expect(
    (await ask('historico?antes=' + 'x'.repeat(301), bearer('phone'))).status,
  ).toBe(400)
  expect((await ask('historico?antes=', bearer('phone'))).status).toBe(400)
})

test('Entrada pessoal: a Conta that reads too fast waits', async () => {
  const { ask, bearer } = await signedIn(
    useFixture(),
    attemptLimit({ max: 2, windowMs: 60_000, waitMs: 60_000 }),
  )
  expect((await ask('perfil', bearer('phone'))).status).toBe(200)
  expect((await ask('perfil', bearer('phone'))).status).toBe(200)
  expect((await ask('perfil', bearer('phone'))).status).toBe(429)
})

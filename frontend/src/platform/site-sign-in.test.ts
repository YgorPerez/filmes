import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { Engine } from '@filmes/engine'
import { Auth, requestLimit, type AccountDirectory, type Owner } from './owners'
import { personalRequest } from './finder-personal'
import { sitePath } from './site-sign-in'

// The site opened from the phone, signed in (#2173): the app asks with its `finder` token for a one-use link, and the
// browser that opens it gets a session of the same Conta and lands on the page asked for, on this site only.

const ORIGIN = 'http://localhost:3000'
const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

function setup() {
  let clock = 1_000_000
  const donos = new Map([['acc-bruno', BRUNO]])
  const accounts: AccountDirectory = {
    signIn: async () => null,
    signUpsPerHour: async () => 0,
    login: async (account) => donos.get(account) ?? null,
    idBySubject: async () => null,
    idByEmail: async () => null,
    consent: async () => null,
    giveConsent: async () => false,
  }
  const auth = new Auth({
    origin: ORIGIN,
    clientId: 'client',
    clientSecret: 'secret',
    databasePath: join(mkdtempSync(join(tmpdir(), 'auth-')), 'auth.sqlite'),
    accounts,
    now: () => clock,
  })
  const holder = { account: 'acc-bruno', email: BRUNO.email }
  const open = (url: string, headers: HeadersInit = {}) =>
    auth.handle(new Request(url, { headers })) as Promise<Response>
  const session = (response: Response) =>
    response.headers
      .getSetCookie()
      .find((c) => c.startsWith('local-session='))
      ?.split(';')[0]
  const owner = (cookie: string | undefined) =>
    auth.current(new Request(ORIGIN + '/', { headers: { cookie: cookie! } }))
  return {
    auth,
    holder,
    open,
    session,
    owner,
    donos,
    tick: (ms: number) => (clock += ms),
  }
}

test('a site link signs the browser into her Conta once and lands on the page asked for', async () => {
  const { auth, holder, open, session, owner } = setup()
  const url = auth.siteLink(holder, '/meu-gosto/importar?fonte=letterboxd')!
  expect(url).toMatch(/^http:\/\/localhost:3000\/auth\/app\?chave=[\w-]{43}$/)

  const opened = await open(url)
  expect(opened.status).toBe(303)
  expect(opened.headers.get('location')).toBe(
    '/meu-gosto/importar?fonte=letterboxd',
  )
  expect(opened.headers.get('referrer-policy')).toBe('no-referrer')
  expect(opened.headers.get('cache-control')).toBe('no-store')
  expect(await owner(session(opened))).toEqual(BRUNO)
  expect(
    auth.confirmed(
      new Request(ORIGIN, { headers: { cookie: session(opened)! } }),
      'conta:bruno',
    ),
  ).toBe(false)

  const again = await open(url)
  expect(again.headers.get('location')).toBe('/entrar?recusa=expirou')
  expect(session(again)).toBeUndefined()
})

test('a site link runs out in two minutes and dies with her Conta', async () => {
  const { auth, holder, open, tick, donos } = setup()
  const late = auth.siteLink(holder, '/casas')!
  tick(2 * 60_000)
  expect((await open(late)).headers.get('location')).toBe(
    '/entrar?recusa=expirou',
  )

  const gone = auth.siteLink(holder, '/casas')!
  donos.clear()
  expect((await open(gone)).headers.get('location')).toBe(
    '/entrar?recusa=expirou',
  )

  donos.set('acc-bruno', BRUNO)
  const erased = auth.siteLink(holder, '/casas')!
  auth.eraseAccount({ account: 'acc-bruno', email: BRUNO.email, people: [] })
  expect((await open(erased)).headers.get('location')).toBe(
    '/entrar?recusa=expirou',
  )
})

test('only a path of this site may be asked for', () => {
  const { auth, holder } = setup()
  for (const path of [
    '/meu-gosto/dados',
    '/casas/casa-do-bruno#membros',
    '/meu-gosto/importar?fonte=trakt',
  ])
    expect(sitePath(path)).toBe(path)
  for (const path of [
    undefined,
    7,
    '',
    'casas',
    '//evil.example/casas',
    '/\\evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    '/casas\n/x',
    '/casas\u0001',
    '/casas\u007f',
    '/casas/../auth/logout',
    '/auth/logout',
    '/oauth/device',
    '/api/pessoal/perfil',
    '/mcp',
    '/' + 'a'.repeat(600),
  ]) {
    expect(sitePath(path)).toBeNull()
    expect(auth.siteLink(holder, path)).toBeNull()
  }
})

test('a key the site never gave is refused, and a network that keeps guessing waits', async () => {
  const { auth, holder, open } = setup()
  const guess = (key: string) =>
    open(ORIGIN + '/auth/app?chave=' + key, {
      'x-forwarded-for': '203.0.113.9',
    })
  expect((await guess('x')).headers.get('location')).toBe(
    '/entrar?recusa=expirou',
  )
  for (let i = 0; i < 10; i++) await guess('a'.repeat(43))
  const url = auth.siteLink(holder, '/casas')!
  const blocked = await open(url, { 'x-forwarded-for': '203.0.113.9' })
  expect(blocked.headers.get('location')).toBe('/entrar?recusa=expirou')
  // The key was not spent on the refusal: another network still opens it.
  expect((await open(url)).headers.get('location')).toBe('/casas')
})

test('a browser already in her Conta keeps its session', async () => {
  const { auth, holder, open, session } = setup()
  const first = session(await open(auth.siteLink(holder, '/casas')!))!
  const second = await open(auth.siteLink(holder, '/meu-gosto/dados')!, {
    cookie: first,
  })
  expect(second.headers.get('location')).toBe('/meu-gosto/dados')
  expect(session(second)).toBeUndefined()
})

/** `/api/pessoal/site` with a verifier that knows a phone's and the MCP connector's token. */
function phone(siteLink: (path: unknown) => string | null) {
  const verify = async (token: string): Promise<AuthInfo> => {
    const scopes = { phone: ['finder'], mcp: ['mcp'] }[token]
    if (!scopes) throw new Error('invalid token')
    return {
      token,
      clientId: 'client',
      scopes,
      extra: { account: 'acc-bruno', owner: BRUNO },
    }
  }
  const engine: Engine = {
    run: () => Promise.reject(new Error('no engine read')),
    dispose: async () => {},
  }
  const links = requestLimit({ max: 3, windowMs: 60_000, waitMs: 60_000 })
  return (token: string | null, body: unknown, method = 'POST') =>
    personalRequest(
      new Request(ORIGIN + '/api/pessoal/site', {
        method,
        headers: token ? { authorization: 'Bearer ' + token } : {},
        ...(method === 'POST' && { body: JSON.stringify(body) }),
      }),
      'site',
      {
        verify,
        engine,
        reads: requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
        cursorKey: new Uint8Array(32),
        siteLinks: links,
        siteLink: (holder, path) =>
          holder.account === 'acc-bruno' ? siteLink(path) : null,
      },
    )
}

test('the phone asks for a site link with her finder token, and only so', async () => {
  const asked: unknown[] = []
  const ask = phone((path) => {
    asked.push(path)
    return path === '/casas' ? ORIGIN + '/auth/app?chave=k' : null
  })
  const made = await ask('phone', { path: '/casas' })
  expect(made.status).toBe(200)
  expect(made.headers.get('cache-control')).toBe('private, no-store')
  expect(await made.json()).toEqual({ url: ORIGIN + '/auth/app?chave=k' })

  expect((await ask(null, { path: '/casas' })).status).toBe(401)
  expect((await ask('mcp', { path: '/casas' })).status).toBe(403)
  expect((await ask('phone', null, 'GET')).status).toBe(405)
  const refused = await ask('phone', { path: '//evil.example' })
  expect(refused.status).toBe(400)
  expect(await refused.json()).toEqual({ error: 'invalid_request' })
  expect((await ask('phone', 'nada')).status).toBe(400)
  expect((await ask('phone', { path: '/casas' })).status).toBe(429)
  expect(asked).toEqual(['/casas', '//evil.example'])
})

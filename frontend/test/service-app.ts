import { join } from 'node:path'
import { onTestFinished, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { SimklSite } from '../../packages/engine/test/sources/simkl-site.ts'
import { handleTraktRequest } from '#/platform/imports'
import { Auth } from '#/platform/owners'
import { withRequestScope } from '#/platform/server-env'
import { handleSimklRequest, simklPage } from '#/platform/service-pages'
import { consentingAccounts } from './consent'

export const ORIGIN = 'https://finder.example'

/** Vera signed in, on an app with Simkl's keys. */
export async function appOver(
  fixture: Fixture,
  more: Record<string, string> = {},
) {
  const databasePath = join(fixture.root, 'auth.sqlite')
  const env = {
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-test',
    GOOGLE_CLIENT_SECRET: 'google-secret-test',
    AUTH_DATABASE_PATH: databasePath,
    DATA_REPO_PATH: fixture.data,
    FILMES_CONFIG: fixture.config,
    FILMES_DATABASE: fixture.database,
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: fixture.usersDb,
    FILMES_HOJE: '2026-11-20',
    FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
    FILMES_SIMKL_CLIENT_ID: 'app',
    FILMES_SIMKL_CLIENT_SECRET: 'app-secret',
    ...more,
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const auth = new Auth({
    origin: ORIGIN,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    databasePath,
    accounts: consentingAccounts(engine),
    fetch: async (input) =>
      (input instanceof Request ? input.url : input.toString()).endsWith(
        '/token',
      )
        ? Response.json({ access_token: 'google-access-test' })
        : Response.json({
            sub: 'google-vera',
            email: 'vera@example.org',
            email_verified: true,
          }),
  })
  const login = await auth.handle(new Request(`${ORIGIN}/auth/google`))
  const state = new URL(login!.headers.get('Location')!).searchParams.get(
    'state',
  )
  const back = await auth.handle(
    new Request(`${ORIGIN}/auth/callback?state=${state}&code=google-code`, {
      headers: { Cookie: login!.headers.getSetCookie()[0]!.split(';')[0]! },
    }),
  )
  const cookie = back!.headers.getSetCookie()[0]!.split(';')[0]!

  // Simkl: its login beside its lists.
  const site = new SimklSite()
  let revoking: (() => Promise<void>) | undefined
  /** What went to her Trakt, whose lists are empty. */
  const trakt: { path: string; body: unknown }[] = []
  const posts: { url: string; body: Record<string, string> }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://auth.trakt.tv/oauth/token'))
      return Response.json({
        access_token: 'trakt_at_1',
        refresh_token: 'trakt_rt_1',
        expires_in: 604_800,
      })
    if (url.startsWith('https://api.trakt.tv/')) {
      if (init?.method !== 'POST') return Response.json([])
      const body: unknown = await new Request(url, init).json()
      trakt.push({ path: new URL(url).pathname, body })
      return Response.json({ not_found: {} })
    }
    if (!url.startsWith('https://api.simkl.com/oauth2/'))
      return site.fetch(url, init)
    posts.push({
      url: url.slice('https://api.simkl.com'.length),
      body: Object.fromEntries(new URLSearchParams(init?.body as string)),
    })
    if (url.endsWith('/revoke')) await revoking?.()
    return Response.json({
      access_token: site.token,
      token_type: 'Bearer',
      expires_in: 604_800,
      refresh_token: 'simkl_rt_1',
      scope: 'media:read media:write',
    })
  })

  const scoped = <A>(run: (request: Request) => Promise<A>, request: Request) =>
    withRequestScope(() => run(request))
  const send = async (
    path: string,
    { origin = ORIGIN, ...init }: RequestInit & { origin?: string } = {},
  ) => {
    const answer = await scoped(
      handleSimklRequest,
      new Request(`${ORIGIN}${path}`, {
        ...init,
        headers: { Cookie: cookie, Origin: origin },
      }),
    )
    return answer?.headers.get('Location') ?? answer?.status ?? null
  }
  const post = (path: string, body: Record<string, string> = {}) =>
    send(path, { method: 'POST', body: new URLSearchParams(body) })
  return {
    site,
    trakt,
    connectTrakt: async () => {
      const ask = (path: string, init: RequestInit = {}) =>
        scoped(
          handleTraktRequest,
          new Request(`${ORIGIN}${path}`, {
            ...init,
            headers: { Cookie: cookie, Origin: ORIGIN },
          }),
        )
      const consent = await ask('/trakt/conectar', {
        method: 'POST',
        body: new URLSearchParams({ consentir: 'sim' }),
      })
      const { searchParams } = new URL(consent!.headers.get('Location')!)
      const query = new URLSearchParams({
        code: 'trakt-code',
        state: searchParams.get('state')!,
      })
      const landed = await ask(`/trakt/retorno?${query}`)
      return landed?.headers.get('Location')
    },
    duringRevoke: (run: () => Promise<void>) => {
      revoking = run
    },
    posts,
    send,
    post,
    cookie,
    connect: async (iss = 'https://simkl.com') => {
      const consent = new URL(
        String(await post('/simkl/conectar', { consentir: 'sim' })),
      )
      const query = new URLSearchParams({
        code: 'simkl-code',
        state: consent.searchParams.get('state')!,
        iss,
      })
      return { consent, landed: await send(`/simkl/retorno?${query}`) }
    },
    page: () =>
      scoped(
        simklPage,
        new Request(`${ORIGIN}/simkl`, { headers: { Cookie: cookie } }),
      ),
    signed: () =>
      auth.current(new Request(`${ORIGIN}/`, { headers: { Cookie: cookie } })),
  }
}

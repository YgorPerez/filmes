import { join } from 'node:path'
import { onTestFinished, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import type { ServiceId } from '@filmes/engine/service-ids'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { AniListSite } from '../../packages/engine/test/sources/anilist-site.ts'
import {
  KitsuSite,
  LOGIN,
} from '../../packages/engine/test/sources/kitsu-site.ts'
import { MalSite } from '../../packages/engine/test/sources/mal-site.ts'
import { SimklSite } from '../../packages/engine/test/sources/simkl-site.ts'
import { TraktSite } from '../../packages/engine/test/sources/trakt-site.ts'
import { Auth } from '#/platform/owners'
import { withRequestScope } from '#/platform/server-env'
import { handleServiceRequest, servicesPage } from '#/platform/service-pages'
import { consentingAccounts } from './consent'

export const ORIGIN = 'https://finder.example'

/** What the server alone may know of a login by code. */
export const DEVICE_CODE = 'device-code-of-simkl'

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
  const trakt = new TraktSite()
  // AniList: `answer` is what it gives for a code; null, its token alone.
  const aniList = Object.assign(new AniListSite(), {
    asks: [] as { headers: Headers; body: Record<string, string> }[],
    answer: null as object | null,
  })
  const kitsu = new KitsuSite()
  // MyAnimeList: `answers` are what its token address says next, before the
  // usual tokens.
  const mal = Object.assign(new MalSite(), {
    asks: [] as Record<string, string>[],
    answers: [] as (Response | 'lost')[],
  })
  const posts: { url: string; body: Record<string, string> }[] = []
  /** What Simkl says of a code before she says yes, one a question. */
  const codeAnswers: (string | Error)[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://auth.trakt.tv/oauth/token'))
      return Response.json({
        access_token: 'trakt_at_1',
        refresh_token: 'trakt_rt_1',
        expires_in: 604_800,
      })
    if (url === 'https://api.trakt.tv/oauth/revoke') return Response.json({})
    if (url.startsWith('https://api.trakt.tv/')) return trakt.fetch(url, init)
    if (url === 'https://anilist.co/api/v2/oauth/token') {
      aniList.asks.push({
        headers: new Headers(init?.headers),
        body: JSON.parse(init?.body as string) as Record<string, string>,
      })
      return Response.json(aniList.answer ?? { access_token: aniList.token })
    }
    if (url.startsWith('https://graphql.anilist.co'))
      return aniList.fetch(url, init)
    if (url.startsWith('https://kitsu.app/')) return kitsu.fetch(url, init)
    if (url === 'https://myanimelist.net/v1/oauth2/token') {
      mal.asks.push(
        Object.fromEntries(new URLSearchParams(init?.body as string)),
      )
      const n = mal.asks.length
      const answer = mal.answers.shift()
      if (answer instanceof Response) return answer
      mal.tokens = new Set([`fake-mal-access-${n}`])
      if (answer === 'lost') throw new TypeError('fetch failed')
      return Response.json({
        access_token: `fake-mal-access-${n}`,
        refresh_token: `fake-mal-refresh-${n}`,
        token_type: 'Bearer',
        expires_in: 2_415_600,
      })
    }
    if (url.includes('myanimelist.net')) return mal.answer(url, init)
    if (!url.startsWith('https://api.simkl.com/oauth2/'))
      return site.fetch(url, init)
    posts.push({
      url: url.slice('https://api.simkl.com'.length),
      body: Object.fromEntries(new URLSearchParams(init?.body as string)),
    })
    if (url.endsWith('/revoke')) await revoking?.()
    if (url.endsWith('/device'))
      return Response.json({
        device_code: DEVICE_CODE,
        user_code: 'BDWP-HQPK',
        verification_uri: 'https://simkl.com/pin',
        verification_uri_complete: 'https://simkl.com/pin?user_code=BDWP-HQPK',
        expires_in: 900,
        interval: 5,
      })
    const waits = posts.at(-1)?.body.device_code && codeAnswers.shift()
    if (waits instanceof Error) throw waits
    if (waits) return Response.json({ error: waits }, { status: 400 })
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
  /** All the browser gets of each answer: the status, the headers and the body. */
  const answers: string[] = []
  const send = async (
    path: string,
    { origin = ORIGIN, ...init }: RequestInit & { origin?: string } = {},
  ) => {
    const answer = await scoped(
      handleServiceRequest,
      new Request(`${ORIGIN}${path}`, {
        ...init,
        headers: { Cookie: cookie, Origin: origin },
      }),
    )
    if (answer)
      answers.push(
        JSON.stringify([
          answer.status,
          [...answer.headers],
          await answer.clone().text(),
        ]),
      )
    return answer?.headers.get('Location') ?? answer?.status ?? null
  }
  const post = (path: string, body: Record<string, string> = {}) =>
    send(path, { method: 'POST', body: new URLSearchParams(body) })
  const page = () =>
    scoped(
      servicesPage,
      new Request(`${ORIGIN}/servicos`, { headers: { Cookie: cookie } }),
    )
  return {
    site,
    trakt,
    kitsu,
    answers,
    connectKitsu: (senha: string, usuario = LOGIN) =>
      post('/kitsu/conectar', { consentir: 'sim', usuario, senha }),
    connectTrakt: async () => {
      const consent = await post('/trakt/conectar', { consentir: 'sim' })
      const { searchParams } = new URL(String(consent))
      const query = new URLSearchParams({
        code: 'trakt-code',
        state: searchParams.get('state')!,
      })
      return send(`/trakt/retorno?${query}`)
    },
    aniList,
    connectAniList: async () => {
      const consent = new URL(
        String(await post('/anilist/conectar', { consentir: 'sim' })),
      )
      const query = new URLSearchParams({
        code: 'anilist-code',
        state: consent.searchParams.get('state')!,
      })
      const back = `/anilist/retorno?${query}`
      return { consent, back, landed: await send(back) }
    },
    mal,
    connectMal: async () => {
      const consent = new URL(
        String(await post('/myanimelist/conectar', { consentir: 'sim' })),
      )
      const query = new URLSearchParams({
        code: 'fake-mal-code',
        state: consent.searchParams.get('state')!,
      })
      const back = `/myanimelist/retorno?${query}`
      return { consent, back, landed: await send(back) }
    },
    duringRevoke: (run: () => Promise<void>) => {
      revoking = run
    },
    posts,
    codeAnswers,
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
    page,
    /** One service on the page; undefined when it is not there. */
    view: async (service: ServiceId) => {
      const found = await page()
      return found.status === 'open'
        ? found.services.find((view) => view.service === service)
        : undefined
    },
    signed: () =>
      auth.current(new Request(`${ORIGIN}/`, { headers: { Cookie: cookie } })),
  }
}

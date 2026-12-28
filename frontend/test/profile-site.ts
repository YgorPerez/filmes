// A site over the fixture, for who signed in and whose profile is in use (#3676, #3677): its environment, its engine
// and its `/auth/*`. Vera signs in; Bruno, an admin, and Iara and Teo, who have no Conta, share his Casa with her. The
// test file asks for the sqlite store (`FILMES_ENGINE_TEST_STORE`) before it imports this.

import { join } from 'node:path'
import {
  addHouseholdMember,
  removeHouseholdMember,
  setProfilePin,
} from '@filmes/engine'
import { afterEach, beforeEach, vi } from 'vite-plus/test'
import { signedUp } from '../../packages/engine/test/consent.ts'
import type { Fixture } from '../../packages/engine/test/fixture.ts'

export const ORIGIN = 'http://localhost:3000'
export const HOUR = 60 * 60_000
export const CASA = 'casa-do-bruno'
export const PIN = '0482'
export const AS_BRUNO = { owner: 'bruno' }

let networks = 0
/** Each test types its PINs from a network of its own. */
let ip = ''
beforeEach(() => {
  networks += 1
  ip = `203.0.113.${networks}`
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

export const mail = (person: string) => `${person}@example.org`

async function people(fixture: Fixture) {
  const file = 'people/bruno.md'
  fixture.docs.write(
    file,
    fixture.docs.read(file).replace('owner: true', 'owner: true\nadmin: true'),
  )
  const accounts: Record<string, string> = {}
  for (const [person, name] of [
    ['bruno', 'Bruno'],
    ['vera', 'Vera'],
  ] as const) {
    const signed = await fixture.ok(
      signedUp({ sub: mail(person), email: mail(person), name }),
    )
    if (signed.kind !== 'account') throw new Error('no account')
    accounts[person] = signed.account
  }
  await fixture.ok(
    addHouseholdMember({ household: CASA, person: 'vera' }),
    {},
    AS_BRUNO,
  )
  return accounts
}

export async function site(fixture: Fixture) {
  const accounts = await people(fixture)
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
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  vi.resetModules()
  // The home's rows in the call, as the engine's own tests have them: the
  // app's worker thread would load the engine's source for every home.
  vi.doMock(import('@filmes/engine'), async (original) => {
    const engine = await original()
    return {
      ...engine,
      makeEngine: (vars, options) =>
        engine.makeEngine(vars, { ...options, home: undefined }),
    }
  })
  const [owners, scope, engine, wait, store] = await Promise.all([
    import('#/platform/owners'),
    import('#/platform/server-env'),
    import('#/platform/engine'),
    import('#/platform/google-wait'),
    import('#/platform/profile-session'),
  ])
  let google = mail('vera')
  vi.stubGlobal('fetch', async (input: string | URL) =>
    String(input).endsWith('/token')
      ? Response.json({ access_token: 'token' })
      : Response.json({ sub: google, email: google, email_verified: true }),
  )
  let clock = Date.now()
  vi.useFakeTimers({ toFake: ['Date'], now: clock })

  /** A browser of its own: what it keeps, and what it asks. */
  function browser() {
    const jar = new Map<string, string>()
    const request = (
      path: string,
      form?: Record<string, string>,
      origin = ORIGIN,
      more: Record<string, string> = {},
    ) =>
      new Request(ORIGIN + path, {
        headers: {
          ...more,
          cookie: [...jar]
            .map(([name, value]) => `${name}=${value}`)
            .join('; '),
          origin,
          'x-forwarded-for': ip,
        },
        ...(form && { method: 'POST', body: new URLSearchParams(form) }),
      })
    const keep = (response: Response) => {
      for (const cookie of response.headers.getSetCookie()) {
        const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(cookie) ?? []
        if (value) jar.set(name, value)
        else jar.delete(name)
      }
      return response
    }
    const send = async (asked: Request) =>
      keep(
        (await scope.withRequestScope(() =>
          owners.handleAuthRequest(asked, wait.finishAsked),
        ))!,
      )
    const back = (start: Response) => {
      const to = new URL(start.headers.get('location')!)
      return `/auth/callback?state=${to.searchParams.get('state')}&code=code`
    }
    return {
      jar,
      keep,
      request,
      send,
      back,
      visit: (path: string) => send(request(path)),
      signIn: async () =>
        send(request(back(await send(request('/auth/google'))))),
      open: async (pessoa: string, more: Record<string, string> = {}) => {
        const response = await send(
          request('/auth/perfil', { pessoa, casa: CASA, ...more }),
        )
        return {
          status: response.status,
          body: (await response.json()) as object,
          cookies: response.headers.getSetCookie(),
        }
      },
      /** `ask`, in a request of this browser. */
      asks: <A>(ask: (request: Request) => Promise<A>) =>
        scope.withRequestScope(() => ask(request('/'))),
      /** `none`, `choose`, or whose profile is in use. */
      inUse: () =>
        scope.withRequestScope(async () => {
          const found = await owners.currentProfile(request('/'))
          return found.state === 'active' ? found.actor.person : found.state
        }),
    }
  }
  const vera = browser()
  await vera.signIn()
  return {
    fixture,
    accounts,
    databasePath,
    owners,
    scope,
    engine: engine.appEngine(),
    directory: store.profilesFromEngine(engine.appSignedEngine()),
    browser,
    vera,
    googleIs: (person: string) => (google = mail(person)),
    pass: (ms: number) => vi.setSystemTime((clock += ms)),
    pin: (person: string, value: string | null) =>
      fixture.ok(
        setProfilePin(person, value),
        {},
        { account: accounts[person]! },
      ),
    leave: (person: string) =>
      fixture.ok(
        removeHouseholdMember({ household: CASA, person }),
        {},
        AS_BRUNO,
      ),
    join: (person: string) =>
      fixture.ok(addHouseholdMember({ household: CASA, person }), {}, AS_BRUNO),
  }
}

/** What a strict question answers: whose, or the refusal. */
export const whose = (asked: Promise<{ person: string } | null>) =>
  asked.then(
    (owner) => owner?.person ?? null,
    (error: Error) => `refused: ${error.message}`,
  )
export const BORROWED = 'refused: borrowed_profile'
export const CHOOSE = 'refused: choose_profile'

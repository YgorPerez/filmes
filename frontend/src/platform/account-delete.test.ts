import { mutation } from './mutation.fixture'
// "Excluir minha conta" (#606) through the app: the POST of the
// confirmation page runs the engine as her Conta, then takes her logins
// and MCP grants out of auth.sqlite and logs this browser out. The engine
// side (what goes, "Pessoa excluída") is the engine's test.

import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { makeEngine } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { serveAccountDeletion } from './account-delete'
import { setResponseHeader } from '@tanstack/react-start/server'
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))
import { Route as Page } from '#/routes/_owner/meu-gosto/excluir-conta'
import { appAccountDeletion } from './account-delete'
import { Auth } from './auth'
import { accountsFromEngine } from './owners'
import { withRequestScope } from './request-scope'

const ORIGIN = 'https://cinema.example'

afterEach(() => {
  vi.unstubAllEnvs()
})

/** Vera signs in with Google: the app's environment, and her cookie. */
async function veraLoggedIn(fixture: Fixture) {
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
    // Trakt is configured: deleting disconnects hers, which she never made.
    FILMES_TRAKT_CLIENT_ID: 'trakt-test',
    FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const auth = new Auth({
    origin: ORIGIN,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    databasePath,
    accounts: accountsFromEngine(engine),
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
  const browser = login!.headers.getSetCookie()[0]!.split(';')[0]!
  const back = await auth.handle(
    new Request(`${ORIGIN}/auth/callback?state=${state}&code=google-code`, {
      headers: { Cookie: browser },
    }),
  )
  const cookie = back!.headers.getSetCookie()[0]!.split(';')[0]!
  return { fixture, auth, cookie, databasePath }
}

const post = (cookie: string, confirm: string | null, origin = ORIGIN) => {
  return withRequestScope(() =>
    serveAccountDeletion(
      mutation(`${ORIGIN}/conta/excluir`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin },
        body: new URLSearchParams(
          confirm === null ? {} : { confirmar: confirm },
        ),
      }),
    ),
  )
}

const rows = (path: string, sql: string) => {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

test('the page keeps only an error it knows in the query', () => {
  const search = Page.options.validateSearch as (search: object) => object
  expect(search({ erro: 'handle' })).toEqual({ erro: 'handle' })
  expect(search({ erro: '<b>' })).toEqual({ erro: undefined })
})

test('her handle deletes the Conta, its logins and its MCP grants, and logs her out', async () => {
  const { fixture, auth, cookie, databasePath } =
    await veraLoggedIn(useFixture())
  const request = new Request(`${ORIGIN}/`, { headers: { Cookie: cookie } })
  const owner = await withRequestScope(() => auth.current(request))
  expect(owner?.person).toBe('vera')
  expect(await withRequestScope(() => appAccountDeletion(owner!))).toEqual({
    handle: 'vera',
    people: [],
    backupsUntil: '2026-12-20',
  })
  const [vera] = rows(
    fixture.usersDb,
    "SELECT id FROM accounts WHERE person = 'vera'",
  )
  const auths = new DatabaseSync(databasePath)
  auths.exec(
    `INSERT INTO oauth_clients VALUES ('c', 'Claude', '[]', 0);
     INSERT INTO oauth_grants VALUES ('g', 'c', 'vera@example.org', 'mcp', 'r', 0, '${String(vera!['id'])}');
     INSERT INTO oauth_grants VALUES ('old', 'c', 'vera@example.org', 'mcp', 'r', 0, NULL);
     INSERT INTO oauth_grants VALUES ('other', 'c', 'vera@example.org', 'mcp', 'r', 0, 'another-account');`,
  )
  auths.close()

  expect((await post(cookie, 'vera', 'https://elsewhere.example')).status).toBe(
    403,
  )
  for (const confirm of ['Vera', null]) {
    const wrong = await post(cookie, confirm)
    expect(wrong.to).toBe('/meu-gosto/excluir-conta?erro=handle')
  }
  expect(fixture.docs.exists('people/vera.md')).toBe(true)

  const done = await post(cookie, 'vera')

  expect(done.to).toBeDefined()
  expect(done.to).toBe('/entrar?conta=excluida')
  expect(setResponseHeader).toHaveBeenCalledWith(
    'Set-Cookie',
    expect.stringMatching(/Max-Age=0/u),
  )
  expect(fixture.docs.exists('people/vera.md')).toBe(false)
  expect(await withRequestScope(() => auth.current(request))).toBeNull()
  expect(rows(databasePath, 'SELECT * FROM web_sessions')).toEqual([])
  // Hers, by the Conta or (from before #524) by the e-mail; another
  // Conta's that once had the e-mail stays.
  expect(rows(databasePath, 'SELECT grant_id FROM oauth_grants')).toEqual([
    { grant_id: 'other' },
  ])
})

test('a form from no login goes to the login', async () => {
  const response = await post('', 'vera')
  expect(response.to).toBe('/entrar')
})

test('on the git store, the page has nothing to show and the form refuses', async () => {
  const { auth, cookie } = await veraLoggedIn(useFixture())
  // The app's engine, built again on the git store (every write in history).
  vi.resetModules()
  vi.stubEnv('FILMES_DATA_STORE', 'git')
  const deletion = await import('./account-delete')
  const scope = await import('./request-scope')
  const owner = await scope.withRequestScope(() =>
    auth.current(new Request(`${ORIGIN}/`, { headers: { Cookie: cookie } })),
  )
  expect(
    await scope.withRequestScope(() => deletion.appAccountDeletion(owner!)),
  ).toBeNull()
  const response = await scope.withRequestScope(() =>
    deletion.serveAccountDeletion(
      mutation(`${ORIGIN}/conta/excluir`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: ORIGIN },
        body: new URLSearchParams({ confirmar: 'vera' }),
      }),
    ),
  )
  expect(response.to).toBe('/meu-gosto/excluir-conta?erro=indisponivel')
})

// "Excluir minha conta" (#606) through the app: the POST of the confirmation page runs the engine as her Conta, then
// takes her logins and MCP grants out of auth.sqlite and logs this browser out. The engine side (what goes, "Pessoa
// excluída") is the engine's test.

import { join } from 'node:path'
import { consentingAccounts } from '../../test/consent'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { createHousehold, makeEngine, personCreate } from '@filmes/engine'
import { forgetSubtitles } from '../../server/subtitles'
import { subtitleStore } from '../../server/subtitles/store'
import { peopleFromEngine } from './people'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { serveAccountDeletion, appAccountDeletion } from './push'
import { setResponseHeader } from '@tanstack/react-start/server'
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))
import { Route as Page } from '#/routes/_owner/meu-gosto/excluir-conta'
import { Auth, accountsFromEngine } from './owners'
import { withRequestScope } from './server-env'

const ORIGIN = 'https://cinema.example'

afterEach(() => {
  vi.unstubAllEnvs()
})

/** Vera signs in with Google: the app's environment, and her cookie.
 * `pending`: she has not given the sign-up step (#2534). */
async function veraLoggedIn(fixture: Fixture, { pending = false } = {}) {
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
    accounts: pending ? accountsFromEngine(engine) : consentingAccounts(engine),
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
      new Request(ORIGIN, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin },
      }),
      confirm ?? '',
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
     INSERT INTO oauth_grants (grant_id, client_id, email, scope, resource, created_at, account) VALUES ('g', 'c', 'vera@example.org', 'mcp', 'r', 0, '${String(vera!['id'])}');
     INSERT INTO oauth_grants (grant_id, client_id, email, scope, resource, created_at, account) VALUES ('old', 'c', 'vera@example.org', 'mcp', 'r', 0, NULL);
     INSERT INTO oauth_grants (grant_id, client_id, email, scope, resource, created_at, account) VALUES ('other', 'c', 'vera@example.org', 'mcp', 'r', 0, 'another-account');`,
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

test('before the sign-up step, she still downloads her data and deletes her Conta (LGPD art. 18)', async () => {
  const { fixture, cookie } = await veraLoggedIn(useFixture(), {
    pending: true,
  })
  // The app's engine, built again on this fixture.
  vi.resetModules()
  const [owners, { serveMyData }, push, scope] = await Promise.all([
    import('./owners'),
    import('./imports'),
    import('./push'),
    import('./server-env'),
  ])
  const asHer = (path: string, init: RequestInit = {}) =>
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: { Cookie: cookie, Accept: 'text/html', Origin: ORIGIN },
    })
  const gate = async (path: string) =>
    (
      await scope.withRequestScope(() => owners.consentGate(asHer(path)))
    )?.headers.get('Location') ?? null
  const remove = async (confirm: string) =>
    (
      await scope.withRequestScope(() =>
        push.serveAccountDeletion(asHer('/', { method: 'POST' }), confirm),
      )
    ).to

  expect(
    await scope.withRequestScope(() => owners.currentOwner(asHer('/'))),
  ).toBeNull()
  // The app goes to the step; her rights do not.
  expect(await gate('/explorar')).toBe('/aceite?voltar=%2Fexplorar')
  expect(await gate('/aceite/excluir-conta')).toBeNull()
  // Back from the Google confirmation, Meu gosto's page is the step's.
  expect(await gate('/meu-gosto/excluir-conta')).toBe('/aceite/excluir-conta')

  const zip = await scope.withRequestScope(() =>
    serveMyData(asHer('/meus-dados.zip')),
  )
  expect(zip.status).toBe(200)
  expect(zip.headers.get('Content-Type')).toBe('application/zip')
  expect(new Uint8Array(await zip.arrayBuffer()).slice(0, 2)).toEqual(
    new Uint8Array([0x50, 0x4b]),
  )

  expect(await remove('Vera')).toBe('/aceite/excluir-conta?erro=handle')
  expect(await remove('vera')).toBe('/entrar?conta=excluida')
  expect(fixture.docs.exists('people/vera.md')).toBe(false)
})

/** The subtitles' store at `path`, with a key of its own for the Casa. */
const withSubtitlesOf = (path: string, household: string) => {
  forgetSubtitles(path)
  onTestFinished(() => forgetSubtitles())
  subtitleStore(path).householdFileId(household, 'a source')
  return () => rows(path, 'SELECT household FROM subtitle_households')
}

test('the subtitles kept only for a Casa that went with her go too', async () => {
  const { fixture, cookie } = await veraLoggedIn(useFixture())
  const { household } = await fixture.ok(
    createHousehold({ name: 'Só da Vera' }),
    {},
    { owner: 'vera' },
  )
  const kept = withSubtitlesOf(join(fixture.root, 'subs.sqlite'), household)
  expect(kept()).toHaveLength(1)

  // The app's engine, built again on this fixture.
  vi.resetModules()
  const subtitles = await import('../../server/subtitles')
  subtitles.forgetSubtitles(join(fixture.root, 'subs.sqlite'))
  const push = await import('./push')
  const scope = await import('./server-env')
  const done = await scope.withRequestScope(() =>
    push.serveAccountDeletion(
      new Request(ORIGIN, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: ORIGIN },
      }),
      'vera',
    ),
  )

  expect(done.to).toBe('/entrar?conta=excluida')
  expect(kept()).toEqual([])
})

test('her logins go even when the subtitles cannot', async () => {
  const { fixture, cookie, databasePath } = await veraLoggedIn(useFixture())
  await fixture.ok(
    createHousehold({ name: 'Só da Vera' }),
    {},
    { owner: 'vera' },
  )
  const path = join(fixture.root, 'subs.sqlite')
  vi.resetModules()
  const subtitles = await import('../../server/subtitles')
  subtitles.forgetSubtitles(path)
  onTestFinished(() => subtitles.forgetSubtitles())
  const db = new DatabaseSync(path)
  db.exec('DROP TABLE subtitle_households')
  db.close()
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  onTestFinished(() => logged.mockRestore())
  const push = await import('./push')
  const scope = await import('./server-env')

  const done = await scope.withRequestScope(() =>
    push.serveAccountDeletion(
      new Request(ORIGIN, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: ORIGIN },
      }),
      'vera',
    ),
  )

  expect(done.to).toBe('/entrar?conta=excluida')
  expect(rows(databasePath, 'SELECT * FROM web_sessions')).toEqual([])
  expect(logged).toHaveBeenCalled()
})

test('and so do those of a Casa that went with a Pessoa taken out', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const bruno = { owner: 'bruno' }
  await fixture.ok(personCreate({ name: 'Zeca' }), {}, bruno)
  const { household } = await fixture.ok(
    createHousehold({ name: 'Do Zeca', members: ['zeca'] }),
    {},
    bruno,
  )
  // Only she is left in it.
  const path = `households/${household}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace('[bruno, zeca]', '[zeca]'),
  )
  const kept = withSubtitlesOf(join(fixture.root, 'subs.sqlite'), household)

  const done = await peopleFromEngine(engine).act(
    'zeca',
    { kind: 'delete' },
    {
      person: 'bruno',
      name: 'Bruno',
      email: 'bruno@example.org',
    },
  )

  expect(done).toEqual({ exitCode: 0, output: 'removida' })
  expect(kept()).toEqual([])
})

test('a Pessoa taken out is gone even when the subtitles of one of her Casas cannot go', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const bruno = { owner: 'bruno' }
  await fixture.ok(personCreate({ name: 'Zeca' }), {}, bruno)
  const path = join(fixture.root, 'subs.sqlite')
  const households: string[] = []
  for (const name of ['Casa A', 'Casa B']) {
    const { household } = await fixture.ok(
      createHousehold({ name, members: ['zeca'] }),
      {},
      bruno,
    )
    const file = `households/${household}.md`
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace('[bruno, zeca]', '[zeca]'),
    )
    withSubtitlesOf(path, household)
    households.push(household)
  }
  const db = new DatabaseSync(path)
  db.exec(
    `CREATE TRIGGER stop BEFORE DELETE ON subtitle_households WHEN OLD.household = '${households[0]}' BEGIN SELECT RAISE(ABORT, 'stop'); END`,
  )
  db.close()
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  onTestFinished(() => logged.mockRestore())

  const done = await peopleFromEngine(engine).act(
    'zeca',
    { kind: 'delete' },
    { person: 'bruno', name: 'Bruno', email: 'bruno@example.org' },
  )

  expect(done).toEqual({ exitCode: 0, output: 'removida' })
  expect(rows(path, 'SELECT household FROM subtitle_households')).toEqual([
    { household: households[0] },
  ])
  expect(logged).toHaveBeenCalledOnce()
})

test('a deletion a broken Casa stops says so in the log, with no name', async () => {
  const { fixture, cookie } = await veraLoggedIn(useFixture())
  fixture.docs.write(
    'households/outra.md',
    '---\nname: [\nmembers: [vera]\n---\n',
  )
  vi.resetModules()
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  onTestFinished(() => logged.mockRestore())
  const push = await import('./push')
  const scope = await import('./server-env')

  const done = await scope.withRequestScope(() =>
    push.serveAccountDeletion(
      new Request(ORIGIN, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: ORIGIN },
      }),
      'vera',
    ),
  )

  expect(done.to).toContain('erro=indisponivel')
  expect(fixture.docs.exists('people/vera.md')).toBe(true)
  expect(logged.mock.calls).toEqual([
    ['account deletion: the engine refused it', 'invalid_data'],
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
  const deletion = await import('./push')
  const scope = await import('./server-env')
  const owner = await scope.withRequestScope(() =>
    auth.current(new Request(`${ORIGIN}/`, { headers: { Cookie: cookie } })),
  )
  expect(
    await scope.withRequestScope(() => deletion.appAccountDeletion(owner!)),
  ).toBeNull()
  const response = await scope.withRequestScope(() =>
    deletion.serveAccountDeletion(
      new Request(ORIGIN, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: ORIGIN },
      }),
      'vera',
    ),
  )
  expect(response.to).toBe('/meu-gosto/excluir-conta?erro=indisponivel')
})

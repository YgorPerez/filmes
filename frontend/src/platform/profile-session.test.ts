// Who signed in and whose profile is in use (#3676), through the app: its environment, its engine and its `/auth/*`.
// Vera signs in; Bruno, an admin, and Iara and Teo, who have no Conta, share his Casa with her.

import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete a Conta (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { listHouseholds, personDelete, readVisiblePeople } from '@filmes/engine'
import type { setResponseHeader } from '@tanstack/react-start/server'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { outsideLog } from '../../test/outside-log'
import {
  BORROWED,
  CASA,
  CHOOSE,
  HOUR,
  mail,
  ORIGIN,
  PIN,
  site,
  whose,
} from '../../test/profile-site'

const getRequest = vi.hoisted(() => vi.fn<() => Request>())
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  getRequest,
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))
type Middleware = (call: {
  next: (more: {
    context: { owner: { person: string } | null }
  }) => Promise<{ person: string } | null>
}) => Promise<{ person: string } | null>

test('a login is in its own profile until it opens another, and what was not opened stays strict', async () => {
  const { vera, owners, browser, engine } = await site(useFixture())
  expect(await browser().inUse()).toBe('none')
  expect(await browser().asks(owners.currentActor)).toBeNull()
  expect(await vera.inUse()).toBe('vera')
  expect(await vera.asks(owners.currentOwner)).toMatchObject({
    person: 'vera',
    email: mail('vera'),
  })

  expect(await vera.open('bruno')).toMatchObject({
    status: 200,
    body: { person: 'bruno' },
  })
  expect(await vera.asks(owners.currentProfile)).toMatchObject({
    state: 'active',
    signed: { owner: { person: 'vera' } },
    borrowed: true,
    household: CASA,
  })
  // An admin's profile, and nothing of an admin nor his e-mail.
  expect(await vera.asks(owners.currentActor)).toMatchObject({
    person: 'bruno',
    email: '',
    admin: false,
  })
  expect(await whose(vera.asks(owners.currentOwner))).toBe(BORROWED)
  expect(await whose(vera.asks(owners.currentRightsHolder))).toBe(BORROWED)

  // The rest of the request runs as him, marked, whatever a route names.
  const run = async (options: { owner?: string } = {}) =>
    vera.asks(async (request) => {
      await owners.currentActor(request)
      return engine.run(listHouseholds({}), options)
    })
  expect(await run()).toMatchObject({ exitCode: 0 })
  expect(await run({ owner: 'vera' })).toMatchObject({
    output: { error: { reason: 'borrowed_profile' } },
  })
  // One with no Conta sees herself, and not everything.
  await vera.open('teo')
  const seen = await vera.asks(async (request) => {
    const actor = await owners.currentActor(request)
    return engine.run(readVisiblePeople, { owner: actor!.person })
  })
  expect(seen.exitCode === 0 && seen.output.map((p) => p.slug)).toEqual(['teo'])

  // Another browser of hers has its own answer.
  const other = browser()
  await other.signIn()
  expect(await other.inUse()).toBe('vera')
  expect(await vera.open('vera')).toMatchObject({ status: 200 })
  expect(await whose(vera.asks(owners.currentOwner))).toBe('vera')
})

test('no one opens who shares no Casa with her, nor from another site', async () => {
  const { vera, browser, leave } = await site(useFixture())
  for (const [pessoa, casa] of [
    ['rosa', CASA],
    ['ninguem', CASA],
    ['', CASA],
    ['bruno', 'casa-de-ninguem'],
    ['bruno', ''],
  ] as const)
    expect((await vera.open(pessoa, { casa })).status).toBe(404)
  const elsewhere = vera.request(
    '/auth/perfil',
    { pessoa: 'bruno', casa: CASA },
    'https://elsewhere.example',
  )
  expect((await vera.send(elsewhere)).status).toBe(403)
  expect((await browser().open('bruno')).status).toBe(401)
  await leave('vera')
  expect((await vera.open('iara')).status).toBe(404)
  expect(await vera.inUse()).toBe('vera')
})

test('a profile with a PIN opens with it, in this browser, for six hours', async () => {
  const { vera, pin, pass, owners, browser } = await site(useFixture())
  await pin('bruno', PIN)
  expect(await vera.open('bruno')).toMatchObject({
    status: 403,
    body: { error: 'pin' },
    cookies: [],
  })
  expect(await vera.open('bruno', { pin: '1111' })).toMatchObject({
    status: 403,
    cookies: [],
  })
  expect(await vera.inUse()).toBe('vera')
  const opened = await vera.open('bruno', { pin: PIN })
  expect(opened.status).toBe(200)
  // It ends with the browser, and no script reads it.
  expect(opened.cookies).toEqual([
    expect.stringMatching(
      /^local-profile=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax$/,
    ),
  ])
  expect(await vera.inUse()).toBe('bruno')

  // Without the proof, with one made up, or with another browser's: nobody's.
  const proof = vera.jar.get('local-profile')!
  const other = browser()
  await other.signIn()
  await other.open('bruno', { pin: PIN })
  for (const wrong of [null, 'x'.repeat(43), other.jar.get('local-profile')!]) {
    if (wrong === null) vera.jar.delete('local-profile')
    else vera.jar.set('local-profile', wrong)
    expect(await vera.inUse()).toBe('choose')
    expect(await whose(vera.asks(owners.currentActor))).toBe(CHOOSE)
    expect(await whose(vera.asks(owners.currentOwner))).toBe(CHOOSE)
  }
  vera.jar.set('local-profile', proof)
  expect(await vera.inUse()).toBe('bruno')
  pass(6 * HOUR - 1000)
  expect(await vera.inUse()).toBe('bruno')
  pass(1000)
  expect(await vera.inUse()).toBe('choose')
})

test('wrong PINs make the browser wait, and asking whether there is one does not', async () => {
  const { vera, pin } = await site(useFixture())
  await pin('bruno', PIN)
  for (let i = 0; i < 6; i++)
    expect((await vera.open('bruno')).status).toBe(403)
  for (let i = 0; i < 5; i++) await vera.open('bruno', { pin: '1111' })
  const waits = await vera.open('bruno', { pin: PIN })
  expect(waits).toMatchObject({
    status: 429,
    body: { error: 'busy', wait: expect.any(Number) },
  })
  expect(await vera.inUse()).toBe('vera')
})

test('leaving the Casa, a new PIN or a removed Pessoa lead to choose, for good', async () => {
  const {
    vera,
    fixture,
    accounts,
    owners,
    leave,
    join: enter,
    pin,
  } = await site(useFixture())
  const closes = async (person: string, how: () => Promise<unknown>) => {
    expect((await vera.open(person)).status).toBe(200)
    expect(await vera.inUse()).toBe(person)
    await how()
    expect(await vera.inUse()).toBe('choose')
    expect(await whose(vera.asks(owners.currentActor))).toBe(CHOOSE)
    expect(await whose(vera.asks(owners.currentOwner))).toBe(CHOOSE)
    expect(await whose(vera.asks(owners.currentRightsHolder))).toBe(CHOOSE)
  }
  await closes('iara', () => leave('iara'))
  await enter('iara')
  expect(await vera.inUse()).toBe('choose')
  await closes('iara', () => leave('vera'))
  await enter('vera')
  expect(await vera.inUse()).toBe('choose')
  await closes('bruno', () => pin('bruno', PIN))
  await pin('bruno', null)
  expect(await vera.inUse()).toBe('choose')
  await closes('teo', () =>
    fixture.ok(
      personDelete({
        person: 'teo',
        author: { name: 'Bruno', email: mail('bruno') },
      }),
      {},
      { account: accounts['bruno']! },
    ),
  )
})

test('her own profile again asks her own PIN', async () => {
  const { vera, pin, pass, owners } = await site(useFixture())
  await vera.open('iara')
  await pin('vera', PIN)
  expect((await vera.open('vera')).status).toBe(403)
  expect(await vera.inUse()).toBe('iara')
  expect((await vera.open('vera', { pin: PIN })).status).toBe(200)
  expect(await whose(vera.asks(owners.currentOwner))).toBe('vera')
  // Hers too closes with the browser: whoever opens it next chooses.
  vera.jar.delete('local-profile')
  expect(await whose(vera.asks(owners.currentOwner))).toBe(CHOOSE)
  // Nor does a new sign-in of Google need the PIN: it is hers. That one too
  // ends with the browser, and after six hours (#3678).
  await vera.signIn()
  expect(await vera.inUse()).toBe('vera')
  const proof = vera.jar.get('local-profile')!
  vera.jar.delete('local-profile')
  expect(await vera.inUse()).toBe('choose')
  vera.jar.set('local-profile', proof)
  pass(6 * HOUR)
  expect(await vera.inUse()).toBe('choose')
  expect((await vera.open('vera', { pin: PIN })).status).toBe(200)
  expect(await vera.inUse()).toBe('vera')
})

test('a login from before her PIN closes when she sets one elsewhere (#3678)', async () => {
  const { vera, pin, owners } = await site(useFixture())
  expect(await vera.inUse()).toBe('vera')
  await pin('vera', PIN)
  expect(await vera.inUse()).toBe('choose')
  expect(await whose(vera.asks(owners.currentOwner))).toBe(CHOOSE)
})

test('the browser where she sets or removes her PIN stays hers (#3678)', async () => {
  const { vera, browser } = await site(useFixture())
  const { serveHouseholdLogin } = await import('./households')
  const { withRequestScope } = await import('./server-env')
  const other = browser()
  await other.signIn()
  const save = async (form: Record<string, string>) => {
    const asked = vera.request('/api/casa/pin', { pessoa: 'vera', ...form })
    const page = await withRequestScope(() => serveHouseholdLogin(asked, 'pin'))
    expect(page.headers.get('location')).toContain('feito=')
    vera.keep(page)
  }
  await save({ pin: PIN })
  expect(await vera.inUse()).toBe('vera')
  expect(await other.inUse()).toBe('choose')
  await save({ pin: '1234' })
  expect(await vera.inUse()).toBe('vera')
  await save({ remover: 'sim' })
  expect(await vera.inUse()).toBe('vera')
  expect(vera.jar.has('local-profile')).toBe(false)
})

test('"Esqueci o PIN" opens her own profile after Google, and only for her (#3678)', async () => {
  const { vera, pin, googleIs, browser } = await site(useFixture())
  await pin('vera', PIN)
  expect(await vera.inUse()).toBe('choose')
  const forgot = async () => vera.send(vera.request('/auth/pin', {}))
  const at = (page: Response) => page.headers.get('location')
  const arrives = async () => vera.visit(vera.back(await forgot()))
  googleIs('bruno')
  expect(at(await arrives())).toBe('/voltar?ir=%2F&recusa=conta')
  expect(await vera.inUse()).toBe('choose')
  googleIs('vera')
  // Given up on Google's page.
  const state = new URL(at(await forgot())!).searchParams.get('state')
  expect(at(await vera.visit(`/auth/callback?state=${state}`))).toContain(
    'recusa=google',
  )
  expect(await vera.inUse()).toBe('choose')
  expect(at(await arrives())).toBe('/voce/perfil?feito=google#pin')
  expect(await vera.inUse()).toBe('vera')
  // Also from another's profile, and the PIN is still what it was.
  await vera.open('iara')
  expect((await vera.open('vera')).status).toBe(403)
  await arrives()
  expect(await vera.inUse()).toBe('vera')

  // Begun in one login, it opens nothing in another; nor from another site.
  const begun = await forgot()
  await vera.signIn()
  vera.jar.delete('local-profile')
  expect(at(await vera.visit(vera.back(begun)))).toBe(
    '/confirmar?recusa=expirou',
  )
  expect(await vera.inUse()).toBe('choose')
  const elsewhere = vera.request('/auth/pin', {}, 'https://elsewhere.example')
  expect((await vera.send(elsewhere)).status).toBe(403)
  const nobody = browser()
  expect(at(await nobody.send(nobody.request('/auth/pin', {})))).toBe('/entrar')
})

test('the face in the bar changes the profile, and says why when it does not (#3678)', async () => {
  const { vera, pin } = await site(useFixture())
  const { changeSiteProfile } = await import('#/content/profile-change')
  await pin('vera', PIN)
  await vera.open('vera', { pin: PIN })
  const posts = (send: (asked: Request) => Promise<Response>) =>
    vi.stubGlobal('fetch', async (path: string, { body }: RequestInit) =>
      send(vera.request(path, Object.fromEntries(body as URLSearchParams))),
    )
  posts(vera.send)
  const change = changeSiteProfile('/diario?mes=2026-11')
  const own = { person: 'vera', own: true }
  expect(await change({ person: 'iara', household: CASA })).toEqual({
    href: '/',
  })
  expect(await vera.inUse()).toBe('iara')
  // Back to her own only with the PIN, then to the page she asked for.
  expect(await change(own)).toEqual({ error: 'pin' })
  expect(await change(own, '0000')).toEqual({ error: 'pin' })
  expect(await vera.inUse()).toBe('iara')
  expect(await change(own, PIN)).toEqual({ href: '/diario?mes=2026-11' })
  expect(await vera.inUse()).toBe('vera')
  // Nobody of her Casas.
  expect(await change({ person: 'nobody' })).toEqual({ error: 'falha' })
  posts(async () => Response.json({ error: 'busy', wait: 61 }, { status: 429 }))
  expect(await change(own, PIN)).toEqual({ error: 'limite', wait: 61 })
  posts(async () => Response.json({}, { status: 401 }))
  expect(await change(own, PIN)).toEqual({ href: '/entrar' })
})

test('a page of hers opens by /voltar in her own profile alone (#3678)', async () => {
  const { vera, pin, owners } = await site(useFixture())
  const { Route } = await import('#/routes/voltar')
  const { ownerView } = await import('#/content/owner')
  const loader = Route.options.loader as unknown as (page: {
    context: { owner: ReturnType<typeof ownerView> }
    location: { searchStr: string }
  }) => object
  const opens = async (asks = '?ir=%2Fdiario') => {
    const owner = ownerView(await vera.asks(owners.currentActor))
    try {
      const context = { owner }
      return loader({ context, location: { searchStr: asks } })
    } catch (left) {
      return (left as { options: { href: string } }).options.href
    }
  }
  expect(await opens()).toBe('/diario')
  expect(await opens('?ir=//elsewhere.example')).toBe('/')
  await vera.open('iara')
  expect(await opens('?ir=%2Fdiario&recusa=conta')).toEqual({
    name: 'Iara',
    to: '/diario',
    refusal: 'conta',
  })
  // Closed by a PIN: no page at all, only the picker.
  await pin('vera', PIN)
  await vera.open('vera', { pin: PIN })
  vera.jar.delete('local-profile')
  expect(await whose(vera.asks(owners.currentActor))).toBe(CHOOSE)
  vera.jar.clear()
  expect(await opens()).toMatch(/^\/entrar/)
})

test('the faces offered are of who signed in, in any profile and in none (#3678)', async () => {
  const { vera, pin, owners, browser } = await site(useFixture())
  const faces = async () => {
    const found = await vera.asks(owners.openableFaces)
    return {
      own: found!.own!.person,
      people: found!.households.flatMap((h) => h.faces.map((f) => f.person)),
    }
  }
  const hers = await faces()
  expect(hers.own).toBe('vera')
  expect(hers.people.toSorted()).toEqual(['bruno', 'iara', 'teo', 'vera'])
  await vera.open('bruno')
  expect(await faces()).toEqual(hers)
  await pin('bruno', PIN)
  expect(await vera.inUse()).toBe('choose')
  expect(await faces()).toEqual(hers)
  expect(await browser().asks(owners.openableFaces)).toBeNull()
})

test('signing out and signing in end the profile that was open', async () => {
  const { vera, pin, browser } = await site(useFixture())
  await pin('bruno', PIN)
  await vera.open('bruno', { pin: PIN })
  const before = new Map(vera.jar)
  await vera.send(vera.request('/auth/logout', {}))
  expect([...vera.jar.keys()]).toEqual([])
  const copy = browser()
  for (const [name, value] of before) copy.jar.set(name, value)
  expect(await copy.inUse()).toBe('none')
  // Also with nobody's open.
  await vera.signIn()
  await vera.open('bruno', { pin: PIN })
  vera.jar.delete('local-profile')
  expect(await vera.inUse()).toBe('choose')
  await vera.send(vera.request('/auth/logout', {}))
  expect(await vera.inUse()).toBe('none')
})

test("an outside app gets no code from a browser in someone else's profile", async () => {
  const { vera, owners, scope } = await site(useFixture())
  const RETURN = `${ORIGIN}/oauth/app`
  const { oauth } = owners.authFromEnvironment()
  const ask = (request: Request) =>
    scope.withRequestScope(() => oauth!.handle(request))
  const registered = await ask(
    new Request(`${ORIGIN}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [RETURN] }),
    }),
  )
  const { client_id } = (await registered!.json()) as { client_id: string }
  const address = `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: RETURN,
    code_challenge: 'c'.repeat(43),
    code_challenge_method: 'S256',
    scope: 'finder',
    state: 's',
  })}`
  const answers = async () => {
    const page = await ask(vera.request(address))
    const pressed = await ask(vera.request(address, { pessoa: 'vera' }))
    return [page!, pressed!].map(
      (response) => response.headers.get('location') ?? response.status,
    )
  }
  const google = expect.stringContaining('accounts.google.com')
  // In her own, the page asks and her tap gives the code.
  expect(await answers()).toEqual([200, expect.stringContaining('code=')])
  await vera.open('bruno')
  for (const answer of await answers())
    expect(String(answer)).not.toContain('code=')
  expect((await answers())[0]).toEqual(google)
  await vera.open('iara')
  await vera.open('vera')
  expect((await answers())[0]).toBe(200)
})

test('what she asked and waits for Google is not finished in another profile', async () => {
  const { vera, owners, databasePath } = await site(useFixture())
  const asks = () =>
    vera.asks(async (request) => {
      const auth = owners.authFromEnvironment()
      auth.ask(request, {
        action: 'conta',
        target: '',
        input: { confirm: 'vera' },
      })
      return auth.asked(request)!.id
    })
  // Opening a profile drops it, and the button starts nothing there.
  const dropped = await asks()
  await vera.open('iara')
  const press = (pedido: string) =>
    vera.send(vera.request('/auth/confirmar', { pedido }))
  expect((await press(dropped)).headers.get('location')).toBe(
    '/confirmar?recusa=expirou',
  )
  // One asked by a forced request in the other profile neither.
  const forced = await asks()
  expect((await press(forced)).headers.get('location')).toBe(
    '/confirmar?recusa=expirou',
  )
  // Started in her own and finished in the other: Google's answer runs nothing.
  await vera.open('vera')
  const start = await press(await asks())
  using db = new DatabaseSync(databasePath)
  const waiting = db.prepare('SELECT * FROM asked_actions').get()!
  await vera.open('iara')
  db.prepare(
    `INSERT INTO asked_actions (${Object.keys(waiting).join(', ')})
     VALUES (${Object.keys(waiting)
       .map(() => '?')
       .join(', ')})`,
  ).run(...Object.values(waiting))
  expect((await vera.visit(vera.back(start))).headers.get('location')).toBe(
    '/confirmar?recusa=expirou',
  )
  await vera.open('vera')
  expect(await vera.inUse()).toBe('vera')
})

test('a link of the phone opens her own pages, in a login of its own', async () => {
  const { vera, owners, accounts } = await site(useFixture())
  await vera.open('iara')
  const link = owners
    .authFromEnvironment()
    .siteLink({ account: accounts['vera']!, email: mail('vera') }, '/voce')
  const { pathname, search } = new URL(link!, ORIGIN)
  await vera.visit(pathname + search)
  expect(await vera.inUse()).toBe('vera')
})

test('an engine that cannot say opens nothing, and closes nothing', async () => {
  const { vera, directory, databasePath, engine } = await site(useFixture())
  outsideLog()
  const { Auth, accountsFromEngine } = await import('./owners')
  await vera.open('iara')
  let broken = true
  const auth = new Auth({
    origin: ORIGIN,
    clientId: 'client',
    clientSecret: 'secret',
    databasePath,
    accounts: accountsFromEngine(engine),
    profiles: {
      ...directory,
      inUse: async (account, opened) =>
        broken
          ? // A database it cannot read.
            {
              exitCode: 1 as const,
              output: {
                error: { code: 'internal' as const, message: 'fora do ar' },
              },
            }
          : directory.inUse(account, opened),
    },
  })
  const state = async () => (await auth.profileSession(vera.request('/'))).state
  expect(await state()).toBe('choose')
  broken = false
  expect(await state()).toBe('active')
})

test('a page asks and writes for whom it was drawn, and no one else', async () => {
  const { vera, owners, browser, scope } = await site(useFixture())
  /** What a page of `drawnFor` gets, reading and writing. */
  const page = (drawnFor: string | null) => {
    const from: Record<string, string> =
      drawnFor === null ? {} : { 'x-finder-profile': drawnFor }
    const ask = (form?: Record<string, string>) =>
      scope.withRequestScope(() =>
        whose(owners.currentActor(vera.request('/', form, ORIGIN, from))),
      )
    return Promise.all([ask(), ask({})])
  }
  const OTHER = 'refused: other_profile'
  // A tab from before pages said so goes on in her own.
  expect(await page(null)).toEqual(['vera', 'vera'])
  expect(await page('vera')).toEqual(['vera', 'vera'])
  expect(await page('teo')).toEqual([OTHER, OTHER])

  await vera.open('teo')
  expect(await page('teo')).toEqual(['teo', 'teo'])
  expect(await page('vera')).toEqual([OTHER, OTHER])
  // The page itself says nothing yet; a write that names nobody is refused.
  expect(await page(null)).toEqual(['teo', OTHER])
  // The strict question tells a stale page from a closed one.
  const strict = (from: string) =>
    scope.withRequestScope(() =>
      whose(
        owners.currentOwner(
          vera.request('/', undefined, ORIGIN, { 'x-finder-profile': from }),
        ),
      ),
    )
  expect(await strict('vera')).toBe(OTHER)
  expect(await strict('teo')).toBe(BORROWED)
  // Nobody's page left behind after a logout is nobody's.
  expect(
    await scope.withRequestScope(() =>
      whose(
        owners.currentActor(
          browser().request('/', {}, ORIGIN, { 'x-finder-profile': 'vera' }),
        ),
      ),
    ),
  ).toBeNull()
})

test('the answer says what the profile refused, the engine too', async () => {
  const { vera, owners, engine, scope } = await site(useFixture())
  await vera.open('teo')
  const answer = (owner: string) =>
    vera.asks(async (request) => {
      await owners.currentActor(request)
      await engine.run(readVisiblePeople, { owner })
      return scope
        .withProfileRefusal(new Response('ok'))
        .headers.get('x-finder-refused')
    })
  expect(await answer('vera')).toBe('borrowed_profile')
  expect(await answer('teo')).toBeNull()
})

test('each kind of route opts in by its own door, and answers 403 until then', async () => {
  const { vera } = await site(useFixture())
  const [form, content, session, imports] = await Promise.all([
    import('./form-post'),
    import('#/content/owner'),
    import('./profile-session'),
    import('./imports'),
  ])
  await vera.open('teo')
  const owners = await vera.asks(async (request) => {
    getRequest.mockReturnValue(request)
    const asked: unknown[] = []
    // What Start calls with the rest of the server function.
    for (const { options } of [
      content.profileMiddleware,
      content.ownerMiddleware,
    ])
      await whose(
        (options.server as unknown as Middleware)({
          next: async ({ context }) => context.owner,
        }),
      ).then((answer) => asked.push(answer))
    const identities = [form.actingIdentity, form.identity]
    for (const identity of identities)
      asked.push(await whose(identity(request).then(({ owner }) => owner)))
    return asked
  })
  expect(owners).toEqual(['teo', BORROWED, 'teo', BORROWED])

  // Her data's download, as the server answers it.
  const refusal = await vera
    .asks((request) => imports.serveMyData(request))
    .catch(session.profileRefusal)
  expect(refusal?.status).toBe(403)
  expect(refusal?.headers.get('cache-control')).toBe('no-store')
  expect(await refusal?.json()).toEqual({ error: 'borrowed_profile' })
  expect(session.profileRefusal(new Error('borrowed_profile'))).toBeNull()
})

/** What the image before profiles asks of the file, copied from it. A rollback
 * brings it back over what this one wrote, and a deploy runs both. */
const BEFORE = {
  session:
    'SELECT email, account, expires_at FROM web_sessions WHERE token_hash = ? AND expires_at > ?',
  remote:
    'SELECT 1 FROM web_sessions WHERE substr(token_hash, 1, ?) = ? AND expires_at > ?',
  trakt: `SELECT a.person, ?, ?, ? FROM trakt_attempts a
       JOIN web_sessions w ON w.token_hash = a.session_hash
       WHERE a.person = ? AND a.state_hash = ? AND a.claimed = 1 AND a.expires_at > ? AND w.expires_at > ?`,
  sweep: 'DELETE FROM web_sessions WHERE expires_at <= ?',
}

/** The file as that image sees it, for the login of `browser`. */
function before(
  databasePath: string,
  browser: { jar: Map<string, string> },
  tokenHash: (token: string) => string,
) {
  const db = new DatabaseSync(databasePath)
  onTestFinished(() => db.close())
  const hash = tokenHash(browser.jar.get('local-session')!)
  db.prepare(
    `INSERT OR REPLACE INTO trakt_attempts (person, state_hash, session_hash, verifier, expires_at, claimed)
     VALUES ('vera', 'state', ?, 'verifier', ?, 1)`,
  ).run(hash, Date.now() + 90 * 24 * HOUR)
  const now = () => Date.now()
  return {
    /** Which of its questions find the login. */
    finds: () => ({
      session: db.prepare(BEFORE.session).get(hash, now()) !== undefined,
      remote:
        db.prepare(BEFORE.remote).get(16, hash.slice(0, 16), now()) !==
        undefined,
      trakt:
        db
          .prepare(BEFORE.trakt)
          .get('i', 't', 1, 'vera', 'state', now(), now()) !== undefined,
    }),
    expiry: () =>
      db.prepare(BEFORE.session).get(hash, now())?.['expires_at'] ?? null,
    sweep: () => db.prepare(BEFORE.sweep).run(now()),
  }
}
const IN = { session: true, remote: true, trakt: true }
const OUT = { session: false, remote: false, trakt: false }

test('the image before profiles reads a login with a profile as signed out', async () => {
  const {
    vera,
    databasePath,
    scope,
    leave,
    join: enter,
    pin,
    pass,
  } = await site(useFixture())
  const old = before(databasePath, vera, scope.tokenHash)
  expect(old.finds()).toEqual(IN)
  const expiry = old.expiry()

  // Someone else's, without a PIN and with one.
  await vera.open('iara')
  expect(old.finds()).toEqual(OUT)
  await pin('bruno', PIN)
  await vera.open('bruno', { pin: PIN })
  expect(old.finds()).toEqual(OUT)
  expect(await vera.inUse()).toBe('bruno')
  // Her own again, a session as any other, that ends when it always would.
  pass(HOUR)
  await vera.open('vera')
  expect(old.finds()).toEqual(IN)
  expect(old.expiry()).toBe(expiry)

  // One that closed, and stays so.
  await vera.open('iara')
  await leave('iara')
  expect(await vera.inUse()).toBe('choose')
  expect(old.finds()).toEqual(OUT)
  await enter('iara')

  // Her own with a PIN: that image would not ask for it.
  await pin('vera', PIN)
  await vera.open('vera', { pin: PIN })
  expect(await vera.inUse()).toBe('vera')
  expect(old.finds()).toEqual(OUT)
  vera.jar.delete('local-profile')
  expect(await vera.inUse()).toBe('choose')
  expect(old.finds()).toEqual(OUT)

  // Without the PIN again, all of it is back as it was.
  await pin('vera', null)
  await vera.open('vera')
  expect(old.finds()).toEqual(IN)
  expect(old.expiry()).toBe(expiry)
})

test('a login with a profile lasts its thirty days, whoever else signs in', async () => {
  const { vera, browser, databasePath, scope, owners, pass } =
    await site(useFixture())
  const left = () => {
    using db = new DatabaseSync(databasePath)
    return db
      .prepare('SELECT 1 FROM web_sessions WHERE token_hash = ?')
      .all(scope.tokenHash(vera.jar.get('local-session')!)).length
  }
  await vera.open('iara')
  const remote = owners.authFromEnvironment().browserRemote(vera.request('/'))!
  pass(30 * 24 * HOUR - 1000)
  // Each sign-in sweeps the ones that ended.
  await browser().signIn()
  expect(await vera.inUse()).toBe('iara')
  expect(owners.authFromEnvironment().hasBrowserRemote(remote)).toBe(true)
  pass(1000)
  expect(await vera.inUse()).toBe('none')
  expect(owners.authFromEnvironment().hasBrowserRemote(remote)).toBe(false)
  expect(left()).toBe(1)
  await browser().signIn()
  expect(left()).toBe(0)
})

test('the old image beside the new one signs out a login with a profile at worst', async () => {
  const { vera, browser, databasePath, scope } = await site(useFixture())
  const other = browser()
  await other.signIn()
  await vera.open('iara')
  before(databasePath, vera, scope.tokenHash).sweep()
  expect(await vera.inUse()).toBe('none')
  expect((await vera.open('iara')).status).toBe(401)
  expect(await other.inUse()).toBe('vera')
})

test('Trakt connects from her own profile with a PIN', async () => {
  const { vera, pin, owners, databasePath } = await site(useFixture())
  const { Trakt } = await import('./trakt')
  await pin('vera', PIN)
  await vera.open('vera', { pin: PIN })
  const session = owners
    .authFromEnvironment()
    .verifiedSession(vera.request('/'))!
  const trakt = new Trakt({
    origin: ORIGIN,
    clientId: 'public-test',
    tokenKey: Buffer.alloc(32, 42),
    databasePath,
    fetch: async () =>
      Response.json({
        access_token: 'access',
        refresh_token: 'refresh',
        expires_in: 3600,
      }),
  })
  const her = {
    person: 'vera',
    email: mail('vera'),
    sessionHash: session.hash,
  }
  const sent = await trakt.handle(
    vera.request('/trakt/conectar', { consentir: 'sim' }),
    her,
  )
  const state = new URL(sent.headers.get('location')!).searchParams.get('state')
  await trakt.handle(
    vera.request(`/trakt/retorno?code=trakt-code&state=${state}`),
    her,
  )
  expect(trakt.connected(her)).toBe(true)
})

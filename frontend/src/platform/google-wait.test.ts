// Google again only to delete or hand over (#3203): what a signed-in Conta asks waits on the server while Google
// confirms her, and coming back finishes it once. Through the app: its environment, its engine and its `/auth/*`.

import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete a Conta (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { TERMS, readHousehold } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { householdActionInput } from '#/content/lists'
import {
  claimKeeperActionInput,
  personActionInput,
} from '#/content/people-mutations'
import { command } from '../../test/domain-command'
import type { setResponseHeader } from '@tanstack/react-start/server'
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))

const ORIGIN = 'http://localhost:3000'
const ELSEWHERE = 'https://elsewhere.example'
const MINUTE = 60_000
const CASA = 'casa-do-bruno'
const BRUNO = 'bruno@example.org'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

/** The app over a fixture of its own, where `email` signed in six minutes ago: past the login's own five. `step`: she
 * gave the sign-up step. */
async function signedIn(fixture: Fixture, email = BRUNO, { step = true } = {}) {
  const env = {
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-test',
    GOOGLE_CLIENT_SECRET: 'google-secret-test',
    AUTH_DATABASE_PATH: join(fixture.root, 'auth.sqlite'),
    DATA_REPO_PATH: fixture.data,
    FILMES_CONFIG: fixture.config,
    FILMES_DATABASE: fixture.database,
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: fixture.usersDb,
    FILMES_HOJE: '2026-11-20',
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  vi.resetModules()
  const [owners, wait, scope, people, push, households, engine] =
    await Promise.all([
      import('./owners'),
      import('./google-wait'),
      import('./server-env'),
      import('./people'),
      import('./push'),
      import('./households'),
      import('./engine'),
    ])
  let google = email
  vi.stubGlobal('fetch', async (input: string | URL) =>
    String(input).endsWith('/token')
      ? Response.json({ access_token: 'token' })
      : Response.json({ sub: google, email: google, email_verified: true }),
  )
  let clock = Date.now()
  vi.useFakeTimers({ toFake: ['Date'], now: clock })
  const pass = (ms: number) => vi.setSystemTime((clock += ms))

  const jar = new Map<string, string>()
  const headers = (origin = ORIGIN) => ({
    cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
    origin,
  })
  const post = (path: string, form?: Record<string, string>, origin?: string) =>
    new Request(ORIGIN + path, {
      method: 'POST',
      headers: headers(origin),
      ...(form && { body: new URLSearchParams(form) }),
    })
  const scoped = <A>(run: () => Promise<A>) => scope.withRequestScope(run)
  /** The browser at an address of the login, keeping its cookies. */
  const browse = async (request: Request) => {
    const response = (await scoped(() =>
      owners.handleAuthRequest(request, wait.finishAsked),
    ))!
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(cookie) ?? []
      if (value) jar.set(name, value)
      else jar.delete(name)
    }
    return response
  }
  const visit = (path: string) =>
    browse(new Request(ORIGIN + path, { headers: headers() }))
  const goesTo = (response: Response) => response.headers.get('location')
  /** Google's answer to the trip `start` began: the callback's address. */
  const callbackOf = (start: Response) => {
    const state = new URL(goesTo(start)!).searchParams.get('state')
    return `/auth/callback?state=${state}&code=code`
  }
  const waiting = () => scoped(() => owners.currentlyAsked(post('/')))
  const press = (id: string, origin?: string) =>
    browse(post('/auth/confirmar', { pedido: id }, origin))

  await visit(callbackOf(await visit('/auth/google')))
  if (step)
    await browse(
      post('/auth/aceite', {
        adulto: 'sim',
        aceito: 'sim',
        termos: String(TERMS.version),
        perfil: 'publico',
      }),
    )
  pass(6 * MINUTE)

  return {
    fixture,
    jar,
    pass,
    visit,
    goesTo,
    waiting,
    press,
    callbackOf,
    googleIs: (next: string) => (google = next),
    /** "Confirmar com o Google" on the page: the callback's address. */
    confirm: async () => callbackOf(await press((await waiting())!.id)),
    casa: (fields: string, origin?: string) =>
      scoped(() =>
        households.serveHouseholdAction(
          command(householdActionInput, { headers: headers(origin), fields }),
          CASA,
        ),
      ),
    casaName: async () => {
      const read = await engine
        .appEngine()
        .run(readHousehold({ household: CASA }), { owner: 'bruno' })
      return read.exitCode === 0 ? read.output.name : null
    },
    person: (slug: string, fields: string, origin?: string) =>
      scoped(() =>
        people.servePersonAction(
          command(personActionInput, { headers: headers(origin), fields }),
          slug,
        ),
      ),
    handOver: (slug: string, fields: string) =>
      scoped(() =>
        push.serveClaimKeeperAction(
          command(claimKeeperActionInput, { headers: headers(), fields }),
          slug,
        ),
      ),
    deleteAccount: (confirm: string) =>
      scoped(() => push.serveAccountDeletion(post('/'), confirm)),
    approve: (form: Record<string, string>, origin?: string) =>
      scoped(() =>
        households.serveTv(post('/api/tv/aprovar', form, origin), 'aprovar'),
      ),
    connectTv: (household: string, code: string) =>
      scoped(() => {
        const http = post('/')
        const data = { household, code }
        return households.serveTvConfirmAction({
          http,
          headers: http.headers,
          data,
        })
      }),
    casaLogin: (
      action: string,
      form: Record<string, string>,
      origin?: string,
    ) =>
      scoped(() =>
        households.serveHouseholdLogin(post('/', form, origin), action),
      ),
  }
}

test('deleting a Casa waits for Google, and coming back finishes it once', async () => {
  const app = await signedIn(useFixture())
  expect(await app.casa('acao=excluir')).toEqual({ to: '/confirmar' })
  expect(await app.casaName()).toBe('Casa do Bruno')
  expect(await app.waiting()).toMatchObject({ action: 'casa', target: CASA })

  const callback = await app.confirm()
  const back = await app.visit(callback)
  expect(back.status).toBe(303)
  expect(app.goesTo(back)).toBe('/casas?feito=excluida')
  expect(await app.casaName()).toBeNull()
  expect(await app.waiting()).toBeNull()

  // Google confirmed this Casa's end, and nothing else.
  expect(await app.person('quim', 'acao=remover-pessoa')).toEqual({
    to: '/confirmar',
  })

  // The same return again finds nothing to do.
  expect(app.goesTo(await app.visit(callback))).toBe(
    '/confirmar?recusa=expirou',
  )
})

test('nothing else runs what waits: another Conta, the wait over, another session, another request', async () => {
  const app = await signedIn(useFixture())
  await app.casa('acao=excluir')

  // Another Conta on Google: it still waits for hers.
  app.googleIs('vera@example.org')
  expect(app.goesTo(await app.visit(await app.confirm()))).toBe(
    '/confirmar?recusa=conta',
  )
  expect(await app.casaName()).toBe('Casa do Bruno')
  app.googleIs(BRUNO)

  // Google refused: the same.
  const refused = (await app.confirm()).replace(/&code=.*/, '&error=denied')
  expect(app.goesTo(await app.visit(refused))).toBe('/confirmar?recusa=google')

  // She asked something else after this trip began: it runs neither.
  const before = await app.confirm()
  await app.person('quim', 'acao=remover-pessoa')
  expect(app.goesTo(await app.visit(before))).toBe('/confirmar?recusa=expirou')
  expect(await app.waiting()).toMatchObject({
    action: 'excluir',
    target: 'quim',
  })

  // The wait ran out while she was on Google.
  await app.casa('acao=excluir')
  const late = await app.confirm()
  app.pass(5 * MINUTE)
  expect(await app.waiting()).toBeNull()
  expect(app.goesTo(await app.visit(late))).toBe('/confirmar?recusa=expirou')

  // She signed in again meanwhile: the session that asked is gone.
  await app.casa('acao=excluir')
  const old = await app.confirm()
  const attempt = app.jar.get('local-google')!
  await app.visit(app.callbackOf(await app.visit('/auth/google')))
  app.jar.set('local-google', attempt)
  expect(app.goesTo(await app.visit(old))).toBe('/confirmar?recusa=expirou')

  expect(await app.casaName()).toBe('Casa do Bruno')
  expect(app.fixture.docs.exists('people/quim.md')).toBe(true)
})

test('the button starts only what the page showed, from this site', async () => {
  const app = await signedIn(useFixture())
  await app.casa('acao=excluir')
  const { id } = (await app.waiting())!
  expect((await app.press(id, ELSEWHERE)).status).toBe(403)
  expect(app.goesTo(await app.press('another'))).toBe(
    '/confirmar?recusa=expirou',
  )
  // The page of before, after she asked something else.
  await app.casa('acao=excluir')
  expect(app.goesTo(await app.press(id))).toBe('/confirmar?recusa=expirou')
  // Nothing of what she asked goes to Google or in an address.
  const { id: next } = (await app.waiting())!
  const start = app.goesTo(await app.press(next))!
  expect(start).toMatch(/^https:\/\/accounts\.google\.com\//)
  for (const kept of [next, CASA, 'casa', 'excluir'])
    expect(start).not.toContain(kept)
})

test('a form of another site keeps nothing waiting', async () => {
  const app = await signedIn(useFixture())
  expect(await app.casa('acao=excluir', ELSEWHERE)).toMatchObject({
    status: 403,
  })
  expect(
    await app.person('quim', 'acao=remover-pessoa', ELSEWHERE),
  ).toMatchObject({ status: 403 })
  expect(await app.waiting()).toBeNull()

  // Nor does a form no page of ours sends.
  await app.casa(`acao=excluir&nome=${'a'.repeat(9000)}`)
  expect(await app.waiting()).toBeNull()
})

test('a Pessoa is taken out, handed over and loses a keeper only after Google', async () => {
  const app = await signedIn(useFixture())
  const google = async () => app.goesTo(await app.visit(await app.confirm()))

  // Rosa is in no Sessão and has no import: she can go.
  expect(await app.person('rosa', 'acao=remover-pessoa')).toEqual({
    to: '/confirmar',
  })
  const rosa = await google()
  expect(rosa).toMatch(/^\/pessoas/)

  expect(await app.handOver('teo', 'acao=criar')).toEqual({ to: '/confirmar' })
  const made = await google()
  expect(made).toMatch(/^\/pessoas\/teo\/entregar\?feito=criado&chave=/)

  expect(await app.person('teo', 'acao=tirar-cuidador&cuidador=bruno')).toEqual(
    { to: '/confirmar' },
  )
  expect(await app.waiting()).toMatchObject({ action: 'acesso', target: 'teo' })
})

test('only an admin is asked for Google to change an Acesso', async () => {
  const app = await signedIn(useFixture())
  expect(
    await app.person('teo', 'acao=dar-acesso&email=teo@example.org'),
  ).toMatchObject({ status: 403 })
  expect(await app.waiting()).toBeNull()
})

test('her Conta goes after Google, and the browser is logged out', async () => {
  const app = await signedIn(useFixture(), 'vera@example.org')
  // A slip of the handle is hers to fix before the trip.
  expect(await app.deleteAccount('Vera')).toEqual({
    to: '/meu-gosto/excluir-conta?erro=handle',
  })
  expect(await app.deleteAccount('vera')).toEqual({ to: '/confirmar' })
  expect(app.fixture.docs.exists('people/vera.md')).toBe(true)
  const back = await app.visit(await app.confirm())
  expect(app.goesTo(back)).toBe('/entrar?conta=excluida')
  expect(app.fixture.docs.exists('people/vera.md')).toBe(false)
  expect(app.jar.has('local-session')).toBe(false)
})

test('before the sign-up step, Google confirms the end of her Conta and nothing else (LGPD art. 18)', async () => {
  const app = await signedIn(useFixture(), 'vera@example.org', { step: false })
  expect(await app.casa('acao=excluir')).toEqual({ to: '/entrar' })
  expect(await app.deleteAccount('vera')).toEqual({ to: '/confirmar' })
  expect(app.goesTo(await app.visit(await app.confirm()))).toBe(
    '/entrar?conta=excluida',
  )
  expect(app.fixture.docs.exists('people/vera.md')).toBe(false)
})

test('a signed-in session changes the Casa, its services, its devices and a PIN with no Google', async () => {
  const app = await signedIn(useFixture())
  expect(await app.casa('acao=renomear&nome=Casa+nova')).toEqual({
    to: `/casas/${CASA}?feito=renomeada`,
  })
  expect(await app.casa('acao=servicos')).toEqual({
    to: `/casas/${CASA}?feito=servicos`,
  })
  expect((await app.connectTv(CASA, 'AAAAAAAA')).to).toMatch(/^\/tv\?/)
  expect((await app.approve({ household: CASA })).status).not.toBe(303)
  const access = await app.casaLogin('salvar', {
    casa: CASA,
    identificador: 'sala-azul',
    senha: 'uma senha comprida',
  })
  expect(app.goesTo(access)).toMatch(/feito=acesso$/)
  const pin = await app.casaLogin('pin', { pessoa: 'bruno', pin: '0042' })
  expect(app.goesTo(pin)).toMatch(/feito=pin#pin$/)
  expect(await app.waiting()).toBeNull()
})

test('the member and the origin are still checked where Google is not asked', async () => {
  const outsider = await signedIn(useFixture(), 'vera@example.org')
  expect((await outsider.casa('acao=renomear&nome=Minha')).to).toBe(
    '/casas?erro=casa',
  )
  expect(
    outsider.goesTo(
      await outsider.casaLogin('salvar', {
        casa: CASA,
        identificador: 'sala-azul',
        senha: 'uma senha comprida',
      }),
    ),
  ).toMatch(/erro=acesso$/)
  expect(await outsider.casaName()).toBe('Casa do Bruno')
  // Bruno has a Conta of his own: his PIN is his.
  for (const email of [BRUNO, 'vera@example.org']) {
    outsider.googleIs(email)
    await outsider.visit(
      outsider.callbackOf(await outsider.visit('/auth/google')),
    )
  }
  outsider.pass(6 * MINUTE)
  expect(
    outsider.goesTo(
      await outsider.casaLogin('pin', { pessoa: 'bruno', pin: '0042' }),
    ),
  ).toMatch(/erro=pin#pin$/)

  expect(
    await outsider.casa('acao=renomear&nome=Minha', ELSEWHERE),
  ).toMatchObject({ status: 403 })
  for (const answer of [
    await outsider.approve({ household: CASA }, ELSEWHERE),
    await outsider.casaLogin('pin', { pessoa: 'vera', pin: '0042' }, ELSEWHERE),
  ])
    expect(answer.status).toBe(403)

  // Someone out of the Casa may ask, and Google does not make her in it.
  await outsider.casa('acao=excluir')
  expect(outsider.goesTo(await outsider.visit(await outsider.confirm()))).toBe(
    '/casas?erro=casa',
  )
  expect(await outsider.casaName()).toBe('Casa do Bruno')
})

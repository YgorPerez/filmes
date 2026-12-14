import { claimKeeperActionInput } from '#/content/people-mutations'
import { command } from '../../test/domain-command'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { makeEngine, signIn, type Engine } from '@filmes/engine'
import {
  expect,
  onTestFinished,
  test,
  afterAll,
  describe,
  it,
  vi,
} from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { Auth } from './auth'
import { claimPage, claimsFromEngine, accountsFromEngine } from './owners'
import { claimKeeperAction, claimKeeperPage } from './claim-link-keeper'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { peopleDirectory } from './people-directory'
import { requestMemo, withRequestScope } from './server-env'

// The Link de reivindicação through the app (#521): the keeper's form makes
// the signed link, the public page reads it, and the Google login that
// starts from it gives the Pessoa to the account that signs in.

const ORIGIN = 'http://localhost:3000'
const VERA = {
  person: 'vera',
  name: 'Vera',
  email: 'vera@example.org',
  admin: false,
}

/** A Google that checks the PKCE verifier and says who signs in. */
function fakeGoogle() {
  let who = { sub: 'g-teo', email: 'teo@example.org' }
  const challenges = new Map<string, string>()
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (!url.endsWith('/token'))
      return Response.json({ ...who, email_verified: true })
    const form = new URLSearchParams(init?.body as URLSearchParams)
    const challenge = createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url')
    return challenges.get(form.get('code') ?? '') === challenge
      ? Response.json({ access_token: 'token' })
      : Response.json({ error: 'invalid_grant' }, { status: 400 })
  }) as typeof globalThis.fetch
  return { fetch, challenges, as: (next: typeof who) => (who = next) }
}

async function claimSetup(fixture: Fixture) {
  const base = makeEngine(fixture.vars)
  onTestFinished(() => base.dispose())
  const database = join(fixture.root, 'auth.sqlite')
  const vera = await fixture.ok(
    signIn({ sub: 'g-vera', email: 'vera@example.org', name: null }),
  )
  if (vera.kind !== 'account') throw new Error('no account')
  // Vera's requests run as her Conta, as the app's engine does.
  const asVera: Engine = {
    run: (effect, options) =>
      base.run(effect, { account: vera.account, ...options }),
    dispose: base.dispose,
  }
  const google = fakeGoogle()
  const auth = new Auth({
    origin: ORIGIN,
    clientId: 'client',
    clientSecret: 'secret',
    databasePath: database,
    accounts: accountsFromEngine(base),
    claims: claimsFromEngine(base, database),
    endpoints: {
      authorize: 'https://google.test/authorize',
      token: 'https://google.test/token',
      userinfo: 'https://google.test/userinfo',
    },
    fetch: google.fetch,
  })
  const request = (path: string, init: RequestInit = {}) =>
    auth.handle(new Request(`${ORIGIN}${path}`, init))
  /** The keeper's form, as Vera. */
  const keeper = async (acao: string) => {
    const form = new URLSearchParams()
    form.set('acao', acao)
    const response = await claimKeeperAction(
      command(claimKeeperActionInput, {
        headers: { origin: ORIGIN },
        fields: form,
      }),
      'teo',
      VERA,
      asVera,
      { origin: ORIGIN, database },
    )
    return new URL(response.to!, ORIGIN)
  }
  /** Opens the link's Google login and comes back from Google. */
  const claim = async (chave: string) => {
    const start = (await request(`/auth/google?reivindicar=${chave}`))!
    const target = new URL(start.headers.get('location')!)
    const browser = start.headers.get('set-cookie')!.split(';')[0]!
    google.challenges.set('code', target.searchParams.get('code_challenge')!)
    const state = target.searchParams.get('state')!
    return (await request(`/auth/callback?state=${state}&code=code`, {
      headers: { cookie: browser },
    }))!
  }
  return { fixture, base, asVera, auth, database, google, keeper, claim }
}

test('a keeper makes the link, a new account opens it and becomes Teo', async () => {
  const { auth, base, asVera, database, keeper, claim } =
    await claimSetup(useFixture())

  const made = await keeper('criar')
  const chave = made.searchParams.get('chave')!
  expect(made.pathname).toBe('/pessoas/teo/entregar')
  expect(made.searchParams.get('feito')).toBe('criado')
  expect(await claimPage(chave, base, database)).toEqual({
    status: 'valid',
    person: 'teo',
    name: 'Teo',
  })
  const page = await claimKeeperPage('teo', asVera, { chave, origin: ORIGIN })
  expect(page).toMatchObject({
    name: 'Teo',
    state: { claimable: true, live: { expiresOn: '2026-11-27' } },
    address: `${ORIGIN}/reivindicar?chave=${chave}`,
  })

  const back = await claim(chave)
  expect(back.headers.get('location')).toBe('/meu-gosto?reivindicada=1')
  const session = back.headers.get('set-cookie')!.split(';')[0]!
  const owner = await auth.current(
    new Request(`${ORIGIN}/`, { headers: { cookie: session } }),
  )
  expect(owner).toMatchObject({ person: 'teo', email: 'teo@example.org' })

  // Used: the link's page says so.
  expect(await claimPage(chave, base, database)).toEqual({ status: 'used' })
  expect((await claim(chave)).headers.get('location')).toBe(
    `/reivindicar?chave=${chave}`,
  )
})

test('an account whose Pessoa has Notas is sent back with the reason', async () => {
  const { fixture, google, keeper, claim } = await claimSetup(useFixture())
  await fixture.ok(
    signIn({ sub: 'g-bruno', email: 'bruno@example.org', name: null }),
  )
  const chave = (await keeper('criar')).searchParams.get('chave')!

  google.as({ sub: 'g-bruno', email: 'bruno@example.org' })

  expect((await claim(chave)).headers.get('location')).toBe(
    `/reivindicar?chave=${chave}&recusa=notas`,
  )
})

test('a revoked link and a forged key give no Pessoa', async () => {
  const { base, database, keeper } = await claimSetup(useFixture())
  const chave = (await keeper('criar')).searchParams.get('chave')!

  const revoked = await keeper('revogar')

  expect(revoked.searchParams.get('feito')).toBe('revogado')
  expect(await claimPage(chave, base, database)).toEqual({ status: 'revoked' })
  const forged = `${chave.slice(0, 44)}${'A'.repeat(43)}`
  expect(await claimPage(forged, base, database)).toEqual({ status: 'unknown' })
  expect(await claimPage(undefined, base, database)).toEqual({
    status: 'unknown',
  })
  expect((await keeper('outra')).searchParams.get('erro')).toBe('pedido')
})

test('a Dono gets no link: she enters with her own account', async () => {
  const { asVera, database } = await claimSetup(useFixture())
  const form = new URLSearchParams()
  form.set('acao', 'criar')

  const response = await claimKeeperAction(
    command(claimKeeperActionInput, {
      headers: { origin: ORIGIN },
      fields: form,
    }),
    'bruno',
    VERA,
    asVera,
    { origin: ORIGIN, database },
  )

  expect(response.to).toBe('/pessoas/bruno/entregar?erro=dono')
  expect(await claimKeeperPage('nobody', asVera)).toBe('unknown')
})

const engines: Engine[] = []
afterAll(() => Promise.all(engines.map((engine) => engine.dispose())))

/** The Donos the engine finds with `root` as filmes-dados. */
function ownersOver(root: string) {
  const engine = makeEngine({
    FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
    FILMES_DADOS: root,
    FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
  })
  engines.push(engine)
  const people = peopleDirectory(engine)
  return { ownerByEmail: (email: string) => people.byEmail(email, true) }
}

function repo(folder: string, people: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'data-'))
  mkdirSync(join(root, folder))
  for (const [slug, text] of Object.entries(people))
    writeFileSync(
      join(root, folder, slug.includes('.') ? slug : `${slug}.md`),
      text,
    )
  return ownersOver(root)
}

describe('the Donos in filmes-dados', () => {
  it('reads the Pessoa files of people/', async () => {
    const owners = repo('people', {
      ygor: '---\nname: Ygor\nowner: true\nemail: Ygor@Example.org\nadmin: true\n---\nbody\n',
      ana: '---\nname: Ana\nowner: true\nemail: ana@example.org\n---\n',
    })
    expect(await owners.ownerByEmail(' ygor@example.ORG ')).toEqual({
      person: 'ygor',
      name: 'Ygor',
      email: 'ygor@example.org',
      admin: true,
    })
    expect(await owners.ownerByEmail('ana@example.org')).toMatchObject({
      person: 'ana',
      name: 'Ana',
      admin: false,
    })
  })

  it('reads no Portuguese folder: filmes-dados is English since the cutover', async () => {
    const owners = repo('pessoas', {
      ygor: '---\nnome: Ygor\ndono: true\nemail: ygor@example.org\n---\n',
    })
    expect(await owners.ownerByEmail('ygor@example.org')).toBeNull()
  })
})

describe('the Donos in filmes-dados that do not count', () => {
  it('needs an email with an @, and owner: true as YAML 1.1 reads it', async () => {
    const owners = repo('people', {
      ana: '---\nname: Ana\nowner: yes\nemail: ana@example.org\n---\n',
      bia: '---\nname: Bia\nowner: true\nemail: bia\n---\n',
      caio: '---\nname: Caio\nemail: caio@example.org\n---\n',
    })
    expect((await owners.ownerByEmail('ana@example.org'))?.person).toBe('ana')
    expect(await owners.ownerByEmail('bia')).toBeNull()
    expect(await owners.ownerByEmail('caio@example.org')).toBeNull()
  })

  it('finds no one when the data repo has no Pessoas folder', async () => {
    const root = mkdtempSync(join(tmpdir(), 'data-'))
    expect(await ownersOver(root).ownerByEmail('a@example.org')).toBeNull()
  })
})

describe('the accounts, when the engine cannot answer', () => {
  it('lets no one in and keeps no account (#497)', async () => {
    // users.sqlite cannot be opened, so every account question fails.
    const engine = makeEngine({
      FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
      FILMES_DADOS: mkdtempSync(join(tmpdir(), 'data-')),
      FILMES_USERS_DB: join(tmpdir(), 'no-such-folder-497', 'users.sqlite'),
      FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
    })
    engines.push(engine)
    const accounts = accountsFromEngine(engine)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(
        await accounts.signIn({ sub: 's', email: 'a@example.org', name: 'A' }),
      ).toBeNull()
      expect(await accounts.login('any')).toBeNull()
      expect(await accounts.idByEmail('a@example.org')).toBeNull()
      expect(error).toHaveBeenCalledWith(
        expect.stringMatching(/^engine: account: /),
      )
    } finally {
      error.mockRestore()
    }
  })
})

describe('requestMemo', () => {
  it('works a key out once per request, and again in the next one', () => {
    let runs = 0
    const owner = () => requestMemo('owner', () => ++runs)
    expect(withRequestScope(() => [owner(), owner(), owner()])).toEqual([
      1, 1, 1,
    ])
    expect(withRequestScope(owner)).toBe(2)
  })

  it('computes every time outside a request', () => {
    let runs = 0
    requestMemo('owner', () => ++runs)
    requestMemo('owner', () => ++runs)
    expect(runs).toBe(2)
  })
})

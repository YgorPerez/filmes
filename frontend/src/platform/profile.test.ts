import {
  history,
  makeEngine,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { watch } from '../../../packages/engine/test/social/watch.ts'
import { Route as Switch } from '#/routes/perfil/publico'
import type { Owner } from './owners'
import {
  historyDayPage,
  historyWatchPage,
  profileAction,
  profilePage,
  profileSwitch,
  showHistoryAction,
} from './profile'

const ORIGIN = 'http://localhost'

/** A new Conta and her own Pessoa, as her first login makes them. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  const owner: Owner = {
    person: result.login.person,
    name,
    email: `${sub}@example.org`,
    admin: false,
  }
  return { as, owner }
}

const withEngine = async <A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
): Promise<A> => {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const post = (fields: Record<string, string>, origin = ORIGIN) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return new Request(`${ORIGIN}/perfil/publico`, {
    method: 'POST',
    headers: { origin },
    body,
  })
}

// the Perfil page:
it('shows anyone her name and counts her public Histórico, never a "só eu" watch nor the e-mail', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    watch('ana', { film: 'tt9000101', rating: 9, text: 'O farol no fim.' }),
    {},
    ana.as,
  )
  await fixture.ok(
    watch('ana', { film: 'tt9000102', private: true }),
    {},
    ana.as,
  )

  const page = await withEngine(fixture, (engine) =>
    profilePage(engine, 'ana', null),
  )

  if (page === null || page === 'unknown') throw new Error(String(page))
  expect(page.profile).toMatchObject({
    handle: 'ana',
    name: 'Ana',
    public: true,
    counts: { history: 1 },
  })
  expect(page).not.toHaveProperty('diary')
  expect(JSON.stringify(page)).not.toContain('@')
})

it('opens any watch by its own id, and an import day only where there is one (#1747)', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(watch('ana', { film: 'tt9000101', rating: 9 }), {}, ana.as)
  const [item] = (await fixture.ok(history({ person: 'ana', viewer: null })))
    .items

  const page = await withEngine(fixture, (engine) =>
    historyWatchPage(engine, 'ana', item!.id, null),
  )
  expect(page).toMatchObject({
    kind: 'watch',
    author: { handle: 'ana', name: 'Ana' },
    watch: { film: 'tt9000101', target: 'seen:ana.tt9000101' },
  })
  expect(
    await withEngine(fixture, (engine) =>
      historyDayPage(engine, 'ana', 'letterboxd.2023-03-12', null),
    ),
  ).toBe('unknown')
})

it('is unknown for a handle with no Perfil, and for a closed one to others', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    // Bruno is a Pessoa of the fixture with no Conta.
    expect(await profilePage(engine, 'bruno', null)).toBe('unknown')
    expect(await profilePage(engine, 'ninguem', null)).toBe('unknown')
    const closed = await profileAction(
      post({ publico: 'nao' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(closed.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=fechado#perfil',
    )
    expect(await profilePage(engine, 'ana', null)).toBe('unknown')
    // She still sees hers.
    const own = await profilePage(engine, 'ana', 'ana')
    expect(own !== null && own !== 'unknown' && own.profile.public).toBe(false)
  })
})

// "Como os outros me veem" (#1683):
it('shows her own Perfil as a follower sees it, and says when no one does', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(watch('ana', { film: 'tt9000101' }), {}, ana.as)
  await fixture.ok(
    watch('ana', { film: 'tt9000102', private: true }),
    {},
    ana.as,
  )
  await withEngine(fixture, async (engine) => {
    const view = await profilePage(engine, 'ana', 'ana', 'follower')
    if (view === null || view === 'unknown') throw new Error('no Perfil')
    expect(view.asFollower).toBe('open')
    expect(view.profile.counts.history).toBe(1)
    await profileAction(post({ publico: 'nao' }), ana.owner, engine, ORIGIN)
    const closed = await profilePage(engine, 'ana', 'ana', 'follower')
    expect(closed).toMatchObject({
      asFollower: 'closed',
      profile: { name: 'Ana', public: false, counts: { history: 0 } },
      lists: [],
    })
  })
})

it('is null when the engine cannot answer', async () => {
  const fixture = useFixture()
  const engine = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
  try {
    expect(await profilePage(engine, 'ana', null)).toBeNull()
  } finally {
    await engine.dispose()
  }
})

// the Perfil switch on Meu gosto:
it('says whether her Perfil is open, and opens it again', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    expect(await profileSwitch(engine, ana.owner)).toEqual({
      handle: 'ana',
      public: true,
      showHistory: true,
    })
    await profileAction(post({ publico: 'nao' }), ana.owner, engine, ORIGIN)
    expect(await profileSwitch(engine, ana.owner)).toEqual({
      handle: 'ana',
      public: false,
      showHistory: true,
    })
    const opened = await profileAction(
      post({ publico: 'sim' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(opened.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=aberto#perfil',
    )
    expect((await profileSwitch(engine, ana.owner))?.public).toBe(true)
  })
})

it('turns her Histórico off for everyone else and on again (#1743)', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    const off = await showHistoryAction(
      post({ mostrar: 'nao' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(off.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=esconde#perfil',
    )
    expect((await profileSwitch(engine, ana.owner))?.showHistory).toBe(false)
    const on = await showHistoryAction(
      post({ mostrar: 'sim' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(on.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=mostra#perfil',
    )
    expect((await profileSwitch(engine, ana.owner))?.showHistory).toBe(true)
    const bad = await showHistoryAction(
      post({ mostrar: 'talvez' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(bad.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=falha#perfil',
    )
  })
})

it('is null for a Dono with no Conta yet', async () => {
  const fixture = useFixture()
  const bruno: Owner = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }
  await withEngine(fixture, async (engine) =>
    expect(await profileSwitch(engine, bruno)).toBeNull(),
  )
})

it('refuses a form of another site, a bad value and no login', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    const foreign = await profileAction(
      post({ publico: 'nao' }, 'https://outro.example'),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(foreign.status).toBe(403)
    const bad = await profileAction(
      post({ publico: 'talvez' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(bad.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=falha#perfil',
    )
    const anonymous = await profileAction(
      post({ publico: 'nao' }),
      null,
      engine,
      ORIGIN,
    )
    expect(anonymous.headers.get('Location')).toBe('/entrar')
  })
  expect(
    (await withEngine(fixture, (e) => profileSwitch(e, ana.owner)))?.public,
  ).toBe(true)
})

it('says falha when the engine refuses', async () => {
  const fixture = useFixture()
  // Bruno has no Conta, but a script engine lets anyone write: a broken
  // engine is what refuses here.
  const engine = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
  try {
    const response = await profileAction(
      post({ publico: 'nao' }),
      {
        person: 'bruno',
        name: 'Bruno',
        email: 'b@example.org',
        admin: false,
      },
      engine,
      ORIGIN,
    )
    expect(response.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=falha#perfil',
    )
  } finally {
    await engine.dispose()
  }
})

it('sends a POST with no login to the login', async () => {
  const handlers = Switch.options.server?.handlers as {
    POST: (ctx: { request: Request }) => Promise<Response>
  }
  const response = await handlers.POST({ request: post({ publico: 'nao' }) })
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe('/entrar')
})

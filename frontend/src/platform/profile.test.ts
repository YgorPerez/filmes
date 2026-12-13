import {
  diaryAdd,
  follow,
  heart,
  makeEngine,
  personRate,
  watchedTarget,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Route as Switch } from '#/routes/perfil/publico'
import type { Owner } from './owners'
import {
  profileAction,
  profileDiaryPage,
  profilePage,
  profileSwitch,
  profileWatchedPage,
  showWatchedAction,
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
it('shows anyone her name and her public Diário, never a private entry nor the e-mail', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    diaryAdd({ film: 'tt9000101', rating: 9, writeup: 'O farol no fim.' }),
    {},
    ana.as,
  )
  await fixture.ok(
    diaryAdd({ film: 'tt9000102', visibility: 'private' }),
    {},
    ana.as,
  )

  const page = await withEngine(fixture, (engine) =>
    profilePage(engine, 'ana', null, 1),
  )

  if (page === null || page === 'unknown') throw new Error(String(page))
  expect(page.profile).toMatchObject({
    handle: 'ana',
    name: 'Ana',
    public: true,
    counts: { diary: 1 },
  })
  expect(page.diary.entries.map((e) => e.film)).toEqual(['tt9000101'])
  expect(page.diary.pages).toBe(1)
  expect(JSON.stringify(page)).not.toContain('@')
})

it('pages the Diário', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  for (const film of ['tt9000101', 'tt9000102', 'tt9000103'])
    await fixture.ok(diaryAdd({ film }), {}, ana.as)

  const second = await withEngine(fixture, (engine) =>
    profilePage(engine, 'ana', null, 2, 2),
  )

  if (second === null || second === 'unknown') throw new Error('no page')
  expect(second.diary).toMatchObject({ page: 2, pages: 2, total: 3 })
  expect(second.diary.entries).toHaveLength(1)
})

it('reads a later page of the Diário alone, as the Perfil scrolls (#895)', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  for (const film of ['tt9000101', 'tt9000102', 'tt9000103'])
    await fixture.ok(diaryAdd({ film }), {}, ana.as)

  await withEngine(fixture, async (engine) => {
    const second = await profileDiaryPage(engine, 'ana', null, 2, 2)
    if (second === null || second === 'unknown') throw new Error('no page')
    expect(second).not.toHaveProperty('profile')
    expect(second.diary).toMatchObject({ page: 2, pages: 2, total: 3 })
    expect(second.diary.entries).toHaveLength(1)
    expect(await profileDiaryPage(engine, 'bruno', null, 2)).toBe('unknown')
  })
  const broken = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
  try {
    expect(await profileDiaryPage(broken, 'ana', null, 2)).toBeNull()
  } finally {
    await broken.dispose()
  }
})

it('is unknown for a handle with no Perfil, and for a closed one to others', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    // Bruno is a Pessoa of the fixture with no Conta.
    expect(await profilePage(engine, 'bruno', null, 1)).toBe('unknown')
    expect(await profilePage(engine, 'ninguem', null, 1)).toBe('unknown')
    const closed = await profileAction(
      post({ publico: 'nao' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(closed.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=fechado#perfil',
    )
    expect(await profilePage(engine, 'ana', null, 1)).toBe('unknown')
    // She still sees hers.
    const own = await profilePage(engine, 'ana', 'ana', 1)
    expect(own !== null && own !== 'unknown' && own.profile.public).toBe(false)
  })
})

// "Como os outros me veem" (#1683):
it('shows her own Perfil as a follower sees it, and says when no one does', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)
  await fixture.ok(
    diaryAdd({ film: 'tt9000102', visibility: 'private' }),
    {},
    ana.as,
  )
  await withEngine(fixture, async (engine) => {
    const view = await profilePage(engine, 'ana', 'ana', 1, 20, 'follower')
    if (view === null || view === 'unknown') throw new Error('no Perfil')
    expect(view.asFollower).toBe('open')
    expect(view.diary.entries.map((e) => e.film)).toEqual(['tt9000101'])
    expect(view.profile.counts.diary).toBe(1)
    await profileAction(post({ publico: 'nao' }), ana.owner, engine, ORIGIN)
    const closed = await profilePage(engine, 'ana', 'ana', 1, 20, 'follower')
    expect(closed).toMatchObject({
      asFollower: 'closed',
      profile: { name: 'Ana', public: false, counts: { diary: 0 } },
      diary: { entries: [] },
      lists: [],
    })
  })
})

it('is null when the engine cannot answer', async () => {
  const fixture = useFixture()
  const engine = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
  try {
    expect(await profilePage(engine, 'ana', null, 1)).toBeNull()
  } finally {
    await engine.dispose()
  }
})

// "Já viu" (#1681):
it('pages her Já viu with her Nota and the counts of a hearted film, and none for a Perfil he does not see', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [
        { film: 'tt9000101', rating: 9 },
        { film: 'tt9000102', rating: 6 },
      ],
    }),
    {},
    beto.as,
  )
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    heart({ target: watchedTarget('beto', 'tt9000101') }),
    {},
    ana.as,
  )

  await withEngine(fixture, async (engine) => {
    const first = await profileWatchedPage(engine, 'beto', 'ana')
    if (first === null || first === 'unknown') throw new Error('no page')
    expect(first.total).toBe(2)
    expect(first.films.map((f) => [f.film, f.rating, f.poster])).toEqual([
      ['tt9000101', 9, null],
      ['tt9000102', 6, null],
    ])
    expect(first.films.find((f) => f.film === 'tt9000101')?.counts).toEqual({
      hearts: 1,
      comments: 0,
    })
    expect(
      first.films.find((f) => f.film === 'tt9000102')?.counts,
    ).toBeUndefined()
    expect(await profileWatchedPage(engine, 'ninguem', 'ana')).toBe('unknown')
  })
})

// the Perfil switch on Meu gosto:
it('says whether her Perfil is open, and opens it again', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    expect(await profileSwitch(engine, ana.owner)).toEqual({
      handle: 'ana',
      public: true,
      showWatched: true,
    })
    await profileAction(post({ publico: 'nao' }), ana.owner, engine, ORIGIN)
    expect(await profileSwitch(engine, ana.owner)).toEqual({
      handle: 'ana',
      public: false,
      showWatched: true,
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

it('turns her watched films off for her followers and on again (#1681)', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await withEngine(fixture, async (engine) => {
    const off = await showWatchedAction(
      post({ mostrar: 'nao' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(off.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=esconde#perfil',
    )
    expect((await profileSwitch(engine, ana.owner))?.showWatched).toBe(false)
    const on = await showWatchedAction(
      post({ mostrar: 'sim' }),
      ana.owner,
      engine,
      ORIGIN,
    )
    expect(on.headers.get('Location')).toBe(
      '/meu-gosto/conta?perfil=mostra#perfil',
    )
    expect((await profileSwitch(engine, ana.owner))?.showWatched).toBe(true)
    const bad = await showWatchedAction(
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

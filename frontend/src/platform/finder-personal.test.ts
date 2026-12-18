import { expect, test, onTestFinished } from 'vite-plus/test'
import {
  block,
  feed,
  follow,
  history,
  listCreate,
  makeEngine,
  personSeen,
  personStats,
  signIn,
  type Engine,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tvOrigin, tvOwner } from '../../test/finder'
import { personalRequest } from './finder-personal'
import { requestLimit } from './owners'
import type { PersonalStats } from '@filmes/finder/personal-stats'
import type {
  FeedView,
  HistoryView,
  ListPageView,
  ListsView,
  ProfileFollow,
  ProfileView,
  WriteupsView,
} from '@filmes/finder/social-views'

/** An engine over the fixture where Bruno has his Conta, and the tokens a
 * verifier knows: a phone's (`finder`) and the MCP connector's (`mcp`). */
async function signedIn(
  fixture: Fixture,
  reads = requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const done = await engine.run(signIn({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const account = done.output.account
  const tokens: Record<string, string[]> = {
    phone: ['finder', 'offline_access'],
    mcp: ['mcp', 'offline_access'],
    orphan: ['finder'],
  }
  const verify = async (token: string) => {
    const scopes = tokens[token]
    if (!scopes) throw new Error('invalid token')
    return {
      token,
      clientId: 'client',
      scopes,
      extra: token === 'orphan' ? {} : { account, owner: tvOwner },
    }
  }
  const ask = (path: string, init: RequestInit = {}) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/' + path, init),
      path.split('?')[0]!,
      { verify, engine, reads },
    )
  const bearer = (token: string) => ({
    headers: { authorization: 'Bearer ' + token },
  })
  return { engine, account, ask, bearer }
}

test('Entrada pessoal: only a live finder token opens her screens; a cookie, an MCP token or another verb do not (#2102)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  expect((await ask('perfil')).status).toBe(401)
  expect(
    (await ask('perfil', { headers: { cookie: '__Host-session=x' } })).status,
  ).toBe(401)
  expect((await ask('perfil', bearer('unknown'))).status).toBe(401)
  expect(
    (await ask('perfil', { headers: { authorization: 'Basic phone' } })).status,
  ).toBe(401)
  expect((await ask('perfil', bearer('orphan'))).status).toBe(401)
  const mcp = await ask('perfil', bearer('mcp'))
  expect(mcp.status).toBe(403)
  expect(await mcp.json()).toEqual({ error: 'insufficient_scope' })
  expect(
    (await ask('perfil', { ...bearer('phone'), method: 'POST' })).status,
  ).toBe(405)
  expect((await ask('seguir', bearer('phone'))).status).toBe(405)
  expect((await ask('nada', bearer('phone'))).status).toBe(404)
})

test('Entrada pessoal: her Perfil and her Histórico, as she sees them, never cached', async () => {
  const { engine, ask, bearer } = await signedIn(useFixture())
  const profile = await ask('perfil', bearer('phone'))
  expect(profile.status).toBe(200)
  expect(profile.headers.get('cache-control')).toBe('private, no-store')
  const body = (await profile.json()) as ProfileView & ProfileFollow
  expect(body.profile).toMatchObject({ handle: 'bruno', name: 'Bruno' })
  expect(body.follow).toBeNull()
  expect(JSON.stringify(body)).not.toContain('@')

  const mine = await engine.run(
    history({ person: 'bruno', viewer: 'bruno', limit: 20 }),
    { owner: 'bruno' },
  )
  if (mine.exitCode !== 0) throw new Error('no history')
  const page = (await (
    await ask('historico', bearer('phone'))
  ).json()) as HistoryView
  expect(page.total).toBeGreaterThan(0)
  expect(page.total).toBe(mine.output.total)
  expect(page.items.map((item) => item.film)).toEqual(
    mine.output.items.map((item) => item.film),
  )
  expect(page.items[0]).toHaveProperty('poster')
  const first = await engine.run(
    history({ person: 'bruno', viewer: 'bruno', limit: 1 }),
    { owner: 'bruno' },
  )
  if (first.exitCode !== 0 || !first.output.next) throw new Error('one page')
  const after = (await (
    await ask(
      'historico?antes=' + encodeURIComponent(first.output.next),
      bearer('phone'),
    )
  ).json()) as { items: { film: string }[] }
  expect(after.items.map((item) => item.film)).toEqual(
    mine.output.items.slice(1).map((item) => item.film),
  )
  expect(
    (await ask('historico?antes=' + 'x'.repeat(301), bearer('phone'))).status,
  ).toBe(400)
  expect((await ask('historico?antes=', bearer('phone'))).status).toBe(400)
})

test('Entrada pessoal: her Estatísticas of all time and of a year, as her own page counts them (#2113)', async () => {
  const { engine, ask, bearer } = await signedIn(useFixture())
  const mine = await engine.run(
    personStats({ person: 'bruno', period: 'all' }),
    {
      owner: 'bruno',
    },
  )
  if (mine.exitCode !== 0) throw new Error('no stats')
  const reply = await ask('estatisticas', bearer('phone'))
  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toBe('private, no-store')
  const all = (await reply.json()) as PersonalStats
  expect(all.year).toBeNull()
  expect(all.totals.films).toBeGreaterThan(0)
  expect(all.totals).toEqual(mine.output.totals)
  expect(all.years).toEqual(mine.output.tabs.years)
  expect(all.ratings.count).toBe(mine.output.ratings.count)
  expect(all.rankings.genres.map((item) => item.label)).toEqual(
    mine.output.genres.mostWatched.slice(0, 5).map((item) => item.label),
  )
  expect(all.calendar.bars.reduce((sum, bar) => sum + bar.viewings, 0)).toBe(
    mine.output.calendar.months.reduce((sum, m) => sum + m.viewings, 0),
  )

  const year = all.years.at(-1) ?? 2026
  const inYear = (await (
    await ask('estatisticas?ano=' + year, bearer('phone'))
  ).json()) as PersonalStats
  const mineInYear = await engine.run(
    personStats({ person: 'bruno', period: { year } }),
    { owner: 'bruno' },
  )
  if (mineInYear.exitCode !== 0) throw new Error('no year stats')
  expect(inYear.year).toBe(year)
  expect(inYear.totals).toEqual(mineInYear.output.totals)
  expect(inYear.calendar.bars.map((bar) => bar.key)).toEqual(
    mineInYear.output.calendar.months.map((m) => m.month),
  )
  expect((await ask('estatisticas?ano=dois', bearer('phone'))).status).toBe(400)
  expect((await ask('estatisticas', bearer('mcp'))).status).toBe(403)
})

test('Entrada pessoal: a Conta that reads too fast waits', async () => {
  const { ask, bearer } = await signedIn(
    useFixture(),
    requestLimit({ max: 2, windowMs: 60_000, waitMs: 60_000 }),
  )
  expect((await ask('perfil', bearer('phone'))).status).toBe(200)
  expect((await ask('perfil', bearer('phone'))).status).toBe(200)
  expect((await ask('perfil', bearer('phone'))).status).toBe(429)
})

/** A Lista made by a Pessoa through her own Conta. */
async function made(
  engine: Engine,
  as: { owner: string; account: string },
  input: Parameters<typeof listCreate>[0],
) {
  const done = await engine.run(listCreate(input), as)
  if (done.exitCode !== 0) throw new Error('no list')
  return done.output.id
}

/** Bruno and Ana, each with a Conta, a public Lista and a private one. */
async function withLists(fixture: Fixture) {
  const signed = await signedIn(fixture)
  const { engine, account } = signed
  const ana = await engine.run(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (ana.exitCode !== 0 || ana.output?.kind !== 'account')
    throw new Error('no account')
  const asAna = { owner: ana.output.login.person, account: ana.output.account }
  const asBruno = { owner: 'bruno', account }
  const ranked = await made(engine, asBruno, {
    title: 'Faróis',
    ranked: true,
    items: [{ film: 'tt9000101', note: 'O melhor' }, { film: 'tt9000102' }],
  })
  await made(engine, asBruno, { title: 'Rascunho', visibility: 'private' })
  const open = await made(engine, asAna, { title: 'Da Ana' })
  const secret = await made(engine, asAna, {
    title: 'Segredo',
    visibility: 'private',
  })

  return { ...signed, ana: asAna.owner, ranked, open, secret }
}

test('Entrada pessoal: her Listas, as "Suas Listas" on the site (#2110)', async () => {
  const { ask, bearer } = await withLists(useFixture())
  const mine = await ask('listas', bearer('phone'))
  expect(mine.headers.get('cache-control')).toBe('private, no-store')
  const lists = (await mine.json()) as ListsView
  expect(lists.person).toBe('bruno')
  expect(
    lists.lists.map(({ title, visibility, items }) => [
      title,
      visibility,
      items.length,
    ]),
  ).toEqual(
    expect.arrayContaining([
      ['Faróis', 'public', 2],
      ['Rascunho', 'private', 0],
    ]),
  )
})

test('Entrada pessoal: another Perfil with the Listas she may see, and a Lista opened only when canSee lets her (#2155)', async () => {
  const { ask, bearer, ana, ranked, open, secret } =
    await withLists(useFixture())
  const theirs = (await (
    await ask('perfil?de=' + ana, bearer('phone'))
  ).json()) as ProfileView & ProfileFollow
  expect(theirs.profile.name).toBe('Ana')
  expect(theirs.lists.map((list) => list.title)).toEqual(['Da Ana'])
  expect(theirs.follow).toEqual({ following: false })

  const opened = (await (
    await ask(`lista?id=${ranked}`, bearer('phone'))
  ).json()) as ListPageView
  expect(opened).toMatchObject({
    name: 'Bruno',
    viewer: 'owner',
    list: {
      title: 'Faróis',
      ranked: true,
      items: [
        { film: 'tt9000101', title: 'O Farol de Areia', note: 'O melhor' },
        { film: 'tt9000102', note: null },
      ],
    },
  })
  expect(opened.covers).toHaveProperty('tt9000101')
  const hers = (await (
    await ask(`lista?de=${ana}&id=${open}`, bearer('phone'))
  ).json()) as ListPageView
  expect(hers.viewer).toBe('other')
  const hidden = `lista?de=${ana}&id=${secret}`
  expect((await ask(hidden, bearer('phone'))).status).toBe(404)
  expect((await ask('perfil?de=ninguem', bearer('phone'))).status).toBe(404)
  expect((await ask('lista?de=bruno&id=../x', bearer('phone'))).status).toBe(
    400,
  )
  expect((await ask('lista', bearer('phone'))).status).toBe(400)
  expect((await ask('lista?id=' + open, bearer('phone'))).status).toBe(404)
  expect((await ask('perfil?de=a%2Fb', bearer('phone'))).status).toBe(400)
})

/** Ana, with her own Conta and a public Resenha, whom Bruno follows. */
async function anaFollowed(
  engine: ReturnType<typeof makeEngine>,
  account: string,
) {
  const signed = await engine.run(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.exitCode !== 0 || signed.output?.kind !== 'account')
    throw new Error('no account')
  const ana = {
    account: signed.output.account,
    owner: signed.output.login.person,
  }
  const seen = await engine.run(
    personSeen({
      person: ana.owner,
      film: 'tt9000101',
      source: 'página do filme',
      watched: '2026-11-18',
      rating: '9/10',
      text: 'O farol no fim.',
      spoiler: true,
    }),
    ana,
  )
  if (seen.exitCode !== 0) throw new Error('no watch')
  const followed = await engine.run(follow({ handle: ana.owner }), {
    owner: 'bruno',
    account,
  })
  if (followed.exitCode !== 0) throw new Error('no follow')
  return ana
}

test('Entrada pessoal: her Feed and the Resenhas as the site shows them, with posters and Curtidas; a Bloqueio takes them away (#2111, #2155)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const read = async <T>(path: string) => {
    const response = await ask(path, bearer('phone'))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    return (await response.json()) as T
  }

  const mine = await engine.run(feed({ viewer: 'bruno' }), {
    owner: 'bruno',
    account,
  })
  if (mine.exitCode !== 0) throw new Error('no feed')
  const page = await read<FeedView>('feed')
  expect(page.items).toHaveLength(mine.output.items.length)
  const watch = page.items.find((item) => item.kind === 'watch')
  expect(watch).toMatchObject({
    person: { handle: ana.owner, name: 'Ana' },
    counts: { hearts: 0, comments: 0, hearted: false },
    watch: {
      film: 'tt9000101',
      day: '2026-11-18',
      rating: 9,
      text: 'O farol no fim.',
      spoiler: true,
      source: { kind: 'app' },
    },
  })
  expect(watch).toHaveProperty('poster')

  const writeups = await read<WriteupsView>('resenhas')
  expect(writeups.items).toContainEqual(
    expect.objectContaining({
      person: { handle: ana.owner, name: 'Ana' },
      watch: expect.objectContaining({
        film: 'tt9000101',
        text: 'O farol no fim.',
        spoiler: true,
      }),
    }),
  )
  expect((await ask('feed?antes=', bearer('phone'))).status).toBe(400)
  expect((await ask('resenhas?antes=', bearer('phone'))).status).toBe(400)

  const blocked = await engine.run(block({ handle: 'bruno' }), ana)
  if (blocked.exitCode !== 0) throw new Error('no block')
  expect((await read<FeedView>('feed')).items).toEqual([])
  expect(
    (await read<WriteupsView>('resenhas')).items.some(
      (item) => item.watch.film === 'tt9000101',
    ),
  ).toBe(false)
})

test('Entrada pessoal: she follows and stops following a Perfil, and hearts a watch of someone she follows (#2155)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const act = (path: string, body: unknown, token = 'phone') =>
    ask(path, {
      ...bearer(token),
      method: 'POST',
      headers: {
        ...bearer(token).headers,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  const follows = async () =>
    (
      (await (
        await ask('perfil?de=' + ana.owner, bearer('phone'))
      ).json()) as ProfileFollow
    ).follow

  expect(await follows()).toEqual({ following: true })
  const stop = await act('seguir', { handle: ana.owner, on: false })
  expect(stop.status).toBe(200)
  expect(await stop.json()).toEqual({ following: false })
  expect(await follows()).toEqual({ following: false })
  expect((await act('seguir', { handle: ana.owner, on: true })).status).toBe(
    200,
  )
  expect(await follows()).toEqual({ following: true })

  const watch = (
    (await (await ask('feed', bearer('phone'))).json()) as FeedView
  ).items.find((item) => item.kind === 'watch')
  if (watch?.kind !== 'watch') throw new Error('no watch')
  const hearted = await act('curtir', { target: watch.watch.target, on: true })
  expect(hearted.status).toBe(200)
  expect(await hearted.json()).toEqual({ hearted: true })
  const again = (await (await ask('feed', bearer('phone'))).json()) as FeedView
  expect(
    again.items.find((item) => item.kind === 'watch')?.counts,
  ).toMatchObject({ hearts: 1, hearted: true })
  expect(
    (await act('curtir', { target: watch.watch.target, on: false })).status,
  ).toBe(200)

  expect((await act('curtir', { target: 'diary:nada', on: true })).status).toBe(
    404,
  )
  expect((await act('seguir', { handle: 'a/b', on: true })).status).toBe(400)
  expect((await act('curtir', { on: true })).status).toBe(400)
  expect(
    (await act('seguir', { handle: ana.owner, on: true }, 'mcp')).status,
  ).toBe(403)
})

/** The films of the fixture after Ana's first, each a public watch of hers with a Resenha: a Feed and a Resenhas
 * page and one more. */
const MORE_FILMS = [
  'tt9000102',
  'tt9000103',
  'tt9000104',
  'tt9000105',
  'tt9000106',
  'tt9000201',
  'tt9000202',
  'tt9000203',
  'tt9000301',
  'tt9000302',
  'tt9000303',
  'tt9000401',
  'tt9000402',
  'tt9000403',
  'tt9000501',
  'tt9000502',
  'tt9000503',
  'tt9000601',
  'tt9000602',
  'tt9000701',
]

/** Carla, with her own Conta, whom Bruno follows too; with Ana, a public watch with a Resenha of each of
 * `MORE_FILMS`. Each Conta writes at most 20 at once (`config/limits.toml`): half each. */
async function moreWatches(
  engine: Engine,
  account: string,
  ana: { account: string; owner: string },
) {
  const carla = await engine.run(
    signIn({ sub: 'carla', email: 'carla@example.org', name: 'Carla' }),
  )
  if (carla.exitCode !== 0 || carla.output?.kind !== 'account')
    throw new Error('no account')
  const asCarla = {
    account: carla.output.account,
    owner: carla.output.login.person,
  }
  const followed = await engine.run(follow({ handle: asCarla.owner }), {
    owner: 'bruno',
    account,
  })
  if (followed.exitCode !== 0) throw new Error('no follow')
  for (const [index, film] of MORE_FILMS.entries()) {
    const as = index % 2 ? asCarla : ana
    const seen = await engine.run(
      personSeen({
        person: as.owner,
        film,
        source: 'página do filme',
        watched: `2026-10-${String(index + 1).padStart(2, '0')}`,
        text: 'Mais um.',
      }),
      as,
    )
    if (seen.exitCode !== 0) throw new Error('no watch')
  }
}

test('Entrada pessoal: the next page of Amigos and of the Resenhas follows the first (#2111)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  await moreWatches(engine, account, await anaFollowed(engine, account))
  const read = async <T extends FeedView | WriteupsView>(path: string) => {
    const response = await ask(path, bearer('phone'))
    expect(response.status).toBe(200)
    return (await response.json()) as T
  }
  for (const path of ['feed', 'resenhas']) {
    const first = await read(path)
    expect(first.next).not.toBeNull()
    const second = await read(
      `${path}?antes=${encodeURIComponent(first.next ?? '')}`,
    )
    const films = [...first.items, ...second.items].map((item) =>
      'watch' in item ? item.watch.film : '',
    )
    expect(films).toEqual(expect.arrayContaining(['tt9000101', ...MORE_FILMS]))
    expect(second.items).toHaveLength(1)
  }
})

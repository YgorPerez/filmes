import {
  makeAdmin,
  signUp,
} from '../../../packages/engine/test/data/accounts.ts'
import { comment } from '@filmes/engine'
import { listVersion, newList, type Answer } from '@filmes/finder/edits'
import { listSaveBody, personalClient } from '@filmes/finder/personal'
import { zipOf } from '../../../packages/engine/test/imports/zip.ts'
import { randomBytes } from 'node:crypto'
import { expect, test, onTestFinished, vi } from 'vite-plus/test'
import {
  exportRatings,
  importLetterboxd,
  block,
  setShowHistory,
  setProfilePublic,
  filmPage,
  personRate,
  tvPosition,
  feed,
  follow,
  history,
  publicWriteups,
  listCreate,
  listsOf,
  makeEngine,
  personSeen,
  markEpisodes,
  personStats,
  statsEntries,
  statsTitles,
  statsValues,
  type Engine,
  yearInReview,
} from '@filmes/engine'
import type { PersonalReview } from '@filmes/finder/personal-stats'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  linkKeys,
  protectedPair,
  toldSession,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { personalRequest } from './finder-personal'
import { requestLimit } from './owners'
import type {
  HouseholdStats,
  PersonalStats,
} from '@filmes/finder/personal-stats'
import type {
  HistoryView,
  FeedView,
  ListView,
  ListsView,
  ProfileView,
  ReactionsView,
  WriteupsView,
} from '@filmes/finder/social-views'

/** An engine over the fixture where Bruno has his Conta, and the tokens a
 * verifier knows: a phone's (`finder`) and the MCP connector's (`mcp`). */
async function signedIn(
  fixture: Fixture,
  reads = requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
  requestEngine?: Engine,
  editLock = fixture.root + '/edits.lock',
) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const account = done.output.account
  const tokens: Record<string, string[]> = {
    phone: ['finder', 'offline_access'],
    otherDevice: ['finder', 'offline_access'],
    stale: ['finder'],
    refreshed: ['finder'],
    mcp: ['mcp', 'offline_access'],
    orphan: ['finder'],
  }
  const readers = new Map<string, { account: string; owner: typeof tvOwner }>()
  const verify = async (token: string) => {
    const reader = readers.get(token)
    if (reader)
      return { token, clientId: 'client', scopes: ['finder'], extra: reader }
    const scopes = tokens[token]
    if (!scopes) throw new Error('invalid token')
    return {
      token,
      clientId: token === 'refreshed' ? 'phone' : token,
      scopes,
      extra:
        token === 'orphan'
          ? {}
          : {
              account,
              owner: tvOwner,
              grantedAt: token === 'stale' ? 0 : Date.now(),
            },
    }
  }
  const cursorKey = randomBytes(32)
  const ask = (path: string, init: RequestInit = {}) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/' + path, init),
      path.split('?')[0]!,
      {
        verify,
        engine: requestEngine ?? engine,
        reads,
        cursorKey,
        editLock,
      },
    )
  const bearer = (token: string) => ({
    headers: { authorization: 'Bearer ' + token },
  })
  return { engine, account, ask, bearer, readers }
}

test('the phone reads and changes the switch and the strip of the failure reports of her own Conta', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const change = async (body: object) => {
    const answer = await ask('relatorios', {
      method: 'POST',
      ...bearer('phone'),
      body: JSON.stringify(body),
    })
    return { status: answer.status, body: await answer.json() }
  }
  const on = { reports: { automatic: true, notice: null } }
  expect(await change({})).toEqual({ status: 200, body: on })
  // Whoever the body names, it is hers.
  expect(await change({ person: 'vera', automatic: false })).toEqual({
    status: 200,
    body: { reports: { automatic: false, notice: null } },
  })
  expect((await change({ automatic: 'no' })).status).toBe(400)
  expect((await change({ notice: 'later' })).status).toBe(400)
})

test('CSV lets Ana export IMDb ratings for herself only', async () => {
  const { bearer, engine, account } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const asAna = (person: string) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/exportar', {
        ...bearer('ana'),
        method: 'POST',
        body: JSON.stringify({ person, format: 'imdb' }),
      }),
      'exportar',
      {
        engine,
        cursorKey: randomBytes(32),
        reads: requestLimit({ max: 10, windowMs: 60000, waitMs: 60000 }),
        verify: async (token) => ({
          token,
          clientId: 'client',
          scopes: ['finder'],
          extra: {
            account: ana.account,
            owner: {
              ...tvOwner,
              person: ana.owner,
              name: 'Ana',
              email: 'ana@example.org',
            },
          },
        }),
      },
    )
  expect((await asAna('bruno')).status).toBe(403)
  const second = await asAna(ana.owner)
  expect(second.status).toBe(200)
  const ratings = await engine.run(exportRatings(ana.owner, 'imdb'), ana)
  if (ratings.exitCode !== 0) throw new Error('missing Ana fixture')
  expect(ratings.output.content).toContain('tt9000101')
  expect(await second.json()).toEqual({
    person: ana.owner,
    format: 'imdb',
    content: ratings.output.content,
  })
})

test('CSV validates the profile and format and returns each export without caching', async () => {
  const { ask, bearer, engine } = await signedIn(useFixture())
  const download = (person: string, format: string) =>
    ask('exportar', {
      ...bearer('phone'),
      method: 'POST',
      body: JSON.stringify({ person, format }),
    })
  expect((await download('iara', 'imdb')).status).toBe(403)
  expect((await download('bruno', 'zip')).status).toBe(400)
  for (const format of [
    'imdb',
    'letterboxd',
    'letterboxd-watchlist',
  ] as const) {
    const file = await download('bruno', format)
    expect(file.status).toBe(200)
    expect(file.headers.get('cache-control')).toContain('no-store')
    const expected = await engine.run(exportRatings('bruno', format))
    if (expected.exitCode !== 0) throw new Error('missing fixture')
    expect(await file.json()).toEqual({
      person: 'bruno',
      format,
      content: expected.output.content,
    })
  }
})

test('Entrada pessoal: only a live finder token opens her screens; a cookie, an MCP token or another verb do not (#2102)', async () => {
  const { account, ask, bearer, readers } = await signedIn(useFixture())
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
  // A client of the ChatGPT pilot has the Sessions tools only (ADR 0007).
  const pilot = { account, owner: tvOwner, chatgpt: true }
  readers.set('chatgpt', pilot)
  const chatgpt = await ask('perfil', bearer('chatgpt'))
  expect(chatgpt.status).toBe(403)
  expect(await chatgpt.json()).toEqual({ error: 'insufficient_scope' })
  expect(
    (await ask('perfil', { ...bearer('phone'), method: 'POST' })).status,
  ).toBe(405)
  expect((await ask('seguir', bearer('phone'))).status).toBe(405)
  expect((await ask('nada', bearer('phone'))).status).toBe(404)
})

test('follower preview hides the phone viewer’s private history', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const saved = await engine.run(
    setShowHistory({ person: 'bruno', show: false }),
    { owner: 'bruno', account },
  )
  expect(saved.exitCode).toBe(0)
  const read = async (path: string) => (await ask(path, bearer('phone'))).json()
  expect(await read('historico?de=bruno&como=seguidor')).toMatchObject({
    items: [],
    total: 0,
  })
  expect(await read('historico')).not.toMatchObject({ total: 0 })
  // Bruno has no anime: the app is not told to offer it (#3189).
  expect(await read('historico?tipo=anime')).toMatchObject({
    items: [],
    total: 0,
    kinds: expect.not.arrayContaining(['anime']),
  })
  expect(await read('perfil?como=seguidor')).toMatchObject({
    asFollower: 'open',
  })
  const closed = await engine.run(
    setProfilePublic({
      person: 'bruno',
      public: false,
      author: { name: 'Bruno', email: 'bruno@example.org' },
    }),
    { owner: 'bruno', account },
  )
  expect(closed.exitCode).toBe(0)
  expect(await read('perfil?como=seguidor')).toMatchObject({
    asFollower: 'closed',
    lists: [],
  })
  expect(await read('perfil')).toMatchObject({
    profile: { handle: 'bruno', public: false },
  })
})

test('Entrada pessoal: her Perfil and her Histórico, as she sees them, never cached', async () => {
  const { engine, ask, bearer } = await signedIn(useFixture())
  const profile = await ask('perfil', bearer('phone'))
  expect(profile.status).toBe(200)
  expect(profile.headers.get('cache-control')).toBe('private, no-store')
  const body = (await profile.json()) as Record<string, unknown>
  expect(body).toMatchObject({
    profile: { handle: 'bruno', name: 'Bruno' },
    follow: null,
  })
  expect(JSON.stringify(body)).not.toContain('@')

  const mine = await engine.run(
    history({ person: 'bruno', viewer: 'bruno', limit: 20 }),
    { owner: 'bruno' },
  )
  if (mine.exitCode !== 0) throw new Error('no history')
  const page = (await (await ask('historico', bearer('phone'))).json()) as {
    items: { film: string; source: string }[]
    total: number
    next: string | null
  }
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
  expect(
    (
      await engine.run(
        markEpisodes({
          person: 'bruno',
          show: 'tt9050701',
          episodes: ['tt9050711'],
          date: '2025-01-05',
        }),
        { owner: 'bruno' },
      )
    ).exitCode,
  ).toBe(0)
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
  expect(all.shows).toMatchObject({
    shows: mine.output.shows.shows,
    episodes: mine.output.shows.episodes,
    minutes: mine.output.shows.minutes,
    started: mine.output.shows.started,
    withoutDuration: mine.output.shows.withoutDuration,
    mostWatched: mine.output.shows.mostWatched.map(
      ({ showId, title, episodes }) => ({ id: showId, title, episodes }),
    ),
  })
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

test('the phone reads her whole Estatísticas as the site counts them, a page at a time (#3195)', async () => {
  const { engine, ask, bearer } = await signedIn(useFixture())
  const phone = personalClient(async (_, { path, query = {} }) => {
    const reply = await ask(
      `${String(path)}?${new URLSearchParams(query as Record<string, string>)}`,
      bearer('phone'),
    )
    if (!reply.ok) throw new Error(String(reply.status))
    return reply.json()
  }).statsPages
  const as = { owner: 'bruno' }
  const watch = await engine.run(
    personSeen({ person: 'bruno', film: 'tt9000104', watched: '2025-01-01' }),
    as,
  )
  expect(watch.exitCode).toBe(0)
  const all = { person: 'bruno', period: 'all', kind: 'all' } as const
  const asked = { year: null, kind: 'all' } as const
  const [page, values] = [
    await phone.page(asked),
    await engine.run(statsValues(all), as),
  ]
  expect(page).toMatchObject({ name: 'Bruno', own: true, person: 'bruno' })
  expect(page.opening.values).toEqual(values.output)
  // What it opens on comes with it; the rest, as she asks for it.
  const { total, titles } = page.opening.titles['total']!
  const first = await phone.titles(asked, 'total', 0)
  expect(first.total).toBe(total)
  expect(first.titles.slice(0, titles.length)).toMatchObject(
    titles.map(({ id, rating }) => ({ id, rating })),
  )
  const engineTitles = await engine.run(
    statsTitles({ ...all, of: 'total', offset: 1 }),
    as,
  )
  const rest = await phone.titles(asked, 'total', 1)
  expect(rest).toMatchObject(
    engineTitles.exitCode === 0
      ? { total: engineTitles.output.total, titles: engineTitles.output.titles }
      : {},
  )
  for (const order of ['watched', 'rated'] as const) {
    const list = await engine.run(
      statsEntries({ ...all, of: 'genres', order }),
      as,
    )
    if (list.exitCode !== 0) throw new Error('no list')
    expect(await phone.entries(asked, 'genres', order, 0)).toMatchObject({
      total: list.output.total,
      entries: list.output.entries,
    })
  }
  // The page opens without them: each is asked for as it is drawn.
  expect((await phone.page(asked)).opening.lists).toEqual({})
  // A year and a kind cut the same page.
  const year = 2025
  const cut = await engine.run(
    statsValues({ person: 'bruno', period: { year }, kind: 'films' }),
    as,
  )
  expect((await phone.page({ year, kind: 'films' })).opening.values).toEqual(
    cut.output,
  )
  // Someone she may see, under her name and not as hers; no one else.
  expect(await phone.page({ ...asked, person: 'iara' })).toMatchObject({
    name: 'Iara',
    own: false,
  })
  await expect(phone.page({ ...asked, person: 'ninguem' })).rejects.toThrow(
    '404',
  )
  await expect(phone.titles(asked, 'nada', 0)).rejects.toThrow('404')
  expect(
    (await ask('estatisticas?como=outra&alvo=tudo', bearer('phone'))).status,
  ).toBe(400)
})

test('the phone opens the selected year and shares only the Perfil address (#2368)', async () => {
  const fixture = useFixture()
  const { ask, bearer, engine } = await signedIn({
    ...fixture,
    // TMDB's recorded answers give the covers.
    vars: {
      ...fixture.vars,
      FILMES_TMDB_CHAVE: 'x',
      FILMES_GRAVACOES: RECORDINGS,
    },
  })
  const read = (year: number, p = 'bruno') =>
    ask(
      'estatisticas?ano=' + year + '&p=' + p + '&retrospectiva=1',
      bearer('phone'),
    )
  const watch = await engine.run(
    personSeen({
      person: 'bruno',
      film: 'tt9000104',
      watched: '2025-01-01',
      source: 'página do filme',
      rating: '4.5',
      private: true,
    }),
    { owner: 'bruno' },
  )
  expect(watch.exitCode).toBe(0)
  for (const year of [2025, 1901]) {
    const stats = await engine.run(
      personStats({ person: 'bruno', period: { year } }),
      { owner: 'bruno' },
    )
    if (stats.exitCode !== 0) throw new Error('no stats')
    const { films, minutes } = stats.output.totals
    expect(await (await read(year)).json()).toMatchObject({
      year,
      name: 'Bruno',
      totals: { films, minutes },
      shows: { episodes: stats.output.shows.episodes },
      sharePath: '/u/bruno/retrospectiva/' + year + '?tipo=tudo',
      sessions: expect.any(Number),
    })
  }
  // The year's highest Notas come with their covers.
  expect(await (await read(2025)).json()).toMatchObject({
    top: [{ filmId: 'tt9000104', poster: expect.stringContaining('/') }],
  })
  expect(await (await read(2026)).json()).toMatchObject({
    year: 2026,
    soon: true,
  })
  expect((await read(1901, 'ninguem')).status).toBe(404)
  expect(await (await read(1901, 'iara')).json()).not.toHaveProperty(
    'sharePath',
  )
})

test("the phone reads each kind's story of the year, and an app that names none still reads the films' (#3323)", async () => {
  const { ask, bearer, engine } = await signedIn(useFixture())
  const read = async (more = '') => {
    const reply = await ask(
      'estatisticas?ano=2024&p=bruno&retrospectiva=1' + more,
      bearer('phone'),
    )
    return reply.status === 200
      ? ((await reply.json()) as Extract<PersonalReview, { totals: unknown }>)
      : reply.status
  }
  const answers = []
  for (const [kind, word] of [
    ['all', 'tudo'],
    ['films', 'filmes'],
    ['shows', 'series'],
    ['anime', 'anime'],
  ] as const) {
    const told = await engine.run(
      yearInReview({ person: 'bruno', year: 2024, kind }),
      { owner: 'bruno' },
    )
    if (told.exitCode !== 0) throw new Error('no review')
    const { top, first, last } = told.output.highlights
    const answer = await read('&alvo=' + word)
    if (typeof answer === 'number') throw new Error(String(answer))
    expect(answer).toMatchObject({
      kind,
      sharePath: '/u/bruno/retrospectiva/2024?tipo=' + word,
    })
    expect(answer.values.top.map(({ filmId }) => filmId)).toEqual(
      top.map(({ filmId }) => filmId),
    )
    expect(answer.values.first?.date).toBe(first?.date)
    expect(answer.values.last?.date).toBe(last?.date)
    answers.push(answer)
  }
  expect(await read()).toEqual({
    ...answers[1],
    sharePath: '/u/bruno/retrospectiva/2024?tipo=tudo',
  })
  expect(await read('&alvo=outro')).toBe(400)
})

test('the phone keeps Casa statistics separate from personal history (#2368)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const read = (query: string) =>
    ask('estatisticas?casa=' + query, bearer('phone'))
  expect(await (await read(tvCasa + '&ano=1901')).json()).toMatchObject({
    year: 1901,
    sessions: 0,
  })
  const result = await (await read(tvCasa + '&ano=1901&retrospectiva=1')).json()
  expect(result).toMatchObject({
    year: 1901,
    sessions: 0,
    sharePath: '/casas/casa-do-bruno/retrospectiva/1901',
    // No Session of 1901 or before today's year: nothing open to offer.
    years: [],
  })
  expect(result).not.toHaveProperty('totals')
  expect((await read('outra&ano=2025&retrospectiva=1')).status).toBe(404)
})

test('the phone draws the Casa and the two side by side, and what each one said of a film stays on the server (#3196)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  await toldSession(engine, { owner: 'bruno', account })
  const casa = (await (
    await ask('estatisticas?casa=' + tvCasa, bearer('phone'))
  ).json()) as HouseholdStats
  expect(casa.values).toMatchObject({
    sessions: 1,
    told: 1,
    chosen: [{ title: 'Pequenos Milagres', reactions: [] }],
  })
  expect(casa.values.people.map(({ key, name }) => [key, name])).toEqual([
    ['bruno', 'Bruno'],
    ['iara', 'Iara'],
    ['teo', 'Teo'],
  ])
  const both = (await (
    await ask('estatisticas?p=bruno,iara', bearer('phone'))
  ).json()) as PersonalStats
  expect(both.together?.group).toMatchObject({
    sessions: 1,
    chosen: [{ title: 'Pequenos Milagres', reactions: [] }],
  })
  const { sides, pair } = both.together!.compare
  expect(sides.map(({ person }) => person.name)).toEqual(['Você', 'Iara'])
  // The same colour beside the other as in the Casa.
  expect(sides.map(({ person }) => person.color)).toEqual(
    casa.values.people.slice(0, 2).map(({ color }) => color),
  )
  expect(pair?.bothSeen).toBe(both.comparison?.bothSeen)
})

test("the phone offers the years of the Casa's Retrospectiva that are open (#3325)", async () => {
  const fixture = useFixture()
  const { engine, account, ask, bearer } = await signedIn(fixture)
  // Today's year, not open yet.
  await toldSession(engine, { owner: 'bruno', account })
  const past = makeEngine({ ...fixture.vars, FILMES_HOJE: '2025-06-07' })
  onTestFinished(past.dispose)
  await toldSession(past, { owner: 'bruno' })
  const read = async (year: number) =>
    (
      await ask(
        `estatisticas?casa=${tvCasa}&ano=${year}&retrospectiva=1`,
        bearer('phone'),
      )
    ).json()
  expect(await read(2025)).toMatchObject({ sessions: 1, years: [2025] })
  expect(await read(2026)).not.toHaveProperty('years')
})

test('a comparison uses the same period for both people and refuses unknown viewers (#2367)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const compare = (person: string) =>
    ask('estatisticas?ano=1901&p=bruno,' + person, bearer('phone'))
  expect(await (await compare('iara')).json()).toMatchObject({
    year: 1901,
    totals: { films: 0 },
    group: { sessions: 0 },
    others: [{ name: 'Iara', totals: { films: 0 }, shows: { episodes: 0 } }],
  })
  const denied = await compare('ninguem')
  expect(denied.status).toBe(404)
  expect(await denied.json()).toEqual({ error: 'not_found' })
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

/** Bruno's Listas Faróis (ranked) and Rascunho (private), and Ana's Da Ana and Segredo (private). */
async function withLists(fixture: ReturnType<typeof useFixture>) {
  const { engine, account, ask, bearer } = await signedIn(fixture)
  const ana = await engine.run(
    signedUp({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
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
  await made(engine, asAna, { title: 'Da Ana' })
  const secret = await made(engine, asAna, {
    title: 'Segredo',
    visibility: 'private',
  })
  return { engine, ask, bearer, asAna, asBruno, ranked, secret }
}

test('a comparison cannot read a different account by its known slug (#2367)', async () => {
  const { ask, bearer, asAna } = await withLists(useFixture())
  const denied = await ask(
    'estatisticas?p=bruno,' + asAna.owner,
    bearer('phone'),
  )
  expect(denied.status).toBe(404)
  expect(await denied.json()).toEqual({ error: 'not_found' })
  const annual = await ask(
    'estatisticas?ano=1901&retrospectiva=1&p=' + asAna.owner,
    bearer('phone'),
  )
  expect(annual.status).toBe(404)
})

test('Entrada pessoal: her Listas and the public ones of another Perfil (#2110)', async () => {
  const { engine, ask, bearer, asAna, asBruno } = await withLists(useFixture())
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
  // The site's own builder, as it built it (ADR 0017).
  const raw = await engine.run(
    listsOf({ handle: 'bruno', viewer: 'bruno' }),
    asBruno,
  )
  expect(lists.lists).toEqual(raw.exitCode === 0 ? raw.output.lists : null)

  const theirs = (await (
    await ask('listas?de=' + asAna.owner, bearer('phone'))
  ).json()) as ListsView
  expect(theirs.lists.map((list) => list.title)).toEqual(['Da Ana'])
})

test('Entrada pessoal: a Lista brings the poster of each film it shows, in the Feed and on a Perfil (#2987)', async () => {
  const { engine, ask, bearer, asAna, asBruno } = await withLists(useFixture())
  await made(engine, asAna, {
    title: 'Da praia',
    items: [{ film: 'tt9000101' }, { film: 'tt9000102' }],
  })
  const followed = await engine.run(follow({ handle: asAna.owner }), asBruno)
  if (followed.exitCode !== 0) throw new Error('no follow')
  const read = async (path: string) =>
    (await (await ask(path, bearer('phone'))).json()) as FeedView & ProfileView

  const poster = null
  expect((await read('feed?blocos=1')).items).toContainEqual(
    expect.objectContaining({
      kind: 'list',
      list: expect.objectContaining({
        title: 'Da praia',
        preview: [
          expect.objectContaining({ film: 'tt9000101', poster }),
          expect.objectContaining({ film: 'tt9000102', poster }),
        ],
      }),
    }),
  )
  expect(await read('perfil?de=' + asAna.owner)).toMatchObject({
    listCovers: { tt9000101: poster, tt9000102: poster },
  })
})

test('Entrada pessoal: a Lista opens only when canSee lets her (#2110)', async () => {
  const { ask, bearer, asAna, ranked, secret } = await withLists(useFixture())
  const theirs = (await (
    await ask('listas?de=' + asAna.owner, bearer('phone'))
  ).json()) as ListsView
  const opened = (await (
    await ask('lista?id=' + ranked, bearer('phone'))
  ).json()) as ListView
  expect(opened).toMatchObject({
    viewer: 'owner',
    name: 'Bruno',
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
  const anas = theirs.lists[0]?.id ?? ''
  expect(
    (await ask(`lista?id=${anas}&de=${asAna.owner}`, bearer('phone'))).status,
  ).toBe(200)
  // A Lista under another Perfil's handle is the same 404.
  expect((await ask('lista?id=' + anas, bearer('phone'))).status).toBe(404)
  expect(
    (await ask(`lista?id=${secret}&de=${asAna.owner}`, bearer('phone'))).status,
  ).toBe(404)
  expect((await ask('lista?id=' + secret, bearer('phone'))).status).toBe(404)
  expect((await ask('listas?de=ninguem', bearer('phone'))).status).toBe(404)
  expect((await ask('lista?id=../x', bearer('phone'))).status).toBe(400)
  expect((await ask('lista', bearer('phone'))).status).toBe(400)
  expect((await ask('listas?de=a%2Fb', bearer('phone'))).status).toBe(400)
})

/** Ana, with her own Conta and a public Resenha, whom Bruno follows. */
async function anaFollowed(
  engine: ReturnType<typeof makeEngine>,
  account: string,
) {
  const signed = await engine.run(
    signedUp({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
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

type Page = { items: Record<string, unknown>[]; next: string | null }

test('Entrada pessoal: her Feed and the Resenhas, as the site builds them; a Bloqueio takes them away (#2111, #2155)', async () => {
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
  const page = await read<FeedView>('feed?blocos=1')
  expect(page.items).toHaveLength(mine.output.items.length)
  const watch = page.items.find((item) => item.kind === 'watch')
  expect(watch).toMatchObject({
    person: { handle: ana.owner, name: 'Ana' },
    watch: {
      film: 'tt9000101',
      day: '2026-11-18',
      rating: 9,
      text: 'O farol no fim.',
      spoiler: true,
      source: { kind: 'app' },
    },
    counts: { hearts: 0, comments: 0 },
  })
  expect(watch).toHaveProperty('poster')
  // What a Curtida names, as on the site.
  expect(watch?.kind === 'watch' && watch.watch.target).toMatch(/^[a-z]+:/)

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
  expect((await read<FeedView>('feed?blocos=1')).items).toEqual([])
  expect(
    (await read<WriteupsView>('resenhas')).items.some(
      (item) => item.watch.film === 'tt9000101',
    ),
  ).toBe(false)
})

test('Entrada pessoal: a Finder that asks for blocks gets them and their films by page; an older one, the items it knows (#2960)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const more = await engine.run(
    personSeen({
      person: ana.owner,
      film: 'tt9000102',
      source: 'página do filme',
      watched: '2026-11-17',
    }),
    ana,
  )
  if (more.exitCode !== 0) throw new Error('no watch')
  const read = async (path: string) => {
    const response = await ask(path, bearer('phone'))
    expect(response.status).toBe(200)
    return (await response.json()) as Record<string, unknown>
  }

  const id = 'semana-2026-11-16'
  const films = [{ film: 'tt9000101', rating: 9 }, { film: 'tt9000102' }]
  const asked = (await read('feed?blocos=1')) as unknown as FeedView
  expect(asked.items).toMatchObject([
    {
      kind: 'block',
      id,
      target: `watches:${ana.owner}.${id}`,
      person: { handle: ana.owner, name: 'Ana' },
      films: 2,
      watches: films,
      counts: { hearts: 0, comments: 0, hearted: false },
    },
  ])
  // An item says what an old Finder draws: each film, alone.
  expect(await read('feed')).toMatchObject({
    items: [
      { kind: 'watch', watch: { film: 'tt9000101' } },
      { kind: 'watch', watch: { film: 'tt9000102' } },
    ],
  })

  const page = `bloco?de=${ana.owner}&id=${id}`
  expect(await read(page)).toMatchObject({
    author: { handle: ana.owner, name: 'Ana' },
    block: { id, films: 2, watches: films, next: null },
  })
  for (const bad of [`${page}x`, `${page}&antes=`, 'bloco?de=../x&id=' + id])
    expect((await ask(bad, bearer('phone'))).status).toBe(400)

  const blocked = await engine.run(block({ handle: 'bruno' }), ana)
  if (blocked.exitCode !== 0) throw new Error('no block')
  expect((await ask(page, bearer('phone'))).status).toBe(404)
})

test('Entrada pessoal: an older Finder gets the films of an import as one import (#2960)', async () => {
  const fixture = useFixture()
  const { engine, account, ask, bearer } = await signedIn({
    ...fixture,
    vars: {
      ...fixture.vars,
      FILMES_TMDB_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: RECORDINGS,
    },
  })
  const ana = await anaFollowed(engine, account)
  const imported = await engine.run(
    importLetterboxd({
      person: ana.owner,
      original: 'letterboxd-ana.zip',
      content: zipOf([
        [
          'diary.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
            '2024-07-02,Maré Baixa,2015,https://boxd.it/d2,,,,2024-07-01\n' +
            '2025-01-05,Rio Abaixo,2014,https://boxd.it/d3,3,,,2025-01-04\n',
        ],
      ]),
      author: { name: 'Teste', email: 'teste@example.org' },
    }),
    ana,
  )
  if (imported.exitCode !== 0) throw new Error('no import')
  const read = async (path: string) =>
    (await (await ask(path, bearer('phone'))).json()) as { items: unknown[] }

  expect((await read('feed?blocos=1')).items).toContainEqual(
    expect.objectContaining({ kind: 'block', films: 2, source: 'letterboxd' }),
  )
  expect((await read('feed')).items).toContainEqual(
    expect.objectContaining({
      kind: 'imports',
      source: { kind: 'letterboxd' },
      day: '2025-01-04',
      watches: [
        expect.objectContaining({ title: 'Rio Abaixo' }),
        expect.objectContaining({ title: 'Maré Baixa' }),
      ],
    }),
  )
})

/** A POST of the phone, as her Conta. */
const act = (
  ask: (path: string, init?: RequestInit) => Promise<Response>,
  action: string,
  body: unknown,
) =>
  ask(action, {
    method: 'POST',
    headers: { authorization: 'Bearer phone' },
    body: JSON.stringify(body),
  })

test('Entrada pessoal: from the phone she opens another Perfil and follows it, as on the site (#2155)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const profile = async () =>
    (await (
      await ask('perfil?de=' + ana.owner, bearer('phone'))
    ).json()) as ProfileView
  expect(await profile()).toMatchObject({
    profile: { handle: ana.owner, name: 'Ana' },
    follow: { following: true },
  })
  expect(
    (await act(ask, 'seguir', { handle: ana.owner, on: false })).status,
  ).toBe(200)
  expect((await profile()).follow).toEqual({ following: false })
  expect(
    (await act(ask, 'seguir', { handle: ana.owner, on: true })).status,
  ).toBe(200)
  expect((await profile()).follow).toEqual({ following: true })
  // Her own Perfil has no button.
  expect((await act(ask, 'seguir', { handle: 'bruno', on: true })).status).toBe(
    400,
  )
})

test('Entrada pessoal: from the phone she opens her Perfil to invite, and cancels the invite (#3201)', async () => {
  const { engine, account, ask, bearer } = await signedIn(
    linkKeys(useFixture()),
  )
  const author = { name: 'Bruno', email: 'bruno@example.org' }
  const closed = await engine.run(
    setProfilePublic({ person: 'bruno', public: false, author }),
    { owner: 'bruno', account },
  )
  expect(closed.exitCode).toBe(0)
  const read = async () => (await ask('convite', bearer('phone'))).json()
  const make = async (body: unknown) => act(ask, 'convite-criar', body)
  expect(await read()).toEqual({ profile: 'closed', live: null })
  expect(await (await make({ open: false })).json()).toEqual({
    ok: true,
    invite: { profile: 'closed', live: null },
  })
  const live = {
    url: expect.stringContaining('/u/bruno#convite=') as unknown,
    lastDay: '2026-11-26',
  }
  expect(await (await make({ open: true })).json()).toEqual({
    ok: true,
    invite: { profile: 'open', live },
  })
  expect(await read()).toEqual({ profile: 'open', live })
  expect((await make({})).status).toBe(400)
  expect((await act(ask, 'convite-cancelar', {})).status).toBe(200)
  expect(await read()).toEqual({ profile: 'open', live: null })
})

test('Entrada pessoal: from the phone she edits and removes an entry of her Diário, as on the site (#2983)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const seen = await engine.run(
    personSeen({
      person: 'bruno',
      film: 'tt9000401',
      watched: '2026-11-10',
      author: { name: 'Bruno', email: 'bruno@example.org' },
    }),
    { owner: 'bruno', account },
  )
  expect(seen.exitCode).toBe(0)
  const entry = async () => {
    const reply = await ask('historico', bearer('phone'))
    const { items } = (await reply.json()) as HistoryView
    return items.find((item) => item.film === 'tt9000401')
  }
  const id = (await entry())!.id
  const post = { action: 'editar', origin: 'app', id }
  const edited = await act(ask, 'diario', {
    ...post,
    day: '12/11/2026',
    rating: '7',
    thought: 'Bonito.',
    onlyMe: 'sim',
  })
  expect(await edited.json()).toEqual({ ok: true })
  expect(await entry()).toMatchObject({
    day: '2026-11-12',
    rating: 7,
    text: 'Bonito.',
    visibility: 'private',
  })
  const refused = await act(ask, 'diario', { ...post, day: '31/02/2026' })
  expect(refused.status).toBe(400)
  expect(await refused.json()).toEqual({ error: 'pedido' })
  expect((await act(ask, 'diario', { ...post, day: 12 })).status).toBe(400)
  // An edit gives the entry a new id.
  const removal = { ...post, action: 'apagar', id: (await entry())!.id }
  expect((await act(ask, 'diario', removal)).status).toBe(200)
  expect((await entry())?.id).not.toBe(removal.id)
  const gone = await act(ask, 'diario', removal)
  expect(gone.status).toBe(404)
  expect(await gone.json()).toEqual({ error: 'alvo' })
})

test('Entrada pessoal: from the phone’s own Conta she changes her Favoritos (#3197, #3087)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const send = async (path: string, init: RequestInit) => {
    const answer = await ask(path, { ...init, ...bearer('phone') })
    expect(answer.status).toBe(200)
    return answer.json()
  }
  // What the native side does of each request (`PersonalAccount.kt`).
  const phone = personalClient((_action, { op, path, query, body }) =>
    op === 'agir'
      ? send(String(path), { method: 'POST', body: JSON.stringify(body) })
      : send(
          `${String(path)}?${new URLSearchParams(query as Record<string, string>)}`,
          {},
        ),
  )
  const { choices, save } = phone.favorites
  expect(await choices({})).toMatchObject({
    source: 'ratings',
    titles: [
      { film: 'tt9000101' },
      { film: 'tt9000401' },
      {},
      {},
      {},
      {},
      {},
      {},
      {},
      {},
      {},
    ],
  })
  expect(await choices({ query: 'vila serena' })).toMatchObject({
    titles: [{ film: 'tt9050701', kind: 'show' }],
  })

  await save(['tt9050701', 'tt9000101'])
  expect((await phone.profile()).favorites).toMatchObject([
    { film: 'tt9050701', kind: 'show' },
    { film: 'tt9000101', kind: 'film' },
  ])

  const refused = async (films: unknown) =>
    (
      await ask('favoritos', {
        method: 'POST',
        ...bearer('phone'),
        body: JSON.stringify({ films }),
      })
    ).status
  expect(await refused('tt9000101')).toBe(400)
  expect(await refused(['tt1', 'tt2', 'tt3', 'tt4', 'tt5'])).toBe(400)
  expect((await phone.profile()).favorites).toHaveLength(2)
})

test('Entrada pessoal: from the phone she hearts and comments on another Perfil, as on the site (#2155)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const history = (await (
    await ask('historico?de=' + ana.owner, bearer('phone'))
  ).json()) as { items: { film: string; target: string }[] }
  const target = history.items[0]?.target ?? ''
  expect(history.items[0]?.film).toBe('tt9000101')
  expect((await act(ask, 'curtir', { target, on: true })).status).toBe(200)
  expect(
    (await act(ask, 'comentar', { target, text: 'Que final!' })).status,
  ).toBe(200)
  const reactions = (await (
    await ask('reacoes?alvo=' + encodeURIComponent(target), bearer('phone'))
  ).json()) as ReactionsView
  expect(reactions).toMatchObject({
    hearts: 1,
    hearted: true,
    total: 1,
    comments: [{ author: 'bruno', text: 'Que final!' }],
  })
  const id = reactions.comments[0]?.id ?? ''
  expect((await act(ask, 'comentario-apagar', { id })).status).toBe(200)
  expect((await act(ask, 'comentar', { target, text: '' })).status).toBe(400)
  expect((await act(ask, 'curtir', { target: 'x', on: true })).status).toBe(400)
  expect(
    (await ask('curtir', { ...bearer('phone'), method: 'POST', body: '[' }))
      .status,
  ).toBe(400)
})

test('Entrada pessoal: from the phone she finds, reports and blocks another Perfil, as on the site (#2155)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const found = (await (
    await ask('pessoas?q=Ana', bearer('phone'))
  ).json()) as { results: { handle: string; following: boolean }[] }
  expect(found.results).toContainEqual(
    expect.objectContaining({ handle: ana.owner, following: true }),
  )
  const followers = (await (
    await ask('seguidores?de=' + ana.owner, bearer('phone'))
  ).json()) as { list: { people: { handle: string }[] } }
  expect(followers.list.people.map((p) => p.handle)).toEqual(['bruno'])

  expect(
    (
      await act(ask, 'denunciar', {
        target: 'profile:' + ana.owner,
        reason: 'spam',
      })
    ).status,
  ).toBe(200)
  expect((await act(ask, 'bloquear', { handle: ana.owner })).status).toBe(200)
  expect((await ask('perfil?de=' + ana.owner, bearer('phone'))).status).toBe(
    404,
  )
})

test('Entrada pessoal: she makes, edits, copies and deletes Listas from the phone (#2155)', async () => {
  const { engine, account, ask, bearer, readers } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  readers.set('ana', {
    account: ana.account,
    owner: {
      person: ana.owner,
      name: 'Ana',
      email: 'ana@example.org',
      admin: false,
    },
  })
  const theirs = await made(engine, ana, {
    title: 'Da Ana',
    items: [{ film: 'tt9000101', note: 'Lindo' }],
  })
  const matches = await ask('lista-filmes?q=Farol', bearer('phone'))
  expect(matches.status).toBe(200)
  expect(await matches.json()).toMatchObject({
    films: expect.arrayContaining([
      expect.objectContaining({ id: 'tt9000101' }),
    ]),
  })
  // The séries too, anime or not (#3189).
  const shows = await ask('lista-filmes?q=Pequenos Espíritos', bearer('phone'))
  expect(await shows.json()).toMatchObject({
    films: [{ id: 'tt9271302', kind: 'show', anime: true }],
  })
  const created = (await (
    await act(ask, 'lista-criar', { title: 'Faróis' })
  ).json()) as { ok: boolean; id: string }
  expect(created.ok).toBe(true)
  const open = async (id: string) =>
    (await (await ask('lista?id=' + id, bearer('phone'))).json()) as ListView
  expect((await open(created.id)).list.visibility).toBe('private')

  const save = {
    id: created.id,
    title: 'Faróis do mar',
    description: null,
    ranked: true,
    visibility: 'public',
    items: [
      { film: 'tt9000102', note: null },
      { film: 'tt9000101', note: 'O melhor' },
    ],
  }
  expect((await act(ask, 'lista-salvar', save)).status).toBe(200)
  expect((await open(created.id)).list).toMatchObject({
    title: 'Faróis do mar',
    ranked: true,
    visibility: 'public',
    items: [{ film: 'tt9000102' }, { film: 'tt9000101', note: 'O melhor' }],
  })
  const reopen = () => ask('lista?de=bruno&id=' + created.id, bearer('ana'))
  expect(await (await reopen()).json()).toMatchObject({
    viewer: 'other',
    list: save,
  })
  const hidden = { ...save, visibility: 'private' }
  expect((await act(ask, 'lista-salvar', hidden)).status).toBe(200)
  expect((await open(created.id)).list).toMatchObject(hidden)
  expect((await reopen()).status).toBe(404)
  const unknown = { ...save, items: [{ film: 'tt0000000', note: null }] }
  expect((await act(ask, 'lista-salvar', unknown)).status).toBe(400)
  // Another's Lista she may only copy.
  expect((await act(ask, 'lista-salvar', { ...save, id: theirs })).status).toBe(
    404,
  )
  const copy = (await (
    await act(ask, 'lista-copiar', { id: theirs })
  ).json()) as { id: string }
  expect((await open(copy.id)).list).toMatchObject({
    title: 'Da Ana',
    visibility: 'private',
    items: [{ film: 'tt9000101', note: 'Lindo' }],
  })
  expect((await act(ask, 'lista-excluir', { id: created.id })).status).toBe(200)
  expect((await ask('lista?id=' + created.id, bearer('phone'))).status).toBe(
    404,
  )
  expect((await act(ask, 'lista-criar', { title: '' })).status).toBe(400)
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
    signedUp({ sub: 'carla', email: 'carla@example.org', name: 'Carla' }),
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
        // A week each, so each is an item of the Feed (#2960).
        watched: new Date(Date.UTC(2026, 0, 1 + 7 * index))
          .toISOString()
          .slice(0, 10),
        text: 'Mais um.',
      }),
      as,
    )
    if (seen.exitCode !== 0) throw new Error('no watch')
  }
}

test('Entrada pessoal: the next page of Amigos comes from a sealed cursor she cannot forge (#2111)', async () => {
  const { engine, account, ask, bearer } = await signedIn(useFixture())
  await moreWatches(engine, account, await anaFollowed(engine, account))
  const as = { owner: 'bruno', account }
  const read = async (path: string) => {
    const response = await ask(path, bearer('phone'))
    expect(response.status).toBe(200)
    return (await response.json()) as Page
  }
  const pages = [
    {
      path: 'feed',
      raw: await engine.run(feed({ viewer: 'bruno' }), as),
      film: (item: Record<string, unknown>) =>
        (item['watch'] as { film: string }).film,
    },
    {
      path: 'resenhas',
      raw: await engine.run(publicWriteups({ viewer: 'bruno' }), as),
      film: (item: Record<string, unknown>) =>
        (item['watch'] as { film: string }).film,
    },
  ]
  for (const { path, raw, film } of pages) {
    const engineNext = raw.exitCode === 0 ? raw.output.next : null
    const first = await read(path)
    const next = first.next ?? ''
    expect(next).not.toBe('')
    // The engine's key ends with the Fato id (or the Lista id).
    expect(next).not.toContain(engineNext?.split(' ').at(-1))
    const second = await read(`${path}?antes=${encodeURIComponent(next)}`)
    expect([...first.items, ...second.items].map(film)).toEqual(
      expect.arrayContaining(['tt9000101', ...MORE_FILMS]),
    )
    expect(second.items).toHaveLength(1)
    const forged = `${path}?antes=${encodeURIComponent(engineNext ?? '')}`
    expect((await ask(forged, bearer('phone'))).status).toBe(400)
  }
})

test('a phone can save only its own subtitle fields with a finder token', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const save = async (token: string, person: string, appearance: object) =>
    (
      await ask('aparencia', {
        ...bearer(token),
        method: 'POST',
        body: JSON.stringify({ person, appearance }),
      })
    ).status
  const look = {
    subtitleStyle: 'cyan',
    subtitlePosition: '23%',
    subtitleFont: 'mono',
  }
  expect(await save('mcp', 'bruno', look)).toBe(403)
  expect(await save('phone', 'iara', look)).toBe(403)
  expect(await save('phone', 'bruno', { autoplay: false })).toBe(400)
  expect(await save('phone', 'bruno', look)).toBe(200)
})

async function showWithPositionAndRating(fixture: Fixture) {
  const { ask, bearer, engine } = await signedIn(fixture)
  const show = 'tt9050701'
  const viewer = 'bruno'
  const session = { owner: viewer }
  const target = { season: 2, number: 1, episode: 'tt9050713' }
  const position = (value?: number) =>
    engine.run(
      tvPosition(
        { household: tvCasa },
        [viewer],
        show,
        value,
        value ? [0] : undefined,
        target,
      ),
      session,
    )
  expect((await position(18000)).exitCode).toBe(0)
  expect(
    (
      await engine.run(
        personRate({ person: viewer, ratings: [{ film: show, rating: 8 }] }),
        session,
      )
    ).exitCode,
  ).toBe(0)
  const checkIndependentActivity = async () => {
    expect((await position()).output).toMatchObject({
      position: 18000,
      revisions: [1],
    })
    expect(
      (await engine.run(filmPage({ id: show, viewer }), session)).output,
    ).toMatchObject({ viewer: { rating: { value: 8 } } })
  }
  return { ask, bearer, show, viewer, target, checkIndependentActivity }
}

function openPhone(
  ask: Awaited<ReturnType<typeof signedIn>>['ask'],
  bearer: Awaited<ReturnType<typeof signedIn>>['bearer'],
) {
  return personalClient(async (_, input) => {
    const path = String(input.path)
    const response =
      input.op === 'ler'
        ? await ask(
            path +
              '?' +
              new URLSearchParams(
                input.query as Record<string, string>,
              ).toString(),
            bearer('phone'),
          )
        : await ask(path, {
            ...bearer('phone'),
            method: 'POST',
            body: JSON.stringify(input.body),
          })
    expect(response.status).toBe(200)
    return response.json()
  })
}

test('a refused hide logs only the engine code', async () => {
  const { ask, bearer, viewer } = await showWithPositionAndRating(useFixture())
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => {
    errors.mockRestore()
  })
  const response = await ask('marcar', {
    ...bearer('phone'),
    method: 'POST',
    body: JSON.stringify({ person: viewer, hide: 'tt9999999999' }),
  })
  expect(response.status).toBe(400)
  expect(errors.mock.calls).toEqual([
    ['engine: dismissPlayback: unknown_target'],
  ])
})

test('a malformed title cannot hide progress for the signed-in person', async () => {
  const { ask, bearer, viewer } = await showWithPositionAndRating(useFixture())
  const response = await ask('marcar', {
    ...bearer('phone'),
    method: 'POST',
    body: JSON.stringify({ person: viewer, hide: 'tt123' }),
  })
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'invalid_request' })
})

test('a phone without a Casa hides a started title only for the signed-in person', async () => {
  const { ask, bearer, show, viewer, checkIndependentActivity } =
    await showWithPositionAndRating(useFixture())
  const phone = openPhone(ask, bearer)
  await phone.hideProgress(viewer, show)
  await checkIndependentActivity()
  expect(
    (
      await ask('marcar', {
        ...bearer('phone'),
        method: 'POST',
        body: JSON.stringify({ person: 'iara', hide: show }),
      })
    ).status,
  ).toBe(403)
})

test('Vi até aqui crosses seasons and undo keeps earlier history on reopening (#2249)', async () => {
  const { ask, bearer, show, viewer, target, checkIndependentActivity } =
    await showWithPositionAndRating(useFixture())
  const post = (body: object, token = 'phone') =>
    ask('marcar', {
      ...bearer(token),
      method: 'POST',
      body: JSON.stringify(body),
    })
  expect(
    (await post({ show, person: 'iara', upTo: target.episode })).status,
  ).toBe(403)
  expect(
    (await post({ show, person: viewer, upTo: target.episode }, 'mcp')).status,
  ).toBe(403)
  const open = () => openPhone(ask, bearer)
  const phone = open()
  const initial = await phone.showProgress(show)
  expect(initial).toMatchObject({ person: 'bruno', watched: [], next: 'T1E1' })
  await phone.markThrough(show, initial.person, 'tt9050711')
  const undo = await phone.markThrough(show, initial.person, 'tt9050713')
  expect(await open().showProgress(show)).toMatchObject({
    watched: ['tt9050711', 'tt9050712', 'tt9050713'],
    next: 'T2E2',
  })
  if (!undo) throw new Error('missing undo')
  await checkIndependentActivity()
  expect((await post({ show: 'tt9050702', person: viewer, undo })).status).toBe(
    400,
  )
  await phone.undoMark(show, initial.person, undo)
  expect(await open().showProgress(show)).toMatchObject({
    watched: ['tt9050711'],
    next: 'T1E2',
  })
  await checkIndependentActivity()
})

test('manual personal edits replay one receipt and compare the current watch before a new write', async () => {
  const fixture = useFixture()
  const { ask, bearer } = await signedIn(fixture)
  const edit = {
    id: crypto.randomUUID(),
    person: 'bruno',
    film: 'tt9000403',
    input: { action: 'nota', rating: '7' },
    version: '[null,null,null]',
  }
  const send = (body: typeof edit) =>
    ask('editar', {
      ...bearer('phone'),
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.json() as Promise<{ to: string; conflict: string }>)
  expect(await send({ ...edit, person: 'vera' })).toEqual({ locked: true })
  const saved = await send(edit)
  expect(saved.to).toContain('feito=nota')
  expect(await send(edit)).toEqual(saved)
  const next = {
    ...edit,
    id: crypto.randomUUID(),
    input: { action: 'nota', rating: '9' },
  }
  const conflict = await send(next)
  expect(conflict.conflict).toBeTruthy()
  expect((await send({ ...next, version: conflict.conflict })).to).toContain(
    'feito=nota',
  )
  expect(await send(edit)).toEqual(saved)
})

test('two simultaneous offline ratings cannot overwrite each other without confirmation', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const send = (rating: string) =>
    ask('editar', {
      ...bearer('phone'),
      method: 'POST',
      body: JSON.stringify({
        id: crypto.randomUUID(),
        person: 'bruno',
        film: 'tt9000403',
        input: { action: 'nota', rating },
        version: '[null,null,null]',
      }),
    }).then((r) => r.json())
  const results = await Promise.all([send('7'), send('9')])
  expect(results).toContainEqual(
    expect.objectContaining({
      conflict: expect.any(String),
      current: expect.any(String),
    }),
  )
  expect(results).toContainEqual({ to: expect.stringContaining('feito=nota') })
})

test('the phone compares the whole personal Lista even after same-day edits and remembers a confirmed replacement', async () => {
  const { ask, bearer, ranked } = await withLists(useFixture())
  const read = async () =>
    (
      (await (
        await ask('lista?id=' + ranked, bearer('phone'))
      ).json()) as ListView
    ).list
  const original = await read()
  const first = {
    person: 'bruno',
    id: crypto.randomUUID(),
    version: listVersion(original),
    list: listSaveBody(original, { title: 'Outra edição' }),
  }
  const send = async (edit: typeof first) =>
    (await (await act(ask, 'editar', edit)).json()) as {
      to?: string
      conflict?: string
    }
  const saved = await send(first)
  expect(saved.to).toContain('feito=salva')
  const second = {
    ...first,
    id: crypto.randomUUID(),
    list: listSaveBody(original, { title: 'Minha edição' }),
  }
  const { conflict } = await send(second)
  expect((await read()).title).toBe('Outra edição')
  expect(conflict).toBeTruthy()
  expect((await send({ ...second, version: conflict! })).to).toContain(
    'feito=salva',
  )
  expect(await send(first)).toEqual(saved)
  expect((await read()).title).toBe('Minha edição')
})

test('a lost create response reopens the same private list and a stale delete shows the current title', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const edit = {
    person: 'bruno',
    id: crypto.randomUUID(),
    ...newList('Na viagem', 'tt9000102'),
  }
  const send = async (body: unknown) =>
    (await (await act(ask, 'editar', body)).json()) as Answer
  const created = await send(edit)
  expect(created.listId).toBeTruthy()
  expect(await send(edit)).toEqual(created)
  const open = async () =>
    (
      (await (
        await ask('lista?id=' + created.listId, bearer('phone'))
      ).json()) as ListView
    ).list
  const list = await open()
  // Made from a card's sheet, it starts with the card's title (#2986).
  expect(list.items).toMatchObject([{ film: 'tt9000102', note: null }])
  const remove = {
    id: crypto.randomUUID(),
    person: 'bruno',
    list: listSaveBody(list),
    operation: 'delete',
    version: listVersion(list),
  }
  await act(ask, 'lista-salvar', listSaveBody(list, { title: 'Novo título' }))
  const conflict = await send(remove)
  expect(conflict.current).toContain('Novo título')
  expect((await send({ ...remove, version: conflict.conflict })).to).toContain(
    'feito=excluida',
  )
})

function historyTotal({ ask, bearer }: Awaited<ReturnType<typeof signedIn>>) {
  const total = async () =>
    (
      (await (await ask('historico', bearer('phone'))).json()) as {
        total: number
      }
    ).total
  return total
}

test('automatic delivery keeps the verified author and receipt through expiry and a lost acknowledgement', async () => {
  const device = await signedIn(useFixture())
  const { ask, bearer } = device
  const disk = new Map<string, unknown[]>()
  const delivered: string[] = []
  let reader = 'bruno'
  let token = 'expired'
  let lose = true
  const total = historyTotal(device)
  const before = await total()
  const connect = () =>
    personalClient(async (_, body) => {
      if (body.op === 'leitor') return { person: reader }
      if (body.op === 'edicoes') {
        if (body.person !== reader) throw Error('Wrong account storage')
        if (Array.isArray(body.rows)) disk.set(reader, body.rows)
        return { rows: disk.get(reader) ?? [], id: crypto.randomUUID() }
      }
      expect(body.path).toBe('editar')
      const edit = body.body as { person: string; id: string }
      expect(edit.person).toBe('bruno')
      const response = await ask('editar', {
        ...bearer(token),
        method: 'POST',
        body: JSON.stringify(edit),
      })
      if (response.status === 401) throw { code: 'pair' }
      expect(response.status).toBe(200)
      delivered.push(edit.id)
      if (lose) {
        lose = false
        throw Error('lost reply')
      }
      return response.json()
    })
  const phone = connect()
  const saved = await phone.edits('bruno').save({
    film: 'tt9000403',
    input: { action: 'registrar' },
    version: '[null,null,null]',
  })
  expect(saved.locked).toBe(true)
  reader = 'vera'
  await phone.reconnect()
  expect(await phone.edits('vera').pending()).toEqual([])
  expect(await total()).toBe(before)
  reader = 'bruno'
  token = 'phone'
  await phone.reconnect()
  expect(await total()).toBe(before + 1)
  expect(await phone.edits('bruno').pending()).toHaveLength(1)
  const restarted = connect()
  await restarted.reconnect()
  expect(delivered).toEqual([delivered[0], delivered[0]])
  expect(await total()).toBe(before + 1)
  expect(await restarted.edits('bruno').pending()).toEqual([])
})

test('a lost watch reply survives restart and another request for the same state adds no history entry', async () => {
  const fixture = useFixture()
  const edit = {
    id: crypto.randomUUID(),
    film: 'tt9000403',
    person: 'bruno',
    input: { action: 'registrar' },
    version: '[null,null,null]',
  }
  const open = async () => {
    const { ask, bearer } = await signedIn(fixture)
    return {
      send: (body: unknown) =>
        ask('editar', {
          ...bearer('phone'),
          method: 'POST',
          body: JSON.stringify(body),
        }).then((r) => r.json() as Promise<Answer>),
      total: async () =>
        (
          (await (await ask('historico', bearer('phone'))).json()) as {
            total: number
          }
        ).total,
    }
  }
  const first = await open()
  const before = await first.total()
  const written = await first.send(edit)
  expect(written.to).toContain('feito=')
  const restarted = await open()
  expect(await restarted.send(edit)).toEqual(written)
  expect(
    (await restarted.send({ ...edit, id: crypto.randomUUID() })).to,
  ).toContain('feito=igual')
  expect(await restarted.total()).toBe(before + 1)
})

test('a restarted phone keeps a conflict for its author until explicit resolution', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const disk = new Map<string, unknown[]>()
  let online = false
  const send = async (token: string, body: unknown) => {
    const response = await ask('editar', {
      ...bearer(token),
      method: 'POST',
      body: JSON.stringify(body),
    })
    expect(response.status).toBe(200)
    return response.json() as Promise<Answer>
  }
  const open = (reader: string) =>
    personalClient(async (_, body) => {
      if (body.op === 'edicoes') {
        if (body.person !== reader) throw new Error('Wrong account storage')
        if (Array.isArray(body.rows))
          disk.set(reader, structuredClone(body.rows))
        return {
          rows: structuredClone(disk.get(reader) ?? []),
          id: crypto.randomUUID(),
        }
      }
      expect(body.path).toBe('editar')
      if (!online) throw new Error('Offline')
      return send('phone', body.body)
    }).edits(reader)
  const change = (rating: string) => ({
    film: 'tt9000403',
    input: { action: 'nota' as const, rating },
    version: '[null,null,null]',
  })
  const other = () =>
    send('otherDevice', {
      ...change('7'),
      id: crypto.randomUUID(),
      person: 'bruno',
    })
  expect((await open('bruno').save(change('9'))).pending).toBe(true)
  expect((await other()).to).toContain('feito=nota')
  online = true
  const phone = open('bruno')
  const [queued] = await phone.pending()
  expect((await phone.retry(queued!)).conflict).toBeTruthy()
  expect(await open('vera').pending()).toEqual([])
  const resumed = open('bruno')
  const [choice] = await resumed.pending()
  expect(choice?.current).toContain('3,5 de 5 estrelas')
  expect((await resumed.retry(queued!)).pending).toBe(true)
  expect((await resumed.retry(choice!)).to).toContain('feito=nota')
  expect(await open('bruno').pending()).toEqual([])
  expect((await other()).current).toContain('4,5 de 5 estrelas')
})

test('quick marks compare the stamp and a stale choice cannot replace a third rating', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const send = (rating: string, version: string, id = crypto.randomUUID()) =>
    ask('editar', {
      ...bearer('phone'),
      method: 'POST',
      body: JSON.stringify({
        id,
        film: 'tt9000403',
        person: 'bruno',
        input: { gallery: 'seen', rating },
        version,
      }),
    }).then((r) => r.json() as Promise<Answer>)
  expect(await send('7', 'null')).toMatchObject({ gallery: { mark: 7 } })
  const id = crypto.randomUUID()
  const conflict = await send('9', 'null', id)
  expect(conflict.current).toBe('3,5 de 5 estrelas')
  expect(await send('6', '7')).toMatchObject({ gallery: { mark: 6 } })
  expect(await send('9', conflict.conflict!, id)).toMatchObject({
    current: '3 de 5 estrelas',
  })
})

test('a failed create during maintenance can be retried with its original operation after restart', async () => {
  const fixture = useFixture()
  const maintenance = makeEngine({ ...fixture.vars, FILMES_MAINTENANCE: '1' })
  onTestFinished(maintenance.dispose)
  const edit = {
    id: crypto.randomUUID(),
    person: 'bruno',
    ...newList('Depois da manutenção'),
  }
  const submit = async (engine?: Engine) => {
    const { ask, bearer } = await signedIn(fixture, undefined, engine)
    return (
      await ask('editar', {
        ...bearer('phone'),
        method: 'POST',
        body: JSON.stringify(edit),
      })
    ).json() as Promise<Answer>
  }
  expect((await submit(maintenance)).to).toContain('?erro=')
  const saved = await submit()
  expect(saved.listId).toBeTruthy()
  expect(await submit()).toEqual(saved)
})

test('a watch with the same day and privacy is already applied and conflicting text stays visible', async () => {
  const { ask } = await signedIn(useFixture())
  const send = async (input: Record<string, string>, version: string) => {
    const edit = {
      id: crypto.randomUUID(),
      film: 'tt9000403',
      person: 'bruno',
      input,
      version,
    }
    return (await act(ask, 'editar', edit)).json() as Promise<Answer>
  }
  await send({ action: 'nota', rating: '8' }, '[null,null,null]')
  const watch = {
    action: 'vez',
    day: '2026-11-10',
    thought: 'Bom',
    onlyMe: 'sim',
  }
  const first = await send(watch, 'stale')
  expect((await send(watch, first.conflict!)).to).toContain('feito=vez')
  expect((await send(watch, 'stale')).to).toContain('feito=igual')
  const conflict = await send({ ...watch, thought: 'Outro texto' }, 'stale')
  expect(conflict.current).toContain('Bom')
  expect(conflict.current).toContain('Só eu')
})

test('the engine recovers the operation after restart, despite a rename and a competing title', async () => {
  const fixture = useFixture()
  const { ask, bearer } = await signedIn(fixture)
  const edit = {
    id: crypto.randomUUID(),
    person: 'bruno',
    ...newList('Na viagem'),
  }
  const send = async (request: typeof ask) =>
    (await act(request, 'editar', edit)).json() as Promise<Answer>
  const first = await send(ask)
  expect(first.listId).toBeTruthy()
  const open = async () =>
    (
      (await (
        await ask('lista?id=' + first.listId, bearer('phone'))
      ).json()) as ListView
    ).list
  expect(
    (
      await act(
        ask,
        'lista-salvar',
        listSaveBody(await open(), { title: 'Renomeada' }),
      )
    ).status,
  ).toBe(200)
  expect(
    (await act(ask, 'lista-criar', { title: edit.list.title })).status,
  ).toBe(200)
  const after = await signedIn(
    fixture,
    undefined,
    undefined,
    fixture.root + '/restart.sqlite',
  )
  expect(await send(after.ask)).toEqual(first)
  expect(await send(after.ask)).toEqual(first)
  expect((await open()).title).toBe('Renomeada')
})

test('a lost Gallery reply survives a different server lock and a later rating', async () => {
  const fixture = useFixture()
  const { ask } = await signedIn(fixture)
  const edit = {
    person: 'bruno',
    film: 'tt9000403',
    id: crypto.randomUUID(),
    version: 'null',
    input: { action: 'registrar', gallery: 'seen', rating: '7' },
  }
  const first = await (await act(ask, 'editar', edit)).json()
  expect(first).toMatchObject({ gallery: { mark: 7 } })
  await act(ask, 'editar', {
    ...edit,
    id: crypto.randomUUID(),
    version: '7',
    input: { ...edit.input, rating: '9' },
  })
  const other = await signedIn(
    fixture,
    undefined,
    undefined,
    fixture.root + '/second.lock',
  )
  expect(await (await act(other.ask, 'editar', edit)).json()).toEqual(first)
})

test('Gallery undo checks the version and replays the receipt after a lost answer', async () => {
  const { ask } = await signedIn(useFixture())
  const send = async (
    input: object,
    version: string,
    id = crypto.randomUUID(),
  ) =>
    (
      await act(ask, 'editar', {
        id,
        person: 'bruno',
        film: 'tt9000403',
        input,
        version,
      })
    ).json() as Promise<Answer>
  const { gallery } = await send(
    { action: 'registrar', gallery: 'seen', rating: '7' },
    'null',
  )
  if (!gallery || !('undo' in gallery)) throw Error('missing undo')
  const undo = {
    action: 'desfazer',
    gallery: 'seen',
    undo: gallery.undo.join(','),
  }
  const id = crypto.randomUUID()
  expect((await send(undo, 'null', id)).current).toBe('3,5 de 5 estrelas')
  const saved = await send(undo, '7', id)
  expect(saved.gallery).toEqual({ mark: null, undo: [] })
  expect(await send(undo, '7', id)).toEqual(saved)
  const add = { action: 'quero-ver', gallery: 'list' }
  await send(add, 'null')
  expect(
    (await send({ ...add, action: 'tirar-da-lista' }, 'null')).current,
  ).toBe('Finder')
})

test('two devices merge additions once and the author chooses between incompatible orders and removals', async () => {
  const { ask, bearer, ranked } = await withLists(useFixture())
  const read = async (token: string) =>
    (
      (await (
        await ask('lista?id=' + ranked, bearer(token))
      ).json()) as ListView
    ).list
  async function both() {
    const list = await read('phone')
    expect(await read('otherDevice')).toEqual(list)
    return list
  }
  const send = async (body: unknown) =>
    (await (await act(ask, 'editar', body)).json()) as Answer
  const change = (
    list: ListView['list'],
    items: ReturnType<typeof listSaveBody>['items'],
  ) => ({
    person: 'bruno',
    id: crypto.randomUUID(),
    version: listVersion(list),
    list: listSaveBody(list, { items }),
  })
  const start = await both()
  const items = listSaveBody(start).items
  const [a, b] = items
  const c = { film: 'tt9000103', note: null },
    d = { film: 'tt9000104', note: null }
  expect((await send(change(start, [...items, c]))).to).toContain('salva')
  const second = change(start, [...items, d])
  const reply = await ask('editar', {
    ...bearer('otherDevice'),
    method: 'POST',
    body: JSON.stringify(second),
  })
  expect(((await reply.json()) as Answer).to).toContain('salva')
  expect((await send(change(start, [...items, c]))).to).toContain('salva')
  const merged = await both()
  expect(listSaveBody(merged).items).toEqual([a, b, c, d])
  await send(change(merged, [b!, a!, c, d]))
  expect((await send(change(merged, [a!, c, d]))).conflict).toBeTruthy()
  expect(listSaveBody(await both()).items).toEqual([b!, a!, c, d])
  const mine = change(merged, [d, a!, b!, c])
  const refused = await send(mine)
  expect(refused.current).toContain('tt9000103')
  expect((await both()).items[0]!.film).toBe(b!.film)
  expect(
    (await send({ ...mine, person: 'ana', version: refused.conflict })).locked,
  ).toBe(true)
  expect((await send({ ...mine, version: refused.conflict })).to).toContain(
    'salva',
  )
  const reordered = await both()
  expect(reordered.items[0]!.film).toBe(d.film)
  await send(change(reordered, [{ ...d, note: 'Manter' }, a!, b!, c]))
  const remove = change(reordered, [a!, b!, c])
  expect((await send(remove)).current).toContain('Manter')
  expect((await both()).items[0]!.note).toBe('Manter')
})

test('the author can recover a changed Lista removed on another device without resurrecting it before confirmation', async () => {
  const { ask, bearer, ranked } = await withLists(useFixture())
  const open = async (id: string, token: string) =>
    ((await (await ask('lista?id=' + id, bearer(token))).json()) as ListView)
      .list
  const original = await open(ranked, 'phone')
  const send = async (edit: unknown) =>
    (await (await act(ask, 'editar', edit)).json()) as Answer
  const edit = {
    person: 'bruno',
    id: crypto.randomUUID(),
    version: listVersion(original),
    list: listSaveBody(original, { title: 'Na viagem' }),
  }
  await send({ ...edit, id: crypto.randomUUID(), operation: 'delete' })
  const conflict = await send(edit)
  expect(conflict.current).toContain('excluída')
  const local = { ...edit, version: conflict.conflict }
  const restored = await send(local)
  expect(restored.to).toContain('salva')
  expect(await send(local)).toEqual(restored)
  const id = restored.listId!
  const list = await open(id, 'phone')
  expect(listSaveBody(list)).toEqual({ ...edit.list, id })
  expect(await open(id, 'otherDevice')).toEqual(list)
})

function sendPackage(
  device: Awaited<ReturnType<typeof signedIn>>,
  action: string,
  extra: Record<string, string> = {},
  confirmation = 'otherDevice',
) {
  return device.ask('pacote', {
    method: 'POST',
    headers: {
      ...device.bearer('phone').headers,
      'X-Finder-Confirmation': confirmation,
    },
    body: JSON.stringify({ action, person: 'bruno', ...extra }),
  })
}

function packageUpload(target: Awaited<ReturnType<typeof signedIn>>) {
  const upload = async (encoded: string) => {
    const form = new FormData()
    form.set('metadata', JSON.stringify({ action: 'preview', person: 'bruno' }))
    form.set('file', new Blob([Buffer.from(encoded, 'base64')]), 'conta.zip')
    return target.ask('pacote', {
      method: 'POST',
      headers: {
        ...target.bearer('phone').headers,
        'X-Finder-Confirmation': 'otherDevice',
      },
      body: form,
    })
  }
  return upload
}

test('Conta ZIP requires independent confirmation, previews and restores her history once', async () => {
  const source = await signedIn(useFixture())
  const target = await signedIn(useFixture())
  const film = 'tt9000104'
  const save = await source.engine.run(
    personSeen({
      person: 'bruno',
      film,
      source: 'página do filme',
      watched: '2026-11-18',
      text: 'Cópia sintética.',
    }),
    { owner: 'bruno', account: source.account },
  )
  expect(save.exitCode).toBe(0)
  const send = sendPackage
  expect((await send(source, 'backup', {}, 'phone')).status).toBe(403)
  for (const token of ['stale', 'refreshed'])
    expect((await send(source, 'backup', {}, token)).status).toBe(403)
  const backup = await send(source, 'backup')
  expect(backup.status).toBe(200)
  const { content } = (await backup.json()) as { content: string }
  expect(Buffer.from(content, 'base64').subarray(0, 2).toString()).toBe('PK')
  const historyPage = async () =>
    (await target.ask('historico', target.bearer('phone'))).text()
  const before = await historyPage()
  expect(before).not.toContain('Cópia sintética.')
  expect((await send(target, 'preview', { content: 'YWJj' })).status).toBe(400)
  const upload = packageUpload(target)
  expect((await upload('YWJj')).status).toBe(400)
  const preview = async () => {
    return (await upload(content)).json() as Promise<{ token: string }>
  }
  const first = await preview()
  expect(first).toMatchObject({
    report: { dryRun: true, person: 'bruno', added: { seen: 1 } },
  })
  expect((await send(target, 'cancel', { token: first.token })).status).toBe(
    200,
  )
  expect((await send(target, 'restore', { token: first.token })).status).toBe(
    409,
  )
  expect(await historyPage()).toBe(before)
  const { token } = await preview()
  expect((await send(target, 'restore', { token }, 'mcp')).status).toBe(403)
  expect(await historyPage()).toBe(before)
  expect((await send(target, 'restore', { token })).status).toBe(200)
  expect(await historyPage()).toContain('Cópia sintética.')
  expect((await send(target, 'restore', { token })).status).toBe(409)
})

async function rejectInvalidChanges(
  ask: Parameters<typeof act>[0],
  item: { person: string; id: string },
) {
  for (const change of [
    { action: 'search', query: 'x'.repeat(201) },
    { action: 'resolve', film: '9012601' },
    { action: 'resolve', film: 'tt9012601', id: 'unknown' },
  ]) {
    expect((await act(ask, 'importar', { ...item, ...change })).status).toBe(
      400,
    )
  }
}

test('Finder previews a Netflix file for its owner without changing history (#2372)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const read = async () => (await ask('historico', bearer('phone'))).json()
  const before = await read()
  const file = {
    person: 'bruno',
    original: 'view.csv',
    content: Buffer.from(
      'Title,Date\nFronteira,01/02/2025\nReprise,02/02/2025\n',
    ).toString('base64'),
  }
  expect(
    (await act(ask, 'importar', { ...file, action: 'preview', person: 'vera' }))
      .status,
  ).toBe(403)
  const preview = await act(ask, 'importar', { ...file, action: 'preview' })
  expect(await preview.json()).toMatchObject({
    source: 'netflix',
    facts: 1,
    queue: [{ name: 'Reprise' }],
  })
  expect(await read()).toEqual(before)
  expect(
    (await act(ask, 'importar', { ...file, action: 'apply', content: 'YmFk' }))
      .status,
  ).toBe(400)
  expect(await read()).toEqual(before)
  const applied = await act(ask, 'importar', { ...file, action: 'apply' })
  expect(applied.status).toBe(200)
  const { queue } = (await applied.json()) as { queue: { id: string }[] }
  const item = { person: 'bruno', id: queue[0]!.id }
  await rejectInvalidChanges(ask, item)
  const choices = await act(ask, 'importar', {
    ...item,
    action: 'search',
    query: 'Reprise',
  })
  expect(await choices.json()).toMatchObject({
    films: expect.arrayContaining([
      expect.objectContaining({ id: 'tt9012601' }),
      expect.objectContaining({ id: 'tt9012602' }),
    ]),
  })
  const resolved = await act(ask, 'importar', {
    ...item,
    action: 'resolve',
    film: 'tt9012601',
  })
  expect(await resolved.json()).toMatchObject({ queue: [] })
  expect(await read()).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({ film: 'tt9012601' }),
      expect.objectContaining({ film: 'tt9000401' }),
    ]),
  })
})

test('Finder rejects malformed files and requires a mapping to apply a custom CSV (#2372)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const file = {
    person: 'bruno',
    action: 'apply',
    original: 'seen.csv',
    content: Buffer.from('Obra,Dia\nFronteira,2025-04-01\n').toString('base64'),
  }
  for (const change of [
    {},
    { original: '../seen.csv' },
    { content: '%%%' },
    { mapping: { tipo: 1 } },
    { mapping: {} },
  ]) {
    const result = await act(ask, 'importar', { ...file, ...change })
    expect(result.status).toBe(400)
    expect(await result.json()).toEqual({ error: 'invalid_file' })
  }
  const body = exportForm('bruno', 100)
  body.set('metadata', '{')
  const denied = await ask('importar', {
    ...bearer('phone'),
    method: 'POST',
    body,
  })
  expect(denied.status).toBe(403)
  expect(await denied.json()).toEqual({ error: 'forbidden' })
})

function exportForm(person: string, size: number) {
  const form = new FormData()
  form.set(
    'metadata',
    JSON.stringify({ action: 'preview', person, original: 'seen.csv' }),
  )
  form.set('file', new Blob(['Obra,Dia\n'.padEnd(size, 'X')]), 'export')
  return form
}

test('Finder accepts a 20 MiB export and refuses one extra byte (#2372)', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const preview = (size: number) =>
    ask('importar', {
      ...bearer('phone'),
      method: 'POST',
      body: exportForm('bruno', size),
    })
  const limit = 20 * 1024 * 1024
  expect(await (await preview(limit)).json()).toEqual({
    columns: ['Obra', 'Dia'],
  })
  expect((await preview(limit + 1)).status).toBe(400)
})

test('TV imports a mapped CSV only after the intended profile unlocks (#2372)', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const file = {
    action: 'preview',
    person: 'iara',
    original: 'seen.csv',
    content: Buffer.from(
      'Obra,Dia,Código\nReprise,2025-04-02,\nFronteira,2025-04-01,tt9000401\n',
    ).toString('base64'),
  }
  expect((await api('importar', partial, file)).status).toBe(403)
  const form = exportForm('iara', 100)
  expect((await api('importar', partial, form)).status).toBe(403)
  const token = await complete('0456')
  expect(await (await api('importar', token, form)).json()).toEqual({
    columns: ['Obra', 'Dia'],
  })
  expect(await (await api('importar', token, file)).json()).toMatchObject({
    columns: ['Obra', 'Dia', 'Código'],
  })
  const mapped = {
    ...file,
    mapping: {
      tipo: 'vistos',
      'col-titulo': 'Obra',
      'col-data': 'Dia',
      'col-imdb': 'Código',
    },
  }
  expect(await (await api('importar', token, mapped)).json()).toMatchObject({
    source: 'csv',
    matched: 1,
    facts: 1,
    queue: [{ name: 'Reprise' }],
  })
  expect(
    await (await api('importar', token, { ...mapped, action: 'apply' })).json(),
  ).toMatchObject({ facts: 1 })
  expect(
    await (
      await api('importar', token, { person: 'iara', action: 'queue' })
    ).json(),
  ).toMatchObject({ queue: [{ name: 'Reprise' }] })
})

test('IMDb preview names titles outside the catalog and separates them from matches (#2372)', async () => {
  const { ask } = await signedIn(useFixture())
  const content = Buffer.from(
    'Const,Your Rating,Date Rated,Title\ntt9000303,7,2024-11-30,Rio Abaixo\ntt9028501,8,2025-01-04,Cais\n',
  ).toString('base64')
  const result = await act(ask, 'importar', {
    person: 'bruno',
    action: 'preview',
    original: 'ratings.csv',
    content,
  })
  expect(await result.json()).toMatchObject({
    source: 'imdb',
    facts: 1,
    outside: 1,
    unmatched: ['Cais'],
  })
})

test('a new IMDb preview leaves out earlier files (#2372)', async () => {
  const { ask } = await signedIn(useFixture())
  const upload = (action: string, row: string) =>
    act(ask, 'importar', {
      person: 'bruno',
      original: 'ratings.csv',
      action,
      content: Buffer.from(
        'Const,Your Rating,Date Rated,Title\n' + row,
      ).toString('base64'),
    })
  expect((await upload('apply', 'tt9028501,8,2025-01-04,Cais\n')).status).toBe(
    200,
  )
  const preview = await upload('preview', 'tt9000303,7,2024-11-30,Rio Abaixo\n')
  expect(await preview.json()).toMatchObject({
    matched: 1,
    outside: 0,
    unmatched: [],
  })
})

test('Trakt reports shows and episodes it could not identify (#2372)', async () => {
  const { ask } = await signedIn(useFixture())
  const show = {
    title: 'Vila Perdida',
    year: 2010,
    ids: { imdb: 'tt9999901' },
  }
  const rating = { rated_at: '2025-03-01T23:00:00.000Z', rating: 7, show }
  const content = zipOf([
    ['ratings-movies.json', '[]'],
    ['ratings-shows.json', JSON.stringify([{ ...rating, type: 'show' }])],
    [
      'ratings-episodes.json',
      JSON.stringify([
        {
          ...rating,
          type: 'episode',
          episode: { season: 1, number: 2, ids: { imdb: 'tt9999912' } },
        },
      ]),
    ],
  ])
  const result = await act(ask, 'importar', {
    person: 'bruno',
    action: 'preview',
    original: 'trakt.zip',
    content: Buffer.from(content).toString('base64'),
  })
  expect(await result.json()).toMatchObject({
    source: 'trakt',
    outside: 0,
    unresolvedShows: 1,
    unresolvedEpisodes: 1,
  })
})

test('private phone history reopens after correction without sharing a mark', async () => {
  const { ask, bearer, engine, account } = await signedIn(useFixture())
  const ana = await anaFollowed(engine, account)
  const person = 'bruno'
  const show = 'tt9050701'
  const episode = 'tt9050711'
  const read = async (path: string) => (await ask(path, bearer('phone'))).json()
  const before = await read('feed')
  await engine.run(
    markEpisodes({
      person: ana.owner,
      show,
      episodes: [episode],
      source: 'Trakt',
    }),
    ana,
  )
  const other = () => read('historico?de=' + ana.owner)
  expect(await other()).not.toHaveProperty('series')
  expect(await read('feed')).toEqual(before)
  await engine.run(markEpisodes({ person, show, episodes: [episode] }), {
    owner: person,
  })
  expect(await openPhone(ask, bearer).history()).toMatchObject({
    series: [{ show, seasons: [{ episodes: [{ episode, date: null }] }] }],
  })
  expect(await read('historico?de=bruno&como=seguidor')).not.toHaveProperty(
    'series',
  )
  const post = (who: string) =>
    ask('marcar', {
      ...bearer('phone'),
      method: 'POST',
      body: JSON.stringify({ person: who, remove: episode }),
    })
  expect((await post('iara')).status).toBe(403)
  await openPhone(ask, bearer).removeEpisode(person, episode)
  expect(await openPhone(ask, bearer).history()).toMatchObject({ series: [] })
  expect(await openPhone(ask, bearer).showProgress(show)).toMatchObject({
    watched: [],
    next: 'T1E1',
  })
  expect(await other()).not.toHaveProperty('series')
  expect(await read('feed')).toEqual(before)
})

test('only an admin can hide another profile’s episode comment from the phone', async () => {
  const fixture = useFixture()
  const { ask, bearer, account, readers } = await signedIn(fixture)
  const ana = await signUp(fixture, 'ana', 'Ana')
  const target = 'episode:tt9050701.1.1'
  const { id } = await fixture.ok(
    comment({ target, text: 'Final!' }),
    {},
    ana.as,
  )
  const hide = () =>
    ask('comentario-ocultar', {
      ...bearer('phone'),
      method: 'POST',
      body: JSON.stringify({ id, reason: 'spam' }),
    })
  const page = async () =>
    (
      await ask('conversa?alvo=' + target + '&mostrar=sim', bearer('phone'))
    ).json()
  expect(await page()).toMatchObject({
    admin: false,
    target,
    page: 1,
    total: 1,
  })
  expect((await hide()).ok).toBe(false)
  makeAdmin(fixture, 'bruno')
  readers.set('phone', { account, owner: { ...tvOwner, admin: true } })
  expect(await page()).toMatchObject({ admin: true, total: 1 })
  expect((await hide()).ok).toBe(true)
  expect(await page()).toMatchObject({
    comments: [{ id, hidden: { reason: 'Spam' } }],
  })
})

test('Para ver loads the episodes of one show and tracks one or through the end for its viewer', async () => {
  const { ask, bearer } = await signedIn(useFixture())
  const phone = openPhone(ask, bearer)
  const show = 'tt9050701'
  const track = phone.tracking('bruno')
  expect(await track.read(show)).toContainEqual({
    episode: 'tt9050715',
    code: 'T3E1',
    title: 'Despedida',
  })
  await track.save(show, 'tt9050712', false, 'one')
  expect(await phone.showProgress(show)).toMatchObject({
    watched: ['tt9050712'],
    next: 'T2E1',
  })
  await track.save(show, 'tt9050715', true, 'through')
  expect(await phone.showProgress(show)).toMatchObject({ next: null })
  expect(
    (await phone.toWatch({ situacao: 'comecados' })).films.map((f) => f.id),
  ).not.toContain(show)
})

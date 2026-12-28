import { finderClient } from '@filmes/finder/client'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Engine,
  addHouseholdMember,
  setProfilePin,
  markEpisodes,
  personRate,
  personStats,
  statsValues,
  listCreate,
  personSeen,
  setShowState,
  avatarSet,
  childBirthYearSet,
  setProfilePublic,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  linkKeys,
  tvCasa,
  pairedDevice,
  protectedPair,
  toldSession,
  tvOwner,
} from '../../test/finder'
import type { HouseholdStats } from '@filmes/finder/personal-stats'
import type {
  HistoryView,
  ListView,
  ProfileView,
  ReactionsView,
} from '@filmes/finder/social-views'

/** The Casa's TV with Bruno's Conta: a public Lista and a private one. */
async function pairedWithLists(fixture: Fixture) {
  const tv = await pairedDevice(fixture)
  const done = await tv.engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const as = { owner: 'bruno', account: done.output.account }
  const make = async (input: Parameters<typeof listCreate>[0]) => {
    const made = await tv.engine.run(listCreate(input), as)
    if (made.exitCode !== 0) throw new Error('no list')
    return made.output.id
  }
  const shown = await make({
    title: 'Faróis',
    items: [{ film: 'tt9000101', note: 'O melhor' }],
  })
  const hidden = await make({ title: 'Rascunho', visibility: 'private' })
  return { ...tv, shown, hidden, as }
}

test('the selected TV viewer creates privately, shares ordered notes and withdraws access', async () => {
  const { api, deviceToken } = await pairedWithLists(useFixture())
  const post = (action: string, data: Record<string, unknown>) =>
    api(action, deviceToken, { person: 'bruno', ...data })
  const created = await post('lista-criar', { title: 'Noite' })
  expect(created.status).toBe(200)
  const { id } = (await created.json()) as { id: string }
  const open = async (personal: boolean) => post('lista', { id, personal })
  expect((await open(false)).status).toBe(404)
  const list = {
    id,
    title: 'Noite de verão',
    description: 'Mar',
    ranked: true,
    visibility: 'public',
    items: [
      { film: 'tt9000102', note: 'Primeiro' },
      { film: 'tt9000101', note: null },
    ],
  }
  expect((await post('lista-salvar', { list })).status).toBe(200)
  for (const personal of [true, false]) {
    expect(await (await open(personal)).json()).toMatchObject({
      list,
      viewer: personal ? 'owner' : 'visitor',
    })
  }
  expect(
    (await post('lista', { person: 'iara', owner: 'bruno', id })).status,
  ).toBe(400)
  expect(
    (await post('lista', { owner: '../bruno', id, personal: true })).status,
  ).toBe(400)
  const asIara = () =>
    post('lista', { person: 'iara', owner: 'bruno', id, personal: true })
  expect(await (await asIara()).json()).toMatchObject({ viewer: 'other', list })
  expect((await post('lista-salvar', { person: 'iara', list })).status).toBe(
    404,
  )
  const hidden = { ...list, visibility: 'private' }
  expect((await post('lista-salvar', { list: hidden })).status).toBe(200)
  expect((await asIara()).status).toBe(404)
  expect(await (await open(true)).json()).toMatchObject({ list: hidden })
  expect((await open(false)).status).toBe(404)
})

test('TV: asked for the preview, her Perfil and Listas come as her followers see them (#2155)', async () => {
  const { api, deviceToken, engine, shown, hidden } =
    await pairedWithLists(useFixture())
  const show = 'tt9050701'
  await engine.run(setShowState({ person: 'bruno', show, state: 'left' }))
  const reply = await api('perfil', deviceToken, { person: 'bruno' })
  expect(reply.status).toBe(200)
  const { profile, history } = (await reply.json()) as {
    profile: ProfileView
    history: HistoryView
  }
  expect(profile.profile).toMatchObject({ handle: 'bruno', name: 'Bruno' })
  expect(profile.lists.map((list) => list.title)).toEqual(['Faróis'])
  expect(profile.aside).toMatchObject({
    paused: [],
    left: [{ film: show, title: 'Vila Serena', kind: 'show' }],
  })
  expect(Array.isArray(history.items)).toBe(true)

  const list = await api('lista', deviceToken, { person: 'bruno', id: shown })
  expect(list.status).toBe(200)
  expect((await list.json()) as ListView).toMatchObject({
    name: 'Bruno',
    list: { title: 'Faróis', items: [{ film: 'tt9000101', note: 'O melhor' }] },
  })
  // The public preview cannot open a private Lista by id.
  expect(
    (await api('lista', deviceToken, { person: 'bruno', id: hidden })).status,
  ).toBe(404)
  // A profile outside the Casa, or a malformed body, is refused.
  const outside = await api('perfil', deviceToken, { person: 'ninguem' })
  expect(outside.status).toBe(403)
  expect(await outside.json()).toEqual({ error: 'locked' })
  expect((await api('lista', deviceToken, { person: 'bruno' })).status).toBe(
    400,
  )
})

test('TV: the profile reads her Diário a page at a time, edits an entry and removes it (#2983)', async () => {
  const { api, deviceToken, engine } = await pairedWithLists(useFixture())
  const seen = await engine.run(
    personSeen({ person: 'bruno', film: 'tt9000401', watched: '2026-11-10' }),
    { owner: 'bruno' },
  )
  expect(seen.exitCode).toBe(0)
  const post = (data: Record<string, unknown>) =>
    api('diario', deviceToken, { person: 'bruno', ...data })
  const read = async (data: Record<string, unknown> = {}) =>
    (await (await post({ personal: true, ...data })).json()) as HistoryView
  const entry = async () =>
    (await read()).items.find((item) => item.film === 'tt9000401')
  const found = (await entry())!
  expect(found).toMatchObject({ day: '2026-11-10', editable: true })
  const post1 = { action: 'editar', origin: 'app', id: found.id }
  expect(
    (await post({ entry: { ...post1, rating: '7', onlyMe: 'sim' } })).status,
  ).toBe(200)
  expect(await entry()).toMatchObject({ rating: 7, visibility: 'private' })
  // Without `personal` it is the public preview: what is "só eu" stays out.
  expect(
    (await read({ personal: false })).items.map((item) => item.id),
  ).not.toContain((await entry())!.id)
  expect((await post({ before: '' })).status).toBe(400)
  expect((await post({ entry: { ...post1, day: 'ontem' } })).status).toBe(400)
  expect(
    (await post({ person: 'ninguem', entry: post1 })).status,
  ).toBeGreaterThanOrEqual(400)
  // An edit gives the entry a new id.
  const { id } = (await entry())!
  const removal = { ...post1, action: 'apagar', id }
  expect((await post({ entry: removal })).status).toBe(200)
  expect((await entry())?.id).not.toBe(id)
})

async function watchEpisode(engine: Engine) {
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
}

test('TV: stats match the active profile for all time and an empty year (#2367)', async () => {
  const { api, deviceToken, engine } = await pairedWithLists(useFixture())
  await watchEpisode(engine)
  const pair = await api('estatisticas', deviceToken, {
    person: 'bruno',
    people: ['bruno', 'iara'],
  })
  expect(await pair.json()).toMatchObject({
    name: 'Bruno',
    others: [{ name: 'Iara' }],
    comparison: { shared: expect.any(Number) },
    group: { sessions: expect.any(Number) },
  })
  for (const year of [null, 2025, 1901]) {
    const web = await engine.run(
      personStats({
        person: 'bruno',
        period: year === null ? 'all' : { year },
      }),
    )
    if (web.exitCode !== 0) throw new Error('no stats')
    const reply = await api('estatisticas', deviceToken, {
      person: 'bruno',
      people: ['bruno'],
      year,
    })
    expect(reply.status).toBe(200)
    const { shows, episodes, minutes } = web.output.shows
    expect(await reply.json()).toMatchObject({
      year,
      name: 'Bruno',
      totals: web.output.totals,
      shows: { shows, episodes, minutes },
    })
  }
  for (const year of [2025, 1901]) {
    const web = await engine.run(
      personStats({ person: 'bruno', period: { year } }),
    )
    if (web.exitCode !== 0) throw new Error('no stats')
    const { shows, episodes, minutes } = web.output.shows
    const review = await api('estatisticas', deviceToken, {
      person: 'bruno',
      people: ['bruno'],
      year,
      review: true,
    })
    expect(await review.json()).toMatchObject({
      year,
      totals: {
        films: web.output.totals.films,
        minutes: web.output.totals.minutes,
      },
      shows: { shows, episodes, minutes },
      sharePath: '/u/bruno/retrospectiva/' + year + '?tipo=tudo',
    })
  }
})

test("TV: a Casa's profile reads its whole Estatísticas, with or without a Conta, and no locked one (#3195)", async () => {
  const { api, deviceToken, engine } = await pairedWithLists(useFixture())
  const tv = finderClient(async (action, body) => {
    const reply = await api(action, deviceToken, body ?? {})
    if (!reply.ok) throw new Error(String(reply.status))
    return reply.json()
  })
  const asked = { year: null, kind: 'all' } as const
  for (const [person, name] of [
    ['bruno', 'Bruno'],
    // Iara has no Conta here: her own history, and nobody else's.
    ['iara', 'Iara'],
  ] as const) {
    const reads = tv.socialStatsPages(person)
    const page = await reads.page(asked)
    const values = await engine.run(
      statsValues({ person, period: 'all', kind: 'all' }),
      { owner: person },
    )
    expect(page).toMatchObject({ person, name, own: true })
    expect(page.opening.values).toEqual(values.output)
    expect((await reads.titles(asked, 'total', 0)).total).toBe(
      page.opening.values.titles,
    )
  }
  const other = { ...asked, person: 'iara' }
  expect(await tv.socialStatsPages('bruno').page(other)).toMatchObject({
    name: 'Iara',
    own: false,
  })
  await expect(
    tv.socialStatsPages('iara').page({ ...asked, person: 'bruno' }),
  ).rejects.toThrow('403')
  await expect(tv.socialStatsPages('ninguem').page(asked)).rejects.toThrow(
    '403',
  )
  expect(
    (
      await api('estatisticas', deviceToken, {
        person: 'bruno',
        people: ['bruno'],
        query: { como: 'pagina', alvo: 'outro' },
      })
    ).status,
  ).toBe(400)
})

test('TV: the paired Casa and the active Pessoa keep the requested year (#2368)', async () => {
  const { api, deviceToken } = await pairedWithLists(useFixture())
  const read = (extra: object) =>
    api('estatisticas', deviceToken, {
      person: 'bruno',
      people: ['bruno'],
      year: 1901,
      review: true,
      ...extra,
    })
  expect(await (await read({})).json()).toMatchObject({
    year: 1901,
    totals: { films: 0 },
    sharePath: '/u/bruno/retrospectiva/1901?tipo=tudo',
  })
  expect(await (await read({ household: tvCasa })).json()).toMatchObject({
    year: 1901,
    sessions: 0,
    sharePath: '/casas/casa-do-bruno/retrospectiva/1901',
  })
  expect((await read({ household: 'outra' })).status).toBe(403)
  const withoutAccount = await read({ person: 'iara', people: ['iara'] })
  expect(withoutAccount.status).toBe(200)
  expect(await withoutAccount.json()).not.toHaveProperty('sharePath')
})

test("TV: a profile without a Conta reads its own story of a kind, and nobody else's (#3323)", async () => {
  const { api, deviceToken } = await pairedWithLists(useFixture())
  const read = (person: string, extra: object) =>
    api('estatisticas', deviceToken, {
      person,
      people: [person],
      year: 2024,
      review: true,
      ...extra,
    })
  for (const kind of ['all', 'films', 'shows', 'anime']) {
    const own = await read('iara', { kind })
    expect(own.status).toBe(200)
    const answer = await own.json()
    expect(answer).toMatchObject({ name: 'Iara', year: 2024, kind })
    expect(answer).not.toHaveProperty('sharePath')
  }
  expect((await read('iara', { kind: 'all', people: ['bruno'] })).status).toBe(
    403,
  )
  expect(await (await read('bruno', { kind: 'anime' })).json()).toMatchObject({
    sharePath: '/u/bruno/retrospectiva/2024?tipo=anime',
  })
  expect((await read('bruno', { kind: 'outro' })).status).toBe(400)
})

test("TV: a locked profile has no line in the Casa's Estatísticas until its PIN (#3196)", async () => {
  const { api, engine, partial, complete } = await protectedPair(useFixture())
  await toldSession(engine, { owner: 'bruno' })
  const read = async (token: string, extra = {}) => {
    const reply = await api('estatisticas', token, {
      person: 'bruno',
      people: ['bruno'],
      household: tvCasa,
      ...extra,
    })
    expect(reply.status).toBe(200)
    return ((await reply.json()) as HouseholdStats).values
  }
  const names = (values: HouseholdStats['values']) =>
    values.people.map(({ name }) => name)
  const closed = await read(partial)
  expect(names(closed)).toEqual(['Bruno', 'Teo'])
  // The Session counts, and its film shows; how she took it does not.
  expect(closed).toMatchObject({
    told: 1,
    chosen: [{ title: 'Pequenos Milagres', reactions: [] }],
    satisfaction: [{ disagreement: null }],
    compatibility: [],
  })
  // The id of a Session is its address, as the app always had it.
  const { session } = closed.chosen[0]!
  expect(JSON.stringify(closed).replaceAll(session, '')).not.toMatch(/iara/i)
  const open = await read(await complete('0456'))
  expect(names(open)).toEqual(['Bruno', 'Iara', 'Teo'])
  expect(Object.keys(open.satisfaction[0]!.people).sort()).toEqual([
    'bruno',
    'iara',
    'teo',
  ])
})

test('only personal history groups episodes and accepts corrections from local sources', async () => {
  const { api, deviceToken, engine } = await pairedWithLists(useFixture())
  const person = 'bruno'
  const show = 'tt9050701'
  for (const [episode, rating, source] of [
    ['tt9050711', 6, 'Finder TV'],
    ['tt9050712', 8, 'Trakt'],
    ['tt9050713', 9, 'Finder TV'],
  ] as const) {
    expect(
      (
        await engine.run(
          markEpisodes({
            person,
            show,
            episodes: [episode],
            rating,
            source,
            date: '2025-01-05',
          }),
          { owner: person },
        )
      ).exitCode,
    ).toBe(0)
  }
  const open = () =>
    finderClient(async (action, body) =>
      (await api(action, deviceToken, body ?? {})).json(),
    )
  const read = (personal: boolean) => open().socialProfile(person, personal)
  expect(await read(false)).not.toHaveProperty('history.series')
  expect(await read(true)).toMatchObject({
    history: {
      series: [
        {
          show,
          rating: 8,
          derived: true,
          seasons: [
            {
              season: 1,
              episodes: [
                { episode: 'tt9050711', date: '2025-01-05', editable: true },
                { episode: 'tt9050712', editable: false },
              ],
            },
            { season: 2, episodes: [{ title: 'Inverno' }] },
          ],
        },
      ],
    },
  })
  const remove = (episode: string) =>
    api('desmarcar-episodio', deviceToken, { person, episode })
  expect((await remove('tt9050712')).status).toBe(403)
  await open().removeEpisode(person, 'tt9050711')
  expect(await read(true)).toMatchObject({
    history: {
      series: [
        {
          rating: null,
          seasons: [
            { episodes: [{ episode: 'tt9050712', editable: false }] },
            { season: 2 },
          ],
        },
      ],
    },
  })

  expect(
    (
      await engine.run(
        personRate({ person, ratings: [{ film: show, rating: 7 }] }),
        { owner: person },
      )
    ).exitCode,
  ).toBe(0)
  expect(await read(true)).toMatchObject({
    history: { series: [{ show, rating: 7, derived: false }] },
  })
})

test('TV: a Lista made from a card holds its title, and Listas gives the first posters of each (#2986)', async () => {
  const { api, deviceToken } = await pairedWithLists(useFixture())
  const post = (action: string, data: Record<string, unknown>) =>
    api(action, deviceToken, { person: 'bruno', ...data })
  const made = await post('lista-criar', {
    title: 'Para o domingo',
    film: 'tt9000102',
  })
  expect(made.status).toBe(200)
  const { id } = (await made.json()) as { id: string }
  const { profile } = (await (
    await post('perfil', { personal: true })
  ).json()) as { profile: ProfileView }
  expect(profile.lists.find((list) => list.id === id)).toMatchObject({
    title: 'Para o domingo',
    visibility: 'private',
    items: [{ film: 'tt9000102' }],
  })
  expect(profile.listCovers).toHaveProperty('tt9000102')
  for (const film of [7, 'x'.repeat(40)])
    expect((await post('lista-criar', { title: 'Outra', film })).status).toBe(
      400,
    )
})

test('TV: a locked profile opens neither its Perfil nor its Listas without the PIN (#2155)', async () => {
  const { api, partial } = await protectedPair(useFixture())
  for (const action of ['lista-criar', 'lista-salvar']) {
    expect(
      (await api(action, partial, { person: 'iara', title: 'Privada' })).status,
    ).toBe(403)
  }
  for (const [person, asked] of [
    ['bruno', 'iara'],
    ['iara', 'iara'],
  ])
    expect(
      (
        await api('estatisticas', partial, {
          person,
          people: [asked],
          query: { como: 'pagina', alvo: 'tudo', p: asked },
        })
      ).status,
    ).toBe(403)
  const denied = await api('estatisticas', partial, {
    person: 'bruno',
    people: ['bruno', 'iara'],
    year: null,
  })
  expect(
    (
      await api('estatisticas', partial, {
        person: 'bruno',
        people: ['iara'],
        year: 2025,
        review: true,
      })
    ).status,
  ).toBe(403)
  expect(denied.status).toBe(403)
  expect(await denied.json()).toEqual({ error: 'forbidden' })
  expect(
    (await api('perfil', partial, { person: 'iara', personal: true })).status,
  ).toBe(403)
  expect(
    (
      await api('amigos', partial, {
        person: 'iara',
        op: 'agir',
        path: 'seguir',
        body: { handle: 'bruno', on: true },
      })
    ).status,
  ).toBe(403)
  expect((await api('perfil', partial, { person: 'iara' })).status).toBe(403)
  expect(
    (await api('lista', partial, { person: 'iara', id: '0123456789' })).status,
  ).toBe(403)
})

test("TV: a child's Estatísticas come without what is over her limit, as her other pages (#3671)", async () => {
  const { api, deviceToken, engine, as } = await pairedWithLists(useFixture())
  // L, and 12.
  const [free, twelve] = ['tt9000101', 'tt9000104'] as const
  for (const film of [free, twelve]) {
    const seen = await engine.run(
      personSeen({ person: 'iara', film, watched: '2026-11-10' }),
      { owner: 'iara' },
    )
    expect(seen.exitCode).toBe(0)
  }
  const read = async (query: Record<string, string>) =>
    (
      await api('estatisticas', deviceToken, {
        person: 'iara',
        people: ['iara'],
        query: { como: 'pagina', alvo: 'tudo', ...query },
      })
    ).text()
  const listed = { como: 'titulos', id: 'total', antes: '0' }
  expect(await read(listed)).toContain(twelve)
  const child = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    as,
  )
  expect(child.exitCode).toBe(0)
  expect(await read(listed)).toContain(free)
  expect(await read(listed)).not.toContain(twelve)
  expect(await read({})).not.toContain(twelve)
  const over = await api('desmarcar-episodio', deviceToken, {
    person: 'iara',
    episode: twelve,
  })
  expect(await over.json()).toEqual({ error: 'child_limit' })
})

test("TV: a child's Retrospectiva says nothing of a first and last title over her limit (#3671)", async () => {
  const { api, deviceToken, engine, as } = await pairedWithLists(useFixture())
  const twelve = 'tt9000104'
  for (const watched of ['2025-01-01', '2025-12-31']) {
    const seen = await engine.run(
      personSeen({ person: 'iara', film: twelve, watched }),
      { owner: 'iara' },
    )
    expect(seen.exitCode).toBe(0)
  }
  const read = async () => {
    const reply = await api('estatisticas', deviceToken, {
      person: 'iara',
      people: ['iara'],
      year: 2025,
      review: true,
      kind: 'films',
    })
    expect(reply.status).toBe(200)
    return reply.json()
  }
  const both = { first: { filmId: twelve }, last: { filmId: twelve } }
  expect(await read()).toMatchObject({ ...both, values: both })
  const child = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    as,
  )
  expect(child.exitCode).toBe(0)
  const none = { first: null, last: null }
  const story = await read()
  expect(story).toMatchObject({ ...none, values: none })
  expect(JSON.stringify(story)).not.toMatch(/tt9000104|As Horas Lentas/)
})

test('Editar perfil and Reprodução open in a profile of the Casa, and its PIN does not (#3671)', async () => {
  const { api, partial, complete, engine } = await protectedPair(useFixture())
  const ask = (token: string, person: string, body: object) =>
    api('meu-perfil', token, { person, ...body })
  const open = { action: 'open' }
  // Behind her PIN until it is typed.
  expect((await ask(partial, 'iara', open)).status).toBe(403)
  const token = await complete('0456')
  const read = async (person: string, body: object = open) =>
    (await ask(token, person, body)).json() as Promise<{
      playback: { theme?: string }
    }>
  const page = await read('iara')
  // She has no Conta, so no Perfil to open or close.
  expect(page).toMatchObject({ pin: true, confirmPin: true, public: null })
  const profile = { ...page.playback, theme: 'light' }
  expect(await read('iara', { action: 'playback', profile })).toMatchObject({
    saved: true,
    playback: { theme: 'light' },
  })
  expect(await read('iara', { action: 'avatar', avatar: 'fox' })).toMatchObject(
    { saved: true, avatar: 'fox' },
  )
  const titleNames = { main: 'romaji', second: 'none' }
  expect(
    await read('iara', { action: 'titleNames', titleNames }),
  ).toMatchObject({ saved: true, titleNames })
  expect(await read('iara')).toMatchObject({ titleNames })
  expect(await read('bruno')).not.toHaveProperty('titleNames')
  for (const pin of ['1234', null])
    expect((await ask(token, 'iara', { action: 'pin', pin })).status).toBe(403)
  // The person in the body is the one the device has open.
  for (const action of ['backup', 'exportar', 'login'])
    expect((await ask(token, 'iara', { action })).status).toBe(400)

  const made = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  expect(made.exitCode).toBe(0)
  const closed = { action: 'public', value: false }
  expect(await read('bruno', closed)).toMatchObject({
    saved: true,
    public: false,
  })
})

test('TV: only a token the Casa does not know signs the device out (#3671)', async () => {
  const { api, engine, deviceToken } = await pairedWithLists(useFixture())
  const status = async (token: string) =>
    (await api('perfil', token, { person: 'bruno' })).status
  expect(await status(tvCasa + '.x')).toBe(401)
  const run = vi.spyOn(engine, 'run')
  const log = vi.spyOn(console, 'error').mockReturnValue()
  onTestFinished(() => {
    run.mockRestore()
    log.mockRestore()
  })
  run.mockResolvedValueOnce({
    exitCode: 1,
    output: { error: { code: 'internal', message: 'busy' } },
  })
  expect(await status(deviceToken)).toBe(503)
  expect(log).toHaveBeenCalled()
})

test('Você opens private lists for the unlocked viewer only, separately from the public preview', async () => {
  const { api, deviceToken, hidden } = await pairedWithLists(useFixture())
  const body = { person: 'bruno', personal: true }
  const page = await api('perfil', deviceToken, body)
  expect(await page.json()).toMatchObject({
    profile: {
      lists: expect.arrayContaining([
        expect.objectContaining({ title: 'Rascunho' }),
      ]),
    },
  })
  expect(
    (await api('lista', deviceToken, { ...body, id: hidden })).status,
  ).toBe(200)
  expect(
    (await api('perfil', deviceToken, { ...body, person: 'ninguém' })).status,
  ).toBe(403)
})

test('TV: behind her PIN are her private entries too, and a profile without a Conta has her pages (#3680)', async () => {
  const { engine, api, partial, complete } = await protectedPair(useFixture())
  // The Casa's token alone, without a proof.
  const deviceToken = partial.split('.', 2).join('.')
  const token = await complete('0456')
  const film = 'tt9005601'
  const seen = await engine.run(
    personSeen({
      person: 'bruno',
      film,
      watched: '2026-11-10',
      private: true,
    }),
    { owner: 'bruno' },
  )
  expect(seen.exitCode).toBe(0)
  const films = async (token: string, personal: boolean) => {
    const page = await api('diario', token, { person: 'bruno', personal })
    if (page.status !== 200) return page.status
    return ((await page.json()) as HistoryView).items.map((item) => item.film)
  }
  expect(await films(deviceToken, true)).toBe(403)
  expect(await films(token, true)).toContain(film)
  expect(await films(token, false)).not.toContain(film)
  const hers = { person: 'iara', personal: true }
  expect(
    (await api('lista-criar', token, { ...hers, title: 'Noite' })).status,
  ).toBe(200)
  const page = await api('perfil', token, hers)
  expect(await page.json()).toMatchObject({
    profile: { profile: { handle: 'iara' }, lists: [{ title: 'Noite' }] },
  })
})

async function pairedFriends(fixture: Fixture) {
  const { engine, api, deviceToken, as, hidden, shown } =
    await pairedWithLists(fixture)
  const seen = await engine.run(
    personSeen({
      person: 'bruno',
      film: 'tt9000101',
      source: 'página do filme',
      watched: '2026-11-18',
      text: 'O farol no fim.',
      spoiler: true,
    }),
    as,
  )
  expect(seen.exitCode).toBe(0)
  const friends = (person: string, path: string, query = {}) =>
    api('amigos', deviceToken, { person, op: 'ler', path, query })
  expect((await friends('iara', 'feed')).status).toBe(403)
  const signed = await engine.run(
    signedUp({ sub: 'iara', email: 'iara@example.org', name: 'Iara' }),
  )
  expect(signed.output).toMatchObject({
    kind: 'account',
    login: { person: 'iara' },
  })
  return { api, deviceToken, engine, hidden, shown, friends, as }
}

test('TV reactions require an unlocked Casa account and only the author or item owner can remove a comment', async () => {
  const { api, deviceToken, engine, shown, friends, as } =
    await pairedFriends(useFixture())
  const target = `list:${shown}`
  const act = (person: string, path: string, body: object) =>
    api('amigos', deviceToken, { person, op: 'agir', path, body })
  const read = async () =>
    (
      await friends('iara', 'reacoes', { alvo: target })
    ).json() as Promise<ReactionsView>
  expect(
    (await act('iara', 'comentar', { target, text: 'Boa lista!' })).status,
  ).toBe(200)
  const before = await read()
  expect(before).toMatchObject({ hearts: 0, comments: [{ author: 'iara' }] })
  const id = before.comments[0]!.id
  const refused = async (person: string) => {
    expect((await act(person, 'curtir', { target, on: true })).status).toBe(403)
    expect(
      (await act(person, 'comentar', { target, text: 'Outra' })).status,
    ).toBe(403)
    expect((await act(person, 'comentario-apagar', { id })).status).toBe(403)
    expect(await read()).toEqual(before)
  }
  await refused('teo')
  await engine.run(
    signedUp({ sub: 'vera', email: 'vera@example.org', name: 'Vera' }),
  )
  await refused('vera')
  expect(
    (
      await engine.run(
        addHouseholdMember({ household: tvCasa, person: 'vera' }),
        as,
      )
    ).exitCode,
  ).toBe(0)
  expect((await friends('vera', 'reacoes', { alvo: target })).status).toBe(200)
  expect((await act('vera', 'comentario-apagar', { id })).status).toBe(404)
  expect(await read()).toEqual(before)
  expect(
    (await engine.run(setProfilePin('vera', '0456'), { owner: 'vera' }))
      .exitCode,
  ).toBe(0)
  await refused('vera')
})

test('the selected TV profile reacts directly and removes its own comment on another watch', async () => {
  const { api, deviceToken, friends } = await pairedFriends(useFixture())
  const history = (await (
    await friends('iara', 'historico', { de: 'bruno' })
  ).json()) as HistoryView
  const target = history.items.find((item) => item.film === 'tt9000101')!.target
  const change = (path: string, body: object) =>
    api('amigos', deviceToken, { person: 'iara', op: 'agir', path, body })
  const view = async () =>
    (await friends('iara', 'reacoes', { alvo: target })).json() as Promise<{
      hearted: boolean
      comments: { id: string; author: string; text: string }[]
    }>
  expect((await change('curtir', { target, on: true })).status).toBe(200)
  expect(
    (await change('comentar', { target, text: 'Que final!' })).status,
  ).toBe(200)
  const after = await view()
  expect(after).toMatchObject({
    hearted: true,
    comments: [{ author: 'iara', text: 'Que final!' }],
  })
  expect(
    (await change('comentario-apagar', { id: after.comments[0]!.id })).status,
  ).toBe(200)
  expect((await change('curtir', { target, on: false })).status).toBe(200)
  expect(await view()).toMatchObject({ hearted: false, comments: [] })
})

test('her chosen Avatar comes with her own view of her Perfil, and with no one else’s (#2984)', async () => {
  const { api, deviceToken, engine, friends } =
    await pairedFriends(useFixture())
  await engine.run(
    avatarSet({
      author: { name: 'Bruno', email: 'bruno@example.org' },
      person: 'bruno',
      avatar: 'fox',
    }),
  )
  const mine = async (personal: boolean) => {
    const page = await api('perfil', deviceToken, { person: 'bruno', personal })
    return ((await page.json()) as { profile: ProfileView }).profile
  }
  expect(await mine(true)).toMatchObject({ avatar: 'fox' })
  expect(await mine(false)).not.toHaveProperty('avatar')
  const another = await friends('iara', 'perfil', { de: 'bruno' })
  expect(await another.json()).not.toHaveProperty('avatar')
})

test('Amigos follows the unlocked Pessoa, including after switching profiles', async () => {
  const { api, deviceToken, hidden, friends } =
    await pairedFriends(useFixture())
  const search = await friends('iara', 'pessoas', { q: 'Bruno' })
  expect(search.status).toBe(200)
  expect(await search.json()).toMatchObject({
    results: [{ handle: 'bruno', following: false }],
  })
  expect(
    (await friends('iara', 'lista', { de: 'bruno', id: hidden })).status,
  ).toBe(404)
  const spoiler = expect.objectContaining({
    film: 'tt9000101',
    spoiler: true,
    text: 'O farol no fim.',
  })
  expect(
    await (await friends('iara', 'historico', { de: 'bruno' })).json(),
  ).toMatchObject({ items: expect.arrayContaining([spoiler]) })
  const other = await friends('iara', 'perfil', { de: 'bruno' })
  expect(await other.json()).toMatchObject({
    lists: [{ title: 'Faróis' }],
    follow: { following: false },
  })
  expect(
    await (await friends('bruno', 'perfil', { de: 'iara' })).json(),
  ).toMatchObject({ profile: { name: 'Iara' } })

  const change = (path: string, body: object) =>
    api('amigos', deviceToken, { person: 'iara', op: 'agir', path, body })
  const follow = (on: boolean) => change('seguir', { handle: 'bruno', on })
  const feed = async (person: string) => (await friends(person, 'feed')).json()
  expect((await follow(true)).status).toBe(200)
  expect(await feed('iara')).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({ kind: 'watch', watch: spoiler }),
      expect.objectContaining({
        kind: 'list',
        list: expect.objectContaining({ title: 'Faróis' }),
      }),
    ]),
  })
  expect(await feed('bruno')).toMatchObject({ items: [] })
  expect(await (await friends('bruno', 'seguidores')).json()).toMatchObject({
    list: { people: [{ handle: 'iara' }] },
  })
  expect((await follow(false)).status).toBe(200)
  expect(await feed('iara')).toMatchObject({ items: [] })
  expect((await follow(true)).status).toBe(200)
  expect((await change('bloquear', { handle: 'bruno' })).status).toBe(200)
  expect(await feed('iara')).toMatchObject({ items: [] })
  expect((await friends('bruno', 'perfil', { de: 'iara' })).status).toBe(404)
  expect((await friends('iara', 'perfil', { de: 'bruno' })).status).toBe(404)
  expect(
    await (await friends('iara', 'pessoas', { q: 'Bruno' })).json(),
  ).toMatchObject({ results: [] })
  expect((await change('lista-excluir', { id: '0123456789' })).status).toBe(400)
})

test('Adicionar suggests who shares her Casa until she follows them, and counts her follows (#3200)', async () => {
  const { api, deviceToken, engine, friends, as } =
    await pairedFriends(useFixture())
  const people = async (query: Record<string, string> = {}) =>
    (await friends('iara', 'pessoas', query)).json()
  const bruno = { handle: 'bruno', name: 'Bruno' }
  expect(await people()).toMatchObject({
    follows: 0,
    results: [],
    suggestions: [{ ...bruno, household: true }],
  })
  // A search answers only what it asked: the suggestions are read once.
  expect(await people({ q: 'bru' })).toMatchObject({
    results: [{ ...bruno, following: false }],
    suggestions: [],
  })
  const followed = await api('amigos', deviceToken, {
    person: 'iara',
    op: 'agir',
    path: 'seguir',
    body: { handle: 'bruno', on: true },
  })
  expect(followed.status).toBe(200)
  expect(await people()).toMatchObject({ follows: 1, suggestions: [] })
  const closed = await engine.run(
    setProfilePublic({
      person: 'bruno',
      public: false,
      author: { name: 'Bruno', email: 'bruno@example.org' },
    }),
    as,
  )
  expect(closed.exitCode).toBe(0)
  expect(await people({ q: 'bru' })).toMatchObject({ results: [] })
})

test('the TV makes and cancels her invite, and never opens a closed Perfil (#3201)', async () => {
  const { api, deviceToken, engine, friends, as } = await pairedFriends(
    linkKeys(useFixture()),
  )
  const act = async (path: string, body: object = {}) =>
    api('amigos', deviceToken, { person: 'bruno', op: 'agir', path, body })
  const read = async () => (await friends('bruno', 'convite')).json()
  expect(await read()).toEqual({ profile: 'open', live: null })
  const made: unknown = await (
    await act('convite-criar', { open: true })
  ).json()
  const url: unknown = expect.stringMatching(
    /\/u\/bruno#convite=[\w-]{43}\.[\w-]{43}$/,
  )
  expect(made).toMatchObject({ invite: { live: { url } } })
  expect(await read()).toMatchObject({ profile: 'open', live: { url } })
  expect((await act('convite-cancelar')).status).toBe(200)
  expect(await read()).toEqual({ profile: 'open', live: null })

  const closed = await engine.run(
    setProfilePublic({
      person: 'bruno',
      public: false,
      author: { name: 'Bruno', email: 'bruno@example.org' },
    }),
    as,
  )
  expect(closed.exitCode).toBe(0)
  expect(
    await (await act('convite-criar', { open: true })).json(),
  ).toMatchObject({ invite: { profile: 'closed', live: null } })
  expect(await read()).toEqual({ profile: 'closed', live: null })
})

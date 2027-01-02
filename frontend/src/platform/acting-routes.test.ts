// The ordinary pages, forms and routes in a profile someone else opened, and what stays closed there (#3677), through
// the app's own handlers. Which entries are which is in access-inventory.test.ts.

import { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete a Conta (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  childBirthYearSet,
  createHousehold,
  personView,
  readHousehold,
  watchlistAdd,
} from '@filmes/engine'
import { PADRAO } from '@filmes/finder/subtitle-appearance'
import { audioProfileInput } from '#/content/form-fields'
import type { setResponseHeader } from '@tanstack/react-start/server'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { RECORDED } from '../../../packages/engine/test/sources/support.ts'
import {
  AS_BRUNO,
  CASA,
  ORIGIN,
  PIN,
  site as anySite,
} from '../../test/profile-site'
import { outsideLog } from '../../test/outside-log'
import type { Owner } from './owners'

const getRequest = vi.hoisted(() => vi.fn<() => Request>())
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  getRequest,
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))

type Site = Awaited<ReturnType<typeof anySite>>

/** The site with Vera in `person`'s profile, and what a page of hers sends. */
async function site(person: string, fixture: Fixture) {
  outsideLog()
  const found = await anySite(fixture)
  if (person !== 'vera') await found.vera.open(person)
  return { ...found, ...pageOf(found, person) }
}

function pageOf({ vera, scope }: Site, person: string) {
  const session = import('./profile-session')
  /** The answer of a route, as `server.ts` gives a refusal. */
  const route = async (ask: () => Promise<Response>) => {
    const { profileRefusal } = await session
    return scope.withRequestScope(() =>
      ask().catch((error: unknown) => {
        const refused = profileRefusal(error)
        if (refused) return refused
        throw error
      }),
    )
  }
  const post = (body: object) =>
    new Request(`${ORIGIN}/api`, {
      method: 'POST',
      headers: {
        cookie: vera.request('/').headers.get('cookie')!,
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-finder-profile': person,
      },
      body: JSON.stringify(body),
    })
  const form = <T>(data: T) => {
    const http = post({})
    return { http, headers: http.headers, data }
  }
  /** What a server function of `profileMiddleware` answers to `asked`. */
  const read = <A>(asked: unknown, handler: (owner: Owner) => Promise<A>) =>
    scope.withRequestScope(async () => {
      const { profileMiddleware } = await import('#/content/owner')
      getRequest.mockReturnValue(vera.request('/'))
      const server = profileMiddleware.options.server as unknown as (call: {
        data: unknown
        next: (more: {
          context: { owner: Owner }
        }) => Promise<{ result: A; context: object }>
      }) => Promise<{ result: A }>
      const { result } = await server({
        data: asked,
        next: async ({ context }) => ({
          result: await handler(context.owner),
          context,
        }),
      })
      return result
    })
  return { route, post, form, read }
}

const said = async (response: Response) => ({
  status: response.status,
  error: (
    (await response.json().catch(() => null)) as { error?: string } | null
  )?.error,
})
const CLOSED = { status: 403, error: 'borrowed_profile' }

/** Which of `actions` answered that they take her own sign-in. */
async function closedOf(
  actions: readonly string[],
  ask: (action: string) => Promise<Response>,
) {
  const closed: string[] = []
  const broken: string[] = []
  for (const action of actions) {
    const { status, error } = await said(await ask(action))
    if (error === CLOSED.error) closed.push(action)
    if (status === 500) broken.push(action)
  }
  expect(broken).toEqual([])
  return closed
}

test('a start that waited on the device goes by the login it was played in alone', async () => {
  const { route, post } = await site('vera', useFixture())
  const { serveTv } = await import('./households')
  const { startsAccess } = await import('./owners')
  const tell = async (access: string) => {
    const asking = post({ trouble: 'stall' })
    asking.headers.set('x-finder-access', access)
    return said(await route(() => serveTv(asking, 'desfecho')))
  }
  expect(await tell('of-another-login')).toEqual({
    status: 409,
    error: 'other_access',
  })
  const own = startsAccess(post({}))!
  expect((await tell(own)).error).not.toBe('other_access')
})

test('of the phone and the player, only a device is approved by her own sign-in', async () => {
  const { route, post } = await site('teo', useFixture())
  const { serveTv } = await import('./households')
  const ask = (action: string) => route(() => serveTv(post({}), action))
  expect(
    await closedOf(
      [
        'aprovar',
        'controle',
        'impressao',
        'codigo',
        'continuar',
        'desfecho',
        'posicao',
        'assistida',
        'baixar',
        'resolver',
        'conferir',
        'legendas',
        'conversao',
        'remover',
        'aparencia',
        'termos-reproducao',
      ],
      ask,
    ),
  ).toEqual(['aprovar'])
  // The phone beside the player is of the profile in use, and of no one else.
  const remote = (person: string) =>
    route(() => serveTv(post({ household: CASA, person }), 'controle'))
  const ok = await remote('teo')
  expect(ok.status).toBe(200)
  expect(await ok.json()).toEqual({ id: expect.any(String) })
  expect((await remote('vera')).status).toBe(400)
})

test('what the player keeps is of the profile in use', async () => {
  const { route, post, fixture } = await site('iara', useFixture())
  const { serveTv } = await import('./households')
  const save = (body: object) =>
    route(() => serveTv(post(body), 'aparencia')).then(said)
  const appearance = { subtitleColor: '#4DD0E1', subtitleBackground: 75 }
  const cyan = (person: string) =>
    fixture.docs.read(`people/${person}.md`).includes('#4DD0E1')
  expect((await save({ appearance, person: 'vera' })).status).not.toBe(200)
  expect(await save({ appearance })).toEqual({ status: 200, error: undefined })
  expect(cyan('iara')).toBe(true)
  expect(cyan('vera')).toBe(false)
})

test("of a Casa's own addresses, what outlives the profile is closed", async () => {
  const { route, post } = await site('teo', useFixture())
  const { serveHouseholdLogin } = await import('./households')
  expect(
    await closedOf(
      [
        'pin',
        'salvar',
        'senha',
        'compartilhar',
        'cancelar',
        'desbloquear',
        'entrar',
        'convite',
        'aceitar',
        'escolher',
        'trocar',
        'sessao-contar',
        'sair',
      ],
      (action) => route(() => serveHouseholdLogin(post({}), action)),
    ),
  ).toEqual(['pin', 'salvar', 'senha', 'compartilhar', 'cancelar'])
})

test('a form writes for the profile in use, and a stale page writes nothing', async () => {
  const { route, form, vera, fixture, scope } = await site('teo', useFixture())
  const { serveRate } = await import('./imports')
  const rate = form({ ratings: { 'nota.tt9000101': ['8'] } })
  await scope.withRequestScope(() => serveRate(rate))
  const ratings = async (person: string) =>
    (await fixture.ok(personView(person))).ratings!.map((r) => r.filmId)
  expect(await ratings('teo')).toContain('tt9000101')

  // The same form, sent after she opened another profile.
  await vera.open('iara')
  const stale = new Request(rate.http, {
    headers: {
      cookie: vera.request('/').headers.get('cookie')!,
      origin: ORIGIN,
      'x-finder-profile': 'teo',
    },
  })
  const before = await ratings('iara')
  expect(
    await said(
      await route(async () => {
        await serveRate({ ...rate, http: stale })
        return new Response('written')
      }),
    ),
  ).toEqual({ status: 409, error: 'other_profile' })
  expect(await ratings('iara')).toEqual(before)
})

test('the names of a title are chosen for the profile in use, and its page says the pair (#4187)', async () => {
  const fixture = useFixture()
  const { engine, form, scope, read } = await site('teo', fixture)
  const db = new DatabaseSync(`${fixture.root}/filmes.sqlite`)
  db.prepare(
    `UPDATE filmes SET titulo_br = titulo, titulo_en = 'Small Miracles', titulo_original = 'Pequeños milagros'
     WHERE id = 'tt9000601'`,
  ).run()
  db.close()
  const { serveTitleNames, appAudioProfile } = await import('./people')
  const { titlePage } = await import('./title-page')
  const names = async (person: string) => {
    const page = await titlePage(engine, 'tt9000601', person, {
      log: () => {},
    })
    if (page === null || page === 'unknown') throw new Error('no page')
    return { title: page.title, secondTitle: page.header?.secondTitle }
  }
  const choose = (main: string, second: string) =>
    scope.withRequestScope(() =>
      serveTitleNames(form({ person: '', main, second })),
    )
  const asToday = {
    title: 'Pequenos Milagres',
    secondTitle: 'Pequeños milagros',
  }
  expect(await names('teo')).toEqual(asToday)
  expect(await choose('english', 'brazilian')).toMatchObject({
    to: expect.stringContaining('salvo'),
  })
  expect(await names('teo')).toEqual({
    title: 'Small Miracles',
    secondTitle: 'Pequenos Milagres',
  })
  expect(await names('iara')).toEqual(asToday)
  expect(await read(null, appAudioProfile)).toMatchObject({
    titleNames: { main: 'english', second: 'brazilian' },
  })
  await choose('klingon', 'none')
  expect((await names('teo')).title).toBe('Small Miracles')
})

test('what of an ordinary form needs Google is refused before Google', async () => {
  const { route, form, fixture } = await site('bruno', useFixture())
  const [people, households] = await Promise.all([
    import('./people'),
    import('./households'),
  ])
  // Bruno keeps Teo and runs his Casa.
  const refused = (ask: () => Promise<unknown>) =>
    route(async () => {
      await ask()
      return new Response('done')
    }).then(said)
  expect(
    await refused(() =>
      people.servePersonAction(form({ action: 'remover-pessoa' }), 'teo'),
    ),
  ).toEqual(CLOSED)
  expect(
    await refused(() =>
      households.serveHouseholdAction(
        form({ action: 'excluir' } as never),
        CASA,
      ),
    ),
  ).toEqual(CLOSED)
  expect((await fixture.ok(readHousehold({ household: CASA }))).household).toBe(
    CASA,
  )
  expect((await fixture.ok(personView('teo'))).person).toBe('teo')
})

test('nobody comes into a Casa from an opened profile, and no Casa is made there', async () => {
  const { route, form, read, fixture } = await site('bruno', useFixture())
  const households = await import('./households')
  const refused = (ask: () => Promise<unknown>) =>
    route(async () => {
      await ask()
      return new Response('done')
    }).then(said)
  expect(
    await refused(() =>
      households.serveHouseholdAction(
        form({ action: 'por', person: 'rosa' } as never),
        CASA,
      ),
    ),
  ).toEqual(CLOSED)
  expect(
    await refused(() =>
      households.serveHouseholdCreate(form({ name: 'Outra' } as never)),
    ),
  ).toEqual(CLOSED)
  expect(
    (await fixture.ok(readHousehold({ household: CASA }))).members,
  ).not.toContain('rosa')
  // The page does not offer whom he keeps.
  expect(
    await read(null, (owner) => households.appHouseholdPage(CASA, owner)),
  ).toMatchObject({ others: null })
})

test('the switches of her Perfil answer on a page that opens', async () => {
  const { form, scope, read } = await site('bruno', useFixture())
  const { serveProfileSwitch, serveShowHistory, appProfileSwitch } =
    await import('./lists')
  const location = async (
    ask: () => ReturnType<typeof serveProfileSwitch>,
  ): Promise<unknown> => scope.withRequestScope(ask)
  expect(
    await location(() => serveProfileSwitch(form({ publicProfile: 'nao' }))),
  ).toMatchObject({ to: '/voce/perfil?perfil=fechado#perfil' })
  expect(
    await location(() => serveShowHistory(form({ show: 'nao' }))),
  ).toMatchObject({ to: '/voce/perfil?perfil=esconde#perfil' })
  expect(await read(null, appProfileSwitch)).toMatchObject({
    handle: 'bruno',
    public: false,
    showHistory: false,
  })
})

test('her page and her imports keep back who has Acesso, her Trakt and her files', async () => {
  const borrowed = await site('bruno', useFixture())
  const [{ appPersonPage }, { appImportsPage }] = await Promise.all([
    import('./people'),
    import('./imports'),
  ])
  const page = await borrowed.read(null, (owner) =>
    appPersonPage('bruno', owner),
  )
  expect(page).toMatchObject({ person: 'bruno' })
  expect(JSON.stringify(page)).not.toContain('@example.org')
  const imports = await borrowed.read(null, (owner) =>
    appImportsPage('bruno', owner),
  )
  expect(imports).toMatchObject({
    traktLink: { available: false, connected: false },
  })
  expect(imports).not.toHaveProperty('lists')
})

test("the account's e-mail stays with who entered with it", async () => {
  const { vera, owners } = await site('vera', useFixture())
  const { ownerView } = await import('#/content/owner')
  const shown = async () => ownerView(await vera.asks(owners.currentActor))
  expect(await shown()).toMatchObject({ email: 'vera@example.org' })
  await vera.open('bruno')
  const bruno = await shown()
  expect(bruno).toMatchObject({ person: 'bruno', borrowed: true, admin: false })
  expect(bruno).not.toHaveProperty('email')
})

test('how a Casa is set up opens only to who is in it by her own sign-in', async () => {
  const { read, fixture, vera } = await site('bruno', useFixture())
  const { appHouseholdPage, appHouseholdServiceStatus } =
    await import('./households')
  const shared = await read(null, (owner) => appHouseholdPage(CASA, owner))
  expect(shared).toMatchObject({ household: CASA })
  expect(shared).not.toHaveProperty('closed')
  // A Casa of his that Vera is not in.
  const other = await fixture.ok(
    createHousehold({ name: 'Casa da Praia' }),
    {},
    AS_BRUNO,
  )
  const page = await read(null, (owner) =>
    appHouseholdPage(other.household, owner),
  )
  expect(page).toMatchObject({ household: other.household, closed: true })
  expect(
    await read(null, (owner) =>
      appHouseholdServiceStatus(other.household, owner),
    ),
  ).toBeNull()
  // Nor to a Pessoa who manages none.
  await vera.open('teo')
  expect(
    await read(null, (owner) => appHouseholdPage(CASA, owner)),
  ).toMatchObject({ household: CASA, closed: true })
})

test('a video and the image of the year open by the profile in use', async () => {
  const { route, vera, pin } = await site('teo', useFixture())
  const [{ serveVideo }, { serveYearInReviewImage }] = await Promise.all([
    import('./video-proxy'),
    import('./year-in-review-image'),
  ])
  const image = {
    handle: 'teo',
    year: 2026,
    path: '/u/teo/retrospectiva/2026',
  }
  const statuses = async () => [
    (await route(() => serveVideo(vera.request('/'), 'none'))).status,
    (await route(() => serveYearInReviewImage(vera.request('/'), image)))
      .status,
  ]
  // Known, and no such video nor Perfil.
  expect(await statuses()).toEqual([404, 404])
  await pin('bruno', PIN)
  await vera.open('bruno', { pin: PIN })
  vera.jar.delete('local-profile')
  expect(await statuses()).toEqual([403, 403])
})

test("a child's profile shows and opens nothing over her limit", async () => {
  const { read, fixture, vera } = await site('teo', useFixture())
  const child = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  await fixture.ok(child, {}, AS_BRUNO)
  // L, 12, and one with no rating.
  const [free, twelve, unrated] = ['tt9000101', 'tt9000104', 'tt9000301']
  const answer = () => ({
    films: [free, twelve, unrated].map((id) => ({ id })),
    rows: [{ film: { id: twelve }, note: 'x' }, { film: { id: free } }],
    covers: { [free!]: 'a', [twelve!]: 'b' },
    tonight: { id: twelve },
    total: 3,
  })
  const within = await read(null, async () => answer())
  expect(within).toEqual({
    films: [{ id: free }],
    rows: [{ film: { id: free } }],
    covers: { [free!]: 'a' },
    tonight: null,
    total: 3,
  })
  // Asked by its address, the title's page is refused.
  await expect(read(twelve, async () => answer())).rejects.toThrow(
    'child_limit',
  )
  await expect(read({ id: unrated }, async () => answer())).rejects.toThrow(
    'child_limit',
  )

  // The Galeria's pages are full and counted within it.
  const { childFilters } = await import('./child-profile')
  const { appEngine } = await import('./engine')
  const { appGallery } = await import('./people')
  const gallery = await read(null, async (owner) =>
    appGallery(
      'teo',
      await childFilters(appEngine(), owner, { classificacao: 16 }),
    ),
  )
  const ids = gallery!.films.map((film) => film.id)
  expect(ids).toContain(free)
  expect(ids).not.toContain(twelve)
  expect(gallery!.total).toBe(ids.length)

  // A studio's page counts within it too: its one title is rated 14.
  const { appFacetPage } = await import('./title-card')
  const studio = { kind: 'studio', id: 'Q9055807' } as const
  const counted = () => read(null, (owner) => appFacetPage(studio, owner))
  expect(await counted()).toMatchObject({ total: 0, seen: 0 })

  // So does the page of a studio or a person only TMDB has (#3819).
  const db = new DatabaseSync(fixture.database)
  for (const [n, film] of [free!, twelve!].entries())
    for (const [kind, id, role] of [
      ['person', 502, 'director'],
      ['company', 601, 'studio'],
    ] as const)
      db.prepare(
        "INSERT INTO creditos_tmdb VALUES (?, ?, ?, ?, ?, 'Alguém', 'TMDB', '2026-11-20')",
      ).run(`creditos_tmdb:${kind}${n}`, film, kind, id, role)
  db.close()
  const { appNamePage } = await import('./film-page')
  const named = async () => {
    const page = await read(null, (owner) =>
      appNamePage('tmdb-person-502', owner),
    )
    if (page === null || page === 'unknown') throw new Error('no page')
    return page.page!.roles.flatMap(({ films }) => films.map(({ id }) => id))
  }
  const northlight = { kind: 'studio', id: 'tmdb-company-601' } as const
  const credited = () => read(null, (owner) => appFacetPage(northlight, owner))
  expect(await named()).toEqual([free])
  expect(await credited()).toMatchObject({ total: 1 })

  // So is her Para ver, whatever is on her list.
  const unseen = 'tt9000102'
  for (const film of [unseen, twelve!])
    await fixture.ok(watchlistAdd({ person: 'teo', film }))
  const { appToWatch } = await import('./sessions')
  const left = await read(null, async (owner) => appToWatch(owner.person, {}))
  expect(left).toMatchObject({ films: [{ id: unseen }], total: 1, next: null })

  // A grown-up's profile has no limit.
  await vera.open('iara')
  expect(await named()).toHaveLength(2)
  expect(await credited()).toMatchObject({ total: 2 })
  expect(await counted()).toMatchObject({ total: 1 })
  expect(await read(twelve, async () => answer())).toEqual(answer())
})

test('the names of a title in other countries keep to what its page gives (#3815)', async () => {
  const { read, vera, scope } = await site('teo', useFixture())
  const { appTitleBundle } = await import('./film-page')
  const { appOtherTitles } = await import('./title-card')
  const { appEngine } = await import('./engine')
  const limited = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await appEngine().run(limited, AS_BRUNO)).exitCode).toBe(0)
  // Ficha Completa is 14, over Teo's limit; O Farol de Areia is L.
  const [over, free] = ['tt9055801', 'tt9000101']
  const names = (id: string) => read(id, () => appOtherTitles(id))

  await expect(names(over)).rejects.toThrow('child_limit')
  const hers = await names(free)
  expect(hers).toMatchObject([
    { title: 'Der Sandleuchtturm', countries: ['Alemanha', 'Áustria'] },
    { title: 'منارة الرمال', countries: ['Egito'] },
    { title: '砂の灯台', countries: ['Japão'] },
    { title: 'Маяк из песка', countries: ['Rússia'] },
  ])

  // A visitor has the same, and a page with none does not offer them.
  const visitor = await scope.withRequestScope(async () => ({
    free: await appTitleBundle(free, null, false),
    over: await appTitleBundle(over, null, false),
    names: await appOtherTitles(free),
  }))
  expect(visitor.free.view?.about.otherTitles).toBe(true)
  expect(visitor.over.view?.about).not.toHaveProperty('otherTitles')
  expect(visitor.names).toEqual(hers)
  await vera.open('iara')
  expect(await names(over)).toEqual([])
})

test('the videos of a title keep to what its page gives (#3838)', async () => {
  vi.stubEnv('FILMES_GRAVACOES', RECORDED.FILMES_GRAVACOES)
  vi.stubEnv('FILMES_TMDB_CHAVE', RECORDED.FILMES_TMDB_CHAVE)
  const { read, vera, scope } = await site('teo', useFixture())
  const { appTitleBundle } = await import('./film-page')
  const { appOtherVideos } = await import('./title-card')
  const { appEngine } = await import('./engine')
  const limited = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await appEngine().run(limited, AS_BRUNO)).exitCode).toBe(0)
  const videos = (id: string) => read(id, () => appOtherVideos(id))

  // Ficha Completa is 14, over Teo's limit.
  await expect(videos('tt9055801')).rejects.toThrow('child_limit')
  // As Horas Lentas: whoever may open it has its videos, a visitor too.
  const film = 'tt9000104'
  const visitor = await scope.withRequestScope(async () => ({
    bundle: await appTitleBundle(film, null, false),
    videos: await appOtherVideos(film),
  }))
  expect(visitor.bundle.page).toMatchObject({
    trailer: 'https://www.youtube.com/watch?v=hOrAsPtBr01',
    otherVideos: true,
  })
  expect(visitor.videos?.map(({ type }) => type)).toEqual(['teaser', 'trailer'])
  await vera.open('iara')
  expect(await videos(film)).toEqual(visitor.videos)
})

test('the dates of a film in other countries keep to what its page gives (#3812)', async () => {
  vi.stubEnv('FILMES_GRAVACOES', RECORDED.FILMES_GRAVACOES)
  vi.stubEnv('FILMES_TMDB_CHAVE', RECORDED.FILMES_TMDB_CHAVE)
  const { read, vera, scope } = await site('teo', useFixture())
  const { appTitleBundle } = await import('./film-page')
  const { appFilmReleases } = await import('./title-card')
  const { appEngine } = await import('./engine')
  const limited = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await appEngine().run(limited, AS_BRUNO)).exitCode).toBe(0)
  // Ficha Completa is 14, over Teo's limit; O Farol de Areia is L.
  const [over, free] = ['tt9055801', 'tt9000101']
  const dates = (id: string) => read(id, () => appFilmReleases(id))
  const page = (id: string) =>
    read({ id, includeFriends: false }, (owner) =>
      appTitleBundle(id, owner, false),
    )

  await expect(page(over)).rejects.toThrow('child_limit')
  await expect(dates(over)).rejects.toThrow('child_limit')
  expect((await page(free)).page).toMatchObject({ id: free })
  expect(await dates(free)).toEqual([])

  // A visitor's page says there are some, and gives them, as Iara's does.
  const visitor = await scope.withRequestScope(async () => ({
    bundle: await appTitleBundle(over, null, false),
    dates: await appFilmReleases(over),
  }))
  expect(visitor.bundle.view?.about.foreignReleases).toBe(true)
  expect(visitor.dates).toMatchObject([
    { code: 'US', date: '2019-06-01', rating: 'R' },
    { code: 'BR', date: '2019-08-01' },
  ])
  await vera.open('iara')
  expect(await dates(over)).toEqual(visitor.dates)
})

test('Reprodução’s form keeps the whole look, and refuses one that is no look (#3944)', async () => {
  const { form, scope, fixture } = await site('vera', useFixture())
  const { serveAudioProfile } = await import('./people')
  const save = (look: string) => {
    const fields = new FormData()
    for (const [name, value] of Object.entries({
      'audio-preferido': 'original',
      'audio-alternativo': 'en',
      'legenda-idioma': 'pt-BR',
      'legenda-aparencia': look,
    }))
      fields.set(name, value)
    return scope.withRequestScope(() =>
      serveAudioProfile(form(audioProfileInput.read(fields))),
    )
  }
  const look = {
    ...PADRAO,
    subtitleScale: 87.5,
    subtitleColor: '#FF5252',
    subtitlePosition: '41%',
  }
  expect(await save(JSON.stringify(look))).toMatchObject({
    to: '/reproducao?feito=salvo',
  })
  const kept = fixture.docs.read('people/vera.md')
  expect(kept).toContain('subtitle_scale: 87.5')
  expect(kept).toContain("subtitle_color: '#FF5252'")
  for (const odd of ['{', '7', '{"subtitleColor":"red"}'])
    expect(await save(odd)).toMatchObject({ to: '/reproducao?erro=invalido' })
  expect(fixture.docs.read('people/vera.md')).toBe(kept)
})

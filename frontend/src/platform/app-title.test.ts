import {
  addThemes,
  addWatchOrder,
} from '../../../packages/engine/test/make-anime.ts'
import { animeOn, NARUTO } from '../../../packages/engine/test/anime-shows.ts'
import { DatabaseSync } from 'node:sqlite'
import { finderClient } from '@filmes/finder/client'
import { shortDate } from '@filmes/finder/dates'
import * as engines from './engine'
import { appNamePage, appSeasonPreviews } from './film-page'
import { householdEpisodeChange, householdTitle } from './households'
import * as signing from './signing-key'
import { expect, test, vi } from 'vite-plus/test'
import {
  childBirthYearSet,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  updateAnimeMap,
  filmPage,
  markEpisodes,
  personState,
  personView,
  type ShowState,
  releases,
} from '@filmes/engine'
import {
  breakdownLines,
  titleActions,
  type TitleActionDone,
  type TitlePage,
} from '@filmes/finder/title-page'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  ORIGINAL,
  RELEASE,
  addReleases,
} from '../../../packages/engine/test/releases.ts'
import { weightsWith } from '../../../packages/engine/test/recommendation/support.ts'
import { RECORDED } from '../../../packages/engine/test/sources/support.ts'
import {
  pairedDevice,
  pairedEpisodes,
  protectedPair,
  tvOwner,
} from '../../test/finder'
import { similarCards, similarThemeCards } from './similar-titles'
import { releasesEverywhere, titlePage, titlePageOf } from './title-page'
import type { Filmography, SimilarThemeRow } from '@filmes/finder/title-page'
import type { NameAnswer } from '@filmes/finder/name-page'
import type { TitleCard } from '@filmes/finder/title-card'

// The title page on the phone and the TV (#2153): `titulo` answers the
// view model the web's `/filme` reads, and `acao` runs the page's actions
// for the profile.

const PEQUENOS_MILAGRES = 'tt9000601'
const FICHA_COMPLETA = 'tt9055801'
/** A Lançamento outside the fixture's Catálogo (#2459). */
const GUARDIOES = 'tt9200601'

/** The fixture with ten taste neighbours, where Iara has a Nota prevista
 * of 6,9 for Pequenos Milagres, from 5 of her 6 neighbours. */
function useNeighbours() {
  const fixture = useFixture()
  const vars = weightsWith(
    fixture,
    'k = 50\nmin_shared = 10',
    'k = 10\nmin_shared = 1',
  )
  return { ...fixture, vars: { ...fixture.vars, ...vars } }
}

test('the app reads the title page the web builds, with her explained Nota prevista', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useNeighbours())
  const response = await api('titulo', deviceToken, {
    person: 'iara',
    film: PEQUENOS_MILAGRES,
  })
  expect(response.status).toBe(200)
  const page = (await response.json()) as TitlePage
  expect(page).toEqual(
    await titlePage(engine, PEQUENOS_MILAGRES, 'iara', { log: () => {} }),
  )
  // A link opens the page with no card before it (#2755): it names itself.
  expect(page).toMatchObject({ title: 'Pequenos Milagres', year: 2019 })
  expect(page.you?.predicted).toMatchObject({
    value: 6.87,
    caption:
      'Nota prevista para você: 3,5 de 5 estrelas, com 42% de confiança, pela nota de 5 pessoas de gosto parecido',
  })
  expect(breakdownLines(page.you!.breakdown!)[0]).toBe(
    '5 de 6 pessoas de gosto parecido deram nota a este título.',
  )
})

test('where to watch is asked beside the page, not after it', async () => {
  Object.assign(useFixture().vars, RECORDED)
  const engine = engines.appEngine()
  const page = Promise.withResolvers<void>()
  let started = 0
  const held = {
    ...engine,
    run: (async (...call: Parameters<typeof engine.run>) => {
      started += 1
      // The first read is the page's.
      if (started === 1) await page.promise
      return engine.run(...call)
    }) as typeof engine.run,
  }
  const reading = titlePage(held, 'tt9000101', 'bruno', { log: () => {} })
  await expect.poll(() => started).toBe(2)
  page.resolve()
  expect(await reading).toEqual(
    await titlePage(engine, 'tt9000101', 'bruno', { log: () => {} }),
  )
})

test('the app reads her reasons, and an app from before them its old lines (#3825)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useNeighbours())
  const page = (await (
    await api('titulo', deviceToken, {
      person: 'iara',
      film: PEQUENOS_MILAGRES,
    })
  ).json()) as TitlePage
  const read = await engine.run(
    filmPage({ id: PEQUENOS_MILAGRES, viewer: 'iara' }),
  )
  if (read.exitCode !== 0) throw new Error('no page')
  const viewer = read.output.viewer!
  expect(page.you?.reasons?.[0]).toEqual({
    title: 'Por que você vai gostar',
    lines: viewer.reasons
      .filter((reason) => !reason.against)
      .map((reason) => expect.objectContaining({ text: reason.text })),
  })
  expect(page.you?.why).toHaveLength(viewer.lines.length)
  expect(JSON.stringify(page)).not.toMatch(/"strength"/u)
})

test('a page a link opens brings what its header shows, without what the title lacks', async () => {
  const fixture = useFixture()
  const recorded = { ...fixture, vars: { ...fixture.vars, ...RECORDED } }
  const { api, deviceToken } = await pairedDevice(recorded)
  const header = async (film: string) =>
    (
      (await (
        await api('titulo', deviceToken, { person: 'bruno', film })
      ).json()) as TitlePage
    ).header
  // Vila Serena, a series, and a film with little known.
  expect(await header('tt9050701')).toEqual({
    poster: 'https://image.tmdb.org/t/p/w500/vIlAsErEnA9501.jpg',
    synopsis: expect.stringContaining('Numa vila de pescadores'),
    seasons: 3,
    runtimeMinutes: 45,
    imdbRating: 8.4,
  })
  expect(await header(FICHA_COMPLETA)).toEqual({ runtimeMinutes: 104 })
})

/** Reads a title's page as Bruno, on a paired device. */
async function pagesOfBruno(fixture: Fixture) {
  const { api, deviceToken } = await pairedDevice(fixture)
  return async (film: string) =>
    (await (
      await api('titulo', deviceToken, { person: 'bruno', film })
    ).json()) as TitlePage
}

test('the title page says the Ficha, the cast and the rating', async () => {
  const read = await pagesOfBruno(useFixture())
  const ficha = await read(FICHA_COMPLETA)
  // ClassInd 14 (tests/fixture/LEIAME.md).
  expect(ficha.about.ageRating).toBe('14 anos')
  expect(ficha.about.brazilianRating).toBe('14')
  expect(ficha.about.ficha).toContainEqual({
    label: 'Direção',
    value: 'Irene Faria',
    look: 'faces',
    credits: [{ id: 'Q9055801', name: 'Irene Faria' }],
  })
  expect(ficha.about.cast?.map((member) => member.name)).toContain(
    'Zeca Prates',
  )
  // Of its crew, only who edited, designed and dressed it is known (#3813).
  expect((await read('tt9381101')).about.ficha).toEqual([
    { label: 'Duração', value: '1h37' },
    {
      label: 'Montagem',
      value: 'Noemi Prado',
      credits: [{ id: 'Q9381111', name: 'Noemi Prado' }],
    },
    {
      label: 'Direção de arte',
      value: 'Olga Serra',
      credits: [{ id: 'Q9381113', name: 'Olga Serra' }],
    },
    {
      label: 'Figurino',
      value: 'Tito Vidal',
      credits: [{ id: 'Q9381112', name: 'Tito Vidal' }],
    },
  ])
  // For Voz in the player of a Casa.
  expect(ficha.about.originalLanguages).toMatchObject([
    { code: 'en' },
    { code: 'pt' },
  ])
  // Only the FSK's 6, on ClassInd's scale (#1222): another country's, in words.
  const abroad = (await read('tt9000103')).about
  expect(abroad.ageRating).toBe('10 (Alemanha)')
  expect(abroad.brazilianRating).toBeUndefined()
})

test('the title page has its sagas, and the related films for an app from before them (#4535)', async () => {
  const read = await pagesOfBruno(useFixture())
  // Fronteira II's series, as cards with Bruno's 5 of 5 on Fronteira.
  const { sagas, related } = (await read('tt9001903')).about
  expect(sagas).toEqual([
    {
      id: 'Q9001903',
      name: 'Trilogia da Fronteira',
      films: [
        expect.objectContaining({ id: 'tt9000401', seen: 10, place: 1 }),
        expect.objectContaining({ id: 'tt9001903', place: 2, current: true }),
      ],
    },
  ])
  // An app from before the sagas (#4535) lists the others under a heading.
  expect(related).toEqual([
    {
      heading: 'Série: Trilogia da Fronteira',
      films: [expect.objectContaining({ id: 'tt9000401', seen: 10 })],
    },
  ])
})

test('the sagas of a title: the shortest first, one of the same films once, and no mark for a visitor (#4535)', async () => {
  const { engine } = await pairedDevice(useFixture())
  const answer = await engine.run(filmPage({ id: 'tt9001903' }))
  if (answer.exitCode !== 0) throw new Error('No page')
  const film = (id: string, year: number) => ({
    id,
    title: id,
    year,
    current: id === 'tt9001903',
  })
  const two = [film('tt9000401', 2010), film('tt9001903', 2014)]
  const three = [...two, film('tt9004901', 2016)]
  const sagasOf = async (allowed?: readonly string[]) => {
    const { about } = await titlePageOf(
      engine,
      {
        ...answer.output,
        series: [
          { id: 'Q1', name: 'Universo', films: three },
          { id: 'Q2', name: 'Alfa', films: two },
          { id: 'Q3', name: 'Beta', films: [two[1]!, three[2]!] },
        ],
        // Alfa again, under TMDB's name.
        tmdbCollection: { name: 'Alfa - Coleção', films: two },
      },
      {
        friends: false,
        log: () => {},
        ...(allowed && {
          allowed: async (ids) => ids.filter((id) => allowed.includes(id)),
        }),
      },
    )
    return about.sagas?.map(({ name, films }) => [
      name,
      films.map(({ id, place }) => `${place} ${id}`),
    ])
  }
  expect(await sagasOf()).toEqual([
    ['Alfa', ['1 tt9000401', '2 tt9001903']],
    ['Beta', ['1 tt9001903', '2 tt9004901']],
    ['Universo', ['1 tt9000401', '2 tt9001903', '3 tt9004901']],
  ])
  // A child's profile: only what its age allows, and no saga of the title alone.
  expect(await sagasOf(['tt9001903', 'tt9004901'])).toEqual([
    ['Beta', ['1 tt9001903', '2 tt9004901']],
    ['Universo', ['2 tt9001903', '3 tt9004901']],
  ])
  expect(await sagasOf(['tt9001903'])).toBeUndefined()

  const visitor = await titlePageOf(engine, answer.output, {
    friends: false,
    log: () => {},
  })
  expect(visitor.about.sagas?.[0]?.films.map(({ seen }) => seen)).toEqual([
    undefined,
    undefined,
  ])
})

test('the title page gives the critics as fields, and in sentences for an app from before them (#4526)', async () => {
  const fixture = useFixture()
  // What puts the film with a recorded OMDb answer in the Catálogo.
  await fixture.ok(releases({}), RECORDED)
  const { api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...RECORDED },
  })
  const page = (await (
    await api('titulo', deviceToken, { person: 'bruno', film: 'tt9200601' })
  ).json()) as TitlePage
  expect(page.about).toMatchObject({
    scores: [{ source: 'Rotten Tomatoes', score: 93 }],
    critics: ['93% no Rotten Tomatoes'],
  })
  // It has no prize and is on no list.
  expect(page.about).not.toHaveProperty('prizes')
})

test('a work the IMDb lists twice: each page has its episodes and the link to the other (#3377)', async () => {
  const { api, deviceToken } = await pairedDevice(addReleases(useFixture()))
  const read = async (film: string) =>
    (await (
      await api('titulo', deviceToken, { person: 'bruno', film })
    ).json()) as TitlePage
  expect(await read(ORIGINAL)).toMatchObject({
    id: ORIGINAL,
    about: {
      otherRelease: {
        words: 'Outro lançamento: Vila Serena (2021)',
        card: { id: RELEASE, kind: 'show' },
      },
    },
  })
  expect(await read(RELEASE)).toMatchObject({
    id: RELEASE,
    about: {
      otherRelease: {
        words: 'Lançamento original: Vila Serena (2019)',
        card: { id: ORIGINAL, kind: 'show' },
      },
    },
  })
})

test('visitors and an unverified Casa never request season details', async () => {
  const request = new Request('https://example.org/')
  const season = { show: 'tt9050701', season: 2 }
  const household = { person: 'bruno', session: '' }
  const engine = vi.spyOn(engines, 'appEngine')
  try {
    expect(await appSeasonPreviews(request, null, season)).toBeNull()
    expect(
      await appSeasonPreviews(request, null, { ...season, household }),
    ).toBeNull()
    expect(
      await householdEpisodeChange(request, {
        ...household,
        film: season.show,
        chooser: 'bruno',
        episode: 'tt9050711',
        requestId: 'unverified',
      }),
    ).toBeNull()
    expect(engine).not.toHaveBeenCalled()
  } finally {
    engine.mockRestore()
  }
})

test('a season nobody could read says so, and the log has the kind alone', async () => {
  const failed = {
    exitCode: 1,
    output: { error: { code: 'internal', message: 'Vila Serena' } },
  } as never
  const run = vi.fn<() => Promise<never>>(async () => failed)
  const engine = vi
    .spyOn(engines, 'appEngine')
    .mockReturnValue({ run, dispose: async () => {} } as never)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const season = { show: 'tt9050701', season: 2 }
    const owner = { person: 'bruno' } as never
    const request = new Request('https://example.org/')
    expect(await appSeasonPreviews(request, owner, season)).toBeNull()
    expect(log.mock.calls).toEqual([['engine: season details: internal']])
  } finally {
    engine.mockRestore()
    log.mockRestore()
  }
})

test('the title page is only for a profile of the Casa, and a child sees only what her age allows', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const status = async (person: string, film: string) =>
    (await api('titulo', deviceToken, { person, film })).status
  expect(await status('ana', FICHA_COMPLETA)).toBe(400)
  expect(await status('bruno', 'not-a-film')).toBe(400)
  // Teo, 12 on the fixture's day: Fronteira is R.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect(await status('teo', 'tt9000401')).toBe(404)
  const hidden = await api('titulo', deviceToken, {
    person: 'teo',
    film: 'tt9000401',
  })
  expect(await hidden.json()).toEqual({ error: 'not_found' })
  expect(await status('teo', 'tt9000104')).toBe(200)
  const show = 'tt9050701'
  expect(await status('teo', show)).toBe(404)
  const season = (person: string) =>
    api('episodios', deviceToken, { person, show, season: 2 })
  expect((await season('teo')).status).toBe(404)
  expect((await season('bruno')).status).toBe(200)
})

test('a child opens an added Lançamento her age allows, once its BR rating is known (#2496)', async () => {
  // Guardiões: Hora Final (ClassInd 12 in TMDB's recorded release dates)
  // joins the Catálogo when the TV's home reads the Lançamentos (#2459).
  const fixture = useFixture()
  const recorded = { ...fixture.vars, ...RECORDED }
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: recorded,
  })
  for (const [person, birthYear] of [
    ['teo', 2013],
    ['iara', 2016],
  ] as const) {
    const set = childBirthYearSet({ person, birthYear })
    expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  }
  const home = await api('prateleiras', deviceToken, { person: 'teo' })
  const { shelves } = (await home.json()) as {
    shelves: { slug: string; films: { id: string }[] }[]
  }
  const row = shelves.find((shelf) => shelf.slug === 'lancamentos')
  expect(row?.films.map((film) => film.id)).toContain(GUARDIOES)
  const opened = await api('titulo', deviceToken, {
    person: 'teo',
    film: GUARDIOES,
  })
  expect(opened.status).toBe(200)
  expect(((await opened.json()) as TitlePage).about.ageRating).toBe('12 anos')
  // Iara, 9, keeps to L.
  const refused = await api('titulo', deviceToken, {
    person: 'iara',
    film: GUARDIOES,
  })
  expect(refused.status).toBe(404)
})

test('Quero ver and Nunca mais from the app, and back, answer with the page again', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const act = async (acao: string, extra: object = {}) => {
    const response = await api('acao', deviceToken, {
      person: 'bruno',
      film: FICHA_COMPLETA,
      acao,
      ...extra,
    })
    expect(response.status).toBe(200)
    return (await response.json()) as TitleActionDone
  }
  const wanted = await act('quero-ver')
  expect(wanted.notice).toBe('Na sua lista para ver.')
  expect(wanted.page.you?.actions).toContainEqual({ kind: 'unwant' })
  const unwanted = await act('tirar-da-lista')
  expect(unwanted.page.you?.actions).toContainEqual({ kind: 'want' })
  const vetoed = await act('vetar')
  const veto = vetoed.page.you?.actions.find((a) => a.kind === 'unveto')
  expect(veto).toMatchObject({ text: 'nunca mais' })
  const back = await act('remover-veto', {
    id: veto?.kind === 'unveto' ? veto.id : '',
  })
  expect(back.notice).toBe('Veto tirado.')
  expect(back.page.you?.actions).toContainEqual({ kind: 'veto' })
  const refused = await api('acao', deviceToken, {
    person: 'bruno',
    film: FICHA_COMPLETA,
    acao: 'nota',
  })
  expect(refused.status).toBe(400)
})

test('Pausado and Larguei from the app, and back; a film has neither', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const act = (acao: string, film = 'tt9050701') =>
    api('acao', deviceToken, { person: 'bruno', film, acao })
  const done = async (acao: string) => {
    const { notice, page } = (await (await act(acao)).json()) as TitleActionDone
    return [notice.split(':')[0], page.you?.showState, page.you?.facts]
  }
  const today = shortDate('2026-11-20')
  expect(await done('pausar')).toEqual([
    'Pausada',
    'paused',
    [`Você pausou esta série · ${today}`],
  ])
  expect(await done('largar')).toEqual([
    'Anotado',
    'left',
    [`Você largou esta série · ${today}`],
  ])
  expect(await done('retomar')).toEqual(['Desfeito', null, undefined])
  expect((await act('pausar', FICHA_COMPLETA)).status).toBe(409)
  // A card's sheet says it with nothing read (#4230).
  const card = async (state: ShowState | null) => {
    const client = finderClient(async (action, body) =>
      (await api(action, deviceToken, body)).json(),
    )
    await client.showState('bruno', 'tt9050701', state)
    const films = await client.search('bruno', 'tt9050701')
    return films.find(({ id }) => id === 'tt9050701')
  }
  expect(await card('left')).toHaveProperty('state', 'left')
  expect(await card(null)).not.toHaveProperty('state')
  const page = await api('titulo', deviceToken, {
    person: 'bruno',
    film: FICHA_COMPLETA,
  })
  expect(((await page.json()) as TitlePage).you).not.toHaveProperty('showState')
})

test('Dar notas reopens consecutive titles for the active profile only', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const client = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    if (!response.ok) throw new Error(String(response.status))
    return response.json()
  })
  for (const [person, film, rating] of [
    ['bruno', FICHA_COMPLETA, 8],
    ['bruno', PEQUENOS_MILAGRES, 9],
    ['iara', FICHA_COMPLETA, 3],
    ['bruno', FICHA_COMPLETA, 7],
  ] as const) {
    expect(
      (await client.rateTitle(person, film, rating)).page.you?.rating,
    ).toBe(rating)
  }
  await expect(client.rateTitle('bruno', FICHA_COMPLETA, 11)).rejects.toThrow(
    '400',
  )
  expect((await client.title('bruno', FICHA_COMPLETA)).you?.rating).toBe(7)
  expect((await client.title('iara', FICHA_COMPLETA)).you?.rating).toBe(3)
  expect((await client.title('bruno', PEQUENOS_MILAGRES)).you?.rating).toBe(9)
})

test('rating a series on the phone edits the web rating without changing episodes or resume', async () => {
  const fixture = useFixture()
  const { engine, api, deviceToken, show, report, series, saveNext } =
    await pairedEpisodes(fixture)
  const phone = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    if (!response.ok) throw new Error(String(response.status))
    return response.json()
  })
  expect((await report(['iara'])).status).toBe(200)
  const checkPosition = await saveNext()
  const before = await series('iara')
  expect(before?.watched).toBe(1)
  for (const rating of [8, 10]) {
    expect((await phone.rateTitle('iara', show, rating)).page.you?.rating).toBe(
      rating,
    )
    expect((await phone.title('iara', show)).you?.rating).toBe(rating)
    expect(
      await titlePage(engine, show, 'iara', { log: () => {} }),
    ).toMatchObject({ you: { rating } })
    expect(await series('iara')).toEqual(before)
    await checkPosition()
  }
})

test('ratings require the chosen profile unlock and an integer on the scale', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const body = { person: 'iara', film: 'tt9050701', acao: 'nota', rating: 7 }
  expect((await api('acao', partial, body)).status).toBe(400)
  expect(
    (
      await api('acao', partial, {
        ...body,
        acao: 'marcar',
        upTo: 'tt9050712',
        requestId: 'locked',
      })
    ).status,
  ).toBe(400)
  const movie = { ...body, film: FICHA_COMPLETA }
  expect((await api('acao', partial, movie)).status).toBe(400)
  const token = await complete('0456')
  for (const rating of [0, 7.5, 11]) {
    expect((await api('acao', token, { ...body, rating })).status).toBe(400)
  }
  expect((await api('acao', token, movie)).status).toBe(200)
  expect((await api('acao', token, body)).status).toBe(200)
})

test('a paired profile recovers a lost mark response and undoes only the new episodes', async () => {
  const fixture = useFixture()
  using key = vi
    .spyOn(signing, 'signingKey')
    .mockReturnValue(new Uint8Array(32))
  expect(key).not.toHaveBeenCalled()
  const { api, deviceToken, show } = await pairedEpisodes(fixture)
  const call = (acao: string, extra: object = {}, person = 'iara') =>
    api('acao', deviceToken, { person, film: show, acao, ...extra })
  const read = async () => (await call('progresso')).json()
  const save = (upTo: string) =>
    call('marcar', { upTo, requestId: 'episode-' + upTo })
  expect(
    (await call('marcar', { upTo: 'tt9050711', requestId: 'bad id' })).status,
  ).toBe(400)
  expect((await save('tt9050711')).status).toBe(200)
  await save('tt9050713')
  const { undo } = (await (await save('tt9050713')).json()) as { undo: string }
  expect(undo).toEqual(expect.any(String))
  expect(await read()).toMatchObject({
    watched: ['tt9050711', 'tt9050712', 'tt9050713'],
    next: 'T2E2',
  })
  expect((await call('marcar', { undo }, 'bruno')).status).toBe(400)
  expect((await call('marcar', { undo })).status).toBe(200)
  expect(await read()).toMatchObject({ watched: ['tt9050711'], next: 'T1E2' })
  expect(await (await save('tt9050713')).json()).toEqual({
    ok: true,
    undo: null,
  })
  await save('tt9050712')
  expect((await call('marcar', { undo })).status).toBe(200)
  expect(await read()).toMatchObject({
    watched: ['tt9050711', 'tt9050712'],
    next: 'T2E1',
  })
})

test('Bruno sees the same Estação Norte title and actions on Casa web, personal web and paired Finder', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  using app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const film = 'tt9050703'
  const chooser = 'bruno'
  const selection = {
    chooser,
    page: { films: [{ id: film }] },
    home: {},
    shelves: [],
  }
  expect(await householdTitle(null, film)).toBeNull()
  expect(await householdTitle(selection, FICHA_COMPLETA, 'veto')).toBeNull()
  expect(app).not.toHaveBeenCalled()
  const paired = async () =>
    await (await api('titulo', deviceToken, { person: chooser, film })).json()
  const household = await householdTitle(selection, film)
  expect(household).toMatchObject({
    id: film,
    kind: 'show',
    you: { actions: expect.arrayContaining([{ kind: 'veto' }]) },
  })
  expect(household).toEqual(await paired())
  expect(household).toEqual(
    await titlePage(engine, film, chooser, { log: () => {} }),
  )
  expect(await householdTitle(selection, film, 'unveto:unknown')).toBeNull()
  expect(await householdTitle(selection, film, 'nota:11')).toBeNull()
  expect(await householdTitle(selection, FICHA_COMPLETA, 'nota:8')).toBeNull()
  for (const rating of [8, 6]) {
    const rated = await householdTitle(selection, film, 'nota:' + rating)
    expect(rated?.you?.rating).toBe(rating)
    expect(rated).toEqual(await paired())
  }
  const paused = await householdTitle(selection, film, 'pausar')
  expect(paused?.you?.showState).toBe('paused')
  const back = await householdTitle(selection, film, 'retomar')
  expect(back?.you?.showState).toBeNull()
  const changed = await householdTitle(selection, film, 'veto')
  expect(changed?.you?.actions).toContainEqual(
    expect.objectContaining({ kind: 'unveto' }),
  )
  expect(changed).toEqual(await paired())
})

// The card's sheet on `/perfis` (#2968): Já vi without a Nota, Não vi and its
// Desfazer, for a film that is hers to mark and no other.
test('a Casa card marks Já vi, takes it back and restores it for the chosen profile', async () => {
  const { engine } = await pairedDevice(useFixture())
  using _app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const film = PEQUENOS_MILAGRES
  const selection = {
    chooser: 'iara',
    page: { films: [{ id: film }] },
    home: {},
    shelves: [],
  }
  const watched = async (action?: string) =>
    (await householdTitle(selection, film, action))?.you?.watched
  expect(await watched()).toBe(false)
  expect(await watched('ja-vi')).toBe(true)
  expect(await watched('nao-vi')).toBe(false)
  expect(await watched('desfazer-nao-vi')).toBe(true)
  expect(await householdTitle(selection, FICHA_COMPLETA, 'ja-vi')).toBeNull()
})

test('the paired title follows the chosen profile’s watched episodes', async () => {
  const { api, deviceToken, show, report } = await pairedEpisodes(useFixture())
  const read = async () =>
    (await api('titulo', deviceToken, { person: 'iara', film: show })).json()
  expect(await read()).toMatchObject({
    viewerProgress: { next: 'T1E1', watched: [] },
  })
  await report(['iara'])
  expect(await read()).toMatchObject({
    viewerProgress: { next: 'T2E2', watched: ['tt9050713'] },
  })
})

test('Meu gosto reopens changes for the selected profile and restores the episode median', async () => {
  const { engine, api, deviceToken, show } = await pairedEpisodes(useFixture())
  const person = 'iara'
  for (const [episode, rating] of [
    ['tt9050711', 6],
    ['tt9050712', 8],
    ['tt9050713', 9],
  ] as const) {
    expect(
      (
        await engine.run(
          markEpisodes({ person, show, episodes: [episode], rating }),
        )
      ).exitCode,
    ).toBe(0)
  }
  const phone = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    expect(response.status).toBe(200)
    return response.json()
  })
  const read = async (who = person) =>
    (await phone.tasteView(who)).items.find((i) => i.target === show)
  expect(await read()).toMatchObject({
    derived: true,
    rating: 8,
    editable: false,
  })
  // A row of Notas or of a Veto has its poster (#2987).
  expect((await phone.tasteView(person)).posters).toHaveProperty(show)
  const other = await read('bruno')
  for (const [action, expected] of [
    ['favorite', { favorite: true }],
    ['veto', { veto: 'nunca mais' }],
    [8, { rating: 8, derived: false, editable: true }],
    [9, { rating: 9 }],
    ['clear', { rating: 8, derived: true }],
    ['unfavorite', { favorite: false }],
    ['unveto', { derived: true }],
  ] as const) {
    for (let attempt = 0; attempt < 2; attempt++)
      await phone.tasteView(person, { target: show, action })
    expect(await read()).toMatchObject(expected)
  }
  expect((await read())?.veto).toBeUndefined()
  expect(await read('bruno')).toEqual(other)
  const target = 'silly_comedy'
  await phone.tasteView(person, { target, action: 'veto' })
  const group = async () =>
    (await phone.tasteView(person)).items.find((i) => i.target === target)
  expect(await group()).toMatchObject({ vetoOnly: true, veto: 'comédia boba' })
  await phone.tasteView(person, { target, action: 'unveto' })
  expect((await group())?.veto).toBeUndefined()
})
test('Meu gosto moves a Favorito one place up, and keeps the order the Perfil shows (#2984)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const phone = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    expect(response.status).toBe(200)
    return response.json()
  })
  const films = [PEQUENOS_MILAGRES, 'tt9000702', 'tt9000101']
  for (const target of films)
    await phone.tasteView('bruno', { target, action: 'favorite' })
  const order = async () => {
    const view = await engine.run(personView('bruno'), { owner: 'bruno' })
    if (view.exitCode !== 0) throw new Error('no view')
    return view.output.favorites.map((favorite) => favorite.film)
  }
  expect(await order()).toEqual(films)
  await phone.tasteView('bruno', { target: 'tt9000101', action: 'raise' })
  expect(await order()).toEqual([PEQUENOS_MILAGRES, 'tt9000101', 'tt9000702'])
  // The first one has nowhere to go, and neither has one that is not there.
  await phone.tasteView('bruno', { target: PEQUENOS_MILAGRES, action: 'raise' })
  await phone.tasteView('bruno', { target: 'tt9000102', action: 'raise' })
  expect(await order()).toEqual([PEQUENOS_MILAGRES, 'tt9000101', 'tt9000702'])
})

test('the TV offers her highest Notas and saves her Favoritos whole, within the Casa (#3197)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const tv = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    expect(response.status).toBe(200)
    return response.json()
  }).favorites('bruno')
  const page = await tv.choices({})
  expect(page).toMatchObject({ source: 'ratings', next: null })
  expect(page.titles.slice(0, 2)).toMatchObject([
    { film: 'tt9000101', title: 'O Farol de Areia', year: 2012, kind: 'film' },
    { film: 'tt9000401' },
  ])
  expect(page.titles[0]).toHaveProperty('poster')
  const found = await tv.choices({ query: 'vila serena' })
  expect(found).toMatchObject({
    source: 'search',
    titles: [{ film: 'tt9050701', kind: 'show' }],
  })

  const saved = async () => {
    const view = await engine.run(personView('bruno'), { owner: 'bruno' })
    if (view.exitCode !== 0) throw new Error('no view')
    return view.output.favorites.map((favorite) => favorite.film)
  }
  await tv.save(['tt9050701', 'tt9000401'])
  expect(await saved()).toEqual(['tt9050701', 'tt9000401'])
  await tv.save([])
  expect(await saved()).toEqual([])

  const ask = async (body: object) =>
    (await api('gosto', deviceToken, body)).status
  const person = 'bruno'
  expect(await ask({ person, favorites: 'tt9000401' })).toBe(400)
  expect(await ask({ person, favorites: ['Q1'] })).toBe(400)
  expect(await ask({ person, titles: { after: 'x' } })).toBe(400)
  // Vera is not of this Casa.
  expect(await ask({ person: 'vera', titles: {} })).not.toBe(200)
  expect(await ask({ person: 'vera', favorites: [] })).not.toBe(200)
})

test('Meu gosto says what she likes, what she said and whom she agrees with (#2985)', async () => {
  const fixture = useFixture()
  const vars = weightsWith(
    fixture,
    'min_shared = 10\nfilms = 3',
    'min_shared = 2\nfilms = 3',
    [['min_ratings = 20', 'min_ratings = 5']],
  )
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...vars },
  })
  for (const line of [
    { text: 'vejo tudo com ela', target: 'Q9001902', reaction: 'love' },
    { text: 'durmo cedo' },
  ] as const) {
    const said = await engine.run(personState({ person: 'bruno', ...line }))
    expect(said.exitCode).toBe(0)
  }
  const phone = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    expect(response.status).toBe(200)
    return response.json()
  })
  const view = await phone.tasteView('bruno')
  expect(view.likes).toEqual({
    genres: ['Drama'],
    directors: ['Helena Prado', 'Rui Tavares', 'Otávio Lins'],
    actors: [],
    decades: [],
  })
  expect(view.compatibility?.map(({ name, shared }) => [name, shared])).toEqual(
    [
      ['Iara', 2],
      ['Quim', 4],
    ],
  )
  expect(view.said).toEqual([
    { text: '“vejo tudo com ela”', about: 'ama Rita Lobo' },
    { text: '“durmo cedo”' },
  ])
  // A change answers with the titles alone.
  const change = { target: FICHA_COMPLETA, action: 'favorite' } as const
  expect(await phone.tasteView('bruno', change)).not.toHaveProperty('likes')
})

test('Meu gosto requires the selected profile PIN for reads and writes', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const person = 'iara'
  const change = { person, target: FICHA_COMPLETA, action: 'favorite' }
  expect((await api('gosto', partial, { person })).status).toBe(400)
  expect((await api('gosto', partial, change)).status).toBe(400)
  const token = await complete('0456')
  expect((await api('gosto', token, change)).status).toBe(200)
})

test('Já vi is saved without a Nota and without a date, once (#2841)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const client = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    if (!response.ok) throw new Error(String(response.status))
    return response.json()
  })
  const film = 'tt9000702'
  const seen = async (target: string) => {
    const view = await engine.run(personView('bruno'), { owner: 'bruno' })
    if (view.exitCode !== 0) throw new Error('no view')
    return view.output.seen.filter((item) => item.film === target)
  }
  expect((await client.title('bruno', film)).you?.watched).toBe(false)
  const { page } = await client.seenTitle('bruno', film)
  expect(page.you).toMatchObject({ watched: true })
  expect(page.you).not.toHaveProperty('rating')
  const [saved] = await seen(film)
  expect(saved).toMatchObject({ rating: null, source: 'notas no site' })
  expect(saved?.watched ?? null).toBeNull()
  // Pressed again, and on a title with her Nota: nothing more is saved.
  await client.seenTitle('bruno', film)
  expect(await seen(film)).toHaveLength(1)
  await client.rateTitle('bruno', PEQUENOS_MILAGRES, 9)
  const rated = await client.seenTitle('bruno', PEQUENOS_MILAGRES)
  expect(rated.notice).toBe('Isso já estava salvo.')
  expect(rated.page.you?.rating).toBe(9)
  expect(await seen(PEQUENOS_MILAGRES)).toHaveLength(1)
  const outsider = { person: 'ana', film, acao: 'vi-sem-nota' }
  expect((await api('acao', deviceToken, outsider)).status).toBe(400)
})

test('Não vi takes a mistaken Já vi out, and its Desfazer brings it back as it was (#2853)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const client = finderClient(async (action, body) => {
    const response = await api(action, deviceToken, body)
    if (!response.ok) throw new Error(String(response.status))
    return response.json()
  })
  const film = 'tt9000702'
  const seen = async () => {
    const view = await engine.run(personView('bruno'), { owner: 'bruno' })
    if (view.exitCode !== 0) throw new Error('no view')
    return view.output.seen.filter((item) => item.film === film)
  }
  await client.seenTitle('bruno', film)
  const saved = await seen()
  expect(saved).toHaveLength(1)

  const gone = await client.unseeTitle('bruno', film)
  expect(gone.page.you?.watched).toBe(false)
  expect(gone.undoMs).toBe(10_000)
  expect(await seen()).toEqual([])

  const back = await client.unseeTitle('bruno', film, true)
  expect(back.notice).toBe('Desfeito: voltou tudo como estava.')
  expect(back.page.you?.watched).toBe(true)
  expect(await seen()).toEqual(saved)

  // Nothing held any more: the app hears why, with the page as it is.
  const late = await client.unseeTitle('bruno', film, true)
  expect(late.notice).toContain('Passaram os 10 segundos')
  expect(late).not.toHaveProperty('undoMs')
  expect(late.page.you?.watched).toBe(true)

  const outsider = { person: 'ana', film, acao: 'nao-vi' }
  expect((await api('acao', deviceToken, outsider)).status).toBe(400)
})

// Escrever Cartas and what is most like it (tests/fixture/LEIAME.md, "Algo
// igual X").
const WRITING_LETTERS = 'tt9006701'

test('Parecidos on the app: the Parecido in its order, with what she saw marked (#2978)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const read = async (person: string, film: string) =>
    api('titulo', deviceToken, { person, film, part: 'similar' })
  const { titles } = (await (await read('bruno', WRITING_LETTERS)).json()) as {
    titles: TitleCard[]
  }
  expect(titles.map(({ title }) => title)).toEqual([
    'Tinta e Papel',
    'Mesa de Domingo',
    'Rascunho',
  ])
  const saw = await api('acao', deviceToken, {
    person: 'bruno',
    film: titles[1]!.id,
    acao: 'vi-sem-nota',
  })
  expect(saw.status).toBe(200)
  const again = (await (await read('bruno', WRITING_LETTERS)).json()) as {
    titles: TitleCard[]
  }
  expect(again.titles.map(({ seen }) => seen !== undefined)).toEqual([
    false,
    true,
    false,
  ])
  // A visitor of the site reads the same films, with no one's marks.
  expect(
    await similarCards(engine, WRITING_LETTERS, null, { log: () => {} }),
  ).toEqual(titles.map(({ watchlist: _list, ...card }) => card))
  expect((await read('bruno', 'tt0000000')).status).toBe(404)
  expect((await read('ana', WRITING_LETTERS)).status).toBe(400)
})

test('the Parecidos by theme are rows of cards, for who may open the title', async () => {
  const fixture = useFixture()
  // Three titles of the fixture share "family" with it, one at 0.6.
  const vars = weightsWith(
    fixture,
    'min_relevance = 0.8\nmin_titles = 4',
    'min_relevance = 0.6\nmin_titles = 3',
  )
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...vars },
  })
  const read = (person: string, film: string) =>
    api('titulo', deviceToken, { person, film, part: 'themes' })
  const { themes } = (await (await read('bruno', WRITING_LETTERS)).json()) as {
    themes: SimilarThemeRow[]
  }
  expect(
    themes.map(({ tags, label, titles }) => [
      tags,
      label,
      titles.map(({ title }) => title),
    ]),
  ).toEqual([
    [['family'], 'família', ['Tinta e Papel', 'Mesa de Domingo', 'Rascunho']],
  ])
  // A visitor of the site reads the same rows, with no one's marks.
  const visitor = await similarThemeCards(engine, WRITING_LETTERS, null, {
    log: () => {},
  })
  expect(visitor).toMatchObject([{ tags: ['family'], label: 'família' }])
  expect(await (await read('bruno', 'tt9000101')).json()).toEqual({
    themes: [],
  })
  expect((await read('bruno', 'tt0000000')).status).toBe(404)
  expect((await read('ana', WRITING_LETTERS)).status).toBe(400)
})

/** Asks for a title, or for a part of it, with what TMDB says recorded. */
async function recordedTitles(fixture: Fixture) {
  const recorded = { ...fixture, vars: { ...fixture.vars, ...RECORDED } }
  const { engine, api, deviceToken } = await pairedDevice(recorded)
  const ask = (person: string, film: string, part?: string) =>
    api('titulo', deviceToken, { person, film, ...(part && { part }) })
  return { engine, ask }
}

test('the dates of Brazil are on the page, and the other countries come apart (#3812)', async () => {
  const { engine, ask } = await recordedTitles(useFixture())
  const about = async (film: string) =>
    ((await (await ask('bruno', film)).json()) as TitlePage).about

  expect(await about(FICHA_COMPLETA)).toMatchObject({
    brazil: 'No Brasil: 1\u00a0ago\u00a02019 nos cinemas',
    foreignReleases: true,
  })
  const abroad = {
    code: 'US',
    country: 'Estados Unidos',
    type: 'theatrical',
    date: '2019-06-01',
    rating: 'R',
  }
  const releases = [
    abroad,
    {
      code: 'BR',
      country: 'Brasil',
      type: 'theatrical',
      date: '2019-08-01',
      rating: '16',
    },
  ]
  const read = await ask('bruno', FICHA_COMPLETA, 'dates')
  expect(await read.json()).toEqual({ releases })
  // An app from before #4516 lists all it gets as other countries.
  const older = await ask('bruno', FICHA_COMPLETA, 'releases')
  expect(await older.json()).toEqual({ releases: [abroad] })
  // A visitor of the site has the same.
  const page = await engine.run(filmPage({ id: FICHA_COMPLETA }))
  if (page.exitCode !== 0) throw new Error('no page')
  const log = () => {}
  const visitor = await titlePageOf(engine, page.output, {
    friends: false,
    log,
  })
  expect(visitor.about).toMatchObject({
    brazil: 'No Brasil: 1\u00a0ago\u00a02019 nos cinemas',
    foreignReleases: true,
  })
  expect(await releasesEverywhere(engine, FICHA_COMPLETA, log)).toEqual(
    releases,
  )
  // Vila Serena, a series.
  const show = await about('tt9050701')
  expect(show).not.toHaveProperty('brazil')
  expect(show).not.toHaveProperty('foreignReleases')
})

test('the dates of a title keep to the age of a child (#3812)', async () => {
  const { engine, ask } = await recordedTitles(useFixture())
  // Ficha Completa is 14: out of a child's reach, its dates too.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect((await ask('teo', FICHA_COMPLETA, 'dates')).status).toBe(404)
  expect((await ask('teo', FICHA_COMPLETA, 'releases')).status).toBe(404)
})

test('the names in other countries come apart from the page, and keep to the age of a child (#3815)', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const ask = (person: string, film: string, part?: string) =>
    api('titulo', deviceToken, { person, film, ...(part && { part }) })
  const page = (await (await ask('bruno', 'tt9000101')).json()) as TitlePage
  expect(page.about.otherTitles).toBe(true)
  const read = await ask('bruno', 'tt9000101', 'titles')
  expect(await read.json()).toMatchObject({
    titles: [
      {
        title: 'Der Sandleuchtturm',
        countries: ['Alemanha', 'Áustria'],
        codes: ['DE', 'AT'],
      },
      { title: 'منارة الرمال' },
      { title: '砂の灯台' },
      { title: 'Маяк из песка' },
    ],
  })
  const none = (await (await ask('bruno', FICHA_COMPLETA)).json()) as TitlePage
  expect(none.about).not.toHaveProperty('otherTitles')

  // Ficha Completa is 14: out of a child's reach.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect((await ask('teo', FICHA_COMPLETA, 'titles')).status).toBe(404)
})

test('the videos besides the trailer come apart from the page, and keep to the age of a child (#3838)', async () => {
  const fixture = useFixture()
  const recorded = { ...fixture, vars: { ...fixture.vars, ...RECORDED } }
  const { engine, api, deviceToken } = await pairedDevice(recorded)
  const ask = (person: string, film: string, part?: string) =>
    api('titulo', deviceToken, { person, film, ...(part && { part }) })
  // Vila Serena, a series.
  const page = (await (await ask('bruno', 'tt9050701')).json()) as TitlePage
  expect(page.about).toMatchObject({
    trailer: 'https://www.youtube.com/watch?v=vIlAsErEnA1',
    otherVideos: true,
  })
  const read = await ask('bruno', 'tt9050701', 'videos')
  expect(await read.json()).toEqual({
    videos: [
      {
        link: 'https://www.youtube.com/watch?v=vIlAeNuS001',
        name: 'Serene Village | Official Trailer',
        type: 'trailer',
        language: 'en',
      },
    ],
  })
  const none = (await (await ask('bruno', FICHA_COMPLETA)).json()) as TitlePage
  expect(none.about).not.toHaveProperty('otherVideos')

  // Out of a child's reach, its videos too.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect((await ask('teo', FICHA_COMPLETA, 'videos')).status).toBe(404)
})

test('a filmography requires an unlocked profile of this household', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const read = (token: string, person: string, attendees?: unknown) =>
    api('titulo', token, {
      person,
      attendees,
      film: 'tt9000104',
      part: 'filmography',
      credit: 'Q9000001',
    })
  for (const person of ['iara', 'ana']) {
    const response = await read(partial, person)
    expect(response.status).toBe(400)
    expect(await response.json()).not.toHaveProperty('filmography')
  }
  for (const attendees of [
    [],
    ['teo'],
    ['bruno', 'bruno'],
    ['bruno', 'iara'],
    ['bruno', 'ana'],
    ['bruno', 1],
    'bruno',
    null,
  ]) {
    expect((await read(partial, 'bruno', attendees)).status).toBe(400)
  }
  const opened = await read(await complete('0456'), 'iara')
  expect(opened.status).toBe(200)
  expect(await opened.json()).toHaveProperty('filmography.name', 'Helena Prado')
})

function useFilmography() {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  function addFilm(id: string, year: number, votes: number, age: 0 | 18) {
    db.prepare(`INSERT INTO filmes (id, titulo, ano, votos, kind, chave_titulo)
        VALUES (?, 'Mar', ?, ?, 'film', 'mar')`).run(id, year, votes)
    db.prepare(`INSERT INTO classificacoes (fato_id, filme_id, propriedade, rotulo, fonte, data)
        VALUES (?, ?, 'P3216', ?, 'Wikidata', '2026-11-20')`).run(
      id,
      id,
      age === 0 ? 'L' : '18',
    )
    db.prepare(`INSERT INTO faixas_etarias (filme_id, faixa, idade, sistema, propriedade, rotulo, convertida, fonte, data, fato_id)
        SELECT filme_id, rotulo, ?, 'ClassInd', propriedade, rotulo, 0, fonte, data, fato_id
        FROM classificacoes WHERE fato_id = ?`).run(age, id)
    for (const role of ['diretor', 'roteiro']) addRole(id, role)
  }
  function addRole(id: string, role: string) {
    db.prepare(`INSERT INTO arestas (fato_id, filme_id, predicado, entidade_id, fonte, data)
          VALUES (?, ?, ?, 'Q9000001', 'Wikidata', '2026-11-20')`).run(
      id + role,
      id,
      role,
    )
  }
  for (let n = 1; n <= 9; n++) addFilm('tt943050' + n, 2025, n * 1000, 0)
  addFilm('tt9430500', 2026, 99999999, 18)
  addRole('tt9430500', 'montador')
  db.prepare(
    "INSERT INTO creditos_tmdb VALUES (?, ?, 'person', ?, 'director', ?, 'TMDB', '2026-11-20')",
  ).run('hidden-only', 'tt9430500', 9430500, 'Hidden name')
  return { ...fixture, vars: { ...fixture.vars, ...RECORDED } }
}

async function filmographyDevice(fixture: Fixture) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const read = (
    person: string,
    options: {
      offset?: number | undefined
      film?: string
      credit?: string
      attendees?: string[]
      roleFilter?: string
    } = {},
  ) =>
    api('titulo', deviceToken, {
      person,
      film: 'tt9000104',
      part: 'filmography',
      credit: 'Q9000001',
      offset: 0,
      ...options,
    })
  return { engine, read }
}

async function familyFilmography(fixture: Fixture) {
  const { engine, read } = await filmographyDevice(fixture)
  expect(
    (
      await engine.run(childBirthYearSet({ person: 'teo', birthYear: 2013 }), {
        owner: 'bruno',
      })
    ).exitCode,
  ).toBe(0)
  const group = (options: Parameters<typeof read>[1] = {}) =>
    read('bruno', { attendees: ['teo', 'bruno'], ...options })
  return { read, group }
}

test('the app lists distinct titles and matches the web filmography for the same viewer', async () => {
  const { engine, read } = await filmographyDevice(useFilmography())
  const first = await read('bruno')
  expect(first.status).toBe(200)
  const { filmography } = (await first.json()) as {
    filmography: Filmography
  }
  expect(filmography.name).toBe('Helena Prado')
  const ids = filmography.titles.map((t) => t.id)
  expect(ids[0]).toBe('tt9430500')
  expect(new Set(ids).size).toBe(ids.length)
  expect(filmography.total).toBe(19)
  using _app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const web = await appNamePage('Q9000001', tvOwner)
  if (web === 'unknown' || !web.page) throw new Error('Missing name page')
  expect(filmography.page?.attributions).toContainEqual(
    expect.objectContaining({ source: 'TMDB' }),
  )
  expect(filmography.preview?.card.shows.films[0]?.id).toBe('tt9430500')
  expect(filmography.preview).toEqual(web.preview)
  expect(filmography.covers).toEqual(web.covers)
  expect(filmography.page).toEqual({
    ...web.page,
    roles: web.page.roles.map(({ role, films }) => ({
      role,
      films: films.filter((f) => ids.includes(f.id)),
    })),
  })
})

test('a filmography hides unknown credits and films or credits outside the audience age range', async () => {
  const { read, group } = await familyFilmography(useFilmography())
  expect((await read('bruno', { credit: 'invalid' })).status).toBe(404)
  expect((await read('teo', { film: 'tt9000401' })).status).toBe(404)
  expect((await group({ film: 'tt9430500' })).status).toBe(404)
  const credit = 'tmdb-person-9430500'
  expect((await read('bruno', { credit })).status).toBe(200)
  const denied = await read('bruno', { credit, attendees: ['bruno', 'teo'] })
  expect(denied.status).toBe(404)
  expect(await denied.json()).not.toHaveProperty('filmography')
})

test('filtering a group filmography by writing credit keeps the same preview', async () => {
  const { group } = await familyFilmography(useFilmography())
  const together = (await (await group()).json()) as {
    filmography: Filmography
  }
  const writers = await group({ roleFilter: 'roteiro', offset: undefined })
  const filtered = (await writers.json()) as { filmography: Filmography }
  expect(filtered.filmography.total).toBe(9)
  expect(filtered.filmography.titles.map((t) => t.id)).toEqual(
    together.filmography.titles.slice(0, 9).map((t) => t.id),
  )
  expect(filtered.filmography.preview).toEqual(together.filmography.preview)
})

test('a group and its child see the same age-appropriate filmography across pages', async () => {
  const { read, group } = await familyFilmography(useFilmography())
  const child = await read('teo')
  expect(child.status).toBe(200)
  const result = (await child.json()) as {
    filmography: Filmography
  }
  const together = (await (await group()).json()) as {
    filmography: Filmography
  }
  expect(together.filmography.total).toBe(14)
  expect(together.filmography.page?.viewer?.person).toBe('bruno')
  expect(result.filmography.page?.viewer?.person).toBe('teo')
  expect(together.filmography.preview?.card.shows.role).toBe(
    'Direção · 14 filmes',
  )
  expect(JSON.stringify(together)).not.toContain('tt9430500')
  expect(together.filmography.page?.roles.map((r) => r.role)).toEqual([
    'director',
    'writer',
  ])
  expect(together.filmography.filters?.map((f) => f.label)).toEqual([
    'Direção',
    'Roteiro',
  ])
  expect(
    together.filmography.page?.roles
      .flatMap((r) => r.films)
      .every((f) => together.filmography.titles.some((t) => t.id === f.id)),
  ).toBe(true)
  expect(together.filmography.titles.map((t) => t.id)).toEqual(
    result.filmography.titles.map((t) => t.id),
  )
  expect(result.filmography.total).toBe(14)
  expect(result.filmography.titles.map((t) => t.id)).toEqual([
    'tt9430509',
    'tt9430508',
    'tt9430507',
    'tt9430506',
    'tt9430505',
    'tt9430504',
    'tt9430503',
    'tt9430502',
    'tt9430501',
    'tt9000105',
    'tt9000104',
    'tt9000103',
  ])
  const next = (await (await read('teo', { offset: 12 })).json()) as {
    filmography: Filmography
  }
  const last = (await (await group({ offset: 12 })).json()) as {
    filmography: Filmography
  }
  expect(last.filmography.titles.map((t) => t.id)).toEqual(
    next.filmography.titles.map((t) => t.id),
  )
  expect(next.filmography.total).toBe(14)
  expect(next.filmography.titles.map((t) => t.id)).toEqual([
    'tt9000102',
    'tt9000101',
  ])
})

/** The page of a person (#4518), on no title. */
async function nameDevice(fixture: Fixture) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const read = (person: string, options: Record<string, unknown> = {}) =>
    api('titulo', deviceToken, {
      person,
      part: 'name',
      name: 'Q9000001',
      ...options,
    })
  const answer = async (...asked: Parameters<typeof read>) => {
    const response = await read(...asked)
    expect(response.status).toBe(200)
    return (await response.json()) as NameAnswer
  }
  return { read, answer }
}

const idsOf = ({ films }: NameAnswer) => films.map(({ id }) => id)

test('the page of a person needs no title, and says what the site says of her', async () => {
  const { answer } = await nameDevice(useFilmography())
  const { page, films, total, next } = await answer('bruno')
  expect(page).toMatchObject({
    id: 'Q9000001',
    name: 'Helena Prado',
    total: 19,
    shows: 0,
    withPeople: true,
    roles: [
      { key: 'direcao', label: 'Direção' },
      { key: 'roteiro', label: 'Roteiro' },
      { key: 'montagem', label: 'Montagem' },
    ],
  })
  expect(page?.born).toMatch(/^Nasceu em /)
  expect(page?.biography).toMatchObject({ more: true, language: 'pt' })
  expect(page?.seen).toBeGreaterThan(0)
  expect(total).toBe(19)
  expect(films).toHaveLength(19)
  expect(next).toBeNull()
})

test('a role of a link that is not hers, and so has no chip, narrows nothing', async () => {
  const { answer } = await nameDevice(useFilmography())
  const { page, films, total } = await answer('bruno', {
    filters: { papel: 'musica,nada' },
  })
  expect(page?.roles.map(({ key }) => key)).not.toContain('musica')
  expect(films).toHaveLength(19)
  expect(total).toBe(19)
})

test('the roles, the kinds and the order narrow the titles, never the counts of the page', async () => {
  const { answer } = await nameDevice(useFilmography())
  const edited = await answer('bruno', { filters: { papel: 'montagem' } })
  expect(idsOf(edited)).toEqual(['tt9430500'])
  expect(edited.total).toBe(1)
  expect(edited.page?.total).toBe(19)
  const voted = await answer('bruno', { filters: { ordem: 'votos' } })
  // The newest one has the most votes too; the next is older than eleven others.
  expect(idsOf(voted).slice(0, 2)).toEqual(['tt9430500', 'tt9000103'])
  const shows = await answer('bruno', { filters: { tipo: 'serie' } })
  expect(shows.films).toEqual([])
  expect(shows.page?.name).toBe('Helena Prado')
})

test('a child, alone or in a group, sees and counts only what her age allows', async () => {
  const { read, answer } = await nameDevice(useFilmography())
  const attendees = ['bruno', 'teo']
  const child = await answer('teo')
  const group = await answer('bruno', { attendees })
  for (const { page, films } of [child, group]) {
    expect(page?.total).toBe(14)
    expect(page?.roles.map(({ label }) => label)).toEqual([
      'Direção',
      'Roteiro',
    ])
    expect(films.map(({ id }) => id)).not.toContain('tt9430500')
  }
  const name = 'tmdb-person-9430500'
  expect((await answer('bruno', { name })).page?.name).toBe('Hidden name')
  expect(await answer('teo', { name })).toMatchObject({ page: null, films: [] })
  const hidden = await read('teo', { part: 'biography', name })
  expect(await hidden.json()).toEqual({ biography: null })
})

test("TMDB's address of someone the Catálogo has leads to her page (#3819)", async () => {
  const fixture = useFilmography()
  using db = new DatabaseSync(fixture.database)
  db.exec("INSERT INTO itens_tmdb VALUES ('person', 77002, 'Q9000001')")
  const { answer } = await nameDevice(fixture)
  const { page } = await answer('bruno', { name: 'tmdb-person-77002' })
  expect(page).toEqual((await answer('bruno')).page)
  expect(page?.id).toBe('Q9000001')
})

test('the page of a person refuses who is locked or out of the household, and an address of nobody', async () => {
  const { api, partial } = await protectedPair(useFixture())
  const read = (person: string, name: unknown) =>
    api('titulo', partial, { person, name, part: 'name' })
  expect((await read('iara', 'Q9000001')).status).toBe(400)
  expect((await read('ana', 'Q9000001')).status).toBe(400)
  expect((await read('bruno', 'helena')).status).toBe(400)
  expect(await (await read('bruno', 'Q1')).json()).toMatchObject({
    page: null,
    films: [],
  })
})

test('the whole biography comes when she asks for it', async () => {
  const { read } = await nameDevice(useFilmography())
  const { biography } = (await (
    await read('bruno', { part: 'biography' })
  ).json()) as { biography: { paragraphs: string[] } }
  expect(biography.paragraphs).toContain('Estreou na direção em 2010.')
})

test('Parecidos keeps to what the age of a child allows', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const read = async (film: string, part = 'similar') =>
    api('titulo', deviceToken, { person: 'teo', film, part })
  // Fronteira is R: neither it nor what is like it, nor its rows by theme,
  // its crew, its dates or its names in other countries.
  for (const part of ['similar', 'themes', 'crew', 'releases', 'titles'])
    expect((await read('tt9000401', part)).status).toBe(404)
  const all = (await similarCards(engine, 'tt9000104', 'teo', {
    log: () => {},
  })) as TitleCard[]
  const { titles } = (await (await read('tt9000104')).json()) as {
    titles: TitleCard[]
  }
  // Obra-Prima is R too.
  expect(all.map(({ title }) => title)).toEqual([
    'Obra-Prima',
    'O Farol de Areia',
    'Cidade de Vidro',
    'Maré Baixa',
  ])
  expect(titles).toEqual(all.slice(1))
})

test('paired phone and TV can toggle filler on their profile and only on a classified show', async () => {
  const f = useFixture()
  animeOn(f).add(NARUTO, [27])
  const { api, deviceToken } = await pairedDevice(f)
  const act = (acao: string, film = NARUTO) =>
    api('acao', deviceToken, { person: 'bruno', film, acao })
  const season = async () =>
    (
      (await (
        await api('episodios', deviceToken, { person: 'bruno', show: NARUTO })
      ).json()) as { episodes: { skipFiller?: boolean }[] }
    ).episodes.slice(-2)
  expect((await season())[0]?.skipFiller).toBeUndefined()
  const on = await act('pular-fillers')
  expect(await season()).toMatchObject([
    { episodeKind: 'filler', skipFiller: true },
    { episodeKind: 'mixed' },
  ])
  expect(on.status).toBe(200)
  const youOf = async (answer: Response) =>
    ((await answer.json()) as TitleActionDone).page.you!
  expect(titleActions(await youOf(on))).toContainEqual({
    kind: 'includeFiller',
  })
  const off = await youOf(await act('incluir-fillers'))
  expect(titleActions(off)).toContainEqual({ kind: 'skipFiller' })
  expect((await act('pular-fillers', 'tt9050701')).status).toBe(409)
})

test('the Finder title offers external music only for songs with a service link', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...RECORDED },
  })
  await engine.run(updateAnimeMap)
  const response = await api('titulo', deviceToken, {
    person: 'bruno',
    film: 'tt9050701',
  })
  const page = (await response.json()) as TitlePage
  expect(page.about.animeThemes?.[0]).toMatchObject({
    label: 'Abertura · Ep. 1-12',
    name: 'DREAM SOLISTER',
    artist: 'TRUE',
    song: 'https://open.spotify.com/track/59Swm876fBPn9qGsRByJNV',
  })
  expect(page.about.animeThemes?.[1]?.song).toBeNull()
  expect(page.about.animeThemes?.[2]?.name).toBe('Ai wo Mitsuketa Basho')
  const group = async () =>
    (
      (await (
        await api('titulo', deviceToken, {
          person: 'bruno',
          film: 'tt9050701',
          attendees: ['bruno', 'iara'],
        })
      ).json()) as TitlePage
    ).about.animeThemes
  expect((await group())?.[2]?.name).toBe('Ai wo Mitsuketa Basho')
  await engine.run(
    audioProfileSet({
      person: 'iara',
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const protectedSongs = await group()
  expect(protectedSongs?.[0]?.name).toBe('DREAM SOLISTER')
  expect(protectedSongs?.[2]).toMatchObject({
    name: 'Música oculta para evitar spoilers',
    artist: '',
    video: null,
    song: null,
  })
})

test('Sobre names a partial score beside the series IMDb score on every client', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  const { engine } = await pairedDevice({
    ...fixture,
    vars: {
      ...fixture.vars,
      ...RECORDED,
      FILMES_MAL_CLIENT_ID: 'fixture',
      FILMES_CONNECTIONS_OFF: undefined,
    },
  })
  await engine.run(updateAnimeMap)
  const page = await titlePage(engine, 'tt9050701', 'bruno', { log: () => {} })
  expect(page && page !== 'unknown' && page.about.animeScores).toEqual({
    visible: [
      {
        label: expect.stringMatching(/^IMDb · .+\/10$/),
        url: expect.stringContaining('tt9050701'),
      },
      {
        label: 'MyAnimeList · 8,12/10 · T2 E1, T3 E1',
        url: 'https://myanimelist.net/anime/27989',
      },
    ],
    more: [],
  })
})

test('a title a connected service brought has its page there, for her alone (#4231)', async () => {
  const { engine } = await pairedDevice(useFixture())
  const page = await engine.run(
    filmPage({ id: FICHA_COMPLETA, viewer: 'bruno' }),
  )
  if (page.exitCode !== 0) throw new Error('no page')
  const { viewer } = page.output
  const services = [
    { name: 'Simkl', page: 'https://simkl.com/movies/702/cidade-de-papel' },
  ]
  const read = async (more: object) =>
    (
      await titlePageOf(
        engine,
        { ...page.output, ...more },
        { friends: false, log: () => {} },
      )
    ).about.services
  expect(await read({ viewer: { ...viewer, services } })).toEqual(services)
  expect(await read({ viewer: undefined })).toBeUndefined()
})

test('the first three title links give Simkl the empty place when a preferred service is missing', async () => {
  const { engine } = await pairedDevice(useFixture())
  const page = await engine.run(filmPage({ id: FICHA_COMPLETA }))
  if (page.exitCode !== 0) throw new Error('no page')
  const mal = {
    source: 'MyAnimeList',
    value: 8.77,
    scale: 10,
    url: 'https://myanimelist.net/anime/199',
  } as const
  const ani = {
    source: 'AniList',
    value: 86,
    scale: 100,
    url: 'https://anilist.co/anime/199',
  } as const
  const simkl = {
    source: 'Simkl',
    value: 8.8,
    scale: 10,
    url: 'https://simkl.com/anime/39079/spirited-away',
  } as const
  const read = async (
    animeScores: readonly (typeof mal | typeof ani | typeof simkl)[],
  ) =>
    (
      await titlePageOf(
        engine,
        {
          ...page.output,
          imdbRating: 8.6,
          imdbRatingText: '8,6',
          anime: true,
          animeScores,
        },
        { friends: false, log: () => {} },
      )
    ).about.animeScores
  const all = await read([mal, ani, simkl])
  expect(all?.visible.map((score) => score.url)).toEqual([
    page.output.imdbUrl,
    mal.url,
    ani.url,
  ])
  expect(all?.more).toEqual([{ label: 'Simkl · 8,8/10', url: simkl.url }])
  expect((await read([ani, simkl]))?.visible.map((score) => score.url)).toEqual(
    [page.output.imdbUrl, ani.url, simkl.url],
  )
  expect(await read([])).toBeUndefined()
})

test('the app keeps anime credits and hides a tag marked as a spoiler in any part', async () => {
  const { engine } = await pairedDevice(useFixture())
  const page = await engine.run(filmPage({ id: 'tt9271301' }))
  if (page.exitCode !== 0) throw new Error('no page')
  const credit = {
    id: 'Q701',
    name: 'Yuki Mar',
    source: 'Wikidata',
    date: '2026-11-20',
    factId: 'voice',
  }
  const tag = { tag: 'shapeshifting', label: 'metamorfose', rank: 78 }
  const { about } = await titlePageOf(
    engine,
    {
      ...page.output,
      animeFacts: {
        sourceWorks: [
          {
            ...credit,
            id: 'Q204',
            name: 'Luz',
            kind: 'manga',
            authors: ['Aya Mori'],
          },
        ],
        studios: [{ ...credit, id: 'Q99', name: 'Lantern' }],
        demographics: [{ ...credit, id: 'seinen', name: 'Seinen' }],
        voices: [{ ...credit, characters: ['Ki', 'Lua'], credits: [] }],
      },
      aniList: [true, false].map((spoiler, id) => ({
        id,
        fetchedOn: '2026-11-20',
        score: 86,
        tags: [{ ...tag, spoiler }],
      })),
    },
    { friends: false, log: () => {} },
  )
  expect(about.sourceWorks).toEqual(['Do mangá Luz, de Aya Mori'])
  expect(about.ficha).toContainEqual(
    expect.objectContaining({ value: 'Lantern' }),
  )
  expect(about.ficha?.at(-1)).toEqual({ label: 'Público', value: 'Seinen' })
  expect(about.voices).toEqual([
    { id: 'Q701', name: 'Yuki Mar', character: 'Ki, Lua' },
  ])
  expect(about.animeTags).toEqual([
    { tag: 'shapeshifting', label: 'metamorfose', spoiler: true },
  ])
})

test('the Finder title lists the next anime for phone and TV', async () => {
  const fixture = useFixture()
  addWatchOrder(fixture)
  const { api, deviceToken } = await pairedDevice(fixture)
  const response = await api('titulo', deviceToken, {
    person: 'bruno',
    film: 'tt9016502',
  })
  const page = (await response.json()) as TitlePage
  expect(page.about.watchOrder?.[0]).toMatchObject({
    card: { id: 'tt9016501' },
    label: '1. Cais · Próximo',
    next: true,
  })
})

test('a TV group covers unseen episodes for every viewer, including details after a one-card reveal', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...RECORDED },
  })
  await fixture.ok(
    audioProfileSet({
      person: 'iara',
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const show = 'tt9050701'
  const read = async (season?: number, reveal?: string) =>
    (
      await api('episodios', deviceToken, {
        person: 'bruno',
        show,
        attendees: ['bruno', 'iara'],
        season,
        reveal,
      })
    ).json()
  const hidden = { episode: 'tt9050713', hidden: true, title: '' }
  // The whole list names it for the installed app's downloads (#4225).
  expect(await read()).toMatchObject({
    episodes: expect.arrayContaining([
      expect.objectContaining({ ...hidden, title: 'Episódio 1' }),
    ]),
  })
  expect(await read(2, 'tt9050713')).toMatchObject({
    episodes: [
      { episode: 'tt9050713', title: expect.stringMatching(/.+/) },
      { hidden: true },
    ],
  })
  expect(await read(2)).toMatchObject({ episodes: [hidden, { hidden: true }] })
  expect(
    (
      await api('episodios', deviceToken, {
        person: 'bruno',
        show,
        attendees: ['bruno', 'outsider'],
      })
    ).ok,
  ).toBe(false)
})

test('every TV viewer needs a valid PIN for the list, details and reveal', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const unlocked = await complete('0456')
  for (const extra of [{}, { season: 2 }, { season: 2, reveal: 'tt9050713' }]) {
    const input = {
      person: 'bruno',
      attendees: ['bruno', 'iara'],
      show: 'tt9050701',
      ...extra,
    }
    expect((await api('episodios', partial, input)).ok).toBe(false)
    expect((await api('episodios', unlocked, input)).ok).toBe(true)
  }
})

test("a card's trailer: only the link, for a profile that may open the title (#4004)", async () => {
  const fixture = useFixture()
  const recorded = { ...fixture, vars: { ...fixture.vars, ...RECORDED } }
  const { api, engine, partial } = await protectedPair(recorded)
  const read = (person: string, film: string) =>
    api('titulo', partial, { person, film, part: 'trailer' })
  // As Horas Lentas, whose trailer in Portuguese comes before the English.
  const found = await read('bruno', 'tt9000104')
  expect(found.status).toBe(200)
  expect(await found.json()).toEqual({
    trailer: 'https://www.youtube.com/watch?v=hOrAsPtBr01',
  })
  expect(await (await read('bruno', FICHA_COMPLETA)).json()).toEqual({
    trailer: null,
  })
  expect((await read('bruno', 'tt0000000')).status).toBe(404)
  // Iara's PIN is due, and Ana is not of the Casa.
  expect((await read('iara', 'tt9000104')).status).toBe(400)
  expect((await read('ana', 'tt9000104')).status).toBe(400)
  // Teo, 12 on the fixture's day: Fronteira is R.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect((await read('teo', 'tt9000401')).status).toBe(404)
  expect((await read('teo', 'tt9000104')).status).toBe(200)
})

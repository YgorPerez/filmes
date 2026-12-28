import type { Option } from '@filmes/finder/discovery'
import type { TagMenu } from '@filmes/finder/tag-menu'
import { awardCatalog } from '../../../packages/engine/test/titled-catalog.ts'
import { expect, test, vi } from 'vite-plus/test'
import {
  computePredictions,
  recommendSession,
  watchlistAdd,
  childBirthYearSet,
  personVeto,
  refreshReleases,
  releases,
} from '@filmes/engine'
import {
  RECORDED,
  RECORDINGS,
  releasesOfTheDay,
} from '../../../packages/engine/test/sources/support'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NILO, useCredits } from '../../../packages/engine/test/tmdb-support.ts'
import { makeAnime } from '../../../packages/engine/test/make-anime.ts'
import {
  crowdedCatalog,
  titledCatalog,
} from '../../../packages/engine/test/titled-catalog.ts'
import { ROOT, useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  tvCasa,
  pairedDevice,
  protectedPair,
  sources,
  direct,
  playback,
} from '../../test/finder'
import { finderClient } from '@filmes/finder/client'
import { tvTitleSearch, tvSuggestions } from '@filmes/finder/tv-title-search'
import type { TitleCard } from '@filmes/finder/title-card'
import { kindSides } from '@filmes/finder/kind-choices'
import {
  exploreBody,
  placeOf,
  releaseSections,
  sectionsOf,
  type SentSection,
} from '@filmes/finder/release-list'
import type { ExploreChrome } from '@filmes/finder/explore-chrome'
import { catalogSearch, galleryPage } from './people'

test('Explorar lists only the gallery, with no Sugestões, while the TV search ranks the exact show first', async () => {
  const f = useFixture()
  const films = readFileSync(
    join(ROOT, 'tests/fixture/catalogo/filmes.csv'),
    'utf8',
  ).trimEnd()
  await titledCatalog(f, {
    files: {
      'filmes.csv':
        films +
        '\ntt9243601,The Body Guard,1995,113,910000,8.1,film,\n' +
        'tt9243602,The Body,2026,45,500,7.4,show,\n',
    },
  })
  const { engine, explore, api, deviceToken } = await pairedDevice(f)
  const filters = { q: 'the body', decada: '1990' }
  const page = await galleryPage(engine, 'bruno', filters)
  expect(page?.films.map((film) => film.id)).toEqual(['tt9243601'])
  expect(page).not.toHaveProperty('suggestions')
  const phone = await (await explore(filters)).json()
  expect(phone).toMatchObject({ films: page!.films })
  expect(phone).not.toHaveProperty('suggestions')
  const tv = (await (
    await api('buscar', deviceToken, { person: 'bruno', query: filters.q })
  ).json()) as { films: { id: string }[] }
  expect(tv.films.map((film) => film.id)).toEqual(['tt9243602', 'tt9243601'])
})

test('a title of another country finds the film on the site, the phone and the TV (#3816)', async () => {
  const { engine, explore, api, deviceToken } = await pairedDevice(useFixture())
  const query = 'منارة الرمال'
  const shown = [{ id: 'tt9000101', title: 'O Farol de Areia' }]
  expect(await galleryPage(engine, 'bruno', { q: query })).toMatchObject({
    films: shown,
  })
  expect(await catalogSearch(engine.run, query, 'titles')).toMatchObject({
    found: { films: shown },
  })
  expect(await (await explore({ q: query })).json()).toMatchObject({
    films: shown,
  })
  expect(
    await (await api('buscar', deviceToken, { person: 'bruno', query })).json(),
  ).toMatchObject({ films: shown })
})

test('a whole title of another country keeps a place on the site, the phone and the TV (#3816)', async () => {
  const f = useFixture()
  const { partial } = await crowdedCatalog(f)
  const { engine, explore, api, deviceToken } = await pairedDevice(f)
  const query = 'alecrim'
  const ids = (films: readonly { id: string }[]) => films.map((t) => t.id)
  const eight = [...partial.slice(0, 7), 'tt9000102']
  const page = [...partial.slice(0, 23), 'tt9000102']

  expect(
    ids((await galleryPage(engine, 'bruno', { q: query }))!.films),
  ).toEqual(page)
  const phone = (await (await explore({ q: query })).json()) as {
    films: { id: string }[]
  }
  expect(ids(phone.films)).toEqual(page)
  const answer = await catalogSearch(engine.run, query, 'titles')
  expect('found' in answer && ids(answer.found.films)).toEqual(eight)
  const tv = (await (
    await api('buscar', deviceToken, { person: 'bruno', query })
  ).json()) as { films: { id: string }[] }
  expect(ids(tv.films)).toEqual(eight)
})

test('Finder discovery matches Explorar for genres, exclusions and empty results', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  for (const filters of [
    {
      genero: 'Drama,Comedy',
      'sem-genero': 'Horror',
      visto: 'sim',
      ordem: 'nota',
    },
    { tipo: 'serie', q: 'Vila Serena' },
    { q: 'zzzzzz' },
  ] as const) {
    const page = await galleryPage(engine, 'bruno', filters)
    expect(page).not.toBeNull()
    const response = await explore(filters)
    expect(response.status).toBe(200)
    // The same cards the web's Explorar draws, none of their facts stripped (#2151).
    expect(await response.json()).toMatchObject({
      films: page!.films,
      total: page!.total,
    })
  }
})

test('Finder: Explorar sends the chips the web draws: sort, quick, logos, removable (#2154)', async () => {
  const { explore } = await pairedDevice(useFixture())
  const body = (await (
    await explore({ genero: 'Drama', 'sem-genero': 'Horror', ordem: 'nota' })
  ).json()) as { chrome: ExploreChrome }
  const { chrome } = body
  expect(chrome.sort?.text).toBe('Ordenar: Nota do IMDb')
  expect(chrome.quick.map((chip) => chip.id)).toEqual([
    'genres',
    'decades',
    'rating',
    'services',
    'seen',
  ])
  expect(chrome.quick[0]).toMatchObject({ text: 'Gênero · 2', on: true })
  expect(chrome.active).toContainEqual(
    expect.objectContaining({
      label: 'Drama',
      state: 'include',
      without: { 'sem-genero': 'Horror', ordem: 'nota' },
    }),
  )
  expect(
    chrome.active.find((chip) => chip.state === 'exclude')?.removed,
  ).toMatch(/^Tirei sem /)
})

test('Finder: in a group, Explorar sends no order and no Já vi chip (#2154)', async () => {
  const { explore } = await pairedDevice(useFixture())
  const response = await explore({ grupo: 'iara' })
  expect(response.status).toBe(200)
  const { chrome } = (await response.json()) as { chrome: ExploreChrome }
  expect(chrome.sort).toBeUndefined()
  expect(chrome.quick.map((chip) => chip.id)).not.toContain('seen')
})

test('Finder: a group whose kinds ask for both gets a list of one, and is told which (#2713, #3172)', async () => {
  const { explore } = await pairedDevice(useFixture())
  const group = async (kinds: Record<string, string>) =>
    (await (await explore({ grupo: 'iara', ...kinds })).json()) as {
      films: TitleCard[]
      warnings: string[]
    }
  const note = 'Em grupo, a lista é de um tipo só: aqui, filmes.'
  for (const tipo of ['', 'filme,anime', 'filme,serie']) {
    const page = await group({ tipo })
    expect(page.warnings).toContain(note)
    expect(page.films.every((film) => film.kind !== 'show')).toBe(true)
  }
  expect((await group({ tipo: 'filme' })).warnings).not.toContain(note)
  expect((await group({ tipo: 'serie,anime' })).warnings).toContain(
    'Em grupo, a lista é de um tipo só: aqui, séries.',
  )
})

test('Finder: the kinds narrow a group’s list too (#3172)', async () => {
  const { explore } = await pairedDevice(useFixture())
  const ids = async (kinds: Record<string, string>) => {
    const page = (await (
      await explore({ grupo: 'iara', visto: 'todos', ...kinds })
    ).json()) as { films: TitleCard[] }
    return page.films.map((film) => film.id).sort()
  }
  const shows = ['tt9050701', 'tt9050702', 'tt9050703']
  expect(await ids({ tipo: 'serie', 'sem-tipo': 'anime' })).toEqual(shows)
  expect(await ids({ 'sem-tipo': 'filme' })).toEqual(shows)
  expect((await ids({ tipo: 'filme' })).length).toBeGreaterThan(0)
})

test('Finder: Anime in a group starts at the séries, and its films are one more tap (#3189)', async () => {
  const fixture = useFixture()
  makeAnime(fixture, 'tt9050701', 'tt9000101')
  const { explore } = await pairedDevice(fixture)
  const group = async (kinds: Record<string, string>) => {
    const page = (await (
      await explore({ grupo: 'iara', visto: 'todos', ...kinds })
    ).json()) as { films: TitleCard[]; warnings: string[] }
    return { ids: page.films.map((film) => film.id), said: page.warnings }
  }
  const both = await group({ tipo: 'anime' })
  expect(both.ids).toEqual(['tt9050701'])
  expect(both.said).toContain(
    'Em grupo, a lista é de um tipo só: aqui, as séries de anime. Para ver os filmes, exclua Séries.',
  )
  const films = await group({ tipo: 'anime', 'sem-tipo': 'serie' })
  expect(films.ids).toEqual(['tt9000101'])
  expect(films.said.join()).not.toContain('Em grupo')
})

test('Finder: Explorar passes the kind through, and each card says its own (#2714)', async () => {
  const { explore } = await pairedDevice(useFixture())
  const page = async (filters: Record<string, string>) =>
    (await (await explore({ ...filters, ordem: 'titulo' })).json()) as {
      films: TitleCard[]
      chrome: ExploreChrome
    }
  const all = await page({ q: 'Pequenos' })
  expect(all.chrome.kinds.some((kind) => kind.on)).toBe(false)
  expect(
    all.films
      .map((film) => [film.title, film.kind ?? 'film'])
      .sort(([a], [b]) => a.localeCompare(b)),
  ).toEqual([
    ['Pequenos Espíritos', 'show'],
    ['Pequenos Milagres', 'film'],
  ])
  const anime = await page({ tipo: 'anime' })
  expect(anime.chrome.kinds?.find((kind) => kind.on)?.label).toBe('Anime')
  expect(
    anime.films
      .map((film) => [film.id, film.kind ?? 'film'])
      .sort(([a], [b]) => a.localeCompare(b)),
  ).toEqual([
    ['tt9271301', 'film'],
    ['tt9271302', 'show'],
  ])
  const without = await page({ tipo: 'serie', 'sem-tipo': 'anime' })
  expect(without.chrome.kinds.map((kind) => kind.state)).toEqual([
    'none',
    'include',
    'exclude',
  ])
  expect(without.films).toHaveLength(5)
  const films = await page({ tipo: 'filme' })
  expect(films.films.every((film) => film.kind === undefined)).toBe(true)
})

test('Finder: search and shelves send the title card the web draws (#2151)', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const search = async (query: string) =>
    (
      (await (
        await api('buscar', deviceToken, { person: 'bruno', query })
      ).json()) as { films: TitleCard[] }
    ).films
  // Bruno gave O Farol de Areia a 5 of 5 (tests/fixture/LEIAME.md).
  const farol = (await search('farol')).find((f) => f.id === 'tt9000101')
  expect(farol).toMatchObject({
    kind: 'film',
    title: 'O Farol de Areia',
    year: 2012,
    runtimeMinutes: 112,
    seen: 10,
  })
  expect(await search('Vila Serena')).toContainEqual(
    expect.objectContaining({
      id: 'tt9050701',
      kind: 'show',
      imdbRating: 8.4,
      seasonCount: 3,
    }),
  )
  // Bruno has not seen Vila Serena: the card leaves the seal out.
  expect(
    (await search('Vila Serena')).find((f) => f.id === 'tt9050701'),
  ).not.toHaveProperty('seen')
  const shelves = await api('prateleiras', deviceToken, { person: 'bruno' })
  const { shelves: rows } = (await shelves.json()) as {
    shelves: { films: TitleCard[] }[]
  }
  const cards = rows.flatMap((row) => row.films)
  expect(cards).toContainEqual(
    expect.objectContaining({ id: 'tt9050701', kind: 'show', imdbRating: 8.4 }),
  )
})

test('Finder discovery offers gallery filters and credit lookup', async () => {
  const { api, deviceToken, explore } = await pairedDevice(useFixture())
  const menu = (await (await explore({})).json()) as {
    groups: { key: string; options: { label: string }[] }[]
  }
  const keys = menu.groups.map((group) => group.key)
  const expected = [
    'genero clima decada servico pais idioma premio curadoria tag com',
    'saga compositor estudio ordem nota votos classificacao visto lista',
    'maior_nota tipo oferta',
  ]
    .join(' ')
    .split(' ')
  expect(keys).toEqual(expect.arrayContaining(expected))
  const labels = (key: string) =>
    menu.groups.find((g) => g.key === key)?.options.map((o) => o.label)
  expect(labels('nota')).toEqual(expect.arrayContaining(['9+', '9,5+']))
  expect(labels('votos')).toContain('50 mil ou mais')
  expect(labels('decada')).toEqual(
    expect.arrayContaining(['Este ano', 'Ano passado', 'anos 2010']),
  )
  expect(menu.groups.find((g) => g.key === 'genero')?.options).toContainEqual({
    label: 'Drama',
    value: 'Drama',
  })
  const names = await api('explorar', deviceToken, {
    person: 'bruno',
    field: 'com',
    query: 'Helena',
  })
  expect(await names.json()).toMatchObject({
    options: expect.arrayContaining([
      expect.objectContaining({ label: 'Helena Prado' }),
    ]),
  })
})

test("the names of someone only TMDB has say which is which, within a child's limit (#3820)", async () => {
  const { fixture } = await useCredits()
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const found = async (person: string, field: string, query: string) => {
    const answer = await api('explorar', deviceToken, { person, field, query })
    return ((await answer.json()) as { options: Option[] }).options
  }
  const born = childBirthYearSet({ person: 'iara', birthYear: 2016 })
  expect((await engine.run(born, { owner: 'bruno' })).exitCode).toBe(0)

  expect(await found('bruno', 'com', 'nilo')).toEqual([
    { value: NILO, label: 'Nilo Faria' },
  ])
  const grown = await found('bruno', 'compositor', 'Bia Moura')
  const child = await found('iara', 'compositor', 'Bia Moura')

  const titled = /^Bia Moura \(.+\)$/
  expect(grown.map(({ label }) => titled.test(label))).toEqual([true, true])
  // Only O Farol de Areia is within her limit.
  expect(child).toHaveLength(2)
  expect(child.filter(({ label }) => titled.test(label))).toHaveLength(1)
})

test('Finder gives every tag in its group, only with a title under the filters (#3371)', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const tags = async (body: object) => {
    const asked = { person: 'bruno', field: 'tag', ...body }
    return (await (await api('explorar', deviceToken, asked)).json()) as {
      tags: TagMenu
      options: Option[]
    }
  }
  const { tags: all } = await tags({ filters: {}, limit: 8 })
  expect(all.groups.map((group) => group.title)).toContain('Personagens')
  expect(all.groups.flatMap((group) => group.tags)).toContainEqual({
    value: 'writers',
    label: 'escritores',
  })
  const { tags: one } = await tags({
    filters: {},
    group: 'characters',
    limit: 8,
  })
  expect(one.groups.map((group) => group.id)).toEqual(['characters'])
  const { tags: horror } = await tags({
    filters: { genero: 'Horror' },
    limit: 8,
  })
  expect(horror.total).toBeLessThan(all.total)
  const query = 'escritor'
  expect((await tags({ query })).options).toContainEqual({
    value: 'writers',
    label: 'escritores',
  })
  expect(
    (await tags({ query, filters: { genero: 'Horror' } })).options,
  ).toEqual([])
})

test("Finder: a group's tags come from the titles its list takes (#3371)", async () => {
  const { api, deviceToken, explore } = await pairedDevice(useFixture())
  const tagsOf = async (filters: object) => {
    const asked = { person: 'bruno', field: 'tag', limit: 2000, filters }
    const answer = await api('explorar', deviceToken, asked)
    const { tags } = (await answer.json()) as { tags: TagMenu }
    return tags.groups.flatMap((g) => g.tags.map((tag) => tag.value))
  }
  const own = await tagsOf({})
  const films = await tagsOf({ grupo: 'iara' })
  const shows = await tagsOf({ grupo: 'iara', tipo: 'serie' })
  expect(films.length).toBeGreaterThan(0)
  expect(films.length).toBeLessThan(own.length)
  expect(shows).not.toEqual(films)
  const page = await explore({ grupo: 'iara', tag: films[0] })
  expect(((await page.json()) as { films: unknown[] }).films).not.toEqual([])
})

test('Finder: a child profile explores and plays only what her age allows (#1957)', async () => {
  const { engine, api, deviceToken, explore } = await pairedDevice(useFixture())
  // Born in 2013: 12 on the fixture's day; "Classificação até 12".
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const ids = async (filters: object, person: string) =>
    (
      (await (await explore(filters, person)).json()) as {
        films: { id: string }[]
      }
    ).films
      .map((film) => film.id)
      .sort()
  const allowed = await galleryPage(engine, 'teo', { classificacao: 12 })
  const expected = allowed!.films.map((film) => film.id).sort()
  expect(expected.length).toBeGreaterThan(0)
  expect(await ids({}, 'teo')).toEqual(expected)
  expect(await ids({ classificacao: '16' }, 'teo')).toEqual(expected)
  // Above a badge never goes over her limit (#3175).
  expect(await ids({ 'sem-classificacao': '12' }, 'teo')).toEqual([])
  expect(expected).toEqual(
    expect.arrayContaining(await ids({ 'sem-classificacao': 'L' }, 'teo')),
  )
  expect(await ids({ 'sem-classificacao': '12' }, 'bruno')).not.toEqual([])
  expect(await ids({}, 'bruno')).toContain('tt9000401')
  for (const [filters, person] of [
    [{ q: 'Fronteira' }, 'teo'],
    [{ q: 'Fronteira', grupo: 'teo' }, 'bruno'],
  ] as const) {
    const response = await explore(filters, person)
    expect(response.status).toBe(200)
    expect(await response.json()).not.toHaveProperty('suggestions')
  }
  const attendees = ['bruno', 'teo']
  sources({ ...direct, film: 'tt9000401' }, { ...direct, film: 'tt9000104' })
  const play = (film: string, people = attendees) =>
    api('resolver', deviceToken, { ...playback, attendees: people, film })
  const cast = (film: string) =>
    api('transmitir', deviceToken, { ...playback, attendees, film })
  expect((await cast('tt9000401')).status).toBe(403)
  expect(await (await cast('tt9000104')).json()).toMatchObject([
    { film: 'tt9000104' },
  ])
  const blocked = await play('tt9000401')
  expect(blocked.status).toBe(403)
  expect(await blocked.json()).toEqual({ error: 'age_rating' })
  expect((await play('tt9000104')).status).toBe(200)
  expect((await play('tt9000401', ['bruno'])).status).toBe(200)
})

test('Finder: Lançamentos as a Destaque lists the releases, a child only what her age allows (#2716)', async () => {
  const f = useFixture()
  const vars = {
    ...f.vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  }
  const { engine, explore } = await pairedDevice({ ...f, vars })
  const page = async (person: string) =>
    (await (await explore({ destaque: 'lancamentos' }, person)).json()) as {
      films: TitleCard[]
      chrome: ExploreChrome
    }
  // An app from before #4086 does not ask for the `shows`: it reads only the
  // films, with nothing it cannot draw.
  const listed = await engine.run(
    releases({ viewer: 'bruno', kinds: { include: ['film'] } }),
    { owner: 'bruno' },
  )
  if (listed.exitCode !== 0) throw new Error('no releases')
  const inCatalog = listed.output.items.flatMap((item) => item.filmId ?? [])
  expect(inCatalog.length).toBeGreaterThan(1)
  const bruno = await page('bruno')
  expect(bruno.films.map((film) => film.id)).toEqual(inCatalog)
  expect(bruno.films.some((film) => film.kind === 'show')).toBe(false)
  expect(bruno.films[0]?.title).toBeTruthy()
  expect(bruno.chrome.highlights).toMatchObject([
    { key: 'lancamentos', on: true, next: {} },
  ])
  expect(bruno).not.toHaveProperty('sections')
  for (const film of bruno.films) {
    expect(film).not.toHaveProperty('outside')
    expect(film).not.toHaveProperty('release')
  }
  expect(bruno.chrome.kinds.some((kind) => kind.on)).toBe(false)
  for (const kind of bruno.chrome.kinds)
    expect(kind.next).not.toHaveProperty('destaque')
  expect([bruno.chrome.quick, bruno.chrome.active]).toEqual([[], []])
  // Born in 2013: 12 on the fixture's day; Guardiões, ClassInd 12, alone.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const teo = await page('teo')
  expect(teo.films.length).toBe(1)
  expect(inCatalog).toContain(teo.films[0]?.id)
})

test('Finder: the Lançamentos have the web’s titles, kinds, sections and words (#4086)', async () => {
  const f = useFixture()
  const vars = {
    ...f.vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  }
  const { engine, api, deviceToken } = await pairedDevice({ ...f, vars })
  expect((await engine.run(refreshReleases)).exitCode).toBe(0)
  const read = async (kinds: Record<string, string>, person = 'bruno') => {
    const asked = { destaque: 'lancamentos', ...kinds }
    const reply = await api('explorar', deviceToken, exploreBody(person, asked))
    expect(reply.status).toBe(200)
    return (await reply.json()) as {
      films: (TitleCard & { outside?: string })[]
      sections: SentSection[]
      total: number
      chrome: ExploreChrome
    }
  }
  const tmdbOf = (item: { filmId: string | null; tmdbId: number }) =>
    item.filmId ?? item.tmdbId
  const idOf = ({ id, outside }: { id: string; outside?: string }) =>
    outside ? Number(id.split('-').at(-1)) : id
  for (const kinds of [
    {},
    { tipo: 'serie' },
    { tipo: 'filme' },
    { tipo: 'anime' },
    { 'sem-tipo': 'filme' },
  ] as Record<string, string>[]) {
    const web = await engine.run(
      releases({ viewer: 'bruno', kinds: kindSides(kinds) }),
      { owner: 'bruno' },
    )
    if (web.exitCode !== 0) throw new Error('no releases')
    const laid = releaseSections(web.output.items, '2026-11-20', kinds)
    const page = await read(kinds)
    const sent = sectionsOf(page.films, page.sections)
    expect(sent.map(({ title, count }) => ({ title, count }))).toEqual(
      laid.map(({ title, count }) => ({ title, count })),
    )
    expect(sent.map((section) => section.films.map(idOf))).toEqual(
      laid.map((section) => section.items.map(tmdbOf)),
    )
    expect(page.films.map((film) => film.release?.place)).toEqual(
      laid.flatMap((section) => section.items.map(placeOf)),
    )
    expect(page.total).toBe(web.output.items.length)
  }

  const all = await read({})
  const places = new Set(all.films.map((film) => film.release?.place))
  expect(places).toContain('Cinema')
  expect(all.films.find((film) => film.newSeason)).toMatchObject({
    kind: 'show',
    release: { place: expect.stringMatching(/^Temporada \d+$/) },
  })
  // Out of the Catálogo: no page of ours, so TMDB's.
  const outside = all.films.find((film) => film.outside)!
  expect(outside.id).toMatch(/^tmdb-(film|show)-\d+$/)
  expect(outside.outside).toMatch(/^https:\/\/www\.themoviedb\.org\//)

  // A kind keeps her in the Lançamentos, as on the web.
  const shows = await read({ tipo: 'serie' })
  const on = shows.chrome.kinds.filter((kind) => kind.on)
  expect(on.map((kind) => kind.key)).toEqual(['serie'])
  for (const kind of shows.chrome.kinds)
    expect(kind.next).toMatchObject({ destaque: 'lancamentos' })
  expect(shows.films.every((film) => film.kind === 'show')).toBe(true)

  // Born in 2013: what the site gives her, and nothing without an age rating.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const allowed = await engine.run(
    releases({ viewer: 'teo', kinds: kindSides({}), maxAgeRating: '12' }),
    { owner: 'teo' },
  )
  if (allowed.exitCode !== 0) throw new Error('no releases')
  const teo = await read({}, 'teo')
  expect(new Set(teo.films.map(idOf))).toEqual(
    new Set(allowed.output.items.map(tmdbOf)),
  )
  expect(teo.films.length).toBeLessThan(all.films.length)
})

test('Finder discovery warns when streaming is unavailable and never counts unfiltered titles', async () => {
  const { explore } = await pairedDevice(useFixture())
  for (const grupo of ['', 'iara']) {
    expect(await (await explore({ grupo, servico: '8' })).json()).toMatchObject(
      {
        total: null,
        warnings: expect.arrayContaining([
          expect.stringContaining('filtro de streaming não vale'),
        ]),
      },
    )
  }
})

test('Finder discovery reports the provisional prediction order', async () => {
  const { engine, explore } = await pairedDevice(useFixture(), {
    predictions: () => {},
  })
  const read = async () => (await explore({ ordem: 'prevista' })).json()
  expect(await read()).toMatchObject({ computing: true })
  expect(
    (await engine.run(computePredictions({ person: 'bruno' }))).exitCode,
  ).toBe(0)
  expect(await read()).not.toHaveProperty('computing')
})

test('a title narrows the group selection and never broadens it', async () => {
  const { explore } = await pairedDevice(useFixture())
  const filters = { grupo: 'iara', visto: 'todos' }
  const read = async (q: string) =>
    (await (await explore({ ...filters, q })).json()) as { films: TitleCard[] }
  const [first] = (await read('')).films
  expect(first).toBeDefined()
  expect((await read(first!.title)).films.map((item) => item.id)).toContain(
    first!.id,
  )
  expect((await read('zzzzzz')).films).toEqual([])
})

test('Finder discovery ranks groups like a new Session', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  for (const thresholds of [
    {},
    { minRating: 9 },
    { minRating: 9.5 },
    { minVotes: 50000 },
    { unseen: false },
    { filters: { include: { genres: ['Drama'] } } },
    // A second tap (#3173).
    { filters: { belowRating: 8 } },
    { filters: { notTopRated: true } },
    { filters: { belowVotes: 50000 } },
    { filters: { aboveAgeRating: '12' as const } },
  ]) {
    const group = await engine.run(
      recommendSession({
        attendees: ['bruno', 'iara'],
        household: tvCasa,
        ...thresholds,
      }),
      { owner: 'bruno' },
    )
    if (group.exitCode !== 0) throw new Error(group.output.error.message)
    const page = await (
      await explore({
        grupo: 'iara',
        genero: thresholds.filters?.include?.genres.join(','),
        'sem-nota': thresholds.filters?.belowRating,
        'sem-maior_nota': thresholds.filters?.notTopRated ? 'sim' : undefined,
        'sem-votos': thresholds.filters?.belowVotes,
        'sem-classificacao': thresholds.filters?.aboveAgeRating,
        visto: thresholds.unseen === false ? 'todos' : undefined,
        nota: thresholds.minRating,
        votos: thresholds.minVotes,
      })
    ).json()
    expect(page).toMatchObject({
      films: group.output.films.map(({ id }) => ({ id })),
    })
  }
})

test('Finder: every tag asked narrows Explorar, for one and for a group, under a Veto and a child’s limit (#3843)', async () => {
  const { engine, explore } = await pairedDevice(useFixture())
  const ids = async (filters: object, person?: string) =>
    (
      (await (await explore(filters, person)).json()) as {
        films: { id: string }[]
      }
    ).films
      .map((film) => film.id)
      .sort()
  const tag = 'feel-good,suspense'
  const all = { tag, todas_tags: 'sim' }
  const BOTH = ['tt9001101', 'tt9001103']

  expect(await ids(all, 'bruno')).toEqual(BOTH)
  const any = await ids({ tag }, 'bruno')
  expect(any).toEqual(expect.arrayContaining(BOTH))
  expect(any.length).toBeGreaterThan(BOTH.length)

  const group = { ...all, grupo: 'iara', visto: 'todos' }
  const together = await ids(group, 'bruno')
  expect(together.length).toBeGreaterThan(0)
  expect(BOTH).toEqual(expect.arrayContaining(together))
  const veto = personVeto({
    person: 'bruno',
    text: 'nunca mais',
    target: together[0]!,
    author: { name: 'Bruno', email: 'bruno@example.org' },
  })
  expect((await engine.run(veto, { owner: 'bruno' })).exitCode).toBe(0)
  expect(await ids(group, 'bruno')).toEqual(together.slice(1))

  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const allowed = await galleryPage(engine, 'teo', { classificacao: 12 })
  const hers = allowed!.films.map((film) => film.id)
  expect(await ids(all, 'teo')).toEqual(BOTH.filter((id) => hers.includes(id)))
})

test('Finder discovery restricts attendees to paired profiles', async () => {
  const { api, explore } = await pairedDevice(useFixture())
  expect((await explore({ grupo: 'iara,iara' })).status).toBe(400)
  expect((await explore({ grupo: 'bruno' })).status).toBe(400)
  expect((await explore({ grupo: 'vera' })).status).toBe(400)
  expect((await explore({}, 'vera')).status).toBe(400)
  expect(
    (await api('explorar', 'invalid', { person: 'bruno', filters: {} })).status,
  ).toBe(401)
})

test('Finder discovery checks each profile proof on every filter and lookup', async () => {
  const { api, protect, partial, complete } = await protectedPair(useFixture())
  const group = { person: 'bruno', filters: { grupo: 'iara', genero: 'Drama' } }
  const individual = {
    person: 'iara',
    filters: { visto: 'sim', ordem: 'prevista' },
  }
  const lookup = { person: 'iara', field: 'com', query: 'Helena' }
  expect(
    (await api('explorar', partial, { person: 'bruno', filters: {} })).status,
  ).toBe(200)
  const both = await complete('0456')
  const search = (token: string) =>
    api('buscar', token, {
      person: 'bruno',
      attendees: ['bruno', 'iara'],
      query: 'farol',
    })
  expect((await search(partial)).ok).toBe(false)
  expect((await search(both)).ok).toBe(true)
  for (const body of [group, individual, lookup]) {
    expect((await api('explorar', partial, body)).status).toBe(403)
    expect((await api('explorar', both, body)).status).toBe(200)
  }
  await protect('iara', '9876')
  expect((await search(both)).ok).toBe(false)
  for (const body of [group, individual, lookup])
    expect((await api('explorar', both, body)).status).toBe(403)
  expect((await api('perfis', both)).status).toBe(200)
})

test('Finder and web agree after adding a second award and removing it again', async () => {
  const fixture = useFixture()
  await awardCatalog(fixture)
  const { engine, explore } = await pairedDevice(fixture)
  const compare = async (premio: string, expected: string[]) => {
    const filters = { premio, ordem: 'titulo' } as const
    // The cards of the app carry one fact the site leaves out (#3789).
    const page = await galleryPage(engine, 'bruno', filters, { app: true })
    const result = (await (await explore(filters)).json()) as {
      films: TitleCard[]
      chrome: ExploreChrome
    }
    expect(result.films).toEqual(page!.films)
    expect(result.films.map((film) => film.id).sort()).toEqual(expected)
    return result.chrome.shelves.find(
      (item) => item.label === 'Oscar de melhor filme',
    )!.next
  }
  const single = ['tt9000101', 'tt9000102']
  const both = await compare('Q179808', single)
  expect(both.ordem).toBe('titulo')
  const again = await compare(String(both.premio), ['tt9000102'])
  await compare(String(again.premio), single)
})

async function pairedChildSearch(f: ReturnType<typeof useFixture>) {
  const films = readFileSync(
    join(ROOT, 'tests/fixture/catalogo/filmes.csv'),
    'utf8',
  )
  const unrated = Array.from(
    { length: 8 },
    (_, i) => `tt924380${i},O Farol,2026,90,90000,,film,`,
  ).join('\n')
  await titledCatalog(f, {
    files: { 'filmes.csv': films.trimEnd() + '\n' + unrated + '\n' },
  })
  const { engine, api, deviceToken } = await pairedDevice(f)
  expect(
    (
      await engine.run(childBirthYearSet({ person: 'teo', birthYear: 2013 }), {
        owner: 'bruno',
      })
    ).exitCode,
  ).toBe(0)
  const client = finderClient(async (action, body) =>
    (await api(action, deviceToken, body)).json(),
  )
  return { api, deviceToken, client }
}

test('TV search starts afresh with the paired child’s permitted catalog', async () => {
  const { api, deviceToken, client } = await pairedChildSearch(useFixture())
  const names = (...people: string[]) =>
    tvSuggestions(
      client,
      people.map((person) => ({ person })),
      'lia moura',
    )
  expect(await names('bruno')).toContainEqual({
    label: 'Lia Moura (Pequenos Milagres)',
    filters: { com: 'Q9000006' },
  })
  expect(await names('teo')).toEqual([])
  expect(await names('bruno', 'teo')).toEqual([])
  const themes = await tvSuggestions(client, [{ person: 'bruno' }], '')
  expect(themes.length).toBeGreaterThan(0)
  const adult = tvTitleSearch('bruno', client)
  expect(
    (await adult(themes[0]!.label, themes[0]!.filters)).length,
  ).toBeGreaterThan(0)
  expect(await adult('Lia Moura', { com: 'Q9000006' })).toContainEqual(
    expect.objectContaining({ id: 'tt9000601' }),
  )
  const child = tvTitleSearch('teo', client)
  const restricted = expect.objectContaining({ id: 'tt9000401' })
  expect(await adult('fr')).toContainEqual(restricted)
  const group = tvTitleSearch('bruno', client, [
    { person: 'teo', child: { age: 12, maxRating: '12' } },
  ])
  expect(await adult('O Farol')).toHaveLength(8)
  expect(await group('O Farol')).toMatchObject([{ id: 'tt9000101', seen: 10 }])
  expect(
    (
      await api('buscar', deviceToken, {
        person: 'bruno',
        query: 'O Farol',
        attendees: ['bruno', 'outsider'],
      })
    ).ok,
  ).toBe(false)
  expect(await group('fr')).not.toContainEqual(restricted)
  expect(await group('Rui Tavares', { com: 'Q9000004' })).not.toContainEqual(
    restricted,
  )
  const childThemes = await tvSuggestions(client, [{ person: 'teo' }], '')
  for (const theme of childThemes) {
    const matches = await child(theme.label, theme.filters)
    expect(matches.length).toBeGreaterThan(0)
    expect(matches).not.toContainEqual(restricted)
  }
  expect(await group('')).not.toContainEqual(restricted)
  const initial = await child('')
  expect(initial.length).toBeGreaterThan(0)
  expect(initial).not.toContainEqual(restricted)
  expect(await child('f')).not.toContainEqual(restricted)
  expect(await child('fr')).not.toContainEqual(restricted)
  expect(await child('')).toEqual(initial)
})

test('Finder: every card says the list of hers it is on, in one read a page (#2841)', async () => {
  const { engine, api, deviceToken, explore } = await pairedDevice(useFixture())
  const shelves = async () =>
    (await (
      await api('prateleiras', deviceToken, { person: 'bruno' })
    ).json()) as { shelves: { slug: string; films: TitleCard[] }[] }
  const before = await shelves()
  const film = before.shelves.find((row) => row.slug === 'para-voce')!.films[0]!
  expect(film).not.toHaveProperty('watchlist')
  const added = watchlistAdd({ person: 'bruno', film: film.id })
  expect((await engine.run(added, { owner: 'bruno' })).exitCode).toBe(0)

  const run = vi.spyOn(engine, 'run')
  const mine = (films: TitleCard[]) =>
    films.filter((card) => card.id === film.id).map((card) => card.watchlist)
  const reads = async (page: () => Promise<TitleCard[]>) => {
    run.mockClear()
    const films = await page()
    const marks = mine(films)
    expect(marks.length).toBeGreaterThan(0)
    expect(new Set(marks)).toEqual(new Set(['filmes']))
    expect(films.some((card) => !('watchlist' in card))).toBe(true)
    return { calls: run.mock.calls.length, titles: films.length }
  }
  await reads(async () => (await shelves()).shelves.flatMap((r) => r.films))
  const search = async (query: string) =>
    (
      (await (
        await api('buscar', deviceToken, { person: 'bruno', query })
      ).json()) as { films: TitleCard[] }
    ).films
  expect(mine(await search(film.title))).toEqual(['filmes'])
  const all = await reads(
    async () =>
      ((await (await explore({})).json()) as { films: TitleCard[] }).films,
  )
  // A page of one title asks the engine as often as a page of many.
  run.mockClear()
  await explore({ q: film.title })
  expect(all.titles).toBeGreaterThan(1)
  expect(run.mock.calls.length).toBeGreaterThanOrEqual(all.calls)
  // Another profile's list is hers alone.
  const iara = (await (await explore({}, 'iara')).json()) as {
    films: TitleCard[]
  }
  expect(mine(iara.films)).toEqual([undefined])
})

test('Finder opens the paired profile’s week and anime quarter in its time zone', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: {
      ...fixture.vars,
      FILMES_GRAVACOES: RECORDINGS,
      FILMES_SIMKL_CLIENT_ID: 'fixture',
    },
  })
  const read = (vista: string, person = 'bruno') =>
    api('explorar', deviceToken, {
      person,
      calendar: { vista, data: '2026-11-20' },
      timeZone: 'Europe/Lisbon',
    })
  expect((await read('semana', 'vera')).status).toBe(400)
  expect((await read('invalid')).status).toBe(400)
  expect(await (await read('semana')).json()).toMatchObject({
    view: 'week',
    from: '2026-11-16',
    to: '2026-11-22',
    timeZone: 'Europe/Lisbon',
  })
  expect(await (await read('temporada')).json()).toMatchObject({
    animeCalendar: true,
    view: 'season',
    from: '2026-10-01',
    to: '2026-12-31',
  })
})

test('disabled Simkl links open the requested TMDB week even with an anime filter', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay(), RECORDED)
  const { api, deviceToken, explore } = await pairedDevice({
    ...fixture,
    vars: {
      ...fixture.vars,
      FILMES_SIMKL_CLIENT_ID: 'fixture',
      FILMES_GRAVACOES: RECORDINGS,
      FILMES_CONNECTIONS_OFF: 'simkl',
    },
  })
  const list = await explore({ destaque: 'lancamentos' })
  expect(await list.json()).toMatchObject({ animeCalendar: false })
  for (const vista of ['semana', 'temporada']) {
    const response = await api('explorar', deviceToken, {
      person: 'bruno',
      calendar: { vista, data: '2026-11-19', tipo: 'anime', todas: 'sim' },
      timeZone: 'Europe/Lisbon',
    })
    expect(await response.json()).toMatchObject({
      animeCalendar: false,
      view: 'week',
      from: '2026-11-16',
      items: expect.arrayContaining([
        expect.objectContaining({ episode: 'tt0006500102', source: 'tmdb' }),
      ]),
    })
  }
})

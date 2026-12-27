// The pages of the people and the studios TMDB credits (#3819, ADR 0022).

import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  consult,
  facetPage,
  type FacetRef,
  filmDetails,
  fullCrew,
  nameBiography,
  namePage,
  rebuild,
  recommend,
  releases,
  TMDB_ATTRIBUTION,
} from '../src/index.ts'
import {
  CREDITS,
  GUARDIOES,
  RITA,
  type Tmdb,
  useTmdb,
  wikidataSays,
} from './tmdb-support.ts'

/** Estúdio Aurora. */
const AURORA = 'Q9055807'

const person = (id: number, name: string, more: object = {}) => ({
  id,
  name,
  combined_credits: { cast: [], crew: [] },
  external_ids: {},
  ...more,
})

const rolesOf = async (tmdb: Tmdb, id: string) => {
  const page = await tmdb.ok(namePage({ id }))
  return Object.fromEntries(
    page.roles.map(({ role, films }) => [role, films.map((film) => film.id)]),
  )
}

describe('the credits of a Título acrescentado (#2511)', () => {
  test('its cast and director are on their pages, with their own, and a rebuild keeps the Fatos', async () => {
    const tmdb = useTmdb()
    await wikidataSays(tmdb, `person,77001,${RITA}`, 'person,502,Q9000001')
    const before = await rolesOf(tmdb, RITA)
    await tmdb.ok(releases({}))
    const facts = () =>
      tmdb.ok(
        consult(
          `SELECT fato_id, papel, nome, data FROM creditos_tmdb
            WHERE filme_id = '${GUARDIOES}' ORDER BY fato_id`,
        ),
      )
    const joined = await facts()

    expect(before['cast']).not.toContain(GUARDIOES)
    expect(await rolesOf(tmdb, RITA)).toEqual({
      ...before,
      cast: [GUARDIOES, ...before['cast']!],
    })
    expect((await rolesOf(tmdb, 'Q9000001'))['director']).toContain(GUARDIOES)
    expect(joined.rows).toHaveLength(6)

    await tmdb.ok(rebuild)

    expect((await facts()).rows).toEqual(joined.rows)
    expect((await rolesOf(tmdb, RITA))['cast']).toContain(GUARDIOES)
  })
})

describe('someone only TMDB knows', () => {
  const DANA = 'tmdb-person-502'
  const ANSWERS = {
    'pessoa-502-pt-BR': person(502, 'Dana Whitfield', {
      profile_path: '/dana.jpg',
      biography: 'Uma diretora.',
      combined_credits: {
        cast: [
          // The show, by the title and year of the Catálogo's and its IMDb id.
          {
            media_type: 'tv',
            id: 90701,
            name: 'Vila Serena',
            first_air_date: '2019-01-01',
            character: 'Bia',
          },
          {
            media_type: 'tv',
            id: 90702,
            name: 'Vila Serena',
            first_air_date: '2019-01-01',
            character: 'Self - Guest',
          },
        ],
        crew: [
          { media_type: 'movie', id: 64006, title: 'Guardiões', job: 'Stunts' },
          { media_type: 'movie', id: 999, title: 'Fora daqui', job: 'Editor' },
        ],
      },
    }),
    'externos-tv-90701': { imdb_id: 'tt9050701' },
  }

  test('has a page with her photo and her titles in the Catálogo', async () => {
    const tmdb = useTmdb(ANSWERS)
    await tmdb.ok(releases({}))

    const page = await tmdb.ok(namePage({ id: DANA }))

    expect(page).toMatchObject({
      id: DANA,
      name: 'Dana Whitfield',
      person: { photo: 'https://image.tmdb.org/t/p/w185/dana.jpg' },
      attributions: [TMDB_ATTRIBUTION],
    })
    expect(await rolesOf(tmdb, DANA)).toEqual({
      director: [GUARDIOES],
      editor: [GUARDIOES],
      cast: ['tt9050701'],
      crew: [GUARDIOES],
    })
    expect(await tmdb.ok(nameBiography({ id: DANA }))).toEqual({
      paragraphs: ['Uma diretora.'],
      language: 'pt',
    })
  })

  test("the title's page and its whole crew lead to it", async () => {
    const tmdb = useTmdb()
    await wikidataSays(tmdb, `person,77001,${RITA}`)
    await tmdb.ok(releases({}))

    const [details] = await tmdb.ok(filmDetails({ films: [GUARDIOES] }))
    const crew = await tmdb.ok(fullCrew({ film: GUARDIOES }))

    expect(details!.cast.map(({ id }) => id)).toEqual([RITA, 'tmdb-person-501'])
    expect(details!.crew.director).toEqual([
      { id: DANA, name: 'Dana Whitfield' },
    ])
    expect(details!.studios).toEqual([
      { id: 'tmdb-company-601', name: 'Northlight' },
      { id: 'tmdb-company-602', name: 'Aurora Pictures' },
    ])
    expect(
      crew.departments.flatMap(({ people }) => people.map(({ id }) => id)),
    ).toEqual([DANA, 'tmdb-person-503'])
  })

  test('is never the one of the Catálogo with her name', async () => {
    const tmdb = useTmdb({
      'extras-64006': {
        ...CREDITS,
        credits: {
          cast: [],
          crew: [{ id: 504, name: 'Rita Lobo', job: 'Editor' }],
        },
      },
      'pessoa-504-pt-BR': person(504, 'Rita Lobo', { imdb_id: 'nm7777777' }),
    })
    await tmdb.ok(releases({}))

    const page = await tmdb.ok(namePage({ id: 'tmdb-person-504' }))

    expect([page.id, page.name]).toEqual(['tmdb-person-504', 'Rita Lobo'])
    expect(await rolesOf(tmdb, 'tmdb-person-504')).toEqual({
      editor: [GUARDIOES],
    })
    expect((await rolesOf(tmdb, RITA))['editor']).toBeUndefined()
  })

  test.for([
    ['nobody TMDB knows', 'tmdb-person-909', {}],
    [
      'someone with no title here',
      'tmdb-person-505',
      { 'pessoa-505-pt-BR': person(505, 'Ivo Nunes') },
    ],
    [
      'a performer of adult films',
      DANA,
      { 'pessoa-502-pt-BR': person(502, 'Dana Whitfield', { adult: true }) },
    ],
    ['a number of another kind', 'tmdb-company-502', {}],
  ] as const)('%s has no page', async ([, id, answers]) => {
    const tmdb = useTmdb(answers)
    await tmdb.ok(releases({}))

    expect((await tmdb.run(namePage({ id }))).output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })
})

describe('when the Catálogo has the person', () => {
  test("TMDB's address gives her page, by her IMDb id or by Wikidata's word", async () => {
    const byImdb = useTmdb()
    const byWikidata = useTmdb()
    await wikidataSays(byWikidata, 'person,504,Q9000001')

    const rita = await byImdb.ok(namePage({ id: 'tmdb-person-77001' }))
    const helena = await byWikidata.ok(namePage({ id: 'tmdb-person-504' }))

    expect(rita).toEqual(await byImdb.ok(namePage({ id: RITA })))
    expect(helena).toEqual(await byWikidata.ok(namePage({ id: 'Q9000001' })))
    expect([rita.id, helena.id]).toEqual([RITA, 'Q9000001'])
  })

  test('someone Wikidata has only as an editor has a page too', async () => {
    expect(await rolesOf(useTmdb(), 'Q9381111')).toEqual({
      editor: ['tt9381101'],
    })
  })
})

/** The ids of a page's titles. */
const titlesOf = async (tmdb: Tmdb, within: FacetRef) =>
  (await tmdb.ok(browseCatalog({ kind: 'all', within }))).films
    .map(({ id }) => id)
    .toSorted()

describe('the page of a studio', () => {
  const NORTHLIGHT = { kind: 'studio', id: 'tmdb-company-601' } as const
  const ANSWERS = {
    'estudio-601': { id: 601, name: 'Northlight' },
    'estudio-601-movie': { results: [{ id: 64005, title: 'Longe Demais' }] },
    'estudio-601-tv': { results: [] },
  }

  test('only TMDB knows has the titles it credits it on', async () => {
    const tmdb = useTmdb(ANSWERS)
    await tmdb.ok(releases({}))

    expect(await tmdb.ok(facetPage(NORTHLIGHT))).toEqual({
      ...NORTHLIGHT,
      name: 'Northlight',
      total: 2,
      shows: 0,
      seen: null,
    })
    expect(await titlesOf(tmdb, NORTHLIGHT)).toEqual([GUARDIOES, 'tt9200602'])
    // Only Guardiões has an age rating.
    expect(
      await tmdb.ok(facetPage({ ...NORTHLIGHT, maxAgeRating: '12' })),
    ).toMatchObject({ total: 1 })
  })

  test("the Catálogo has is the page of TMDB's address, with TMDB's credits in it", async () => {
    const tmdb = useTmdb()
    await wikidataSays(tmdb, `company,602,${AURORA}`)
    await tmdb.ok(releases({}))
    const aurora = { kind: 'studio', id: AURORA } as const

    const page = await tmdb.ok(
      facetPage({ kind: 'studio', id: 'tmdb-company-602' }),
    )

    expect(page).toEqual(await tmdb.ok(facetPage(aurora)))
    expect(page).toMatchObject({ id: AURORA, name: 'Estúdio Aurora', total: 2 })
    expect(await titlesOf(tmdb, aurora)).toEqual(['tt9055801', GUARDIOES])
  })

  test('nobody knows is no page', async () => {
    const outcome = await useTmdb().run(
      facetPage({ kind: 'studio', id: 'tmdb-company-909' }),
    )

    expect(outcome.output).toMatchObject({ error: { code: 'unknown_target' } })
  })
})

test("Explorar's filter has the titles of the page (#4128)", async () => {
  const tmdb = useTmdb()
  await wikidataSays(tmdb, `company,602,${AURORA}`)
  await tmdb.ok(releases({}))
  const studios = { studios: [AURORA] }
  const explorar = async (filters: Parameters<typeof browseCatalog>[0]) => {
    const { films, total } = await tmdb.ok(
      browseCatalog({ kind: 'all', limit: 48, ...filters }),
    )
    expect(await tmdb.ok(browseCount({ kind: 'all', ...filters }))).toEqual({
      total,
    })
    const ids = films.map(({ id }) => id).toSorted()
    expect(ids).toHaveLength(total)
    return ids
  }
  const page = await titlesOf(tmdb, { kind: 'studio', id: AURORA })

  expect(page).toEqual(['tt9055801', GUARDIOES])
  expect(await explorar({ include: studios })).toEqual(page)
  expect(
    await explorar({ include: { studios: ['tmdb-company-602'] } }),
  ).toEqual(page)
  // Only Guardiões has an age rating.
  expect(await explorar({ include: studios, maxAgeRating: '12' })).toEqual([
    GUARDIOES,
  ])
  const every = await explorar({ q: 'guardioes' })
  expect(every).toContain(GUARDIOES)
  expect(await explorar({ q: 'guardioes', exclude: studios })).toEqual(
    every.filter((id) => !page.includes(id)),
  )
})

const pageOf = async (tmdb: Tmdb, id: string) => [
  ...new Set(Object.values(await rolesOf(tmdb, id)).flat()),
]
const explored = async (
  tmdb: Tmdb,
  filters: Parameters<typeof browseCatalog>[0],
) => {
  const { films, total } = await tmdb.ok(
    browseCatalog({ kind: 'all', limit: 48, ...filters }),
  )
  expect(await tmdb.ok(browseCount({ kind: 'all', ...filters }))).toEqual({
    total,
  })
  expect(films).toHaveLength(total)
  return films.map(({ id }) => id).toSorted()
}

test('the filter by a person has the titles of her page (#4134): from Wikidata, a stored credit and the list on TMDB', async () => {
  const tmdb = useTmdb({
    'pessoa-77001-pt-BR': person(77001, 'Rita Lobo', {
      combined_credits: {
        cast: [
          {
            media_type: 'tv',
            id: 90701,
            name: 'Vila Serena',
            first_air_date: '2019-01-01',
            character: 'Bia',
          },
        ],
        crew: [],
      },
    }),
    'externos-tv-90701': { imdb_id: 'tt9050701' },
  })
  await wikidataSays(tmdb, `person,77001,${RITA}`)
  await tmdb.ok(releases({}))
  const page = (await pageOf(tmdb, RITA)).toSorted()
  const people = { people: [RITA] }

  expect(page).toEqual(expect.arrayContaining([GUARDIOES, 'tt9050701']))
  expect(page.length).toBeGreaterThan(2)
  expect(await explored(tmdb, { include: people })).toEqual(page)
  expect(
    await explored(tmdb, { include: { people: ['tmdb-person-77001'] } }),
  ).toEqual(page)
  // Only Guardiões has an age rating.
  expect(await explored(tmdb, { include: people, maxAgeRating: '12' })).toEqual(
    [GUARDIOES],
  )
  const every = await explored(tmdb, { q: 'guardioes' })
  expect(every).toContain(GUARDIOES)
  expect(await explored(tmdb, { q: 'guardioes', exclude: people })).toEqual(
    every.filter((id) => !page.includes(id)),
  )
})

test('the filter by a person counts every role of her page (#4134)', async () => {
  const tmdb = useTmdb()

  expect(await explored(tmdb, { include: { people: ['Q9381111'] } })).toEqual(
    await pageOf(tmdb, 'Q9381111'),
  )
})

test('Explorar takes 20 people at most', async () => {
  const people = Array.from({ length: 21 }, (_, at) => `Q${at + 1}`)

  expect(
    (await useTmdb().run(browseCatalog({ include: { people } }))).output,
  ).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('the Recomendação is the same with and without what TMDB credits', async () => {
  const tmdb = useTmdb()
  const whole = () =>
    tmdb.ok(recommend({ attendees: ['dono', 'bruno'], count: 500 }))
  const people = await tmdb.ok(
    consult(
      `SELECT DISTINCT entidade_id FROM arestas
        WHERE predicado IN ('elenco', 'diretor', 'estudio') ORDER BY 1`,
    ),
  )
  const films = await tmdb.ok(consult('SELECT id FROM filmes ORDER BY id'))
  await tmdb.ok(rebuild)
  const without = await whole()

  // Everyone the signals know, on every film, by TMDB's word.
  const items = people.rows.map(([item]) => String(item))
  await wikidataSays(tmdb, ...items.map((item, n) => `person,${n + 1},${item}`))
  await tmdb.rebuildWith(
    'creditos_tmdb',
    'filme_id,tipo,tmdb_id,papel,nome,fonte,data',
    ...films.rows.flatMap(([film]) =>
      items.flatMap((item, n) =>
        ['cast', 'director'].map(
          (role) =>
            `${String(film)},person,${n + 1},${role},${item},TMDB,2026-11-20`,
        ),
      ),
    ),
  )

  expect((await rolesOf(tmdb, RITA))['director']!.length).toBeGreaterThan(20)
  expect(without.films.length).toBeGreaterThan(20)
  expect(await whole()).toEqual(without)
})

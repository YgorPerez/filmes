import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { childBirthYearSet } from '@filmes/engine'
import type { Discovery } from '@filmes/finder/discovery'
import {
  facetGallery,
  type Facet,
  type FacetCounts,
} from '@filmes/finder/facet-page'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  RECORDED,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support.ts'
import { pairedDevice } from '../../test/finder'
import type { TitlePage } from '@filmes/finder/title-page'
import { galleryPage } from './people'

// The page of a studio, a country or a language in the phone app (#3818): `explorar` with `within` answers what the
// site's page shows (#3817).

const BRASIL: Facet = { kind: 'country', id: 'Q9055401' }
/** Its one title is not for a child of 12. */
const AURORA: Facet = { kind: 'studio', id: 'Q9055807' }

type Answer = Discovery & { page: (FacetCounts & { name: string }) | null }

async function phone(f: Parameters<typeof pairedDevice>[0]) {
  const { engine, api, deviceToken } = await pairedDevice(f)
  const ask = (body: object) => api('explorar', deviceToken, body)
  const open = async (within: Facet, filters: object, person = 'iara') => {
    const response = await ask({ person, within, filters })
    expect(response.status).toBe(200)
    return (await response.json()) as Answer
  }
  return { engine, ask, open }
}

const ids = ({ films }: { films: readonly { id: string }[] }) =>
  films.map((film) => film.id)

test('lists the titles of the site’s page, in its order and under its filters', async () => {
  const { engine, open } = await phone(useFixture())

  for (const search of [
    {},
    { ordem: 'votos' },
    { visto: 'nao' },
    { sem: 'Drama' },
  ] as const) {
    const filters = facetGallery(search)
    const site = await galleryPage(engine, 'iara', filters, { within: BRASIL })
    const app = await open(BRASIL, filters)
    expect(ids(app)).toEqual(ids(site!))
    expect(app.total).toBe(site!.total)
  }
  expect(ids(await open(BRASIL, facetGallery({})))).toHaveLength(3)
})

test('its header counts the whole page, whatever the filters', async () => {
  const { open } = await phone(useFixture())

  const { page, total } = await open(BRASIL, { visto: 'nao', ordem: 'ano' })

  expect(page).toEqual({
    kind: 'country',
    id: 'Q9055401',
    name: 'Brasil',
    total: 3,
    shows: 0,
    seen: 1,
  })
  expect(total).toBe(2)
})

test('its cards say where a Já vi came from, as Explorar’s do', async () => {
  const { open } = await phone(useFixture())

  const { films } = await open(BRASIL, { visto: 'sim' }, 'bruno')

  expect(films.some((film) => film.seenElsewhere)).toBe(true)
})

test('offers only the page’s two orders, and neither its own value nor a group', async () => {
  const { open } = await phone(useFixture())

  const { chrome, groups } = await open(BRASIL, { ordem: 'ano' })

  expect(chrome).toMatchObject({ highlights: [], shelves: [] })
  expect(chrome!.sort!.choices.map(({ key, on }) => [key, on])).toEqual([
    ['ano', true],
    ['votos', false],
  ])
  const values = (key: string) =>
    groups.find((group) => group.key === key)?.options.map((o) => o.value)
  expect(values('ordem')).toEqual(['ano', 'votos'])
  expect(values('pais')).not.toContain('Q9055401')
  expect(values('pais')).toContain('Q9055402')
  expect(values('grupo')).toBeUndefined()
})

test('an order, a search or a group of Explorar’s changes nothing here', async () => {
  const { engine, open } = await phone(useFixture())

  const plain = await open(BRASIL, { ordem: 'votos' })
  const site = await galleryPage(engine, 'iara', {}, { within: BRASIL })
  expect(ids(plain)).toEqual(ids(site!))
  const asked = await open(BRASIL, {
    ordem: 'nota',
    q: 'zzz',
    grupo: 'bruno',
  })

  expect(ids(asked)).toEqual(ids(plain))
})

test('a child’s profile reads and counts only what her age allows', async () => {
  const { engine, open, ask } = await phone(useFixture())
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)

  expect((await open(AURORA, {}, 'iara')).page).toMatchObject({ total: 1 })
  expect(await open(AURORA, {}, 'teo')).toMatchObject({
    page: { total: 0 },
    films: [],
  })
  expect(await open(AURORA, { classificacao: '18' }, 'teo')).toMatchObject({
    films: [],
  })
  const tags = await ask({
    person: 'teo',
    within: AURORA,
    filters: {},
    field: 'tag',
  })
  expect(await tags.json()).toMatchObject({ tags: { total: 0 } })
})

test('a child watching with her keeps the page within the child’s age (#4519)', async () => {
  const { engine, ask } = await phone(useFixture())
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const together = (body: object) =>
    ask({
      person: 'iara',
      within: AURORA,
      filters: {},
      attendees: ['iara', 'teo'],
      ...body,
    })

  expect(await (await together({})).json()).toMatchObject({
    page: { total: 0 },
    films: [],
  })
  const tags = await together({ field: 'tag' })
  expect(await tags.json()).toMatchObject({ tags: { total: 0 } })
  expect((await together({ attendees: 'teo' })).status).toBe(400)
})

test('the tags of its filters are of its titles', async () => {
  const { ask } = await phone(useFixture())
  const asked = async (body: object) =>
    (await (
      await ask({ person: 'iara', filters: {}, field: 'tag', ...body })
    ).json()) as {
      tags: { total: number; top: { value: string }[]; groups: unknown[] }
    }

  const everywhere = (await asked({})).tags
  const here = (await asked({ within: AURORA })).tags

  expect(here.total).toBeLessThan(everywhere.total)
  const outside = everywhere.top.find(
    ({ value }) => !JSON.stringify(here.groups).includes(`"${value}"`),
  )!
  const found = await ask({
    person: 'iara',
    within: AURORA,
    filters: {},
    field: 'tag',
    query: outside.value,
  })
  expect(await found.json()).toEqual({ options: [] })
})

test('an id the Catálogo has not is said, and one that is no id is refused', async () => {
  const { open, ask } = await phone(useFixture())

  expect(await open({ kind: 'studio', id: 'Q999999999' }, {})).toMatchObject({
    page: null,
    films: [],
  })
  const wrong = await ask({
    person: 'iara',
    within: { kind: 'country', id: 'Brasil' },
    filters: {},
  })
  expect(wrong.status).toBe(400)
})

test('the Ficha técnica leads to the three pages, but for a studio only TMDB knows', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  // The film Wikidata has no studio for gets TMDB's.
  writeFileSync(
    join(dir, 'tmdb', 'extras-9055802.json'),
    readFileSync(join(dir, 'tmdb', 'extras-9055801.json')),
  )
  const vars = { ...fixture.vars, ...RECORDED, FILMES_GRAVACOES: dir }
  const { api, deviceToken } = await pairedDevice({ ...fixture, vars })
  const ficha = async (film: string) => {
    const read = await api('titulo', deviceToken, { person: 'iara', film })
    return ((await read.json()) as TitlePage).about.ficha!
  }

  expect((await ficha('tt9055801')).flatMap((row) => row.links ?? [])).toEqual([
    { name: 'Terra Firme', facet: { kind: 'country', id: 'Q9055806' } },
    { name: 'inglês', facet: { kind: 'language', id: 'Q1860' } },
    { name: 'português', facet: { kind: 'language', id: 'Q5146' } },
    { name: 'Estúdio Aurora', facet: AURORA },
  ])
  expect(await ficha('tt9055802')).toContainEqual({
    label: 'Estúdio',
    value: 'Estúdio Ficha',
    look: 'studios',
    links: [
      {
        name: 'Estúdio Ficha',
        facet: { kind: 'studio', id: 'tmdb-company-9055807' },
      },
    ],
  })
})

/** A device on a base where TMDB has photos and logos for some of a title's
 * crew and studios, and its country is known. */
async function deviceWithPictures(fixture: Fixture) {
  const dir = recordingsCopy(fixture)
  writeFileSync(
    join(dir, 'tmdb', 'extras-9055802.json'),
    JSON.stringify({
      keywords: { keywords: [] },
      credits: {
        cast: [],
        crew: [
          { id: 1, name: 'Ana Luz', job: 'Director', profile_path: '/a.jpg' },
          { id: 2, name: 'Beto Sá', job: 'Writer' },
          { id: 3, name: 'Elza Pio', job: 'Editor', profile_path: '/e.jpg' },
        ],
      },
      production_companies: [
        { id: 7, name: 'Estúdio Azul', logo_path: '/azul.png' },
        { id: 8, name: 'Estúdio Cru' },
      ],
    }),
  )
  using db = new DatabaseSync(fixture.database)
  db.exec(`INSERT INTO entidades (id, rotulo) VALUES ('Q155', 'Brasil');
    INSERT INTO arestas (fato_id, filme_id, predicado, entidade_id, fonte, data)
    VALUES ('test-br', 'tt9055802', 'pais', 'Q155', 'Wikidata', '2026-11-20')`)
  const vars = { ...fixture.vars, ...RECORDED, FILMES_GRAVACOES: dir }
  return pairedDevice({ ...fixture, vars })
}

test('the Ficha técnica carries its photos, logos and flags, from the answer it already asks for (#4524)', async () => {
  const { api, deviceToken } = await deviceWithPictures(useFixture())
  const read = await api('titulo', deviceToken, {
    person: 'iara',
    film: 'tt9055802',
  })
  const { ficha } = ((await read.json()) as TitlePage).about

  expect(ficha).toEqual([
    {
      label: 'País',
      value: 'Brasil',
      look: 'countries',
      links: [
        { name: 'Brasil', code: 'BR', facet: { kind: 'country', id: 'Q155' } },
      ],
    },
    {
      label: 'Direção',
      value: 'Ana Luz',
      look: 'faces',
      credits: [
        {
          id: 'tmdb-person-1',
          name: 'Ana Luz',
          photo: 'https://image.tmdb.org/t/p/w185/a.jpg',
        },
      ],
    },
    {
      label: 'Roteiro',
      value: 'Beto Sá',
      look: 'faces',
      credits: [{ id: 'tmdb-person-2', name: 'Beto Sá' }],
    },
    // In the list, with no picture.
    {
      label: 'Montagem',
      value: 'Elza Pio',
      credits: [{ id: 'tmdb-person-3', name: 'Elza Pio' }],
    },
    {
      label: 'Estúdios',
      value: 'Estúdio Azul, Estúdio Cru',
      look: 'studios',
      links: [
        {
          name: 'Estúdio Azul',
          logo: 'https://image.tmdb.org/t/p/w300/azul.png',
          facet: { kind: 'studio', id: 'tmdb-company-7' },
        },
        {
          name: 'Estúdio Cru',
          facet: { kind: 'studio', id: 'tmdb-company-8' },
        },
      ],
    },
  ])
})

test('a studio only TMDB has opens its page, within the child’s age (#3819)', async () => {
  const fixture = useFixture()
  const { engine, open } = await phone(fixture)
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const [adult] = (await open(AURORA, {})).films
  const db = new DatabaseSync(fixture.database)
  db.prepare(
    "INSERT INTO creditos_tmdb VALUES ('creditos_tmdb:a', ?, 'company', 601, 'studio', 'Northlight', 'TMDB', '2026-11-20')",
  ).run(adult!.id)
  db.close()
  const northlight: Facet = { kind: 'studio', id: 'tmdb-company-601' }

  const page = await open(northlight, { ordem: 'ano' })

  expect(page.page).toMatchObject({ name: 'Northlight', total: 1 })
  expect(ids(page)).toEqual([adult!.id])
  expect(await open(northlight, {}, 'teo')).toMatchObject({
    page: { total: 0 },
    films: [],
  })
})

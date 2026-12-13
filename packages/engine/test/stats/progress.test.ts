// The progress section of the Estatísticas (#617, map #586): her films
// against the curated lists, the top awards, the 250 highest IMDb ratings
// of the Catalog, the Séries de filmes she started and her watchlist. The
// counts are in tests/fixture/LEIAME.md ("Estatísticas").
import { appendFileSync, cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  importTrakt,
  personCreate,
  personSeen,
  personStats,
  rebuild,
  type Vars,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { weightsWith } from '../recommendation/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

/** A private Catalog with the awards, the curated lists and the
 * high-vote films of `tests/fixture/stats_progress`, rebuilt. */
const withProgressCatalog = async (fixture: Fixture): Promise<Vars> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const folder of ['awards', 'curated_lists', 'stats_progress'])
    for (const file of ['filmes.csv', 'entidades.csv', 'arestas.csv']) {
      const from = join(ROOT, 'tests/fixture', folder, file)
      if (!existsSync(from)) continue
      const to = join(catalog, file)
      // Both folders have the Palme d'Or: each row once.
      const there = new Set(readFileSync(to, 'utf8').split('\n'))
      const rows = readFileSync(from, 'utf8').split('\n').slice(1)
      for (const row of rows)
        if (row !== '' && !there.has(row)) appendFileSync(to, `${row}\n`)
    }
  const vars = { FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)
  return vars
}

const olgaSaw = async (
  fixture: Fixture,
  films: ReadonlyArray<string>,
  vars: Vars,
) => {
  await fixture.ok(personCreate({ name: 'Olga' }), vars)
  for (const film of films)
    await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }), vars)
}

// personStats progress:
test('a curated list and an award: how many of their films she saw', async () => {
  const fixture = useFixture()
  const vars = await withProgressCatalog(fixture)
  await olgaSaw(
    fixture,
    ['tt9041101', 'tt9041102', 'tt9028101', 'tt9028103'],
    vars,
  )

  const { progress } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    vars,
  )

  // Berlin has no film in the Catalog. Cannes: A Coleção and A Palma
  // competed, O Pátio and A Travessia were nominated to the Palme d'Or.
  expect(progress.lists).toMatchObject([
    { key: 'Q1204187', label: 'na Criterion Collection', seen: 1, total: 1 },
    { key: 'Q42369', label: 'na competição de Cannes', seen: 2, total: 4 },
    { key: 'Q49024', label: 'na competição de Veneza', seen: 1, total: 1 },
  ])
  expect(progress.lists[1]?.titles).toEqual([
    { filmId: 'tt9028102', title: 'A Travessia', year: 2025, seen: false },
    { filmId: 'tt9041103', title: 'A Palma', year: 2025, seen: false },
    { filmId: 'tt9028101', title: 'O Pátio', year: 2025, seen: true },
    { filmId: 'tt9041101', title: 'A Coleção', year: 2025, seen: true },
  ])
  // Only O Pátio won one of the awards of the config; a nomination is
  // not a win.
  expect(progress.awards).toMatchObject([
    {
      key: 'Q102427',
      label: 'Oscar de melhor filme',
      seen: 1,
      total: 1,
      titles: [{ filmId: 'tt9028101', seen: true }],
    },
  ])
})

test('the highest IMDb ratings of the Catalog, with the minimum votes', async () => {
  const fixture = useFixture()
  const vars = await withProgressCatalog(fixture)
  // Topo Dois, Topo Três, Quase no Topo (24.999 votes, out) and As
  // Horas Lentas.
  await olgaSaw(
    fixture,
    ['tt9061702', 'tt9061703', 'tt9061704', 'tt9000104'],
    vars,
  )

  const all = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    vars,
  )
  // Five films have 25.000 votes or more and an IMDb rating.
  expect(all.progress.topRated).toMatchObject({ seen: 3, total: 5 })

  // The 3 highest: Topo Um and Topo Dois (9, the one with more votes
  // first) and Topo Três (8); As Horas Lentas (7,4) is out.
  const top3 = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    {
      ...vars,
      ...weightsWith(fixture, 'top_rated_size = 250', 'top_rated_size = 3'),
    },
  )
  expect(top3.progress.topRated).toMatchObject({
    seen: 2,
    total: 3,
    titles: [
      { title: 'Topo Um', seen: false },
      { title: 'Topo Dois', seen: true },
      { title: 'Topo Três', seen: true },
    ],
  })
})

test('Séries de filmes: complete, and almost complete with one missing', async () => {
  const fixture = useFixture()
  // Cais, Cais 2 and Cais 3 of the four of the Trilogia do Cais; both
  // films of the Díptico dos Lados; Estelar of a franchise, which is no
  // Série de filmes.
  await olgaSaw(
    fixture,
    ['tt9016501', 'tt9016502', 'tt9016503', 'tt9016521', 'tt9016522'],
    {},
  )
  await fixture.ok(
    personSeen({ person: 'olga', film: 'tt9016511', author: AUTHOR }),
  )

  const { progress } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(progress.series.complete).toMatchObject([
    {
      key: 'Q9016503',
      label: 'Díptico dos Lados',
      seen: 2,
      total: 2,
      titles: [
        { title: 'Lado A', seen: true },
        { title: 'Lado B', seen: true },
      ],
    },
  ])
  expect(progress.series.almostComplete).toMatchObject([
    {
      key: 'Q9016501',
      label: 'Trilogia do Cais',
      seen: 3,
      total: 4,
      titles: [
        { filmId: 'tt9016504', seen: false },
        { title: 'Cais', seen: true },
        { title: 'Cais 2', seen: true },
        { title: 'Cais 3', seen: true },
      ],
      missing: { filmId: 'tt9016504', title: 'Cais: Origens', year: 2016 },
    },
  ])
})

test('the watchlist: films on it now, and how many of the listed she saw', async () => {
  const fixture = useFixture()
  const item = (imdb: string, title: string, year: number) => ({
    listed_at: '2025-03-10T21:00:00.000Z',
    type: 'movie',
    movie: { title, year, ids: { imdb } },
  })
  await fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt-teo.zip',
      content: zipOf([
        [
          'trakt-export/watchlist.json',
          JSON.stringify([
            item('tt9000301', 'Jardim Suspenso', 2017),
            item('tt9016501', 'Cais', 2010),
          ]),
        ],
      ]),
      author: AUTHOR,
    }),
  )
  await fixture.ok(
    personSeen({ person: 'teo', film: 'tt9016501', author: AUTHOR }),
  )

  const { progress } = await fixture.ok(
    personStats({ person: 'teo', period: 'all' }),
  )

  expect(progress.watchlist).toMatchObject({
    current: 1,
    listed: 2,
    seen: 1,
    titles: [
      { title: 'Jardim Suspenso', seen: false },
      { title: 'Cais', seen: true },
    ],
  })
})

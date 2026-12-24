// A title TMDB does not know by its IMDb id borrows the pictures of the same work under another id (#3368): the
// 1996 release of a show whose original TMDB has. Vila Serena is the original; its release is written into the
// copy of the fixture's database.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  filmCard,
  filmCards,
  filmCovers,
  filmDetails,
  filmTileMeta,
  markEpisodes,
  seasonPreviews,
  tvShelves,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { pairTitles } from './releases.ts'
import { viewingFixture } from './households/support.ts'
import { RECORDED } from './sources/support.ts'

const ORIGINAL = 'tt9050701'
const RELEASE = 'tt9336801'
const POSTER = '/vIlAsErEnA9501.jpg'

interface Release {
  readonly id?: string
  readonly title?: string
  readonly kind?: 'film' | 'show'
  readonly year?: number
  readonly endYear?: number
  readonly source?: string
  readonly studio?: string
  readonly language?: string
}

const edges = (
  db: DatabaseSync,
  id: string,
  links: Readonly<Record<string, string>>,
) => {
  for (const [predicate, entity] of Object.entries(links)) {
    db.prepare('INSERT OR IGNORE INTO entidades VALUES (?, ?)').run(
      entity,
      entity,
    )
    db.prepare('INSERT INTO arestas VALUES (?, ?, ?, ?, ?, ?)').run(
      `${id}:${predicate}`,
      id,
      predicate,
      entity,
      'Wikidata',
      '2026-11-20',
    )
  }
}

/** Writes a release of Vila Serena (2019 to 2022), the same work unless
 * `changed` says otherwise. */
const addRelease = (fixture: Fixture, changed: Release = {}) => {
  const {
    id = RELEASE,
    title = 'Vila Serena',
    kind = 'show',
    year = 2021,
    endYear = 2024,
    source = 'Q93368001',
    studio = 'Q93368002',
    language = 'Q93368003',
  } = changed
  using db = new DatabaseSync(fixture.database)
  db.prepare(
    `INSERT INTO filmes (id, titulo, ano, ano_fim, votos, kind, chave_titulo)
     VALUES (?, ?, ?, ?, 90000, ?, ?)`,
  ).run(id, title, year, endYear, kind, title.toLowerCase())
  edges(db, id, { baseado_em: source, estudio: studio, idioma: language })
}

const useOriginal = () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  edges(db, ORIGINAL, {
    baseado_em: 'Q93368001',
    estudio: 'Q93368002',
    idioma: 'Q93368003',
  })
  return fixture
}

const posterOf = async (fixture: Fixture) =>
  (await fixture.ok(filmCard({ film: RELEASE }), RECORDED)).poster

test('a release TMDB does not know has the poster of the same work everywhere a poster shows', async () => {
  const fixture = useOriginal()
  addRelease(fixture)
  expect(await posterOf(fixture)).toContain(POSTER)
  const [tile] = await fixture.ok(filmTileMeta([RELEASE]), RECORDED)
  expect(tile?.poster).toContain(POSTER)
  const [card] = await fixture.ok(filmCards([RELEASE]), RECORDED)
  expect(card?.poster).toContain(POSTER)
  const covers = await fixture.ok(filmCovers({ films: [RELEASE] }), RECORDED)
  expect(covers[RELEASE]).toContain(POSTER)
})

test('it borrows the wide picture, and neither the synopsis nor the cast', async () => {
  const fixture = useOriginal()
  addRelease(fixture)
  const [details] = await fixture.ok(
    filmDetails({ films: [RELEASE] }),
    RECORDED,
  )
  expect(details?.backdrop).toContain('/vIlAfUnDo.jpg')
  expect(details?.cast).toEqual([])
  const card = await fixture.ok(filmCard({ film: RELEASE }), RECORDED)
  expect(card.synopsis).toBeNull()
  expect(card.attributions).toMatchObject([{ source: 'TMDB' }])
})

test.each<[string, Release]>([
  ['another title', { title: 'Vila Serena Dois' }],
  ['a film of the same title', { kind: 'film' }],
  ['another source work', { source: 'Q93368011' }],
  ['another studio', { studio: 'Q93368012' }],
  ['another language', { language: 'Q93368013' }],
  ['a remake, from after the original ended', { year: 2023 }],
])('a doubtful match shows no picture: %s', async (_name, changed) => {
  const fixture = useOriginal()
  addRelease(fixture, changed)
  expect(await posterOf(fixture)).toBeNull()
})

test('two candidates are a doubt, and show no picture', async () => {
  const fixture = useOriginal()
  addRelease(fixture)
  addRelease(fixture, { id: 'tt9336802', source: 'Q93368011' })
  expect(await posterOf(fixture)).toBeNull()
})

test('Continuar assistindo has the borrowed wide image once a page brought it', async () => {
  const { f, token } = await viewingFixture(useOriginal())
  addRelease(f)
  using db = new DatabaseSync(f.database)
  const add = db.prepare(
    "INSERT INTO episodios VALUES (?, ?, 1, ?, 'Parte', 2021, 45)",
  )
  add.run('tt9336811', RELEASE, 1)
  add.run('tt9336812', RELEASE, 2)
  const mark = { person: 'iara', show: RELEASE, episodes: ['tt9336811'] }
  await f.ok(markEpisodes(mark))
  const resumed = async () =>
    (await f.ok(tvShelves(token, 'iara'), RECORDED)).unfinished.find(
      (title) => title.id === RELEASE,
    )
  expect(await resumed()).not.toHaveProperty('backdrop')
  await f.ok(filmDetails({ films: [RELEASE] }), RECORDED)
  expect(await resumed()).toMatchObject({
    backdrop: expect.stringContaining('/vIlAfUnDo.jpg'),
    poster: expect.stringContaining(POSTER),
  })
})

test('a borrowed episode picture needs the same number and the same name', async () => {
  const fixture = useOriginal()
  addRelease(fixture)
  using db = new DatabaseSync(fixture.database)
  const add = (id: string, number: number, title: string) =>
    db
      .prepare('INSERT INTO episodios VALUES (?, ?, 2, ?, ?, 2021, 45)')
      .run(id, RELEASE, number, title)
  add('tt9336811', 1, 'O Inverno Chega!')
  add('tt9336812', 2, 'O inverno chega')
  const { episodes } = await fixture.ok(seasonPreviews(RELEASE, 2), RECORDED)
  expect(episodes).toMatchObject([
    {
      title: 'O Inverno Chega!',
      still: expect.stringContaining('/winter.jpg'),
    },
    { title: 'O inverno chega' },
  ])
  expect(episodes[0]).not.toHaveProperty('synopsis')
  expect(episodes[1]).not.toHaveProperty('still')
})

test('an episode cut differently shows no picture of another one', async () => {
  const fixture = useOriginal()
  addRelease(fixture)
  using db = new DatabaseSync(fixture.database)
  db.prepare(
    "INSERT INTO episodios VALUES ('tt9336811', ?, 2, 1, 'A Partida', 2021, 45)",
  ).run(RELEASE)
  const { episodes } = await fixture.ok(seasonPreviews(RELEASE, 2), RECORDED)
  expect(episodes).toMatchObject([{ title: 'A Partida' }])
  expect(episodes[0]).not.toHaveProperty('still')
})

test('with the episodes matched, each has the picture of its own, whatever its season, number and name', async () => {
  const fixture = useFixture()
  // Only the table says it is the same work.
  addRelease(fixture, { source: 'Q93368011' })
  using db = new DatabaseSync(fixture.database)
  const add = db.prepare(
    'INSERT INTO episodios VALUES (?, ?, ?, ?, ?, 2021, 45)',
  )
  add.run('tt9336811', RELEASE, 1, 5, 'A nova casa')
  add.run('tt9336812', RELEASE, 1, 6, 'A chegada')
  add.run('tt9336813', RELEASE, 2, 1, 'O inverno chega')
  pairTitles(fixture, ORIGINAL, RELEASE, { tt9336811: 'tt9050713' })
  const season = async (n: number) =>
    (await fixture.ok(seasonPreviews(RELEASE, n), RECORDED)).episodes
  const [matched, unmatched] = await season(1)
  expect(matched).toMatchObject({
    still: expect.stringContaining('/winter.jpg'),
  })
  expect(matched).not.toHaveProperty('synopsis')
  expect(unmatched).not.toHaveProperty('still')
  // Its number and its name are the original's, and it is not that episode.
  expect((await season(2))[0]).not.toHaveProperty('still')
  expect(await posterOf(fixture)).toContain(POSTER)
})

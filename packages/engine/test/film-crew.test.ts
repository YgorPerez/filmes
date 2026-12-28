// The main crew and the studios of the Ficha técnica (#3813): Wikidata's
// when it has any for a role, else TMDB's.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { filmDetails, releases, TMDB_ATTRIBUTION } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDED, recordingsCopy } from './sources/support.ts'

/** Wikidata has its direction, writing, cinematography, production, music
 * and studio. */
const FICHA_COMPLETA = 'tt9055801'
/** Wikidata has none. */
const FICHA_VAZIA = 'tt9055802'
const GUARDIOES = 'tt9200601'
/** Vila Serena, a Série de TV. */
const VILA_SERENA = 'tt9050701'

/** The recordings with `body` as the answer of `key`. */
const answering = (fixture: Fixture, key: string, body: object) => {
  const dir = recordingsCopy(fixture)
  writeFileSync(join(dir, 'tmdb', `${key}.json`), JSON.stringify(body))
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

const extras = (
  jobs: ReadonlyArray<readonly [id: number, name: string, job: string]>,
  studios: ReadonlyArray<string> = [],
) => ({
  keywords: { keywords: [] },
  credits: {
    cast: [],
    crew: jobs.map(([id, name, job]) => ({ id, name, job })),
  },
  production_companies: studios.map((name, n) => ({ id: n + 1, name })),
})

/** As a link to her page by TMDB's id (#3819). */
const credited = (id: number, name: string) => ({
  id: `tmdb-person-${id}`,
  name,
})
const studio = (id: number, name: string) => ({
  id: `tmdb-company-${id}`,
  name,
})

test('TMDB fills each empty role and the studios, and says so', async () => {
  const fixture = useFixture()
  const vars = answering(
    fixture,
    'extras-9055802',
    extras(
      [
        [1, 'Ana Luz', 'Director'],
        [1, 'Ana Luz', 'Screenplay'],
        [2, 'Beto Sá', 'Writer'],
        // The same person twice in one role.
        [2, 'Beto Sá', 'Screenplay'],
        [3, 'Célia Mar', 'Novel'],
        [4, 'Davi Rocha', 'Director of Photography'],
        [5, 'Elza Pio', 'Editor'],
        [6, 'Fábio Nunes', 'Original Music Composer'],
        [7, 'Gil Porto', 'Producer'],
        [8, 'Hugo Reis', 'Casting'],
        [9, 'Inês Vaz', 'Production Design'],
        [10, 'João Leal', 'Costume Design'],
        // Not one of the ten.
        [11, 'Lara Dias', 'Stunts'],
      ],
      ['Estúdio Azul', 'Estúdio Verde'],
    ),
  )

  const [details] = await fixture.ok(
    filmDetails({ films: [FICHA_VAZIA] }),
    vars,
  )

  expect(details!.crew).toEqual({
    director: [credited(1, 'Ana Luz')],
    writer: [credited(1, 'Ana Luz'), credited(2, 'Beto Sá')],
    originalAuthor: [credited(3, 'Célia Mar')],
    cinematography: [credited(4, 'Davi Rocha')],
    editor: [credited(5, 'Elza Pio')],
    music: [credited(6, 'Fábio Nunes')],
    producer: [credited(7, 'Gil Porto')],
    casting: [credited(8, 'Hugo Reis')],
    productionDesigner: [credited(9, 'Inês Vaz')],
    costumeDesigner: [credited(10, 'João Leal')],
  })
  expect(details!.studios).toEqual([
    studio(1, 'Estúdio Azul'),
    studio(2, 'Estúdio Verde'),
  ])
  expect(details!.attributions).toEqual([TMDB_ATTRIBUTION])
})

test('a role and the studios Wikidata has stay as they are', async () => {
  const fixture = useFixture()
  const [before] = await fixture.ok(filmDetails({ films: [FICHA_COMPLETA] }))
  const vars = answering(
    fixture,
    'extras-9055801',
    extras(
      [
        [1, 'Outra Pessoa', 'Director'],
        [1, 'Outra Pessoa', 'Producer'],
        [2, 'Elza Pio', 'Editor'],
      ],
      ['Outro Estúdio'],
    ),
  )

  const [details] = await fixture.ok(
    filmDetails({ films: [FICHA_COMPLETA] }),
    vars,
  )

  expect(before!.crew.director).toHaveLength(1)
  expect(before!.studios).toHaveLength(1)
  expect(details!.crew).toEqual({
    ...before!.crew,
    editor: [credited(2, 'Elza Pio')],
  })
  expect(details!.studios).toEqual(before!.studios)
  // Only the editor came from TMDB: that is enough for its notice.
  expect(before!.attributions).toEqual([])
  expect(details!.attributions).toEqual([TMDB_ATTRIBUTION])
})

test('a Título acrescentado has its crew and studios, not only the director', async () => {
  const fixture = useFixture()
  const vars = answering(
    fixture,
    'extras-64006',
    extras(
      [
        [1, 'Dana Whitfield', 'Director'],
        [2, 'Theo Marsh', 'Writer'],
        [3, 'Nora Lind', 'Editor'],
      ],
      ['Northlight'],
    ),
  )
  // The film joins the Catálogo when the Lançamentos are read.
  await fixture.ok(releases({}), vars)

  const [details] = await fixture.ok(filmDetails({ films: [GUARDIOES] }), vars)

  expect(details!.crew).toMatchObject({
    director: [credited(1, 'Dana Whitfield')],
    writer: [credited(2, 'Theo Marsh')],
    editor: [credited(3, 'Nora Lind')],
    casting: [],
  })
  expect(details!.studios).toEqual([studio(1, 'Northlight')])
})

/** Vila Serena's answer, with the crew of all its seasons. */
const wholeShow = {
  id: 9501,
  credits: {
    cast: [],
    // The latest season alone.
    crew: [{ id: 9, name: 'Só da Última', job: 'Director' }],
  },
  aggregate_credits: {
    crew: [
      {
        id: 1,
        name: 'Uma Vez',
        jobs: [{ job: 'Director', episode_count: 1 }],
      },
      {
        id: 2,
        name: 'Quase Sempre',
        jobs: [
          { job: 'Director', episode_count: 12 },
          { job: 'Writer', episode_count: 3 },
        ],
      },
    ],
  },
  production_companies: [{ id: 5, name: 'Maré Alta' }],
}

test('a Série de TV has the crew of all its seasons, who did the most episodes first', async () => {
  const fixture = useFixture()
  const vars = answering(fixture, 'extras-tv-9501', wholeShow)

  const [details] = await fixture.ok(
    filmDetails({ films: [VILA_SERENA] }),
    vars,
  )

  expect(details!.crew).toMatchObject({
    director: [credited(2, 'Quase Sempre'), credited(1, 'Uma Vez')],
    writer: [credited(2, 'Quase Sempre')],
  })
  expect(details!.studios).toEqual([studio(5, 'Maré Alta')])
})

test('a role filled by TMDB names the ten with the most episodes', async () => {
  const fixture = useFixture()
  const vars = answering(fixture, 'extras-tv-9501', {
    aggregate_credits: {
      crew: Array.from({ length: 30 }, (_, n) => ({
        id: n + 1,
        name: `Direção ${n + 1}`,
        jobs: [{ job: 'Director', episode_count: n + 1 }],
      })),
    },
  })

  const [details] = await fixture.ok(
    filmDetails({ films: [VILA_SERENA] }),
    vars,
  )

  const names = details!.crew.director.map(({ name }) => name)
  expect(names).toHaveLength(10)
  expect(names[0]).toBe('Direção 30')
  expect(names[9]).toBe('Direção 21')
})

test("a show's answer cached without the whole crew is asked again", async () => {
  const fixture = useFixture()
  const before = answering(fixture, 'extras-tv-9501', { id: 9501 })
  await fixture.ok(filmDetails({ films: [VILA_SERENA] }), before)
  const vars = answering(fixture, 'extras-tv-9501', wholeShow)

  const [details] = await fixture.ok(
    filmDetails({ films: [VILA_SERENA] }),
    vars,
  )

  expect(details!.studios).toEqual([studio(5, 'Maré Alta')])
})

test('prefetched extras from before the crew still give the rest of the Ficha', async () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  db.prepare('INSERT INTO tmdb_extras (filme_id, json) VALUES (?, ?)').run(
    FICHA_VAZIA,
    JSON.stringify({
      cast: [
        { tmdbId: 1, name: 'Lia Cruz', character: 'Eva', photo: '/lia.jpg' },
      ],
      certificationBr: '12',
      backdrop: null,
      alternativeTitlesBr: [],
    }),
  )

  const [details] = await fixture.ok(filmDetails({ films: [FICHA_VAZIA] }))

  expect(details).toMatchObject({
    cast: [{ name: 'Lia Cruz' }],
    ageRating: '12',
    crew: { director: [], casting: [] },
    studios: [],
  })
})

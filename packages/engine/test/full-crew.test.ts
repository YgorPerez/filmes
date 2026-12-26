// "Ver toda a equipe" (#3814): everyone TMDB credits on a title, one row a
// person, linked to the Catálogo by her ids and never by her name.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { fullCrew, TMDB_ATTRIBUTION } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDED, recordingsCopy } from './sources/support.ts'

/** Directed by Irene Faria (Q9055801), written by Paulo Sena (Q9055802);
 * Bruna Leal (Q9055809, nm9055809) is in its cast. */
const FICHA_COMPLETA = 'tt9055801'
/** Vila Serena, a Série de TV. */
const VILA_SERENA = 'tt9050701'

type Answers = Readonly<Record<string, object>>

/** The recordings with these answers over them. */
const answering = (fixture: Fixture, answers: Answers) => {
  const dir = recordingsCopy(fixture)
  for (const [key, body] of Object.entries(answers))
    writeFileSync(join(dir, 'tmdb', `${key}.json`), JSON.stringify(body))
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

const credit = (
  id: number,
  name: string,
  department: string,
  job: string,
  photo: string | null = null,
) => ({ id, name, department, job, profile_path: photo })

const film = (...crew: ReturnType<typeof credit>[]) => ({
  keywords: { keywords: [] },
  credits: { cast: [], crew },
})

/** TMDB's answer when it knows someone's id: hers there is `id`. */
const found = (id: number) => ({ person_results: [{ id }] })

test('one row a person with all her roles, under the first of her departments', async () => {
  const fixture = useFixture()
  const vars = answering(fixture, {
    'extras-9055801': film(
      credit(5, 'Lara Dias', 'Crew', 'Stunts'),
      credit(3, 'Elza Pio', 'Editing', 'Editor', '/elza.jpg'),
      credit(1, 'Ana Luz', 'Production', 'Producer', '/ana.jpg'),
      credit(1, 'Ana Luz', 'Writing', 'Screenplay', '/ana.jpg'),
      credit(1, 'Ana Luz', 'Directing', 'Director', '/ana.jpg'),
      credit(1, 'Ana Luz', 'Directing', 'Director', '/ana.jpg'),
      credit(4, 'Beto Sá', 'Directing', 'Script Supervisor'),
      credit(6, 'Rui Vale', 'Something New', 'Drone Pilot'),
    ),
  })

  expect(await fixture.ok(fullCrew({ film: FICHA_COMPLETA }), vars)).toEqual({
    film: FICHA_COMPLETA,
    departments: [
      {
        department: 'directing',
        people: [
          {
            tmdbId: 1,
            id: null,
            name: 'Ana Luz',
            photo: 'https://image.tmdb.org/t/p/w185/ana.jpg',
            jobs: ['Director', 'Screenplay', 'Producer'],
          },
          {
            tmdbId: 4,
            id: null,
            name: 'Beto Sá',
            photo: null,
            jobs: ['Script Supervisor'],
          },
        ],
      },
      {
        department: 'editing',
        people: [
          {
            tmdbId: 3,
            id: null,
            name: 'Elza Pio',
            photo: 'https://image.tmdb.org/t/p/w185/elza.jpg',
            jobs: ['Editor'],
          },
        ],
      },
      {
        department: 'crew',
        people: [
          {
            tmdbId: 5,
            id: null,
            name: 'Lara Dias',
            photo: null,
            jobs: ['Stunts'],
          },
          {
            tmdbId: 6,
            id: null,
            name: 'Rui Vale',
            photo: null,
            jobs: ['Drone Pilot'],
          },
        ],
      },
    ],
    attributions: [TMDB_ATTRIBUTION],
  })
})

test('a person the Catálogo has on the title is linked by her ids, whatever TMDB calls her', async () => {
  const fixture = useFixture()
  const vars = answering(fixture, {
    'extras-9055801': film(
      // The director, under another name.
      credit(11, 'I. Faria Lima', 'Directing', 'Director'),
      // Someone else with the writer's name, and the writer.
      credit(12, 'Paulo Sena', 'Sound', 'Foley Artist'),
      credit(13, 'Paulo Sena', 'Writing', 'Screenplay'),
      // Of the cast, found by her IMDb id.
      credit(14, 'Bruna Leal', 'Production', 'Producer'),
      // TMDB does not say who Joana Brito is on Wikidata.
      credit(15, 'Joana Brito', 'Sound', 'Original Music Composer'),
    ),
    'find-Q9055801-pt-BR': found(11),
    'find-Q9055802-pt-BR': found(13),
    'find-nm9055809-pt-BR': found(14),
  })

  const { departments } = await fixture.ok(
    fullCrew({ film: FICHA_COMPLETA }),
    vars,
  )

  const linked = departments.flatMap(({ people }) =>
    people.map(({ tmdbId, id, name }) => [tmdbId, id, name]),
  )
  expect(linked).toEqual([
    // The Catálogo's name, as on her page.
    [11, 'Q9055801', 'Irene Faria'],
    [13, 'Q9055802', 'Paulo Sena'],
    [14, 'Q9055809', 'Bruna Leal'],
    [15, null, 'Joana Brito'],
    [12, null, 'Paulo Sena'],
  ])
})

test('a Série de TV has the crew of all its seasons, who did the most episodes first', async () => {
  const fixture = useFixture()
  const person = (
    id: number,
    name: string,
    department: string,
    ...jobs: [job: string, episodes: number][]
  ) => ({
    id,
    name,
    department,
    profile_path: null,
    jobs: jobs.map(([job, episode_count]) => ({ job, episode_count })),
  })
  const vars = answering(fixture, {
    'extras-tv-9501': {
      credits: { crew: [credit(9, 'Só da Última', 'Directing', 'Director')] },
      aggregate_credits: {
        crew: [
          person(1, 'Uma Vez', 'Directing', ['Director', 1]),
          person(2, 'Quase Sempre', 'Writing', ['Writer', 3]),
          person(2, 'Quase Sempre', 'Directing', ['Director', 12]),
          person(3, 'Do Som', 'Sound', ['Sound Mixer', 2], ['Foley Artist', 9]),
        ],
      },
    },
  })

  const { departments } = await fixture.ok(
    fullCrew({ film: VILA_SERENA }),
    vars,
  )

  expect(
    departments.map(({ department, people }) => [
      department,
      people.map(({ name, jobs }) => [name, ...jobs]),
    ]),
  ).toEqual([
    [
      'directing',
      [
        ['Quase Sempre', 'Director', 'Writer'],
        ['Uma Vez', 'Director'],
      ],
    ],
    ['sound', [['Do Som', 'Foley Artist', 'Sound Mixer']]],
  ])
})

test('nobody without an answer of TMDB, and an id out of the Catálogo is refused', async () => {
  const fixture = useFixture()
  expect(await fixture.ok(fullCrew({ film: FICHA_COMPLETA }))).toEqual({
    film: FICHA_COMPLETA,
    departments: [],
    attributions: [],
  })
  const refused = await fixture.run(fullCrew({ film: 'tt0000000' }))
  expect(refused).toMatchObject({
    output: { error: { code: 'unknown_target' } },
  })
})

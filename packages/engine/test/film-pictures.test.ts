// The faces, the logos and the flags of the Ficha técnica (#4524): TMDB's
// photo of a person and logo of a studio, and the code of a country, beside
// the names the Ficha already had.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { filmDetails } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { useTmdb, wikidataSays } from './tmdb-support.ts'

/** Wikidata has its direction (Q9055801), its writing (Q9055802), its music
 * (Q9055805) and its studio (Q9055807). */
const WHOLE = 'tt9055801'
/** Wikidata has none of it. */
const EMPTY = 'tt9055802'

const PEOPLE = 'https://image.tmdb.org/t/p/w185'
const LOGOS = 'https://image.tmdb.org/t/p/w300'

const answer = {
  keywords: { keywords: [] },
  credits: {
    cast: [],
    crew: [
      { id: 1, name: 'Ana Luz', job: 'Director', profile_path: '/ana.jpg' },
      { id: 1, name: 'Ana Luz', job: 'Screenplay', profile_path: '/ana.jpg' },
      { id: 2, name: 'Beto Sá', job: 'Original Music Composer' },
      { id: 3, name: 'Lara Dias', job: 'Stunts', profile_path: '/lara.jpg' },
    ],
  },
  production_companies: [
    { id: 1, name: 'Estúdio Azul', logo_path: '/azul.svg' },
    { id: 2, name: 'Estúdio Verde', logo_path: '/verde.png' },
    { id: 3, name: 'Estúdio Cru', logo_path: null },
  ],
}

test('whom TMDB fills in has her photo, and a studio its logo, by the id of her page', async () => {
  const tmdb = useTmdb({ 'extras-9055802': answer })

  const [details] = await tmdb.ok(filmDetails({ films: [EMPTY] }))

  expect(details!.pictures).toEqual({
    people: { 'tmdb-person-1': `${PEOPLE}/ana.jpg` },
    // A person and a studio may have one number: each has its own.
    studios: {
      // Android draws no SVG, and TMDB gives it as a PNG.
      'tmdb-company-1': `${LOGOS}/azul.png`,
      'tmdb-company-2': `${LOGOS}/verde.png`,
    },
  })
})

test("Wikidata's people and studios have TMDB's pictures by its number, never by the name", async () => {
  const tmdb = useTmdb({
    'extras-9055801': {
      ...answer,
      credits: {
        cast: [],
        crew: [
          ...answer.credits.crew,
          // The name of the film's composer on Wikidata, and no number.
          {
            id: 9,
            name: 'Joana Brito',
            job: 'Original Music Composer',
            profile_path: '/other.jpg',
          },
        ],
      },
    },
  })
  await wikidataSays(tmdb, 'person,1,Q9055801', 'company,2,Q9055807')

  const [details] = await tmdb.ok(filmDetails({ films: [WHOLE] }))

  expect(details!.crew.director).toEqual([
    { id: 'Q9055801', name: expect.any(String) },
  ])
  expect(details!.pictures).toEqual({
    people: { Q9055801: `${PEOPLE}/ana.jpg` },
    studios: { Q9055807: `${LOGOS}/verde.png` },
  })
  expect(details!.attributions).toHaveLength(1)
})

test('a Ficha with no picture says nothing of them', async () => {
  const [details] = await useFixture().ok(filmDetails({ films: [WHOLE] }))

  expect(details).not.toHaveProperty('pictures')
})

test('a country has the code its flag is found by, and one nobody explains has none', async () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  const country = (id: string, name: string) => {
    db.prepare('INSERT INTO entidades (id, rotulo) VALUES (?, ?)').run(id, name)
    db.prepare(
      `INSERT INTO arestas (fato_id, filme_id, predicado, entidade_id, fonte, data)
       VALUES (?, ?, 'pais', ?, 'Wikidata', '2026-11-20')`,
    ).run(`test-${id}`, EMPTY, id)
  }
  country('Q155', 'Brasil')
  country('Q15180', 'União Soviética')
  country('Q55', 'Países Baixos')
  country('Q713750', 'Alemanha Ocidental')
  country('Q7318', 'Alemanha Nazi')

  const [details] = await fixture.ok(filmDetails({ films: [EMPTY] }))

  expect(details!.countries).toEqual([
    { id: 'Q7318', name: 'Alemanha Nazi' },
    { id: 'Q713750', name: 'Alemanha Ocidental', code: 'XWG' },
    { id: 'Q155', name: 'Brasil', code: 'BR' },
    { id: 'Q55', name: 'Países Baixos', code: 'NL' },
    { id: 'Q15180', name: 'União Soviética', code: 'SUHH' },
  ])
})

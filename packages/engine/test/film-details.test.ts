// The Ficha técnica (#558): what the Catálogo knows of a film beyond its
// card, read from the rebuilt SQLite only.
import { expect, test } from 'vite-plus/test'
import { filmDetails } from '../src/index.ts'
import { useFixture } from './fixture.ts'

test('a film with crew, country, language and a ClassInd row comes out with each', async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(filmDetails({ films: ['tt9055801'] }))

  expect(details).toEqual({
    id: 'tt9055801',
    runtime: '1h44',
    countries: [{ id: 'Q9055806', name: 'Terra Firme' }],
    originalLanguages: [
      { id: 'Q1860', name: 'inglês' },
      { id: 'Q5146', name: 'português' },
    ],
    studios: [{ id: 'Q9055807', name: 'Estúdio Aurora' }],
    distributors: [{ id: 'Q9055808', name: 'Distribuidora Farol' }],
    crew: {
      director: [{ id: 'Q9055801', name: 'Irene Faria' }],
      writer: [{ id: 'Q9055802', name: 'Paulo Sena' }],
      // The Portuguese label wins over the entity's.
      cinematography: [{ id: 'Q9055803', name: 'Lúcia Mendes' }],
      // No Portuguese label: the English one.
      producer: [{ id: 'Q9055804', name: 'Mark Ellis' }],
      music: [{ id: 'Q9055805', name: 'Joana Brito' }],
    },
    // The IMDb's top 3 in billing order (the second has no Wikidata item),
    // then the other cast edges by name.
    cast: [
      { id: 'Q9055811', name: 'Zeca Prates', photo: null, character: null },
      { id: 'Q9055809', name: 'Bruna Leal', photo: null, character: null },
      { id: 'Q9055810', name: 'Ana Torres', photo: null, character: null },
      { id: 'Q9055812', name: 'Carlos Dias', photo: null, character: null },
    ],
    // ClassInd only, never the MPA's R.
    ageRating: '14',
    tags: [],
    backdrop: null,
  })
})

test('a film with nothing comes out with empty lists and nulls, in the order asked', async () => {
  const fixture = useFixture()

  const details = await fixture.ok(
    filmDetails({ films: ['tt9055802', 'tt9055801'] }),
  )

  expect(details.map((d) => d.id)).toEqual(['tt9055802', 'tt9055801'])
  expect(details[0]).toEqual({
    id: 'tt9055802',
    runtime: null,
    countries: [],
    originalLanguages: [],
    studios: [],
    distributors: [],
    crew: {
      director: [],
      writer: [],
      cinematography: [],
      producer: [],
      music: [],
    },
    cast: [],
    ageRating: null,
    tags: [],
    backdrop: null,
  })
})

test('an id out of the Catálogo fails unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    filmDetails({ films: ['tt9055801', 'tt0000000'] }),
  )

  expect(outcome.exitCode).toBe(1)
  expect(outcome.output).toEqual({
    error: {
      code: 'unknown_target',
      message: 'tt0000000 não está no Catálogo',
    },
  })
})

// A Ficha técnica as the engine's `filmDetails` gives it (#558), for the
// stories and the tests: one with everything, one with nothing known.
import type { FilmDetails } from '@filmes/engine'
import photo from './fixture-posters/tt9000101.svg?url'

const crew = (id: string, name: string) => ({ id, name })

export const FULL_DETAILS: FilmDetails = {
  id: 'tt0000001',
  runtime: '1h44',
  countries: [crew('Q155', 'Brasil'), crew('Q142', 'França')],
  originalLanguages: [crew('Q750553', 'português brasileiro')],
  studios: [crew('Q900001', 'Estúdio Farol')],
  distributors: [crew('Q900002', 'Distribuidora Areia')],
  crew: {
    director: [crew('Q900010', 'Helena Prado')],
    writer: [crew('Q900010', 'Helena Prado'), crew('Q900011', 'Tomás Lira')],
    cinematography: [crew('Q900012', 'Rui Saldanha')],
    producer: [crew('Q900013', 'Marta Cais')],
    music: [crew('Q900014', 'Joana Vento')],
  },
  cast: [
    {
      id: 'Q900020',
      name: 'Ana Ribeira',
      photo,
      character: 'Clara',
    },
    {
      id: 'Q900021',
      name: 'Bruno Seixas',
      photo: null,
      character: 'Pedro',
    },
    { id: 'Q900022', name: 'Celso Duna', photo: null, character: null },
    { id: 'Q900023', name: 'Dora Maré', photo: null, character: 'Dona Lúcia' },
  ],
  ageRating: '14',
  ageRatingSource: 'Wikidata',
  tags: [
    { tag: 'beach', label: 'praia' },
    { tag: 'friendship', label: 'amizade' },
    { tag: 'melancholic', label: 'melancólico' },
  ],
  backdrop: null,
  attributions: [],
}

export const EMPTY_DETAILS: FilmDetails = {
  id: 'tt0000002',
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
  ageRatingSource: null,
  tags: [],
  backdrop: null,
  attributions: [],
}

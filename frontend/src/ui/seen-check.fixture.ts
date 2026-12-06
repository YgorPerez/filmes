// Quem já viu? for the stories and tests (#543): the fixture's films, with
// and without covers.
import type { SeenCheckPerson } from '@filmes/engine'
import farol from './fixture-posters/tt9000101.svg?url'

const film = (
  id: string,
  title: string,
  year: number | null,
  poster: string | null = null,
) => ({ id, title, year, poster })

export const TEO: SeenCheckPerson = {
  person: 'teo',
  name: 'Teo',
  films: [
    film('tt9000101', 'O Farol de Areia', 2012, farol),
    film('tt9000103', 'Cidade de Vidro', 2018),
    film('tt9000102', 'Maré Baixa', 2015),
    film('tt9000201', 'Ponte Aérea', 2016),
    film('tt9000105', 'Sem Ano', null),
  ],
}

export const IARA: SeenCheckPerson = {
  person: 'iara',
  name: 'Iara',
  films: TEO.films.slice(0, 3),
}

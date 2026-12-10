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
  sagas: [],
}

export const IARA: SeenCheckPerson = {
  person: 'iara',
  name: 'Iara',
  films: TEO.films.slice(0, 3),
  sagas: [],
}

/** Two films of the Trilogia do Cais in Rosa's grid, folded into its
 * saga (#1491); she saw the second one already. */
export const ROSA: SeenCheckPerson = {
  person: 'rosa',
  name: 'Rosa',
  films: [
    film('tt9000101', 'O Farol de Areia', 2012, farol),
    film('tt9016501', 'Cais', 2001),
    film('tt9000103', 'Cidade de Vidro', 2018),
    film('tt9016504', 'Cais 4', 2010),
  ],
  sagas: [
    {
      id: 'Q9016501',
      label: 'Trilogia do Cais',
      listed: ['tt9016501', 'tt9016504'],
      films: [
        { id: 'tt9016501', title: 'Cais', year: 2001, seen: false },
        { id: 'tt9016502', title: 'Cais 2', year: 2004, seen: true },
        { id: 'tt9016503', title: 'Cais 3', year: 2007, seen: false },
        { id: 'tt9016504', title: 'Cais 4', year: 2010, seen: false },
      ],
    },
  ],
}

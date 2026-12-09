// The Prateleiras the stories show (#654): the fixture's films, some with
// a poster and some with the title on the tape.
import type { HomeShelves, ShelfFilm } from '#/platform/shelves'
import farol from './fixture-posters/tt9000101.svg?url'
import milagres from './fixture-posters/tt9000601.svg?url'
import deserto from './fixture-posters/tt9000701.svg?url'

const film = (
  id: string,
  title: string,
  year: number,
  poster: string | null = null,
  predicted: number | null = null,
): ShelfFilm => ({ id, title, year, poster, predicted })

const FOR_YOU = [
  film('tt9000601', 'Pequenos Milagres', 2019, milagres, 8.6),
  film('tt9000104', 'As Horas Lentas', 2021, null, 8.2),
  film('tt9000101', 'O Farol de Areia', 2012, farol, 7.9),
  film('tt9000403', 'A Volta do Mar', 2016),
  film('tt9000701', 'Deserto Branco', 2015, deserto),
  film('tt9000202', 'O Último Bonde', 2019),
  film('tt9000402', 'Inverno em Lisboa', 2011),
  film('tt9000301', 'Jardim Suspenso', 2017),
]

export const SHELVES_DATA: HomeShelves = {
  hidden: false,
  shelves: [
    { key: 'for_you', title: 'Para você', films: FOR_YOU },
    {
      key: 'mood',
      title: 'Leve',
      films: [
        film('tt9000501', 'Barulho', 2013),
        FOR_YOU[0]!,
        film('tt9000203', 'Noite de Estreia', 2022),
      ],
    },
    {
      // The engine ranks her watchlist on its own: it opens on the films
      // "Para você" opens on, and the page moves them to the end (#1228).
      key: 'watchlist',
      title: 'Da sua lista',
      films: [
        FOR_YOU[0]!,
        FOR_YOU[1]!,
        film('tt9000303', 'Rio Abaixo', 2014),
        film('tt9000102', 'Maré Baixa', 2015),
      ],
    },
    {
      key: 'bet',
      title: 'Aposta',
      films: [film('tt9000302', 'Vento Norte', 2020)],
    },
  ],
}

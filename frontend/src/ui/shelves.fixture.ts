// The Prateleiras the stories show (#654): the fixture's films, some with
// a poster and some with the title on the tape. Para você keeps 60 films:
// `loadShelf` gives the ones past its first page, 12 at a time (#1479).
import type {
  HomeShelves,
  ShelfFilm,
  ShelfPageView,
  ShelfView,
} from '#/platform/shelves'
import farol from './fixture-posters/tt9000101.svg?url'
import milagres from './fixture-posters/tt9000601.svg?url'
import deserto from './fixture-posters/tt9000701.svg?url'

const film = (
  id: string,
  title: string,
  year: number,
  poster: string | null = null,
  predicted: number | null = null,
): ShelfFilm => ({
  id,
  title,
  year,
  poster,
  predicted,
  // How sure, from a prediction's place: the higher ones here are surer.
  confidence: predicted === null ? null : predicted >= 8 ? 0.9 : 0.7,
})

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
    {
      key: 'for_you',
      title: 'Para você',
      slug: 'para-voce',
      total: 60,
      films: FOR_YOU,
    },
    {
      key: 'mood',
      title: 'Leve',
      slug: 'leve',
      total: 3,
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
      slug: 'da-sua-lista',
      total: 4,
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
      slug: 'aposta',
      total: 1,
      films: [film('tt9000302', 'Vento Norte', 2020)],
    },
  ],
}

/** Para você's films past the ones on the home: made-up titles. */
const MORE = Array.from({ length: 60 - FOR_YOU.length }, (_, i) =>
  film(`tt95${String(i).padStart(5, '0')}`, `Filme ${i + 9}`, 2000 + (i % 24)),
)

/** Every film of Para você, in its order. */
export const FOR_YOU_ALL: ReadonlyArray<ShelfFilm> = [...FOR_YOU, ...MORE]

/** A page of Para você from `cursor`, as the engine serves it. */
export const shelfPageOf = (
  cursor: number,
  size: number,
  shelf: ShelfView = SHELVES_DATA.shelves[0]!,
): ShelfPageView => {
  const end = cursor + size
  return {
    key: shelf.key,
    title: shelf.title,
    slug: shelf.slug,
    total: FOR_YOU_ALL.length,
    films: FOR_YOU_ALL.slice(cursor, end),
    next: end < FOR_YOU_ALL.length ? end : null,
  }
}

/** The home's loader in the stories: Para você's pages, 12 at a time. */
export const loadShelf = (slug: string, cursor: number) =>
  Promise.resolve(slug === 'para-voce' ? shelfPageOf(cursor, 12) : null)

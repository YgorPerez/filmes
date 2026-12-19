import {
  browseCatalog,
  type Engine,
  genreInPortuguese,
  type Outcome,
  releases,
} from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { titleCards, type CardSource } from './title-cards'
import { galleryHref } from '#/content/gallery-search'
import { releasesHref, ROW_PAGE } from '#/content/paths'

/** A film of a row, as Hoje draws a shelf's (`ShelfFilm`): the title
 * card's view model (#2151) with nobody's Nota prevista nor Já vi. */
type RowFilm = TitleCard

/** A row, as Hoje draws a shelf (`ShelfView`). */
type Row = {
  readonly key: 'cinema' | 'genre'
  readonly title: string
  readonly slug: string
  readonly href: string
  readonly total: number
  readonly films: ReadonlyArray<RowFilm>
}

/** Hoje's rows for a visitor, as `Shelves` draws them (`HomeShelves`). */
type VisitorShelves = {
  readonly hidden: false
  readonly shelves: ReadonlyArray<Row>
}

/** What says why the engine refused a read (`logEngineError`). */
type Log = (outcome: Exclude<Outcome<never>, { exitCode: 0 }>) => void

// Hoje for a visitor (#2063, map #2059): no taste, so no Prateleira of hers, but Nos cinemas and the Catálogo's most
// voted films of a few genres, each row as Hoje draws a shelf (`ShelfView`), its "Ver todos" on Lançamentos or on
// Explorar with the genre. Nothing of a Pessoa: no viewer, no Nota prevista. The same for every visitor, so it is kept
// 10 minutes (`appVisitorHome`). Server only.

/** The genres of the rows, in the order they show, as `generos_imdb` names
 * them. A genre with no film is left out. */
const VISITOR_GENRES = [
  'Comedy',
  'Drama',
  'Action',
  'Thriller',
  'Romance',
  'Horror',
  'Sci-Fi',
  'Animation',
] as const

const valueOf =
  (log: Log) =>
  <A>(outcome: Outcome<A>): A | null => {
    if (outcome.exitCode === 0) return outcome.output
    log(outcome)
    return null
  }

/** A row before its cards: its films, in order, with what the row read of
 * each (`CardSource`). */
type RowIds = Omit<Row, 'films'> & { readonly films: readonly CardSource[] }

const yearOf = (date: string) => Number(date.slice(0, 4)) || null

/** Nos cinemas: the films in cinemas now that the Catálogo has, by TMDB's
 * popularity; null when the engine refused. */
async function cinemaRow(engine: Engine, log: Log): Promise<RowIds | null> {
  const listed = valueOf(log)(
    await engine.run(releases({ where: ['cinema'], sort: 'popularity' })),
  )
  if (listed === null) return null
  const films = listed.items.flatMap((item): CardSource[] =>
    item.filmId === null
      ? []
      : [
          {
            id: item.filmId,
            known: {
              kind: 'film',
              title: item.title,
              year: yearOf(item.date),
              imdbRating: null,
            },
          },
        ],
  )
  return {
    key: 'cinema',
    title: 'Nos cinemas',
    slug: 'nos-cinemas',
    href: releasesHref({ onde: 'cinema' }),
    total: films.length,
    films: films.slice(0, ROW_PAGE),
  }
}

/** The most voted films of `genre` in the Catálogo. */
async function genreRow(
  engine: Engine,
  log: Log,
  genre: string,
): Promise<RowIds | null> {
  const page = valueOf(log)(
    await engine.run(
      browseCatalog({ genres: [genre], sort: 'votes', limit: ROW_PAGE }),
    ),
  )
  if (page === null) return null
  return {
    key: 'genre',
    title: genreInPortuguese(genre),
    slug: genre,
    href: galleryHref({ genero: genre }),
    total: page.total,
    films: page.films.map((film) => ({
      id: film.id,
      known: {
        kind: 'film',
        title: film.title,
        year: film.year,
        imdbRating: film.rating,
      },
    })),
  }
}

/** Hoje's rows for a visitor: Nos cinemas, then the genres'. A row with
 * no film, or that the engine refused, is left out. */
export async function visitorHome(
  engine: Engine,
  log: Log,
): Promise<VisitorShelves> {
  const listed = await Promise.all([
    cinemaRow(engine, log),
    ...VISITOR_GENRES.map((genre) => genreRow(engine, log, genre)),
  ])
  const titles = [
    ...new Map(
      listed.flatMap((row) => row?.films ?? []).map((f) => [f.id, f]),
    ).values(),
  ]
  const cards =
    titles.length === 0 ? [] : await titleCards(engine, null, titles, log)
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  const rows = listed.map(
    (row): Row | null =>
      row && {
        ...row,
        films: row.films.flatMap(({ id }) => cardOf.get(id) ?? []),
      },
  )
  return {
    hidden: false,
    shelves: rows.filter(
      (row): row is Row => row !== null && row.films.length > 0,
    ),
  }
}

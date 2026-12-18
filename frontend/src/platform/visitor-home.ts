import {
  browseCatalog,
  type Engine,
  filmCovers,
  genreInPortuguese,
  type Outcome,
  releases,
} from '@filmes/engine'
import { galleryHref } from '#/content/gallery-search'
import { releasesHref, ROW_PAGE } from '#/content/paths'
import { appEngine, logEngineError } from './engine'
import { visitorCache } from './open-page'

/** A film of a row, as Hoje draws a shelf's (`ShelfFilm`): nobody's Nota
 * prevista. */
type RowFilm = {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly poster: string | null
  readonly predicted: null
  readonly confidence: null
}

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

const yearOf = (date: string) => Number(date.slice(0, 4)) || null

/** Nos cinemas: the films in cinemas now that the Catálogo has, by TMDB's
 * popularity; null when the engine refused. */
async function cinemaRow(engine: Engine, log: Log): Promise<Row | null> {
  const listed = valueOf(log)(
    await engine.run(releases({ where: ['cinema'], sort: 'popularity' })),
  )
  if (listed === null) return null
  const films = listed.items.flatMap((item): RowFilm[] =>
    item.filmId === null
      ? []
      : [
          {
            id: item.filmId,
            title: item.title,
            year: yearOf(item.date),
            poster: item.poster,
            predicted: null,
            confidence: null,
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

/** The most voted films of `genre` in the Catálogo, with no poster yet. */
async function genreRow(
  engine: Engine,
  log: Log,
  genre: string,
): Promise<Row | null> {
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
      title: film.title,
      year: film.year,
      poster: null,
      predicted: null,
      confidence: null,
    })),
  }
}

/** Hoje's rows for a visitor: Nos cinemas, then the genres'. A row with
 * no film, or that the engine refused, is left out. */
export async function visitorHome(
  engine: Engine,
  log: Log,
): Promise<VisitorShelves> {
  const [cinema, ...genres] = await Promise.all([
    cinemaRow(engine, log),
    ...VISITOR_GENRES.map((genre) => genreRow(engine, log, genre)),
  ])
  const ids = [
    ...new Set(genres.flatMap((row) => row?.films.map((f) => f.id) ?? [])),
  ]
  const covers =
    ids.length === 0
      ? {}
      : (valueOf(log)(await engine.run(filmCovers({ films: ids }))) ?? {})
  const rows = [
    cinema,
    ...genres.map(
      (row) =>
        row && {
          ...row,
          films: row.films.map((f) => ({ ...f, poster: covers[f.id] ?? null })),
        },
    ),
  ]
  return {
    hidden: false,
    shelves: rows.filter(
      (row): row is Row => row !== null && row.films.length > 0,
    ),
  }
}

/** Hoje's rows as visitors read them (#2063), kept 10 minutes. */
const visitorHomes = visitorCache<Awaited<ReturnType<typeof visitorHome>>>()

/** Hoje's rows for a visitor in the app: Nos cinemas and the genres'. */
export const appVisitorHome = () =>
  visitorHomes.read('home', () => visitorHome(appEngine(), logEngineError))

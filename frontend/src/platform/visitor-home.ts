import { setTimeout as sleep } from 'node:timers/promises'
import {
  browseCatalog,
  type Engine,
  filmDetails,
  genreInPortuguese,
  openingShows,
  type Outcome,
  releases,
} from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { spoiledOnFailure, visitorCache } from './open-page'
import { titleCards, type CardSource } from './title-cards'
import { galleryHref } from '#/content/gallery-search'
import { releasesHref, ROW_PAGE } from '#/content/paths'

/** A film of a row, as Hoje draws a shelf's (`ShelfFilm`): the title
 * card's view model (#2151) with nobody's Nota prevista nor Já vi. */
type RowFilm = TitleCard

/** A row, as Hoje draws a shelf (`ShelfView`). */
type Row = {
  readonly key: 'cinema' | 'openings' | 'genre'
  readonly title: string
  readonly slug: string
  readonly href: string
  readonly total: number
  readonly films: ReadonlyArray<RowFilm>
}

/** The film whose art a visitor's Hoje opens on. */
export type VisitorHero = {
  readonly id: string
  readonly title: string
  readonly year?: number | null
  readonly backdrop: string
}

/** Hoje for a visitor: the art it opens on, null with none, and its rows,
 * as `Shelves` draws them (`HomeShelves`). */
export type VisitorHomeData = {
  readonly hero: VisitorHero | null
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
type RowIds = Omit<Row, 'films'> & {
  readonly films: readonly (CardSource & { readonly newSeason?: number })[]
}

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

/** Estreias de séries (#4087): the shows and the new seasons that open now or
 * soon, the ones everyone gets; null when the engine refused. */
async function openingsRow(engine: Engine, log: Log): Promise<RowIds | null> {
  const shows = valueOf(log)(await engine.run(openingShows()))
  if (shows === null) return null
  return {
    key: 'openings',
    title: 'Estreias de séries',
    slug: 'estreias',
    href: releasesHref({ tipo: 'serie' }),
    total: shows.length,
    films: shows.slice(0, ROW_PAGE).map((show) => ({
      id: show.filmId,
      newSeason: show.season,
      known: {
        kind: 'show',
        title: show.title,
        year: show.season === undefined ? yearOf(show.date) : null,
        imdbRating: null,
      },
    })),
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

/** How many films of a row may give the page its art, by the row's place:
 * Nos cinemas' first, then the first of two genres. */
const HERO_CANDIDATES = [4, 1, 1]

/** What the art needs of each film's Ficha. */
type Fichas = ReadonlyArray<{ readonly backdrop: string | null }> | null

/** Reads the Fichas of the films in `key`, or gives up with null. */
type ReadArt = (key: string, read: () => Promise<Fichas>) => Promise<Fichas>

/** The first film of the rows with a backdrop (#2989); null when none has
 * one, or the engine refused. */
async function heroOf(
  engine: Engine,
  log: Log,
  rows: readonly Row[],
  readArt: ReadArt,
): Promise<VisitorHero | null> {
  // Nos cinemas may be missing: the genres keep their places after it. The
  // shows that open give no art.
  const genres = rows.filter((row) => row.key === 'genre')
  const cinema = rows.find((row) => row.key === 'cinema')
  const ordered = [{ films: cinema?.films ?? [] }, ...genres]
  const films = HERO_CANDIDATES.flatMap(
    (count, place) => ordered[place]?.films.slice(0, count) ?? [],
  )
  if (films.length === 0) return null
  const ids = films.map((film) => film.id)
  const fichas = await readArt(ids.join(), async () =>
    valueOf(log)(await engine.run(filmDetails({ films: ids }))),
  )
  const at = fichas?.findIndex((ficha) => ficha.backdrop !== null) ?? -1
  const film = films[at]
  const backdrop = fichas?.[at]?.backdrop
  if (!film || !backdrop) return null
  return { id: film.id, title: film.title, year: film.year, backdrop }
}

/** Hoje for a visitor: its art, then Nos cinemas and the genres'. A row
 * with no film, or that the engine refused, is left out. */
export async function visitorHome(
  engine: Engine,
  log: Log,
  readArt: ReadArt = (_, read) => read(),
): Promise<VisitorHomeData> {
  const listed = await Promise.all([
    cinemaRow(engine, log),
    openingsRow(engine, log),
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
  const shelves = listed
    .map(
      (row): Row | null =>
        row && {
          ...row,
          films: row.films.flatMap(({ id, newSeason }) => {
            const card = cardOf.get(id)
            if (!card) return []
            return [newSeason === undefined ? card : { ...card, newSeason }]
          }),
        },
    )
    .filter((row): row is Row => row !== null && row.films.length > 0)
  return { hero: await heroOf(engine, log, shelves, readArt), shelves }
}

/** How long the page waits for its art. A Ficha the cache lacks asks TMDB,
 * which may take 10 s a try. */
const ART_WAIT_MS = 300

/** Hoje for visitors as the app serves it: kept 10 minutes. Art that is late
 * (`late` settles first) leaves the page with none, and that page is not
 * kept. Its one read goes on, shared by every load until it ends. A call may
 * say its own `late`. */
export function visitorHomeReader(
  engineOf: () => Engine,
  log: Log,
  late: () => Promise<unknown> = () => sleep(ART_WAIT_MS),
): (late?: () => Promise<unknown>) => Promise<VisitorHomeData> {
  const homes = visitorCache<VisitorHomeData>()
  const arts = visitorCache<Fichas>()
  return (tooLate = late) =>
    homes.read('home', (spoil) =>
      visitorHome(spoiledOnFailure(engineOf(), spoil), log, (key, read) =>
        Promise.race([
          arts.read(key, read),
          tooLate().then(() => {
            spoil()
            return null
          }),
        ]),
      ),
    )
}

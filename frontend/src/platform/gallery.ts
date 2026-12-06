// The Galeria (#556, map #452): the pages of `browseCatalog` the query asks
// for, each film with the Portuguese title and the cover of its TMDB card
// (`filmCards`, on demand and cached), and the choices of the filters.
// Server only.

import {
  browseCatalog,
  browseOptions,
  filmCards,
  personSeenOf,
  personWatchlistOf,
  type BrowseOptions,
  type BrowsePage,
  type BrowseRequest,
  type BrowseStreaming,
  type Engine,
  type Outcome,
  type SeenMark,
} from '@filmes/engine'
import {
  browseRequestOf,
  moodsOf,
  type GallerySearch,
} from '#/content/gallery-search'
import { appEngine, logEngineError } from './engine'

/** One poster of the grid. */
export interface GalleryFilm {
  readonly id: string
  /** The Portuguese title when TMDB has one, else the Catálogo's. */
  readonly title: string
  readonly year: number | null
  /** The IMDb rating as the Cartaz writes it ("7,4"), or null. */
  readonly rating: string | null
  /** The TMDB poster, or null: the cover shows the title. */
  readonly poster: string | null
  /** The JÁ VI stamp (#562): her Nota of 1 to 10, `seen` for a Já visto
   * without one, or null for a film she has not seen. */
  readonly seen: SeenMark | null
  /** The list it is on (#566): `filmes` for her Lista do filmes, the
   * service's name for an imported one, or null. */
  readonly watchlist: string | null
}

export interface GalleryView {
  /** The pages from the first to `paginas`, in order. */
  readonly films: ReadonlyArray<GalleryFilm>
  /** How many films pass the filters. */
  readonly total: number
  /** Whether "Mais filmes" has a page to add. */
  readonly more: boolean
  /** Under a streaming service (#559): how many films the pages looked
   * at, and whether the last stopped at the reach before it was full
   * ("Procurar mais"). */
  readonly streaming?: BrowseStreaming
  /** What the engine says about the filters (the streaming one off). */
  readonly warnings?: ReadonlyArray<string>
  readonly options: BrowseOptions
}

const ratingText = (rating: number | null) =>
  rating === null
    ? null
    : rating.toLocaleString('pt-BR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })

function valueOf<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** The query with only the Climas of the vocabulary: a link may name one
 * outside it, which the engine would refuse. */
function knownMoods(
  search: GallerySearch,
  options: BrowseOptions,
): GallerySearch {
  const vocabulary = new Set(options.moods)
  const known = moodsOf(search).filter((mood) => vocabulary.has(mood))
  return {
    ...search,
    clima: known.length === 0 ? undefined : known.join(','),
  }
}

/** The pages from the first to `paginas`, or null when the engine fails. */
async function pagesOf(
  engine: Engine,
  owner: { readonly owner: string },
  request: BrowseRequest,
  count: number,
): Promise<BrowsePage[] | null> {
  const pages: BrowsePage[] = []
  let cursor: string | undefined
  for (let n = 0; n < count; n++) {
    const page = valueOf(
      await engine.run(browseCatalog({ ...request, cursor }), owner),
    )
    if (page === null) return null
    pages.push(page)
    if (page.next === null) break
    cursor = page.next
  }
  return pages
}

/** How far the streaming filter looked, from the last page, and the
 * pages' warnings, each once. */
function streamingOf(
  pages: ReadonlyArray<BrowsePage>,
): Pick<GalleryView, 'streaming' | 'warnings'> {
  const streaming = pages.at(-1)?.streaming
  const warnings = [...new Set(pages.flatMap((page) => page.warnings ?? []))]
  return {
    ...(streaming !== undefined && { streaming }),
    ...(warnings.length > 0 && { warnings }),
  }
}

/** The Galeria `search` asks for, as the Pessoa `person` (who looks) sees
 * it, "Já vi" and "Na minha lista" about `subject` (whoever looks, but in
 * the rating mode, #569), or null when the engine cannot run here. */
export async function galleryPage(
  engine: Engine,
  person: string,
  search: GallerySearch,
  subject: string = person,
): Promise<GalleryView | null> {
  const owner = { owner: person }
  const options = valueOf(await engine.run(browseOptions, owner))
  if (options === null) return null
  const request = browseRequestOf(knownMoods(search, options), subject)
  const pages = await pagesOf(engine, owner, request, search.paginas ?? 1)
  if (pages === null) return null
  const films = pages.flatMap((page) => page.films)
  const ids = films.map((film) => film.id)
  const about = { person: subject, films: ids }
  const [cards, seen, lists] = await Promise.all([
    engine.run(filmCards(ids), owner).then(valueOf),
    engine.run(personSeenOf(about), owner).then(valueOf),
    engine.run(personWatchlistOf(about), owner).then(valueOf),
  ])
  const cardOf = new Map(cards?.map((card) => [card.id, card]))
  return {
    films: films.map((film) => ({
      id: film.id,
      title: cardOf.get(film.id)?.title ?? film.title,
      year: film.year,
      rating: ratingText(film.rating),
      poster: cardOf.get(film.id)?.poster ?? null,
      seen: seen?.[film.id] ?? null,
      watchlist: lists?.[film.id] ?? null,
    })),
    total: pages[0]?.total ?? 0,
    more: pages.at(-1)?.next != null,
    ...streamingOf(pages),
    options,
  }
}

/** The Galeria for the app, as the logged-in Dono sees it. */
export const appGallery = (person: string, search: GallerySearch) =>
  galleryPage(appEngine(), person, search)

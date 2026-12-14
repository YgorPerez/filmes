// The Galeria (#556, map #452): one page of `browseCatalog` at a time, from
// the cursor the last one gave (#894), each film with the Portuguese title
// and the cover of its TMDB tile metadata (`filmTileMeta`, batched), and on
// the first page the choices of the filters. Server only.

import {
  browseCatalog,
  browseCount,
  browseOptions,
  filmTileMeta,
  personSeenOf,
  personWatchlistOf,
  popularTags,
  searchFilterItems,
  type FilterItemField,
  type BrowseOptions,
  type BrowsePerson,
  type BrowseStreaming,
  type Engine,
  type Outcome,
  type PopularTag,
  type SeenMark,
} from '@filmes/engine'
import {
  browseRequestOf,
  galleryListState,
  withListState,
  type GallerySearch,
} from '#/content/gallery-search'
import { appEngine, logEngineError } from './engine'
import {
  galleryServiceRow,
  withRowServices,
  type GalleryService,
} from './gallery-services'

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
  /** Under the Nota prevista order (#1702): her Nota prevista, 1 to 10,
   * and how sure it is, 0 to 1. */
  readonly predicted?: { readonly value: number; readonly confidence: number }
}

/** The choices of the filters (#989): the engine's, and the tags the
 * sheet offers before a search. */
export type GalleryOptions = BrowseOptions & {
  readonly tags: ReadonlyArray<PopularTag>
  /** The row of logos over the grid (#1177): the Casa's Serviços, or the
   * most common of Brazil. */
  readonly serviceRow: ReadonlyArray<GalleryService>
}

/** One page of the Galeria: what the app's infinite query holds. */
export interface GalleryPage {
  readonly films: ReadonlyArray<GalleryFilm>
  /** How many films pass the filters. */
  readonly total: number
  /** The cursor of the next page, or null on the last. */
  readonly next: string | null
  /** Under a streaming service (#559): how many films the pages looked
   * at so far, and whether this one stopped at the reach before it was
   * full ("Procurar mais"). */
  readonly streaming?: BrowseStreaming
  /** What the engine says about the filters (the streaming one off). */
  readonly warnings?: ReadonlyArray<string>
  /** The choices of the filters, on the first page only. */
  readonly options?: GalleryOptions
  /** With a title search (#1478), on the first page: the people it finds,
   * for the row over the covers. */
  readonly people?: ReadonlyArray<BrowsePerson>
  /** Under the Nota prevista order (#1703): her Notas previstas are being
   * computed for the first time, and the page is Mais votados. */
  readonly computing?: true
}

/** The pages the Galeria holds, as the screen shows them. */
export interface GalleryView {
  /** The pages from the first, in order. */
  readonly films: ReadonlyArray<GalleryFilm>
  readonly total: number
  /** Whether there is a page to add. */
  readonly more: boolean
  readonly streaming?: BrowseStreaming
  readonly warnings?: ReadonlyArray<string>
  readonly options: GalleryOptions
  /** The people the title search finds (#1478); none without one. */
  readonly people?: ReadonlyArray<BrowsePerson>
  /** Under the Nota prevista order (#1703): her Notas previstas are being
   * computed for the first time, and the pages are Mais votados. */
  readonly computing?: boolean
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

/** The query with only the Climas of the vocabulary, included or
 * excluded: a link may name one outside it, which the engine would
 * refuse. */
function knownMoods(
  search: GallerySearch,
  options: Pick<BrowseOptions, 'moods'>,
): GallerySearch {
  const vocabulary = new Set(options.moods)
  const state = galleryListState(search)
  const moods = Object.fromEntries(
    Object.entries(state.moods ?? {}).filter(([mood]) => vocabulary.has(mood)),
  )
  return withListState(search, { ...state, moods })
}

/** The filters' choices as the first page gives them: the engine's, the
 * tags the sheet offers and the row of service logos (#1177). */
async function firstPageOptions(
  engine: Engine,
  person: string,
  options: BrowseOptions,
): Promise<GalleryOptions> {
  const [tags, serviceRow] = await Promise.all([
    engine
      .run(popularTags(), { owner: person })
      .then((o) => valueOf(o)?.tags ?? []),
    galleryServiceRow(engine, person),
  ])
  return {
    ...options,
    services: withRowServices(options.services, serviceRow),
    tags,
    serviceRow,
  }
}

/** The page of the Galeria `search` asks for after `cursor` (the first
 * without one), as the Pessoa `person` (who looks) sees it, "Já vi" and
 * "Na minha lista" about `subject` (whoever looks, but in the rating mode,
 * #569), or null when the engine cannot run here. */
export async function galleryPage(
  engine: Engine,
  person: string,
  search: GallerySearch,
  { subject = person, cursor }: { subject?: string; cursor?: string } = {},
): Promise<GalleryPage | null> {
  const owner = { owner: person }
  const read = (request: GallerySearch) =>
    engine
      .run(
        browseCatalog({ ...browseRequestOf(request, subject), cursor }),
        owner,
      )
      .then(valueOf)
  // Only a Clima of the query needs the vocabulary before the page: with
  // none, the two are read side by side (#1041).
  const moods = Object.keys(galleryListState(search).moods ?? {}).length > 0
  const reading = moods ? null : read(search)
  const options = valueOf(await engine.run(browseOptions, owner))
  const page = await (reading ?? (options && read(knownMoods(search, options))))
  if (options === null || page === null) return null
  const ids = page.films.map((film) => film.id)
  const about = { person: subject, films: ids }
  const [cards, seen, lists, first] = await Promise.all([
    engine.run(filmTileMeta(ids), owner).then(valueOf),
    engine.run(personSeenOf(about), owner).then(valueOf),
    engine.run(personWatchlistOf(about), owner).then(valueOf),
    cursor === undefined ? firstPageOptions(engine, person, options) : null,
  ])
  const cardOf = new Map(cards?.map((card) => [card.id, card]))
  return {
    films: page.films.map((film) => ({
      id: film.id,
      title: cardOf.get(film.id)?.title ?? film.title,
      year: film.year,
      rating: ratingText(film.rating),
      poster: cardOf.get(film.id)?.poster ?? null,
      seen: seen?.[film.id] ?? null,
      watchlist: lists?.[film.id] ?? null,
      ...(film.predicted != null &&
        film.confidence != null && {
          predicted: { value: film.predicted, confidence: film.confidence },
        }),
    })),
    total: page.total,
    next: page.next,
    ...(page.streaming !== undefined && { streaming: page.streaming }),
    ...(page.warnings !== undefined &&
      page.warnings.length > 0 && { warnings: page.warnings }),
    ...(first !== null && { options: first }),
    ...(cursor === undefined &&
      page.people !== undefined &&
      page.people.length > 0 && { people: page.people }),
    ...(page.predicted?.computing === true && { computing: true }),
  }
}

/** How many films pass the filters of `search` (#989), about `subject`
 * (whoever looks), for the filter sheet's button: the Galeria's `total`,
 * the streaming services left out (#988); null when the engine cannot
 * run here. */
async function galleryCount(
  engine: Engine,
  person: string,
  search: GallerySearch,
  subject: string = person,
): Promise<number | null> {
  const owner = { owner: person }
  const options = valueOf(await engine.run(browseOptions, owner))
  if (options === null) return null
  // The sort stays: the Nota do IMDb order has its vote floor (#1700).
  const request = browseRequestOf(knownMoods(search, options), subject)
  const count = valueOf(await engine.run(browseCount(request), owner))
  return count?.total ?? null
}

/** What a poster says (#1695): her Já visto and the list it is on. */
export type PosterMark = Pick<GalleryFilm, 'seen' | 'watchlist'>

/** The mark of film `id`'s poster for `person`, as a page of the Galeria
 * stamps it, read after an action in the film's sheet or page changed it;
 * null when the engine cannot run here. */
export async function posterMark(
  engine: Engine,
  person: string,
  id: string,
): Promise<PosterMark | null> {
  const owner = { owner: person }
  const about = { person, films: [id] }
  const [seen, lists] = await Promise.all([
    engine.run(personSeenOf(about), owner).then(valueOf),
    engine.run(personWatchlistOf(about), owner).then(valueOf),
  ])
  if (seen === null || lists === null) return null
  return { seen: seen[id] ?? null, watchlist: lists[id] ?? null }
}

/** The mark of a poster for the app, as the logged-in Dono sees it. */
export const appPosterMark = (person: string, id: string) =>
  posterMark(appEngine(), person, id)

/** The count of the filters for the app, as the logged-in Dono looks. */
export const appGalleryCount = (
  person: string,
  search: GallerySearch,
  subject?: string,
) => galleryCount(appEngine(), person, search, subject)

/** The Galeria page for the app, as the logged-in Dono sees it. */
export const appGallery = (
  person: string,
  search: GallerySearch,
  cursor?: string,
) => galleryPage(appEngine(), person, search, { cursor })

/** Matches for a search in the filter sheet or a chip's QID from a link. */
export async function appFilterItems(field: FilterItemField, query: string) {
  return valueOf(await appEngine().run(searchFilterItems(field, query))) ?? []
}

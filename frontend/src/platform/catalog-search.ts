import {
  filmCovers,
  householdArrivals,
  type ArrivalItem,
  type ArrivalsPage,
  type Engine,
  searchCatalog,
  searchTags,
  type CatalogSearch,
  type Outcome,
  type TagMatch,
  listHouseholds,
  serviceWithId,
  streamingServices,
  type BrowseService,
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
  type PopularTag,
  type SeenMark,
  personRate,
  ratingProgress,
  type RatingProgress,
  RATING_SCREEN_SOURCE,
  REWATCH_TEXT,
  personRemove,
  personSeen,
  personState,
  type ErrorOutput,
  watchlistAdd,
  watchlistRemove,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type { CatalogScope } from '#/content/catalog-search'
import {
  browseRequestOf,
  galleryListState,
  withListState,
  type GallerySearch,
  RATING_MODE_PATH,
  parseRatingMode,
  ratingModeHref,
  ratingModeSearch,
  unseenSearch,
  type RatingModeRefusal,
  type RatingModeSearch,
} from '#/content/gallery-search'
import type { RateModeCommand } from '#/content/taste-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
import type {
  MarkSeenCommand,
  ToggleWatchlistCommand,
} from '#/content/catalog-mutations'
import {
  parseSeen,
  type SeenAnswer,
  type SeenRefusal,
  type SeenRequest,
  type UndoToken,
  parseWatchlist,
  type WatchlistAnswer,
  type WatchlistRefusal,
  type WatchlistRequest,
} from '#/content/gallery-seen'

// The Chegou page (#1176, map #1173): what arrived on the Serviços of the
// Dono's Casas (`householdArrivals`), each film with its poster. The engine
// reads only what the daily check recorded and shows only her own Casas.
// Server only.

/** An arrival with the poster of its film; none where TMDB has none. */
export type ArrivalCard = ArrivalItem & { poster: string | null }

export type ArrivalsScreenPage = Omit<ArrivalsPage, 'items'> & {
  items: readonly ArrivalCard[]
}

/** A page of `owner`'s arrivals after `before`; null when the engine
 * cannot run. */
async function arrivalsPage(
  engine: Engine,
  owner: string,
  before?: string,
): Promise<ArrivalsScreenPage | null> {
  const page = await engine.run(
    householdArrivals(before === undefined ? {} : { before }),
    { owner },
  )
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const films = [...new Set(page.output.items.map((item) => item.film))]
  const covers =
    films.length === 0 ? null : await engine.run(filmCovers({ films }))
  const posters = covers?.exitCode === 0 ? covers.output : {}
  return {
    ...page.output,
    items: page.output.items.map((item) => ({
      ...item,
      poster: posters[item.film] ?? null,
    })),
  }
}

/** The Chegou page for the app. */
export const appArrivalsPage = (owner: string, before?: string) =>
  arrivalsPage(appEngine(), owner, before)

// The Catálogo search of the screens that take IDs (#128): the Pessoa's
// page, "Parecido com" in Nova Sessão and "Outro filme" in Feedback. A
// plain GET (`?buscar=`), so it works before the JavaScript. Server only.
// The app's search (`appCatalogSearch`) is in `people.ts`, whose module
// already has the engine: `engine.ts` is at fallow's coupling limit.

/** Why there is no result list: the query is too short for the engine, or
 * the engine cannot run here. */
export type SearchRefusal = 'curta' | 'indisponivel'

export type SearchAnswer =
  | { readonly query: string; readonly found: CatalogSearch }
  | { readonly query: string; readonly refused: SearchRefusal }

/** A search's answer from the engine's outcome. */
function answerOf<A>(
  query: string,
  outcome: Outcome<A>,
): { query: string; found: A } | { query: string; refused: SearchRefusal } {
  if (outcome.exitCode === 0) return { query, found: outcome.output }
  const { code, message } = outcome.output.error
  if (code === 'invalid_usage') return { query, refused: 'curta' }
  console.error(`engine: ${code}: ${message}`)
  return { query, refused: 'indisponivel' }
}

/** The kinds each scope searches; every kind when absent. */
const KINDS = { films: ['film'], people: ['person'], all: undefined } as const

/** Searches as the screen's scope asks: films only, people only (Com,
 * #650), or every kind. */
export const catalogSearch = async (
  run: Engine['run'],
  query: string,
  scope: CatalogScope,
): Promise<SearchAnswer> =>
  answerOf(
    query,
    await run(
      searchCatalog({ query, ...(KINDS[scope] && { kinds: KINDS[scope] }) }),
    ),
  )

/** The tag picker's search (#588): the tags and subgenres a request may
 * name. */
export type TagAnswer =
  | { readonly query: string; readonly found: ReadonlyArray<TagMatch> }
  | { readonly query: string; readonly refused: SearchRefusal }

/** Searches the tag vocabulary (`searchTags`), as many as the picker
 * lists. */
export const tagSearch = async (
  run: Engine['run'],
  query: string,
): Promise<TagAnswer> => {
  const answer = answerOf(query, await run(searchTags({ query, limit: 8 })))
  return 'found' in answer ? { query, found: answer.found.tags } : answer
}

// The Galeria's row of service logos (#1177, map #1173): the Serviços of
// the Dono's first Casa that has any, or, with none, the 12 most common of
// Brazil (TMDB's list, JustWatch's data, #494). A service is named and
// drawn from TMDB's list, by the id the list gives it now (a Casa may hold
// an older id of the same service, #938); without the list (no key, TMDB
// down) there is no row. Server only.

/** One logo of the row. */
export interface GalleryService {
  /** TMDB's provider id, as the service filter takes it. */
  readonly id: number
  readonly name: string
  /** TMDB's image, or null: the initials. */
  readonly logo: string | null
}

/** The services the row shows when no Casa has any. */
const COMMON_SERVICES = 12

const valueOf = <A>(outcome: Outcome<A>): A | null =>
  outcome.exitCode === 0 ? outcome.output : null

/** The row for the Dono `person`. */
export async function galleryServiceRow(
  engine: Engine,
  person: string,
): Promise<GalleryService[]> {
  const owner = { owner: person }
  const [listed, casas] = await Promise.all([
    engine.run(streamingServices, owner).then(valueOf),
    engine.run(listHouseholds({}), owner).then(valueOf),
  ])
  const offered = listed?.services ?? null
  if (offered === null) return []
  const ours = casas?.households.find((casa) => casa.services.length > 0)
  const services =
    ours === undefined
      ? offered.slice(0, COMMON_SERVICES)
      : ours.services.flatMap((id) => serviceWithId(offered, id) ?? [])
  const row = services.map(({ id, name, logo }) => ({ id, name, logo }))
  return row.filter((s, i) => row.findIndex((r) => r.id === s.id) === i)
}

/** The filter's services with the row's: a logo's service has its name on
 * the sheet and on its chip too. */
const withRowServices = (
  services: ReadonlyArray<BrowseService>,
  row: ReadonlyArray<GalleryService>,
): BrowseService[] => [
  ...services,
  ...row
    .filter((service) => !services.some((s) => s.id === service.id))
    .map(({ id, name }) => ({ id, name })),
]

// The Galeria (#556, map #452): one page of `browseCatalog` at a time, from
// the cursor the last one gave (#894), each film with the Portuguese title
// and the cover of its TMDB tile metadata (`filmTileMeta`, batched), and on
// the first page the choices of the filters. Server only.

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

function galleryValueOf<A>(outcome: Outcome<A>): A | null {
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
      .then((o) => galleryValueOf(o)?.tags ?? []),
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
      .then(galleryValueOf)
  // Only a Clima of the query needs the vocabulary before the page: with
  // none, the two are read side by side (#1041).
  const moods = Object.keys(galleryListState(search).moods ?? {}).length > 0
  const reading = moods ? null : read(search)
  const options = galleryValueOf(await engine.run(browseOptions, owner))
  const page = await (reading ?? (options && read(knownMoods(search, options))))
  if (options === null || page === null) return null
  const ids = page.films.map((film) => film.id)
  const about = { person: subject, films: ids }
  const [cards, seen, lists, first] = await Promise.all([
    engine.run(filmTileMeta(ids), owner).then(galleryValueOf),
    engine.run(personSeenOf(about), owner).then(galleryValueOf),
    engine.run(personWatchlistOf(about), owner).then(galleryValueOf),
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
  const options = galleryValueOf(await engine.run(browseOptions, owner))
  if (options === null) return null
  // The sort stays: the Nota do IMDb order has its vote floor (#1700).
  const request = browseRequestOf(knownMoods(search, options), subject)
  const count = galleryValueOf(await engine.run(browseCount(request), owner))
  return count?.total ?? null
}

/** What a poster says (#1695): her Já visto and the list it is on. */
export type PosterMark = Pick<GalleryFilm, 'seen' | 'watchlist'>

/** The mark of film `id`'s poster for `person`, as a page of the Galeria
 * stamps it, read after an action in the film's sheet or page changed it;
 * null when the engine cannot run here. */
async function posterMark(
  engine: Engine,
  person: string,
  id: string,
): Promise<PosterMark | null> {
  const owner = { owner: person }
  const about = { person, films: [id] }
  const [seen, lists] = await Promise.all([
    engine.run(personSeenOf(about), owner).then(galleryValueOf),
    engine.run(personWatchlistOf(about), owner).then(galleryValueOf),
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
  return (
    galleryValueOf(await appEngine().run(searchFilterItems(field, query))) ?? []
  )
}

// The Galeria's rating mode (#569, map #452): whose taste the logged-in
// Dono rates (herself, or a Pessoa who is no Dono: a guest, a kid; another
// Dono rates for herself), the films that Pessoa has not seen, and Pronto,
// which writes the Notas and the films seen without one to her file in one
// commit (`personRate`). Server only.

/** The logged-in Dono who rates: her Pessoa, and her name and e-mail for
 * the commit. */
export type Viewer = {
  readonly person: string
  readonly name: string
  readonly email: string
}

export type RatingModeView =
  | {
      readonly kind: 'page'
      readonly person: string
      readonly name: string
      /** She rates for herself. */
      readonly self: boolean
      readonly rated: number
      readonly needed: number
      /** She has an import (#1538). */
      readonly imported: boolean
      /** She is no Dono and has no birth year: the page asks it, so the
       * grid can start at her age (#1222). */
      readonly askAge?: boolean
      /** The page of the Galeria asked for; null when the engine cannot
       * run here. */
      readonly gallery: GalleryPage | null
    }
  | { readonly kind: 'refused'; readonly reason: 'dono' | 'pessoa' }
  | { readonly kind: 'unavailable' }

type Whose =
  | { readonly kind: 'ok'; readonly progress: RatingProgress }
  | { readonly kind: 'refused'; readonly reason: RatingModeRefusal }

/** Whose taste `pessoa` names, if the Dono `viewer` may rate for her. */
export async function whoseRating(
  engine: Engine,
  viewer: Viewer,
  pessoa: string | undefined,
): Promise<Whose> {
  const outcome: Outcome<RatingProgress> = await engine.run(
    ratingProgress({ person: pessoa ?? viewer.person }),
    { owner: viewer.person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_person')
      return { kind: 'refused', reason: 'pessoa' }
    logEngineError(outcome)
    return { kind: 'refused', reason: failureOf(outcome) }
  }
  const progress = outcome.output
  return progress.owner && progress.person !== viewer.person
    ? { kind: 'refused', reason: 'dono' }
    : { kind: 'ok', progress }
}

/** The rating mode `search` asks for, as the Dono `viewer` sees it, with
 * the page of the Galeria after `cursor` (the first without one, #894). */
async function ratingModePage(
  engine: Engine,
  viewer: Viewer,
  search: RatingModeSearch,
  cursor?: string,
): Promise<RatingModeView> {
  const found = await whoseRating(engine, viewer, search.pessoa)
  if (found.kind === 'refused')
    return found.reason === 'dono' || found.reason === 'pessoa'
      ? { kind: 'refused', reason: found.reason }
      : { kind: 'unavailable' }
  const { progress } = found
  return {
    kind: 'page',
    person: progress.person,
    name: progress.name,
    self: progress.person === viewer.person,
    rated: progress.rated,
    needed: progress.needed,
    imported: progress.imported,
    askAge: !progress.owner && progress.birthYear === null,
    gallery: await galleryPage(engine, viewer.person, unseenSearch(search), {
      subject: progress.person,
      cursor,
    }),
  }
}

/** What Pronto saved, as the bar counted it before (#1420): the Notas
 * (a film given one and "Vi, sem nota" too keeps the Nota), and apart the
 * films seen without one. */
const writtenAnswer = (draft: {
  ratings: readonly { film: string }[]
  seen: readonly string[]
}): Pick<RatingModeSearch, 'feito' | 'vistos'> => {
  const rated = new Set(draft.ratings.map(({ film }) => film))
  const seen = new Set(draft.seen.filter((film) => !rated.has(film))).size
  return { feito: rated.size, ...(seen > 0 && { vistos: seen }) }
}

/** `POST /galeria/avaliar/enviar?<the page's query>`: writes the draft to
 * the Pessoa of `pessoa`, signed by the logged-in Dono, and goes back to
 * the page saying how many (`feito`, `vistos`) or why not (`erro`). */
async function rateModeAction(
  request: RateModeCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const search = ratingModeSearch(Object.fromEntries(request.search))
  const back = (answer: Pick<RatingModeSearch, 'feito' | 'vistos' | 'erro'>) =>
    destination(ratingModeHref({ ...search, ...answer }, RATING_MODE_PATH))
  const draft = parseRatingMode(request.data)
  if (draft === null) return back({ erro: 'pedido' })
  const found = await whoseRating(engine, poster, search.pessoa)
  if (found.kind === 'refused') return back({ erro: found.reason })
  const outcome = await engine.run(
    personRate({
      person: found.progress.person,
      ...draft,
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode === 0) return back(writtenAnswer(draft))
  if (outcome.output.error.code === 'unknown_target')
    return back({ erro: 'alvo' })
  logEngineError(outcome)
  return back({ erro: failureOf(outcome) })
}

/** The rating mode for the app, as the logged-in Dono sees it. */
export const appRatingMode = (
  viewer: Viewer,
  search: RatingModeSearch,
  cursor?: string,
) => ratingModePage(appEngine(), viewer, search, cursor)

/** Pronto for the app, as the logged-in Dono. */
export const serveRateMode = async (request: RateModeCommand) => {
  const { owner, origin } = await identity(request.http)
  return rateModeAction(request, owner, appEngine(), origin)
}

// The Galeria's one-tap Já vi (#562, map #452): what the strip on a poster
// says, written to the logged-in Dono's own file through the `pessoa`
// actions that exist (a Já visto with or without a Nota, `personSeen`; the
// Reveria's Declarado, `personState`), and "Desfazer", which takes back
// the Fatos it has just written (`personRemove`). Server only.

type Mark = Extract<SeenRequest, { kind: 'mark' }>

function refusalOf(outcome: { output: ErrorOutput }): SeenRefusal {
  const { code } = outcome.output.error
  if (code === 'unknown_target') return 'alvo'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The Fato just written, if it is new: "Desfazer" takes only that back. */
const undoOf = (
  kind: 'seen' | 'stated',
  written: { readonly new: boolean; readonly factId: string },
): UndoToken[] => (written.new ? [`${kind}:${written.factId}`] : [])

/** The Já visto, and for a Reveria her Declarado after it. */
async function mark(
  engine: Engine,
  by: { person: string; author: { name: string; email: string } },
  { film, said }: Mark,
): Promise<Outcome<SeenAnswer>> {
  const owner = { owner: by.person }
  const seen = await engine.run(
    personSeen({
      ...by,
      film,
      rating: typeof said === 'number' ? `${said}/10` : undefined,
      source: RATING_SCREEN_SOURCE,
    }),
    owner,
  )
  if (seen.exitCode !== 0) return seen
  const undo = undoOf('seen', { new: seen.output.new, ...seen.output.seen })
  const stamp = typeof said === 'number' ? said : 'seen'
  if (said !== 'rewatch') return { exitCode: 0, output: { mark: stamp, undo } }
  const stated = await engine.run(
    personState({
      ...by,
      text: REWATCH_TEXT,
      target: film,
      specific: true,
      source: RATING_SCREEN_SOURCE,
    }),
    owner,
  )
  if (stated.exitCode !== 0) return stated
  return {
    exitCode: 0,
    output: {
      mark: stamp,
      undo: [
        ...undo,
        ...undoOf('stated', {
          new: stated.output.new,
          ...stated.output.stated,
        }),
      ],
    },
  }
}

/** Takes the tokens' Fatos out of her file, one by one. */
async function undo(
  engine: Engine,
  by: { person: string; author: { name: string; email: string } },
  tokens: readonly UndoToken[],
): Promise<Outcome<SeenAnswer>> {
  for (const token of tokens) {
    const [kind, ...id] = token.split(':')
    const removed = await engine.run(
      personRemove({
        ...by,
        kind: kind === 'stated' ? 'stated' : 'seen',
        id: id.join(':'),
      }),
      { owner: by.person },
    )
    if (removed.exitCode !== 0) return removed
  }
  return { exitCode: 0, output: { mark: null, undo: [] } }
}

/** `POST /galeria/ja-vi`: writes what the strip says to the logged-in
 * Dono, who signs the commit, and answers the page's script in JSON. */
async function markSeenAction(
  request: MarkSeenCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const answer = (body: SeenAnswer) => ({ value: body })
  const asked = parseSeen(request.data)
  if (asked === null) return answer({ error: 'pedido' })
  const by = {
    person: poster.person,
    author: { name: poster.name, email: poster.email },
  }
  const outcome =
    asked.kind === 'mark'
      ? await mark(engine, by, asked)
      : await undo(engine, by, asked.tokens)
  return answer(
    outcome.exitCode === 0 ? outcome.output : { error: refusalOf(outcome) },
  )
}

/** The Já vi for the app, as the logged-in Dono. */
export const serveMarkSeen = async (request: MarkSeenCommand) => {
  const { owner, origin } = await identity(request.http)
  return markSeenAction(request, owner, appEngine(), origin)
}

// The Galeria's "Quero ver" (#566, map #452): the toggle in a poster's menu
// puts the film on the logged-in Dono's Lista do filmes (`watchlistAdd`) or
// takes it off (`watchlistRemove`), and answers the list the film is on
// now. Server only.

function galleryWatchlistRefusalOf(outcome: {
  output: ErrorOutput
}): WatchlistRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'unknown_target') return 'alvo'
  if (reason === 'imported_watchlist') return 'importado'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Writes the toggle, then reads the list the film is on now. */
async function toggle(
  engine: Engine,
  by: { person: string; author: { name: string; email: string } },
  { film, on }: WatchlistRequest,
): Promise<Outcome<WatchlistAnswer>> {
  const owner = { owner: by.person }
  const written = await engine.run(
    on ? watchlistAdd({ ...by, film }) : watchlistRemove({ ...by, film }),
    owner,
  )
  // Taking off a film on no list of hers leaves it off.
  if (
    written.exitCode !== 0 &&
    written.output.error.code !== 'unknown_watchlist'
  )
    return written
  const now = await engine.run(
    personWatchlistOf({ person: by.person, films: [film] }),
    owner,
  )
  if (now.exitCode !== 0) return now
  return { exitCode: 0, output: { watchlist: now.output[film] ?? null } }
}

/** `POST /galeria/quero-ver`: writes the toggle to the logged-in Dono, who
 * signs the commit, and answers the page's script in JSON. */
async function toggleWatchlistAction(
  request: ToggleWatchlistCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const answer = (body: WatchlistAnswer) => ({ value: body })
  const asked = parseWatchlist(request.data)
  if (asked === null) return answer({ error: 'pedido' })
  const outcome = await toggle(
    engine,
    {
      person: poster.person,
      author: { name: poster.name, email: poster.email },
    },
    asked,
  )
  return answer(
    outcome.exitCode === 0
      ? outcome.output
      : { error: galleryWatchlistRefusalOf(outcome) },
  )
}

/** The "Quero ver" for the app, as the logged-in Dono. */
export const serveToggleWatchlist = async (request: ToggleWatchlistCommand) => {
  const { owner, origin } = await identity(request.http)
  return toggleWatchlistAction(request, owner, appEngine(), origin)
}

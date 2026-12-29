import {
  favoriteAsk,
  favoriteTitles,
  type ProfileFavorite,
  withPosters,
} from './favorites'
import type { Option } from '@filmes/finder/discovery'
import type { TagMenu } from '@filmes/finder/tag-menu'
import type { FavoriteAsk } from '@filmes/finder/favorites'
import type { SeedTile as SharedTile } from '@filmes/finder/seed-tiles'
import { forgetGoneHouseholds } from '../../server/subtitles/index'
import { tasteView } from './taste-view'
import { titleCards, type CardSource } from './title-cards'
import type { TitleCard } from '@filmes/finder/title-card'
import {
  expandSeed,
  filmCovers,
  seedGrid,
  type Engine,
  type SeedGridFilters,
  type SeedTile,
  favoritesSet,
  childBirthYearSet,
  watchlistAdd,
  watchlistRemove,
  setShowState,
  setSkipFiller,
  personRename,
  grantAccess,
  peopleCounts,
  childAges,
  personCompatibility,
  personDelete,
  personEdit,
  personSessions,
  personCreate,
  personKeepers,
  personQuestions,
  personRemove,
  personReport,
  personSeen,
  personSkip,
  personState,
  personVeto,
  personView,
  readVisiblePeople,
  ratingProgress,
  readTagGroups,
  removeKeeper,
  resolvePerson,
  revokeAccess,
  setupGuide,
  skipSetupStep,
  tasteSummary,
  type Author,
  type Compatibility,
  type ErrorOutput,
  type ErrorReason,
  type Keeper,
  type Outcome,
  type PersonSessions,
  type PersonView,
  type RatingProgress,
  type SetupGuide,
  type SetupStep,
  type SkipSetupResult,
  type TasteSummary,
  choiceSettings,
  choiceSettingsSet,
  audioProfile,
  audioProfileSet,
  avatarSet,
  titleNamesSet,
  type PlaybackProfileJson,
  previewLinkWeight,
  type ChoiceSettingsJson,
  type Link,
  type LinkWeightPreview,
  serviceWithId,
  type StreamingService,
  sagaFilms,
  sagas,
  type SeenFilm,
  recordSeenBatch,
  filmCard,
  personRate,
  personRatingsOf,
  ratingQueue,
  type FilmCard,
  type PersonRateResult,
  type RatingQueue,
  householdArrivals,
  type ArrivalItem,
  type ArrivalsPage,
  searchCatalog,
  searchTitles,
  searchTags,
  type CatalogSearch,
  type FilmMatch,
  type TitleMatch,
  type TagMatch,
  listHouseholds,
  streamingServices,
  type BrowseService,
  browseCatalog,
  browseCount,
  browseOptions,
  browseTags,
  findTags,
  personSeenOf,
  personWatchlistOf,
  popularTags,
  searchFilterItems,
  type FilterItemField,
  type BrowseCountRequest,
  type BrowseOptions,
  type BrowseRequest,
  type BrowsePerson,
  type BrowseWithin,
  type BrowseStreaming,
  type PopularTag,
  RATING_SCREEN_SOURCE,
  REWATCH_TEXT,
} from '@filmes/engine'
import { audioProfilePathOf, myProfilePathOf } from '@filmes/finder/settings'
import {
  type AudioProfileInput,
  type AvatarInput,
  type TitleNamesInput,
} from '#/content/form-fields'
import { avatarOf } from '@filmes/finder/avatars'
import type {
  PersonActionInput,
  PersonActionCommand,
  PersonCreateCommand,
} from '#/content/people-mutations'
import {
  type Result,
  authorize,
  actingIdentity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
import { ownSignInOf } from './profile-session'
import {
  choiceBack,
  choicePersonOf,
  isReset,
  parseChoiceForm,
} from '#/content/choice-form'
import {
  formProblem,
  isAccessAction,
  parseAction,
  problemParam,
  reportSource,
  spotOf,
  type Edit,
  type PersonAction,
  type PersonDone,
  parseNewPerson,
  queryOfTyped,
  typedPerson,
  type NewPersonForm,
  type TypedPerson,
} from '#/content/person-form'
import { type PersonNotice, type PersonRefusal } from '#/content/person-search'
import { type PersonCreateRefusal } from '#/content/new-person-search'
import type { CatalogScope } from '#/content/catalog-search'
import {
  ratingModeFor,
  isRatingAddress,
  SAGA_COVERS,
  type SagaCard,
  type SagaChoice,
  isSagaId,
  ownerSagaBack,
  parseRatings,
  type GivenRating,
  type RatingRefusal,
  browseRequestOf,
  galleryListState,
  withListState,
  type GallerySearch,
  parseRatingMode,
  ratingModeSearch,
  ratingFilters,
  type RatingModeRefusal,
  type RatingModeSearch,
  type SeenAnswer,
  type SeenRequest,
  type UndoToken,
  type WatchlistAnswer,
  type WatchlistRequest,
  galleryHref,
  visitorSearch,
} from '#/content/gallery-search'
import { exploreHref, exploreRouteSearch } from '#/content/explore-search'
import { spoiledOnFailure, visitorCache } from './open-page'
import { MY_TASTE, personPath, RATINGS_PATH, movedPart } from '#/content/paths'
import { appEngine, logEngineError } from './engine'
import { confirmation, type Owner } from './owners'
import type {
  ChoiceSettingsCommand,
  LinkSagaInput,
  OwnerSagaCommand,
  RateCommand,
  RateModeCommand,
} from '#/content/form-fields'

// The Chegou page (#1176, map #1173): what arrived on the Serviços of the Dono's Casas (`householdArrivals`), each film with
// its poster. The engine reads only what the daily check recorded and shows only her own Casas. Server only.

/** An arrival with the poster of its film; none where TMDB has none. */
export type ArrivalCard = ArrivalItem & { poster: string | null }

export type ArrivalsScreenPage = Omit<ArrivalsPage, 'items'> & {
  items: readonly ArrivalCard[]
}

/** A page of `owner`'s arrivals after `before`; null when the engine cannot run. */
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

// The Catálogo search of the screens that take IDs (#128): the Pessoa's page, "Parecido com" in Nova Sessão and "Outro
// filme" in Feedback. Server only. The app's search
// (`appCatalogSearch`) is in `people.ts`, whose module already has the engine: `engine.ts` is at fallow's coupling limit.

/** Why there is no result list: the query is too short for the engine, or the engine cannot run here. */
export type SearchRefusal = 'curta' | 'indisponivel'

/** A title a search found; only a search of any kind says it (#3189), and a film is what is not said. */
export type FoundTitle = FilmMatch &
  Partial<Pick<TitleMatch, 'kind' | 'seasons'>>

export type SearchAnswer =
  | {
      readonly query: string
      readonly found: Omit<CatalogSearch, 'films'> & {
        readonly films: ReadonlyArray<FoundTitle>
      }
    }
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
const KINDS = {
  films: ['film'],
  people: ['person'],
  all: ['person', 'genre', 'series'],
} as const

/** What a search of titles alone has beside them. */
const NO_NAMES = { shows: [], people: [], genres: [], series: [] } as const

/** Searches as the screen's scope asks: films only, titles of any kind (#3189), people only (Com, #650), or titles
 * and every name. */
export const catalogSearch = async (
  run: Engine['run'],
  query: string,
  scope: CatalogScope,
): Promise<SearchAnswer> => {
  const mixed = scope === 'titles' || scope === 'all'
  const [names, titles] = await Promise.all([
    scope === 'titles'
      ? null
      : run(searchCatalog({ query, kinds: KINDS[scope] })),
    mixed ? run(searchTitles({ query })) : null,
  ])
  const found = names && answerOf(query, names)
  if (titles === null) return found!
  const answer = answerOf(query, titles)
  if (!('found' in answer)) return answer
  if (found && !('found' in found)) return found
  return {
    query,
    found: {
      ...(found?.found ?? NO_NAMES),
      query: answer.found.query,
      films: answer.found.titles,
    },
  }
}

/** The tag picker's search (#588): the tags and subgenres a request may name. */
export type TagAnswer =
  | { readonly query: string; readonly found: ReadonlyArray<TagMatch> }
  | { readonly query: string; readonly refused: SearchRefusal }

/** Searches the tag vocabulary (`searchTags`), as many as the picker lists. */
const tagSearch = async (
  run: Engine['run'],
  query: string,
): Promise<TagAnswer> => {
  const answer = answerOf(
    query,
    await run(searchTags({ recommendation: true, query, limit: 8 })),
  )
  return 'found' in answer ? { query, found: answer.found.tags } : answer
}

// The Galeria's row of service logos (#1177, map #1173): the Serviços of the Dono's first Casa that has any, or, with
// none, the 12 most common of Brazil (TMDB's list, JustWatch's data, #494). A service is named and drawn from TMDB's
// list, by the id the list gives it now (a Casa may hold an older id of the same service, #938); without the list (no
// key, TMDB down) there is no row. Server only.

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

/** The filter's services with the row's: a logo's service has its name on the sheet and on its chip too. */
const withRowServices = (
  services: ReadonlyArray<BrowseService>,
  row: ReadonlyArray<GalleryService>,
): BrowseService[] => [
  ...services,
  ...row
    .filter((service) => !services.some((s) => s.id === service.id))
    .map(({ id, name }) => ({ id, name })),
]

// The Galeria (#556, map #452): one page of `browseCatalog` at a time, from the cursor the last one gave (#894), each
// film with the Portuguese title and the cover of its TMDB tile metadata (`filmTileMeta`, batched), and on the first
// page the choices of the filters. Server only.

/** One poster of the grid: the title card's view model (#2151, ADR 0017), and the list it is on (#566): `filmes` for
 * her Lista do Finder, the service's name for an imported one, or null. */
export type GalleryFilm = TitleCard

/** The choices of the filters (#989): the engine's, and the tags the sheet offers before a search. */
export type GalleryOptions = BrowseOptions & {
  readonly tags: ReadonlyArray<PopularTag>
  /** The row of logos over the grid (#1177): the Casa's Serviços, or the most common of Brazil. */
  readonly serviceRow: ReadonlyArray<GalleryService>
}

/** One page of the Galeria: what the app's infinite query holds. */
export interface GalleryPage {
  readonly films: ReadonlyArray<GalleryFilm>
  /** How many films pass the filters. */
  readonly total: number
  /** The cursor of the next page, or null on the last. */
  readonly next: string | null
  /** Under a streaming service (#559): how many films the pages looked at so far, and whether this one stopped at the reach
   * before it was full ("Procurar mais"). */
  readonly streaming?: BrowseStreaming
  /** What the engine says about the filters (the streaming one off). */
  readonly warnings?: ReadonlyArray<string>
  /** The choices of the filters, on the first page only. */
  readonly options?: GalleryOptions
  /** With a title search (#1478), on the first page: the people it finds, for the row over the covers. */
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

/** A title of a page of `browseCatalog`, of its own kind (#2713), and her Nota prevista under the Nota prevista
 * order (#1702). */
const scored = (film: {
  readonly id: string
  readonly kind: 'film' | 'show'
  readonly anime?: true
  readonly title: string
  readonly secondTitle?: string
  readonly year: number | null
  readonly rating: number | null
  readonly predicted?: number | null
  readonly confidence?: number | null
}): CardSource => ({
  id: film.id,
  known: {
    kind: film.kind,
    ...(film.anime && { anime: true }),
    title: film.title,
    secondTitle: film.secondTitle,
    year: film.year,
    imdbRating: film.rating,
  },
  ...(film.predicted != null &&
    film.confidence != null && {
      predicted: { value: film.predicted, confidence: film.confidence },
    }),
})

function galleryValueOf<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** The query with only the Climas of the vocabulary, included or excluded: a link may name one outside it, which the engine
 * would refuse. */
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

/** The engine's run options for whoever looks: none for a visitor. */
const lookerOf = (person: string | null) =>
  person === null ? {} : { owner: person }

/** The filters' choices as the first page gives them: the engine's, the
 * tags the sheet offers and the row of service logos (#1177); a visitor
 * (`person` null) has no row, which reads her Casas. */
export async function firstPageOptions(
  engine: Engine,
  person: string | null,
  options: BrowseOptions,
): Promise<GalleryOptions> {
  const [tags, serviceRow] = await Promise.all([
    engine
      .run(popularTags(), lookerOf(person))
      .then((o) => galleryValueOf(o)?.tags ?? []),
    person === null ? [] : galleryServiceRow(engine, person),
  ])
  return {
    ...options,
    services: withRowServices(options.services, serviceRow),
    tags,
    serviceRow,
  }
}

async function programmeOf(search: GallerySearch) {
  if (!search.cinema) return { filters: {}, warning: undefined }
  const { cinemaProgramme } = await import('./cinema-matches')
  const { filmIds, warning } = await cinemaProgramme()
  return { filters: { filmIds }, warning }
}

type GalleryPageOptions = {
  subject?: string | null
  cursor?: string
  within?: BrowseWithin
  app?: boolean
}

function galleryWarnings(warnings: readonly string[] = [], programme?: string) {
  return programme ? [...warnings, programme] : warnings
}

async function readGalleryPage(
  engine: Engine,
  person: string | null,
  search: GallerySearch,
  { subject = person, cursor, within }: GalleryPageOptions,
) {
  const owner = lookerOf(person)
  const programme = await programmeOf(search)
  const read = (request: GallerySearch) =>
    engine
      .run(
        browseCatalog({
          ...browseRequestOf(request, subject),
          cursor,
          within,
          ...programme.filters,
        }),
        owner,
      )
      .then(galleryValueOf)
  // Only a Clima of the query needs the vocabulary before the page: with none, the two are read side by side (#1041).
  const moods = Object.keys(galleryListState(search).moods ?? {}).length > 0
  const reading = moods ? null : read(search)
  const options = galleryValueOf(await engine.run(browseOptions, owner))
  const page = await (reading ?? (options && read(knownMoods(search, options))))
  if (options === null || page === null) return null
  const warnings = galleryWarnings(page.warnings, programme.warning)
  return { page, options, warnings }
}

/** The page of the Galeria `search` asks for after `cursor` (the first without one), as the Pessoa `person` (who looks) sees
 * it, "Já vi" and "Na minha lista" about `subject` (whoever looks, but in the rating mode, #569), or null when the engine
 * cannot run here. A visitor (`person` null, #2061) reads the Catálogo alone: `visitorSearch`'s filters, and no mark,
 * progress nor Nota prevista of anyone. Only the app's cards (`app`) say why Não vi cannot take a Já vi off (#3789): the
 * site's never show it, and it weighs on every page of Explorar. */
export async function galleryPage(
  engine: Engine,
  person: string | null,
  search: GallerySearch,
  request: GalleryPageOptions = {},
): Promise<GalleryPage | null> {
  const { subject = person, cursor, app = false } = request
  const owner = lookerOf(person)
  const result = await readGalleryPage(engine, person, search, request)
  if (!result) return null
  const { page, options, warnings } = result
  const ids = page.films.map((film) => film.id)
  const about = subject === null ? null : { person: subject, films: ids }
  const other = about !== null && subject !== person ? about : null
  const [cards, seen, lists, first] = await Promise.all([
    titleCards(engine, person, page.films.map(scored), logEngineError),
    other && engine.run(personSeenOf(other), owner).then(galleryValueOf),
    other && engine.run(personWatchlistOf(other), owner).then(galleryValueOf),
    cursor === undefined ? firstPageOptions(engine, person, options) : null,
  ])
  return {
    // "Já vi" and "Na minha lista" are about `subject`, who is not whoever looks in the rating mode (#569); none for a
    // visitor's.
    films: cards.map((whole) => {
      const { seenElsewhere: _seenElsewhere, ...card } = whole
      if (!other) return app ? whole : card
      const { seen: _seen, watchlist: _watchlist, ...rest } = card
      const mark = seen?.[card.id]
      const list = lists?.[card.id]
      return {
        ...rest,
        ...(mark !== undefined && { seen: mark }),
        ...(list != null && { watchlist: list }),
      }
    }),
    total: page.total,
    next: page.next,
    ...(page.streaming !== undefined && { streaming: page.streaming }),
    ...(warnings.length > 0 && { warnings }),
    ...(first !== null && { options: first }),
    ...(cursor === undefined &&
      page.people !== undefined &&
      page.people.length > 0 && { people: page.people }),
    ...(page.predicted?.computing === true && { computing: true }),
  }
}

/** How many films pass the filters of `search` (#989), about `subject` (whoever looks), for the filter sheet's button: the
 * Galeria's `total`, the streaming services left out (#988); null when the engine cannot run here. */
async function galleryCount(
  engine: Engine,
  person: string | null,
  search: GallerySearch,
  {
    subject = person,
    within,
  }: { subject?: string | null; within?: BrowseWithin } = {},
): Promise<number | null> {
  const owner = lookerOf(person)
  const options = galleryValueOf(await engine.run(browseOptions, owner))
  if (options === null) return null
  // The sort stays: the Nota do IMDb order has its vote floor (#1700).
  const request = browseRequestOf(knownMoods(search, options), subject)
  const programme = await programmeOf(search)
  const count = galleryValueOf(
    await engine.run(
      browseCount({
        ...request,
        within,
        ...programme.filters,
      }),
      owner,
    ),
  )
  return count?.total ?? null
}

/** What the page of tags asks for: `limit` of each group, or of one. */
export type TagsAsked = { readonly group?: string; readonly limit?: number }

const tagOption = ({
  name,
  label,
}: {
  name: string
  label: string | null
}) => ({
  value: name,
  label: label ?? name,
})

/** Who looks at the tags, and the titles they come from. */
export type TagsOf = {
  readonly person: string | null
  readonly search: GallerySearch
  /** Whose Já vi and list the filters read; whoever looks when absent. */
  readonly subject?: string
  /** The page of a studio, a country or a language they are on (#3817), or the title
   * whose Parecidos they are (#3841). */
  readonly within?: BrowseWithin
  /** The titles of a list that is not the Galeria: a group's. */
  readonly listed?: (request: BrowseRequest) => BrowseCountRequest
}

/** The filters the tags are read under, or null when the engine cannot run
 * here. */
async function tagFiltersOf(
  engine: Engine,
  { person, search, subject, within, listed }: TagsOf,
): Promise<BrowseCountRequest | null> {
  const options = galleryValueOf(
    await engine.run(browseOptions, lookerOf(person)),
  )
  if (!options) return null
  const about = person === null ? null : (subject ?? person)
  const programme = await programmeOf(search)
  const request = {
    ...browseRequestOf(knownMoods(search, options), about),
    ...programme.filters,
    within,
  }
  return listed ? listed(request) : request
}

/** Every tag with a title under the filters of `search`, in its group
 * (#3371); null when the engine cannot run here. */
export async function tagMenu(
  engine: Engine,
  of: TagsOf,
  asked: TagsAsked,
): Promise<TagMenu | null> {
  const filters = await tagFiltersOf(engine, of)
  const menu =
    filters &&
    galleryValueOf(
      await engine.run(
        browseTags({ ...filters, ...asked }),
        lookerOf(of.person),
      ),
    )
  return (
    menu && {
      total: menu.total,
      top: menu.top.map(tagOption),
      groups: menu.groups.map((group) => ({
        ...group,
        tags: group.tags.map(tagOption),
      })),
    }
  )
}

/** The tags a search finds that have a title under the filters. */
export async function tagsFound(
  engine: Engine,
  of: TagsOf,
  query: string,
): Promise<Option[] | null> {
  const filters = await tagFiltersOf(engine, of)
  const found =
    filters &&
    galleryValueOf(
      await engine.run(findTags({ ...filters, query }), lookerOf(of.person)),
    )
  return found && found.map(tagOption)
}

/** The tags for the app, as the logged-in Dono looks, or a visitor. */
export const appTagMenu = (of: TagsOf, asked: TagsAsked) =>
  tagMenu(appEngine(), ofLooker(of), asked)

export const appTagsFound = (of: TagsOf, query: string) =>
  tagsFound(appEngine(), ofLooker(of), query)

const ofLooker = (of: TagsOf): TagsOf =>
  of.person === null ? { ...of, search: visitorSearch(of.search) } : of

/** What a poster says (#1695): her Já visto and the list it is on. */
export type PosterMark = Pick<GalleryFilm, 'seen' | 'watchlist'>

/** The mark of film `id`'s poster for `person`, as a page of the Galeria stamps it, read after an action in the film's sheet
 * or page changed it; null when the engine cannot run here. */
export async function posterMark(
  engine: Engine,
  person: string,
  id: string,
): Promise<PosterMark | null> {
  const marks = await posterMarks(engine, person, [id])
  return marks?.[id] ?? null
}

export async function posterMarks(
  engine: Engine,
  person: string,
  films: string[],
): Promise<Record<string, PosterMark> | null> {
  const owner = { owner: person }
  const about = { person, films }
  const [seen, lists] = await Promise.all([
    engine.run(personSeenOf(about), owner).then(galleryValueOf),
    engine.run(personWatchlistOf(about), owner).then(galleryValueOf),
  ])
  if (seen === null || lists === null) return null
  return Object.fromEntries(
    films.map((id) => [
      id,
      { seen: seen[id] ?? null, watchlist: lists[id] ?? null },
    ]),
  )
}

/** The Galeria's cover of a title read outside a page of `browseCatalog` (a Lançamento, #2458): its kind, title and poster, her
 * Nota prevista when there is one, and the mark `posterMarks` read for it. */
export const markedCover = (
  film: {
    readonly id: string
    readonly title: string
    readonly secondTitle?: string
    readonly poster: string | null
    readonly predicted: number | null
    readonly confidence: number | null
    readonly kind: 'film' | 'show'
    readonly anime?: true
  },
  mark: PosterMark | undefined,
): GalleryFilm => ({
  id: film.id,
  ...(film.kind === 'show' && { kind: 'show' }),
  ...(film.anime && { anime: true }),
  title: film.title,
  secondTitle: film.secondTitle,
  poster: film.poster ?? undefined,
  ...mark,
  ...(film.predicted !== null && {
    predicted: { value: film.predicted, confidence: film.confidence ?? 0 },
  }),
})

/** The mark of a poster for the app, as the logged-in Dono sees it. */
export const appPosterMark = (person: string, id: string) =>
  posterMark(appEngine(), person, id)

/** The count of the filters for the app, as the logged-in Dono looks. */
export const appGalleryCount = (
  person: string,
  search: GallerySearch,
  of: { subject?: string; within?: BrowseWithin } = {},
) => galleryCount(appEngine(), person, search, of)

/** The Galeria page for the app, as the logged-in Dono sees it. */
export const appGallery = (
  person: string,
  search: GallerySearch,
  cursor?: string,
  within?: BrowseWithin,
) => galleryPage(appEngine(), person, search, { cursor, within })

/** Explorar's pages as visitors read them, kept 10 minutes (#2061). */
// Bound the full grids retained across thousands of distinct studio URLs.
const visitorGalleries = visitorCache<GalleryPage | null>({ max: 64 })

/** The Galeria page for the app as a visitor reads it (#2061): the same for
 * every visitor, so it is kept by the query and the cursor. */
export function appVisitorGallery(
  search: GallerySearch,
  cursor?: string,
  within?: BrowseWithin,
) {
  const asked = visitorSearch(search)
  if (asked.cinema)
    return galleryPage(appEngine(), null, asked, { cursor, within })
  return visitorGalleries.read(
    `${within ? `${within.kind}/${within.id}` : ''}${galleryHref(asked)}#${cursor ?? ''}`,
    (spoil) =>
      galleryPage(spoiledOnFailure(appEngine(), spoil), null, asked, {
        cursor,
        within,
      }),
  )
}

/** The count of the filters for the app, as a visitor looks (#2061). */
export const appVisitorGalleryCount = (
  search: GallerySearch,
  within?: BrowseWithin,
) => galleryCount(appEngine(), null, visitorSearch(search), { within })

/** Matches for a search in the filter sheet or a chip's QID from a link. */
export async function appFilterItems(field: FilterItemField, query: string) {
  return (
    galleryValueOf(await appEngine().run(searchFilterItems(field, query))) ?? []
  )
}

// The Galeria's rating mode (#569, map #452): whose taste the logged-in Dono rates (herself, or a Pessoa who is no
// Dono: a guest, a kid; another Dono rates for herself), the films that Pessoa has not seen, and Pronto, which writes
// the Notas and the films seen without one to her file in one commit (`personRate`). Server only.

/** The logged-in Dono who rates: her Pessoa, and her name and e-mail for the commit. */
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
      /** She is no Dono and has no birth year: the page asks it, so the grid can start at her age (#1222). */
      readonly askAge?: boolean
      /** The page of the Galeria asked for; null when the engine cannot run here. */
      readonly gallery: GalleryPage | null
    }
  | { readonly kind: 'refused'; readonly reason: 'dono' | 'pessoa' }
  | { readonly kind: 'unavailable' }

type Whose =
  | { readonly kind: 'ok'; readonly progress: RatingProgress }
  | { readonly kind: 'refused'; readonly reason: RatingModeRefusal }

/** Whose taste `pessoa` names, if the Dono `viewer` may rate for her. */
async function whoseRating(
  engine: Engine,
  viewer: Viewer,
  pessoa: string | undefined,
): Promise<Whose> {
  const outcome: Outcome<RatingProgress> = await engine.run(
    ratingProgress({ person: pessoa ?? viewer.person }),
    {
      owner: viewer.person,
    },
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
    askAge: !progress.owner && progress.birthYear === null,
    gallery: await galleryPage(engine, viewer.person, ratingFilters(search), {
      subject: progress.person,
      cursor,
    }),
  }
}

/** What Pronto saved, as the bar counted it before (#1420): the Notas (a film given one and "Vi, sem nota" too keeps the
 * Nota), and apart the films seen without one. */
const writtenAnswer = (draft: {
  ratings: readonly { film: string }[]
  seen: readonly string[]
}): Pick<RatingModeSearch, 'feito' | 'vistos'> => {
  const rated = new Set(draft.ratings.map(({ film }) => film))
  const seen = new Set(draft.seen.filter((film) => !rated.has(film))).size
  return { feito: rated.size, ...(seen > 0 && { vistos: seen }) }
}

/** `POST /galeria/avaliar/enviar?<the page's query>`: writes the draft to the Pessoa of `pessoa`, signed by the logged-in
 * Dono, and goes back to the page saying how many (`feito`, `vistos`) or why not (`erro`). */
async function rateModeAction(
  request: RateModeCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const search = ratingModeSearch(Object.fromEntries(request.search))
  // Her own goes back to the list she was on, with Dar notas on or off
  // (#3174).
  const page = search.pessoa
    ? { ...search, avaliar: 1 as const }
    : exploreRouteSearch(Object.fromEntries(request.search))
  const back = (answer: Pick<RatingModeSearch, 'feito' | 'vistos' | 'erro'>) =>
    destination(exploreHref({ ...page, ...answer }))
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
  const { owner, origin } = await actingIdentity(request.http)
  return rateModeAction(request, owner, appEngine(), origin)
}

// A card's Já vi (#562, #2968): what she says of a title from its sheet, written to the logged-in Dono's own file
// through the `pessoa` actions that exist (a Já visto with or without a Nota, `personSeen`; the Reveria's Declarado,
// `personState`), and "Desfazer", which takes back the Fatos it has just written (`personRemove`). Server only.

type Mark = Extract<SeenRequest, { kind: 'mark' }>

/** The Fato just written, if it is new: "Desfazer" takes only that back. */
const undoOf = (
  kind: 'seen' | 'stated',
  written: { readonly new: boolean; readonly factId: string },
): UndoToken[] => (written.new ? [`${kind}:${written.factId}`] : [])

/** The Já visto, and for a Reveria her Declarado after it. */
export async function mark(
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
export async function undoGalleryMark(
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

// A card's Minha lista (#566, #2968): the toggle in its sheet puts the film on the logged-in Dono's Lista do
// filmes (`watchlistAdd`) or takes it off (`watchlistRemove`), and answers the list the film is on now. Server only.

/** Writes the toggle, then reads the list the film is on now. */
export async function toggle(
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

// The Grade de sementes of Nova Sessão (#499, map #455): the engine's `seedGrid` and `expandSeed`, and the tiles'
// covers (`filmCovers`, the TMDB poster only: the whole public card asked the Ficha técnica of 24 films one by one,
// #888). The grid comes without its covers, which the form asks for apart, a few at a time, so the titles show while
// TMDB answers (#1507); the 3 tiles a pick opens come with theirs. The tile keeps the Catálogo's title, the Título
// brasileiro (TMDB's pt-BR title among its sources, #468). Server only.

/** A tile as the grid draws it, the app's too. */
export type GridTile = SharedTile

/** The grid's tiles, or a refusal (a Presente the engine does not know,
 * the engine down): the grid then stays out of the form. */
export type SeedAnswer =
  | { readonly tiles: ReadonlyArray<GridTile>; readonly maxPicks: number }
  | { readonly refused: true }

export type SeedExpansionAnswer =
  | { readonly tiles: ReadonlyArray<GridTile> }
  | { readonly refused: true }

const REFUSED = { refused: true } as const

/** Logs an engine failure that is not the Dono's request. */
const logFailure = ({ code, message }: { code: string; message: string }) => {
  if (code !== 'invalid_usage') console.error(`engine: ${code}: ${message}`)
}

/** A tile as the grid draws it, with the cover `poster`. */
const gridTile = (
  tile: Omit<SeedTile, 'origin'>,
  poster: string | null,
): GridTile => ({
  id: tile.id,
  title: tile.title,
  year: tile.year,
  poster,
  newToThem: tile.newToThem,
})

/** The films' covers, at the size a tile draws them: null for a film with
 * none, and for all of them when TMDB is out of reach; empty when the engine
 * failed. */
async function seedCovers(
  run: Engine['run'],
  films: ReadonlyArray<string>,
): Promise<Record<string, string | null>> {
  const covers = await run(filmCovers({ films }))
  if (covers.exitCode !== 0) {
    logFailure(covers.output.error)
    return {}
  }
  const posters = covers.output
  return Object.fromEntries(
    films.map((id) => [id, posters[id]?.replace('/w185/', '/w342/') ?? null]),
  )
}

/** The tiles with their covers; a tile with no cover keeps its title. */
export async function withCovers(
  run: Engine['run'],
  tiles: ReadonlyArray<Omit<SeedTile, 'origin'>>,
): Promise<GridTile[]> {
  const posters = await seedCovers(
    run,
    tiles.map((tile) => tile.id),
  )
  return tiles.map((tile) => gridTile(tile, posters[tile.id] ?? null))
}

/** The grid for the Presentes, the picked tiles first, without the covers (`seedCovers`). */
async function seedTiles(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    picked?: readonly string[]
    kind?: 'show'
    /** The filters over the grid (#1582). */
    filters?: SeedGridFilters
  },
): Promise<SeedAnswer> {
  const outcome = await run(seedGrid(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  const { tiles, maxPicks } = outcome.output
  return { tiles: tiles.map((tile) => gridTile(tile, null)), maxPicks }
}

/** The 3 tiles a picked tile opens, right after it. */
async function seedExpansion(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    filmId: string
    shown: readonly string[]
    kind?: 'show'
  },
): Promise<SeedExpansionAnswer> {
  const outcome = await run(expandSeed(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  return { tiles: await withCovers(run, outcome.output) }
}

// Pessoas (map #72, W4): the list, a Pessoa's page with her taste, and every `pessoa` action the engine has (#87,
// #88). The pages read through `People`; a form posts to `/pessoas/<slug>/acao`, which runs the action as the
// logged-in Dono (the commit's author) and goes back to the page with what happened. Server only.

export type { Owner }

/** A Pessoa in the list, with how much the filmes knows of her: her Notas (null without a database) and her Vetos. */
export type PersonEntry = {
  person: string
  name: string
  aliases: string[]
  owner: boolean
  ratings: number | null
  vetoes: number
  /** A child's age (#1116), on her row (#1222); absent for anyone else. */
  childAge?: number
}

/** A tag group a Veto or an open question can name. */
export type TagGroupChoice = { key: string; label: string }

/** What a Pessoa's page shows: `pessoa ver`, the tag groups for the Veto form, and who is looking (her own page has no
 * Relatos: what a Dono says of herself is a Declarado). */
export type PersonPage = Omit<
  PersonView,
  'imports' | 'warning' | 'favorites'
> & {
  /** Her Favoritos, each with its poster (#2834). */
  favorites: ProfileFavorite[]
  items?: import('@filmes/finder/client').TasteItem[]
  tagGroups: TagGroupChoice[]
  /** The logged-in Dono, as a page may show her: no email. */
  viewer: Pick<Owner, 'person' | 'name' | 'admin'>
  /** Only for an admin (#166): the e-mail she logs in with, or the one
   * her file holds while she is not a Dono; null for none. */
  access?: { email: string | null }
  /** The Sessões she was in, the latest three, and her Satisfação. */
  sessions: PersonSessions
  /** Whether an import holds her history: she cannot be taken out. */
  imported: boolean
  /** What her Notas say she likes (#273): her genres and directors; null
   * when the engine could not read them (the page does without). */
  likes: TasteSummary | null
  /** How close each other Pessoa rates the films both rated (#403); null
   * when the engine could not read it (the page does without). */
  compatibility: Compatibility | null
  /** On her own page only (#518): the Contas that keep her, which she may
   * take away; absent elsewhere, or when the engine could not say. */
  keepers?: Keeper[]
  /** She is no Dono and has fewer Notas than the ruler's minimum: the
   * Dono who looks may rate for her in the rating mode (#571). */
  ratingMode?: boolean
  /** Her Notas on her scale and `[rating_percentile] min_ratings`: the one count and goal every screen says (#923); absent
   * when the engine could not read them. */
  progress?: { rated: number; needed: number }
}

/** What the screens and the actions need from the engine. */
export interface People {
  /** As `viewer` (the logged-in Dono's slug) sees them (#920). */
  list(viewer?: string): Promise<Outcome<PersonEntry[]>>
  view(person: string): Promise<Outcome<PersonView>>
  sessions(person: string): Promise<Outcome<PersonSessions>>
  /** The genres and directors of the films she gave a high Nota. */
  taste(person: string): Promise<Outcome<TasteSummary>>
  /** Her Compatibilidade with each other Pessoa (#403). */
  compatibility(
    person: string,
    viewer?: string,
  ): Promise<Outcome<Compatibility>>
  /** Her Notas on her scale against the ruler's minimum (#571). */
  progress(person: string): Promise<Outcome<RatingProgress>>
  tagGroups(): Promise<Outcome<TagGroupChoice[]>>
  /** Her Favoritos with their posters. */
  withPosters(favorites: PersonView['favorites']): Promise<ProfileFavorite[]>
  /** The Contas that keep her (#518): only she asks. */
  keepers(person: string): Promise<Outcome<Keeper[]>>
  /** The e-mail in her file, for the admin's Acesso section. */
  email(person: string): Promise<Outcome<string | null>>
  /** Runs the action on the Pessoa as `owner`, who signs the commit; says what happened. */
  act(
    person: string,
    action: PersonAction,
    owner: Acting,
  ): Promise<Outcome<PersonDone>>
  /** Creates a Pessoa as the logged-in Dono, who signs the commit; gives her slug. */
  create(input: NewPersonForm, owner: Owner): Promise<Outcome<string>>
}

const ok = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })

/** The outcome's value through `f`; an error goes on as it is. */
const map = async <A, B>(
  outcome: Promise<Outcome<A>>,
  f: (a: A) => B,
): Promise<Outcome<B>> => {
  const done = await outcome
  return done.exitCode === 0 ? ok(f(done.output)) : done
}

/** The next request, after this one succeeded. */
const chain = async <A, B>(
  outcome: Promise<Outcome<A>>,
  next: (a: A) => Promise<Outcome<B>>,
): Promise<Outcome<B>> => {
  const done = await outcome
  return done.exitCode === 0 ? next(done.output) : done
}

const newOrSame = (added: boolean): PersonNotice =>
  added ? 'gravado' : 'igual'

/** The run options of `viewer`: a Dono with no Conta yet sees no other Conta's Pessoa (#920). */
const asViewer = (viewer: string | undefined) =>
  viewer === undefined ? undefined : { owner: viewer }

export function peopleFromEngine(engine: Engine): People {
  return {
    list: async (viewer) => {
      const ages = await engine.run(childAges)
      const childAge = ages.exitCode === 0 ? ages.output : {}
      return chain(engine.run(readVisiblePeople, asViewer(viewer)), (people) =>
        map(engine.run(peopleCounts, asViewer(viewer)), (counts) =>
          people.map(({ slug, name, aliases, owner }, i) => ({
            person: slug,
            name,
            aliases: [...aliases],
            owner,
            ratings: counts[i]?.ratings ?? null,
            vetoes: counts[i]?.vetoes ?? 0,
            ...(childAge[slug] !== undefined && { childAge: childAge[slug] }),
          })),
        ),
      )
    },
    view: (person) =>
      engine.run(
        personView(person, { predictionError: true, tasteAnalysis: true }),
      ),
    sessions: (person) => engine.run(personSessions(person)),
    taste: (person) => engine.run(tasteSummary({ person })),
    compatibility: (person, viewer) =>
      engine.run(personCompatibility({ person }), asViewer(viewer)),
    withPosters: (favorites) => withPosters(engine, favorites),
    keepers: (person) => map(engine.run(personKeepers(person)), (k) => [...k]),
    progress: (person) => engine.run(ratingProgress({ person })),

    email: (person) => map(engine.run(resolvePerson(person)), (p) => p.email),
    create: (input, owner) =>
      map(
        engine.run(personCreate({ ...input, author: ownerAuthor(owner) }), {
          owner: owner.person,
        }),
        (made) => made.person,
      ),
    tagGroups: () =>
      map(engine.run(readTagGroups), (groups) =>
        [...groups].map(([key, { label }]) => ({ key, label })),
      ),
    act(person, action, owner) {
      // As the Dono: the engine refuses a Relato only about her.
      const run: Engine['run'] = (effect) =>
        engine.run(effect, { owner: owner.person })
      const by = { person, author: ownerAuthor(owner) }
      return isFactWrite(action)
        ? writeFact(run, by, action, owner)
        : changeFile(run, by, action)
    },
  }
}

type By = { person: string; author: Author }

/** The actions that write a Fato about her, which say whether it is new. */
type FactWrite = Extract<
  PersonAction,
  { kind: 'state' | 'report' | 'seen' | 'veto' }
>

const FACT_WRITES: ReadonlySet<PersonAction['kind']> = new Set<
  PersonAction['kind']
>(['state', 'report', 'seen', 'veto'])

const isFactWrite = (action: PersonAction): action is FactWrite =>
  FACT_WRITES.has(action.kind)

/** A Declarado, a Relato, a Já visto or a Veto. */
function writeFact(
  run: Engine['run'],
  by: By,
  action: FactWrite,
  owner: Acting,
): Promise<Outcome<PersonNotice>> {
  const added = (r: { new: boolean }) => newOrSame(r.new)
  switch (action.kind) {
    case 'state':
      return map(run(personState({ ...by, ...statement(action) })), added)
    case 'report':
      return map(
        run(
          personReport({
            ...by,
            ...statement(action),
            source: action.source ?? reportSource(owner.name),
          }),
        ),
        added,
      )
    case 'seen': {
      const { kind: _kind, ...watch } = action
      return map(run(personSeen({ ...by, ...watch })), added)
    }
    case 'veto': {
      const { text, target, group } = action
      return map(run(personVeto({ ...by, text, target, group })), added)
    }
  }
}

function skipQuestion(
  run: Engine['run'],
  by: By,
  action: Extract<PersonAction, { kind: 'skip' }>,
) {
  return map(
    run(
      personSkip({
        ...by,
        text: action.text,
        subject: action.subject,
        group: action.subject !== undefined && isGroup(action.subject),
      }),
    ),
    (r): PersonNotice => (r.dropped ? 'saiu' : 'pulada'),
  )
}

/** What else changes her file: a question skipped or answered, an item taken out, her access, the Pessoa herself. */
function changeFile(
  run: Engine['run'],
  by: By,
  action: Exclude<PersonAction, FactWrite>,
): Promise<Outcome<PersonDone>> {
  switch (action.kind) {
    case 'skip':
      return skipQuestion(run, by, action)
    case 'answer':
      return answer(run, by, action)
    case 'remove':
      return map(
        run(personRemove({ ...by, kind: action.what, id: action.id })),
        (): PersonNotice => 'removido',
      )
    case 'edit':
      return map(
        run(personEdit({ ...by, ...editInput(action) })),
        (r): PersonDone =>
          r.changed ? { notice: 'editado', item: r.edited.factId } : 'igual',
      )
    case 'grant':
    case 'revoke':
      return access(run, by, action)
    case 'delete':
      return map(run(personDelete(by)), ({ households }): PersonNotice => {
        forgetGoneHouseholds(households)
        return 'removida'
      })
    case 'dropKeeper':
      return map(
        run(removeKeeper({ person: by.person, keeper: action.keeper })),
        (r): PersonNotice => (r.removed ? 'cuidador-tirado' : 'igual'),
      )
    case 'favorites':
      return map(
        run(favoritesSet({ ...by, films: action.films })),
        (): PersonNotice => 'gravado',
      )
    case 'rename':
      return map(run(personRename({ ...by, name: action.name })), (r) =>
        newOrSame(r.new),
      )
    case 'birthYear':
      return map(
        run(childBirthYearSet({ ...by, birthYear: action.birthYear })),
        (r): PersonNotice =>
          !r.new ? 'igual' : action.birthYear === null ? 'removido' : 'gravado',
      )
    case 'want':
      return map(run(watchlistAdd({ ...by, film: action.film })), (r) =>
        newOrSame(r.new),
      )
    case 'unwant':
      return map(
        run(watchlistRemove({ ...by, film: action.film })),
        (): PersonNotice => 'removido',
      )
    case 'skipFiller':
      return map(
        run(setSkipFiller({ ...by, show: action.show, skip: action.skip })),
        newOrSame,
      )
    case 'showState':
      return map(
        run(setShowState({ ...by, show: action.show, state: action.state })),
        (r) => newOrSame(r.changed),
      )
  }
}

/** Gives or takes her access (#166); the route lets only an admin here. */
const access = (
  run: Engine['run'],
  by: { person: string; author: Author },
  action: Extract<PersonAction, { kind: 'grant' | 'revoke' }>,
): Promise<Outcome<PersonNotice>> =>
  action.kind === 'grant'
    ? map(
        run(grantAccess({ ...by, email: action.email })),
        (): PersonNotice => 'acesso-dado',
      )
    : map(run(revokeAccess(by)), (r) => (r.new ? 'acesso-tirado' : 'igual'))

/** The engine's edit from the form's: every field it sends. */
const editInput = (action: Edit) => {
  switch (action.what) {
    case 'seen':
      return {
        kind: action.what,
        id: action.id,
        ...(action.rating !== undefined && { rating: action.rating }),
        ...(action.source !== undefined && { source: action.source }),
        ...(action.watched !== undefined && { watched: action.watched }),
        ...(action.rewatch !== undefined && { rewatch: action.rewatch }),
        ...(action.text !== undefined && { text: action.text }),
        ...(action.spoiler !== undefined && { spoiler: action.spoiler }),
        ...(action.private !== undefined && { private: action.private }),
      }
    case 'veto':
      return {
        kind: action.what,
        id: action.id,
        text: action.text,
        target: action.target,
      }
    case 'stated':
    case 'report':
      return {
        kind: action.what,
        id: action.id,
        text: action.text,
        target: action.target,
        reaction: action.reaction,
        ...(action.source !== undefined && { source: action.source }),
      }
  }
}

/** A subject that is not an entity (Q..., or TMDB's id) is a tag group's
 * key. */
const isGroup = (subject: string) => !/^(Q|tmdb-)/.test(subject)

const statement = (
  action: Extract<PersonAction, { kind: 'state' | 'report' }>,
) => ({
  text: action.text,
  target: action.target,
  reaction: action.reaction,
  source: action.source,
})

/** An answer to an open question becomes a Declarado (about her subject, when it is a Catalog entity), and the question
 * leaves her file. Two writes: if the Declarado fails, the question stays. */
async function answer(
  run: Engine['run'],
  by: { person: string; author: Author },
  action: Extract<PersonAction, { kind: 'answer' }>,
): Promise<Outcome<PersonNotice>> {
  const open = await run(personQuestions(by.person))
  if (open.exitCode !== 0) return open
  const question = open.output.openQuestions.find(
    (q) => q.factId === action.question,
  )
  if (!question) return refusedItem
  const about =
    question.subject !== null && !isGroup(question.subject)
      ? question.subject
      : undefined
  return chain(
    run(
      personState({
        ...by,
        text: action.text,
        target: about,
        reaction: about === undefined ? undefined : action.reaction,
      }),
    ),
    () =>
      map(
        run(
          personRemove({ ...by, kind: 'open_question', id: question.factId }),
        ),
        (): PersonNotice => 'respondida',
      ),
  )
}

const refusedItem: Outcome<never> = {
  exitCode: 1,
  output: {
    error: {
      code: 'unknown_open_question',
      message: 'a pergunta já não está aberta',
    },
  },
}

/** What `/pessoas` lists; null when the engine cannot run here. */
export async function peopleList(
  people: People,
  viewer?: string,
): Promise<PersonEntry[] | null> {
  const list = await people.list(viewer)
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return list.output
}

/** What `/pessoas/<slug>` shows to the logged-in Dono: her page, `'unknown'` when no Pessoa has that slug, or null when the
 * engine cannot run here. */
export async function personPage(
  person: string,
  people: People,
  owner: Owner,
): Promise<PersonPage | 'unknown' | null> {
  const view = await people.view(person)
  if (view.exitCode !== 0) {
    if (view.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(view)
    return null
  }
  const [groups, sessions, taste, compatibility, progress, favorites] =
    await Promise.all([
      people.tagGroups(),
      people.sessions(person),
      people.taste(person),
      compatibilityOf(people, person, owner.person),
      people.progress(person),
      people.withPosters(view.output.favorites),
    ])
  if (groups.exitCode !== 0) {
    logEngineError(groups)
    return null
  }
  if (sessions.exitCode !== 0) {
    logEngineError(sessions)
    return null
  }
  if (taste.exitCode !== 0) logEngineError(taste)
  const { imports, warning: _warning, ...page } = view.output
  const viewer = { person: owner.person, name: owner.name, admin: owner.admin }
  const keepers =
    // Her own to say, and to change (#3677).
    page.person === owner.person && !owner.borrowed
      ? await keepersOf(page.person, people)
      : undefined
  const read = {
    ...page,
    favorites,
    ...(keepers && { keepers }),
    ...tasteView(view.output, groups.output).permitted(),
    tagGroups: groups.output,
    viewer,
    sessions: sessions.output,
    imported: imports.length > 0,
    likes: taste.exitCode === 0 ? taste.output : null,
    compatibility,
    ratingMode: progress.exitCode === 0 && callsRatingMode(progress.output),
    ...(progress.exitCode === 0 && {
      progress: {
        rated: progress.output.rated,
        needed: progress.output.needed,
      },
    }),
  }
  if (!owner.admin) return read
  const access = await accessOf(page.person, people)
  return access && { ...read, access }
}

/** Whom she agrees with, as `viewer` may see it; null when the engine cannot say (the page does without). */
export async function compatibilityOf(
  people: Pick<People, 'compatibility'>,
  person: string,
  viewer: string,
): Promise<Compatibility | null> {
  const compatibility = await people.compatibility(person, viewer)
  if (compatibility.exitCode === 0) return compatibility.output
  logEngineError(compatibility)
  return null
}

/** Her keepers, for her own page; undefined when the engine cannot say (the page does without). */
async function keepersOf(
  person: string,
  people: People,
): Promise<Keeper[] | undefined> {
  const keepers = await people.keepers(person)
  if (keepers.exitCode === 0) return keepers.output
  logEngineError(keepers)
  return undefined
}

/** A Pessoa no Dono, below the ruler's minimum: her page links to the
 * rating mode for her (#571). A Dono rates for herself, on Meu gosto. */
const callsRatingMode = (progress: RatingProgress) =>
  !progress.owner && progress.rated < progress.needed

/** Her e-mail, for an admin's Acesso section; null when the engine cannot run here. */
async function accessOf(
  person: string,
  people: People,
): Promise<{ email: string | null } | null> {
  const email = await people.email(person)
  if (email.exitCode === 0) return { email: email.output }
  logEngineError(email)
  return null
}

/** The page's reason for each of the engine's that an action can meet: giving or taking access (#166). */
const ACCESS_REFUSALS: Partial<Record<ErrorReason, PersonRefusal>> = {
  email_required: 'email',
  invalid_email: 'email',
  email_taken: 'email-usado',
  already_owner: 'ja-dono',
  own_access: 'proprio-acesso',
  is_owner: 'e-dono',
  has_imports: 'tem-import',
  in_session: 'em-sessao',
  duplicate_item: 'repetido',
  name_taken: 'nome-usado',
  name_too_long: 'nome-longo',
  reserved_name: 'nome-reservado',
  birth_year: 'nascimento',
}

/** Why an action was refused, from the engine's error. */
function refusalOf(outcome: { output: ErrorOutput }): PersonRefusal {
  const { code, reason } = outcome.output.error
  const access = reason === undefined ? undefined : ACCESS_REFUSALS[reason]
  if (access !== undefined) return access
  if (code === 'unknown_target') return 'alvo'
  if (code === 'invalid_usage') return 'pedido'
  if (code.startsWith('unknown_') || code.startsWith('ambiguous_'))
    return 'item'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** `POST /pessoas/<slug>/acao`: runs the form's action as the logged-in Dono, who signs the commit, and goes back to her
 * page saying what happened (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this site (the `Origin`, as
 * the logout checks): the page gate does not cover this route. Giving or taking access is for an admin only. */
export async function personAction(
  request: Pick<PersonActionCommand, 'headers' | 'data'>,
  person: string,
  owner: Owner | null,
  people: People,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const back = backTo(personPath(person, person === poster.person), form)
  const action = parseAction(form)
  if (!action) {
    const problem = formProblem(form)
    return destination(
      back({
        erro: 'pedido',
        ...(problem && { campo: problemParam(problem) }),
      }),
    )
  }
  if (isAccessAction(action) && !poster.admin)
    return rejected('Só um admin dá ou tira acesso', 403)
  const outcome = await people.act(person, action, poster)
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_person')
      return destination('/pessoas?erro=pessoa')
    return destination(back({ erro: refusalOf(outcome) }))
  }
  const done = outcome.output
  if (done === 'removida') return destination('/pessoas?feito=removida')
  // Her birth year from Avaliar pela Galeria (#1222): back there, at her age's "Classificação até".
  if (form.back === 'avaliar')
    return destination(await ratingAt(people, person))
  return destination(
    typeof done === 'string'
      ? back({ feito: done })
      : back({ feito: done.notice, item: done.item }),
  )
}

/** Avaliar pela Galeria for her, at her age when she is a child. */
async function ratingAt(people: People, person: string): Promise<string> {
  const progress = await people.progress(person)
  const age = progress.exitCode === 0 ? progress.output.childAge : null
  return ratingModeFor(person, age ?? undefined)
}

/** Her page's address after a form (#273): the query says what happened and in which ficha (`em`), and the fragment brings
 * the page back to that ficha, where the form was. */
const backTo =
  (path: string, form: PersonActionInput) =>
  (query: Record<string, string>): string => {
    // The Guia de início's name form comes back home (#926).
    if (form.back === 'inicio')
      return `/?${new URLSearchParams({ ...query, em: 'nome' }).toString()}#guia`
    const spot = spotOf(form)
    const params = new URLSearchParams({
      ...query,
      ...(spot !== undefined && { em: spot }),
    })
    // Meu gosto's Conta and Dados are pages of their own (#1419).
    const to =
      (path === MY_TASTE && movedPart(params.toString())) ||
      `${path}?${params.toString()}`
    return `${to}${spot === undefined ? '' : `#${spot}`}`
  }

/** The create form's reason for each of the engine's (`createPerson`). */
const CREATE_REFUSALS: Record<ErrorReason, PersonCreateRefusal> = {
  anime_json: 'indisponivel',
  anime_scale: 'indisponivel',
  anime_xml: 'indisponivel',
  anime_gzip: 'indisponivel',
  anime_large: 'indisponivel',
  anime_empty: 'indisponivel',
  anime_manga: 'indisponivel',
  anime_entities: 'indisponivel',
  profile_locked: 'indisponivel',
  borrowed_profile: 'indisponivel',
  slug_taken: 'existe',
  name_taken: 'nome-usado',
  invalid_slug: 'nome',
  reserved_name: 'reservado',
  email_required: 'email',
  invalid_email: 'email',
  email_not_owner: 'email',
  email_taken: 'email-usado',
  // Not met on create: giving or taking access.
  already_owner: 'indisponivel',
  own_access: 'indisponivel',
  household_access_ended: 'indisponivel',
  // Not met on create: reading a Pessoa's Trakt (#269).
  trakt_user_missing: 'indisponivel',
  trakt_private: 'indisponivel',
  trakt_not_linked: 'indisponivel',
  trakt_stopped: 'indisponivel',
  trakt_off: 'indisponivel',
  trakt_partial: 'indisponivel',
  // Not met on create: Não vi on the film page (#2029).
  seen_elsewhere: 'indisponivel',
  playback_off: 'indisponivel',
  playback_terms: 'indisponivel',
  undo_expired: 'indisponivel',
  // Not met on create: taking a Pessoa out.
  is_owner: 'indisponivel',
  has_imports: 'indisponivel',
  in_session: 'indisponivel',
  // Not met on create: an edit equal to another item (#330).
  duplicate_item: 'indisponivel',
  // Not met on create: changing a Session (map #369).
  not_attending: 'indisponivel',
  // Not met on create: a Voto after Hoje é este (#398).
  votes_closed: 'indisponivel',
  votes_open: 'indisponivel',
  not_a_no: 'indisponivel',
  // Not met on create: a guest joining by the Session's link (#399).
  name_required: 'nome',
  name_too_long: 'nome',
  not_guest: 'indisponivel',
  // Not met on create: a Programa pessoal (#634).
  program_name_taken: 'indisponivel',
  empty_program: 'indisponivel',
  // Not met on create: taking an imported film off the Lista do Finder (#564).
  imported_watchlist: 'indisponivel',
  nomination_refused: 'indisponivel',
  // A child's birth year on create (#1222); a Dono's never reaches the engine, the form drops it.
  owner_child: 'nascimento',
  birth_year: 'nascimento',
  // Not met on create: more than 4 Favoritos (#660).
  too_many_favorites: 'indisponivel',
  // Not met on create: managing a Casa (#485).
  not_owner: 'indisponivel',
  not_member: 'indisponivel',
  last_owner: 'indisponivel',
  // Not met on create: a Casa's Serviços (#494).
  unknown_service: 'indisponivel',
  // Not met on create: deleting one's Conta (#606).
  wrong_handle: 'indisponivel',
  git_store: 'indisponivel',
  // Not met on create: the sign-up step (#2534).
  adult_required: 'indisponivel',
  terms_required: 'indisponivel',
  visibility_required: 'indisponivel',
  // Not met on create: closing a Perfil not her own (#591).
  not_self: 'indisponivel',
  // Not met on create: a Lista over its films (#595).
  too_many_films: 'indisponivel',
  // Not met on create: a Seguir (#597).
  self_follow: 'indisponivel',
  no_account: 'indisponivel',
  // Not met on create: a Convite de amizade (#3201).
  child: 'indisponivel',
  profile_closed: 'indisponivel',
  profile_hidden: 'indisponivel',
  invite_closed: 'indisponivel',
  // Not met on create: a Curtida or a Comentário público (#601).
  invalid_target: 'indisponivel',
  self_heart: 'indisponivel',
  // Past the Conta's quota of Pessoas (#527); the others are not met on create.
  people_quota: 'limite-pessoas',
  sessions_quota: 'indisponivel',
  imports_quota: 'indisponivel',
  // Not met on create: Moderação (#603).
  self_block: 'indisponivel',
  self_flag: 'indisponivel',
  not_admin: 'indisponivel',
  invalid_reason: 'indisponivel',
  text_required: 'indisponivel',
  text_too_long: 'indisponivel',
  // Not met on create: Restaurar de um pacote (#642).
  not_my_data: 'indisponivel',
  unknown_version: 'indisponivel',
  // Not met on create: a Retrospectiva not offered yet (#927).
  not_offered: 'indisponivel',
  opensubtitles_login: 'indisponivel',
  opensubtitles_refused: 'indisponivel',
  opensubtitles_unavailable: 'indisponivel',
  debrid_refused: 'indisponivel',
  debrid_unavailable: 'indisponivel',
  deepl_refused: 'indisponivel',
  deepl_unavailable: 'indisponivel',
  key_not_needed: 'indisponivel',
  key_request_answered: 'indisponivel',
}

/** Why the engine refused a new Pessoa, by its reason; without one, it failed, and the log says how. */
export function createRefusalOf(outcome: {
  output: ErrorOutput
}): PersonCreateRefusal {
  const { reason } = outcome.output.error
  if (reason !== undefined) return CREATE_REFUSALS[reason]
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Back to the list with the reason and what was typed. */
function refusedCreate(
  refusal: PersonCreateRefusal,
  typed: TypedPerson,
): Result {
  const params = new URLSearchParams({ erro: refusal })
  for (const [name, value] of Object.entries(queryOfTyped(typed)))
    if (value !== undefined) params.set(name, value)
  return destination(`/pessoas?${params.toString()}`)
}

/** `POST /pessoas/nova/enviar`: creates the Pessoa of the form as the logged-in Dono, who signs the commit, and opens her
 * page (`?feito=criada`); refused, back to `/pessoas` with why and what was typed. The engine syncs her into the database in
 * the same write, so she is a Presente at once. */
async function personCreateAction(
  request: PersonCreateCommand,
  owner: Owner | null,
  people: People,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const typed = typedPerson(form)
  const input = parseNewPerson(form)
  if (typeof input === 'string') return refusedCreate(input, typed)
  const outcome = await people.create(input, poster)
  if (outcome.exitCode !== 0)
    return refusedCreate(createRefusalOf(outcome), typed)
  return destination(`${personPath(outcome.output, false)}?feito=criada`)
}

/** The logged-in Dono as the commit's author: the engine's `authorOf` of her file, which the login read with the engine's
 * own reader (the email in lower case). */
/** Who an action runs as: the Pessoa whose run it is, and her name and e-mail, which sign the commit. A logged-in Dono is
 * one; so is a profile of a paired TV, acting in her own file. */
export type Acting = Pick<Owner, 'person' | 'name' | 'email'>

export const ownerAuthor = (owner: Acting): Author => ({
  name: owner.name,
  email: owner.email,
})

// --- the home's setup guide (#143) ------------------------------------------

/** What the home's setup guide needs from the engine: where the Dono stands, and keeping a step she skips in her file. */
export interface SetupGuideSource {
  guide(owner: Owner): Promise<Outcome<SetupGuide>>
  /** Keeps the step skipped in her file, in a commit she signs. */
  skip(owner: Owner, step: SetupStep): Promise<Outcome<SkipSetupResult>>
}

/** The guide over the engine; `connected` says whether the Claude app
 * connected with an email, which only `auth.sqlite` knows. */
function setupGuideFromEngine(
  engine: Engine,
  connected: (email: string) => boolean,
): SetupGuideSource {
  return {
    guide: (owner) =>
      engine.run(
        setupGuide({ person: owner.person, connected: connected(owner.email) }),
        { owner: owner.person },
      ),
    skip: (owner, step) =>
      engine.run(
        skipSetupStep({
          person: owner.person,
          step,
          author: ownerAuthor(owner),
        }),
        { owner: owner.person },
      ),
  }
}

/** The guide for the app. */
export const appSetupGuide = (connected: (email: string) => boolean) =>
  setupGuideFromEngine(appEngine(), connected)

// --- the app's -----------------------------------------------------------------

/** `People` over the process's engine. */
export const appPeople = () => peopleFromEngine(appEngine())

/** The list for the app. */
export const appPeopleList = (owner: Owner) =>
  peopleList(appPeople(), owner.person)

/** A Pessoa's name as `owner` sees it, or her handle. */
export async function appPersonName(person: string, owner: Owner) {
  const found = await appEngine().run(resolvePerson(person), {
    owner: owner.person,
  })
  return found.exitCode === 0 ? found.output.name : `@${person}`
}

/** A Pessoa's page for the app, as the logged-in Dono sees it. */
export const appPersonPage = (person: string, owner: Owner) =>
  personPage(person, appPeople(), owner)

/** The action route for the app: the logged-in Dono, the process's engine. */
export const servePersonAction = async (
  request: PersonActionCommand,
  person: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const action = parseAction(request.data)
  // Someone who may not change the Acesso hears so with no trip to Google.
  if (
    action &&
    ((isAccessAction(action) && poster.admin) ||
      action.kind === 'dropKeeper' ||
      action.kind === 'delete')
  ) {
    ownSignInOf(poster)
    const prompt = confirmation(request.http, {
      action: action.kind === 'delete' ? 'excluir' : 'acesso',
      target: person,
      input: request.data,
    })
    if (prompt) return destination(prompt)
  }
  return runPersonAction(request, person, poster, origin)
}

/** A form of the Pessoa's page over the app's engine, its Google done. */
export const runPersonAction = (
  request: Pick<PersonActionCommand, 'headers' | 'data'>,
  person: string,
  owner: Owner | null,
  origin: string | undefined,
) => personAction(request, person, owner, appPeople(), origin)

/** The create route for the app. */
export const servePersonCreate = async (request: PersonCreateCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return personCreateAction(request, owner, appPeople(), origin)
}

/** The Catálogo search for the app's screens (`catalog-search.ts`): the
 * Pessoa page's first, and Nova Sessão's and Feedback's. */
export const appCatalogSearch = (query: string, scope: CatalogScope) =>
  catalogSearch(appEngine().run, query, scope)

/** The tag picker's search for Nova Sessão (#588). */
export const appTagSearch = (query: string) => tagSearch(appEngine().run, query)

/** The Grade de sementes for Nova Sessão (#499). */
export const appSeedTiles = (request: Parameters<typeof seedTiles>[1]) =>
  seedTiles(appEngine().run, request)

/** The covers of the Grade de sementes' tiles (#1507). */
export const appSeedCovers = (films: readonly string[]) =>
  seedCovers(appEngine().run, films)

/** The 3 tiles a picked tile opens (#499). */
export const appSeedExpansion = (
  request: Parameters<typeof seedExpansion>[1],
) => seedExpansion(appEngine().run, request)

// Como o app escolhe on the web (#1000, map #985): the logged-in Pessoa's settings for the screen (`choiceSettingsPage`) and
// the form's post (`choiceSettingsAction`), written by the engine through its DataStore, signed by her. Server only.

/** Her settings, or those of `person`, a Pessoa she sees (#1300); null when the engine cannot give them (logged). */
async function choiceSettingsPage(
  engine: Engine,
  owner: Owner,
  person: string = owner.person,
): Promise<ChoiceSettingsJson | null> {
  const read = await engine.run(choiceSettings({ person }), {
    owner: owner.person,
  })
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** `POST /meu-gosto/como-escolhe/enviar`: saves the form as her settings, or takes them all back to the default
 * (`acao=padrao`), and goes back to the screen saying how it went. Only a Dono, and only a form of this site. */
async function choiceSettingsAction(
  request: ChoiceSettingsCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const reset = isReset(form)
  const other = choicePersonOf(form)
  const back = (answer: Parameters<typeof choiceBack>[0]) =>
    destination(choiceBack(answer, other))
  const current = await choiceSettingsPage(engine, poster, other)
  if (current === null) return back({ refusal: 'falha' })
  const saved = await engine.run(
    choiceSettingsSet({
      person: current.person,
      settings: reset ? {} : parseChoiceForm(form, current.defaults),
      author: ownerAuthor(poster),
    }),
    { owner: poster.person },
  )
  if (saved.exitCode === 0) return back({ done: reset ? 'padrao' : 'salvo' })
  if (saved.output.error.code === 'invalid_usage')
    return back({ refusal: 'invalido' })
  logEngineError(saved)
  return back({ refusal: failureOf(saved) })
}

/** Her solo top 10 now and with one elo at `weight`, before it is saved (#544, #1300); null when the engine cannot answer
 * (logged). Writes nothing. */
async function linkWeightPreview(
  engine: Engine,
  owner: Owner,
  ask: { person: string; link: Link; weight: number },
): Promise<LinkWeightPreview | null> {
  const outcome = await engine.run(previewLinkWeight(ask), {
    owner: owner.person,
  })
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

// --- the app's -----------------------------------------------------------------

export const appChoiceSettings = (owner: Owner, person?: string) =>
  choiceSettingsPage(appEngine(), owner, person)

/** A Pessoa's Finder TV preferences, or those of a Pessoa she keeps. */
export const appAudioProfile = async (
  owner: Owner,
  person: string = owner.person,
): Promise<PlaybackProfileJson | null> => {
  const outcome = await appEngine().run(audioProfile({ person }), {
    owner: owner.person,
  })
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

export const appLinkWeightPreview = (
  owner: Owner,
  ask: Parameters<typeof linkWeightPreview>[2],
) => linkWeightPreview(appEngine(), owner, ask)

export const serveChoiceSettings = async (request: ChoiceSettingsCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return choiceSettingsAction(request, owner, appEngine(), origin)
}

/** The Aparência da legenda of the form, a JSON of its fields, which the
 * engine checks; anything else in its place is no look, and the engine refuses
 * the save. */
function lookSent(look: string | undefined): object {
  if (look === undefined) return {}
  try {
    const sent: unknown = JSON.parse(look)
    if (typeof sent === 'object' && sent !== null) return sent
  } catch {
    // Not the page's own form: said to her as an invalid choice.
  }
  return { subtitleColor: '' }
}

/** The profile Reprodução's form sends: every field of the page. The theme
 * is not one of them, and the engine keeps hers. */
function playbackChoices(data: AudioProfileInput) {
  const {
    person: _,
    autoplay,
    autoSkip,
    hideSpoilers,
    maxResolution,
    subtitlesOnlyWhenAudioDiffers,
    subtitleAutosync,
    look,
    audioLanguages,
    onlyAudioLanguages,
    onlySubtitleLanguages,
    ...choices
  } = data
  return {
    ...lookSent(look),
    ...choices,
    // A page open since before the lists sends only its pair (#3937), and the
    // engine keeps the rest.
    ...(audioLanguages.length > 0 && {
      audioLanguages,
      onlyAudioLanguages: onlyAudioLanguages === 'sim',
      onlySubtitleLanguages: onlySubtitleLanguages === 'sim',
    }),
    autoplay: autoplay === 'sim',
    autoSkip: autoSkip === 'sim',
    hideSpoilers: hideSpoilers === 'sim',
    maxResolution:
      maxResolution === undefined ? undefined : Number(maxResolution),
    subtitlesOnlyWhenAudioDiffers: subtitlesOnlyWhenAudioDiffers === 'sim',
    subtitleAutosync: subtitleAutosync === 'sim',
  }
}

/** Where a save of her settings answers: `path` with what came of it. */
const settingsAnswer = (
  path: string,
  done: string,
  saved: Outcome<unknown>,
) => {
  const to = path + (path.includes('?') ? '&' : '?')
  if (saved.exitCode === 0) return destination(`${to}feito=${done}`)
  if (saved.output.error.code === 'invalid_usage')
    return destination(`${to}erro=invalido`)
  logEngineError(saved)
  return destination(`${to}erro=${failureOf(saved)}`)
}

/** Saves what Reprodução sends, or only the theme, which Editar perfil sends
 * alone (#2961), for the signed-in Dono or a Pessoa she keeps. */
export const serveAudioProfile = async (request: {
  http: Request
  headers: Headers
  data: AudioProfileInput
}) => {
  const { owner, origin } = await actingIdentity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { person: target, theme } = request.data
  const person = target || poster.person
  const other = person === poster.person ? undefined : person
  const themeAlone =
    theme !== undefined &&
    request.data.preferredAudioLanguage === undefined &&
    request.data.audioLanguages.length === 0
  const path = themeAlone ? myProfilePathOf(other) : audioProfilePathOf(other)
  const kept = themeAlone ? await appAudioProfile(poster, person) : null
  if (themeAlone && !kept)
    return destination(`${path}${other ? '&' : '?'}erro=falha`)
  const profile = kept
    ? { ...kept.profile, theme }
    : playbackChoices(request.data)
  const saved = await appEngine().run(
    audioProfileSet({ author: ownerAuthor(poster), person, profile }),
    { owner: poster.person },
  )
  return settingsAnswer(path, 'salvo', saved)
}

/** Chooses her Avatar, or the one of a Pessoa she keeps (#1951); an id
 * the gallery does not list is refused, and empty gives the initial back. */
export const serveAvatarChoice = async (request: {
  http: Request
  headers: Headers
  data: AvatarInput
}) => {
  const { owner, origin } = await actingIdentity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { person: target, avatar: chosen = '' } = request.data
  const person = target || poster.person
  const path = myProfilePathOf(person === poster.person ? undefined : person)
  const avatar = chosen === '' ? null : (avatarOf(chosen)?.id ?? undefined)
  if (avatar === undefined)
    return destination(`${path}${path.includes('?') ? '&' : '?'}erro=invalido`)
  const saved = await appEngine().run(
    avatarSet({ author: ownerAuthor(poster), person, avatar }),
    { owner: poster.person },
  )
  return settingsAnswer(path, 'avatar', saved)
}

/** Chooses the names of a title she reads, or a Pessoa she keeps (#4187). */
export const serveTitleNames = async (request: {
  http: Request
  headers: Headers
  data: TitleNamesInput
}) => {
  const { owner, origin } = await actingIdentity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { person: target, ...titleNames } = request.data
  const person = target || poster.person
  const saved = await appEngine().run(
    titleNamesSet({ author: ownerAuthor(poster), person, titleNames }),
    { owner: poster.person },
  )
  return settingsAnswer(
    myProfilePathOf(person === poster.person ? undefined : person),
    'salvo',
    saved,
  )
}

// Só o que temos on the forms (#500): the services a Session asks for, as Nova Sessão, the edit form and the Casa's
// Padrões show them, named from TMDB's list of Brazil (#494). Server only.

/** A streaming service as Só o que temos shows it (#500); `name` and `logo` are null for one TMDB's list does not give now.
 * `aliases` are TMDB's other ids of the same service (#938). */
export type ServiceChoice = {
  id: number
  name: string | null
  logo: string | null
  aliases?: readonly number[]
}

/** What Só o que temos offers on a form (#500): the Casa's services, when the Session is from a Casa that has some, or the
 * services to pick from for this Session only (`offered`, null when TMDB did not answer). */
export type OnlyOursChoice = {
  household: { name: string; services: ServiceChoice[] } | null
  offered: readonly ServiceChoice[] | null
}

/** The services of `ids`, named from TMDB's `offered` list; an id TMDB
 * now lists under another of the same service keeps its own (#938). */
export const serviceChoices = (
  ids: readonly number[],
  offered: readonly StreamingService[] | null,
): ServiceChoice[] =>
  ids.map((id) => {
    const service = offered === null ? undefined : serviceWithId(offered, id)
    return service === undefined
      ? { id, name: null, logo: null }
      : { id, name: service.name, logo: service.logo }
  })

export async function sagaCards(
  engine: Engine,
  query: string | null,
): Promise<SagaCard[] | null> {
  const found = await engine.run(
    sagas({ ...(query && { query }), limit: SAGA_COVERS }),
  )
  if (found.exitCode !== 0) {
    if (found.output.error.code !== 'invalid_usage') logEngineError(found)
    return null
  }
  const list = found.output.sagas
  const firsts = list.flatMap((s) => s.covers.slice(0, 1))
  const covers = await engine.run(filmCovers({ films: firsts }))
  const posters = covers.exitCode === 0 ? covers.output : {}
  return list.map((s) => ({
    id: s.id,
    label: s.label,
    films: s.films,
    poster: (s.covers[0] && posters[s.covers[0]]) ?? null,
  }))
}

async function sagaChoice(
  engine: Engine,
  saga: string,
  person: string,
): Promise<SagaChoice | null> {
  const read = await engine.run(sagaFilms({ saga, person }))
  if (read.exitCode !== 0) {
    if (read.output.error.code !== 'unknown_target') logEngineError(read)
    return null
  }
  const { id, label, films } = read.output
  return { id, label, films }
}

/** `sagaChoice` with each film's poster, for the sheet that shows the saga's covers (#1513). */
export async function sagaSheetChoice(
  engine: Engine,
  saga: string,
  person: string,
): Promise<SagaChoice | null> {
  const choice = await sagaChoice(engine, saga, person)
  if (choice === null) return null
  const covers = await engine.run(
    filmCovers({ films: choice.films.map((film) => film.id) }),
  )
  const posters = covers.exitCode === 0 ? covers.output : {}
  return {
    ...choice,
    films: choice.films.map((film) => ({
      ...film,
      poster: posters[film.id] ?? null,
    })),
  }
}

/** The checked films (`filme`), each with its Nota (`nota-<id>`) when one was chosen. */
export function checkedSagaFilms(form: LinkSagaInput): SeenFilm[] {
  return form.films.map((film) => {
    const rating = form.ratings[`nota-${film}`]?.[0]
    return rating !== undefined && rating !== ''
      ? { film, rating: Number(rating) }
      : { film }
  })
}

export async function ownerSagaChoice(
  engine: Engine,
  owner: Viewer,
  saga: string,
  person?: string,
) {
  const subject = await whoseRating(engine, owner, person)
  return subject.kind === 'ok'
    ? sagaSheetChoice(engine, saga, subject.progress.person)
    : null
}

async function ownerSagaPost(
  request: OwnerSagaCommand,
  owner: Viewer | null,
  engine: Engine,
  origin?: string,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const search = request.search
  const back = ownerSagaBack(search.get('volta'))
  const answer = (status: string) => {
    back.searchParams.set('saga', status)
    return destination(back.pathname + back.search + back.hash)
  }
  const person = isRatingAddress(back)
    ? (search.get('pessoa') ?? undefined)
    : undefined
  const subject = await whoseRating(engine, poster, person)
  if (subject.kind !== 'ok') return answer('falha')

  const form = request.data
  const saga = form.saga
  if (!isSagaId(saga)) return answer('falha')
  const target = subject.progress.person
  const choice = await sagaChoice(engine, saga, target)
  if (choice === null) return answer('falha')
  const available = new Map(choice.films.map(({ id, seen }) => [id, seen]))
  const submitted = checkedSagaFilms(form)
  if (
    submitted.length === 0 ||
    submitted.some(({ film }) => !available.has(film))
  )
    return answer('falha')
  const films = submitted.filter(({ film }) => available.get(film) === false)
  if (films.length > 0) {
    const saved = await engine.run(
      recordSeenBatch({
        person: target,
        saga,
        films,
        author: { name: poster.name, email: poster.email },
      }),
      { owner: poster.person },
    )
    if (saved.exitCode !== 0) {
      logEngineError(saved)
      return answer('falha')
    }
  }
  return answer('gravada')
}

export async function serveOwnerSaga(request: OwnerSagaCommand) {
  const { owner, origin } = await actingIdentity(request.http)
  return ownerSagaPost(request, owner, appEngine(), origin)
}

// The rating screen (#144): the Fila de Notas of the logged-in Dono, and "Pronto", which posts the browser's draft to
// `/notas/enviar` and writes its Notas to her file in one commit (`personRate`). Server only.

/** Films the page gets: more than a sitting rates, fewer than a slow page. */
const QUEUE_SIZE = 100

/** The logged-in Dono who rates: her Pessoa, and her name and e-mail for the commit (an `Owner`). */
export type Rater = {
  readonly person: string
  readonly name: string
  readonly email: string
}

/** What the screen and Pronto need from the engine. */
export interface Ratings {
  queue(person: string): Promise<Outcome<RatingQueue>>
  /** What the card shows of one film, so she knows it (#274). */
  card(film: string, person: string): Promise<Outcome<FilmCard>>
  /** Her Nota of each of `films` that has one, 1 to 10 (#274). */
  ratingsOf(
    person: string,
    films: readonly string[],
  ): Promise<Outcome<Readonly<Record<string, number>>>>
  /** Writes the Notas to the Dono `owner`, who signs the commit. */
  rate(
    ratings: readonly GivenRating[],
    owner: Rater,
  ): Promise<Outcome<PersonRateResult>>
}

export function ratingsFromEngine(engine: Engine): Ratings {
  return {
    queue: (person) =>
      engine.run(ratingQueue({ person, limit: QUEUE_SIZE }), { owner: person }),
    card: (film, person) => engine.run(filmCard({ film }), { owner: person }),
    ratingsOf: (person, films) =>
      engine.run(personRatingsOf({ person, films }), { owner: person }),
    rate: (ratings, owner) =>
      engine.run(
        personRate({
          person: owner.person,
          ratings,
          author: { name: owner.name, email: owner.email },
        }),
        { owner: owner.person },
      ),
  }
}

/** What the rating screen (`RATINGS_PATH`) shows the logged-in Dono: her Fila de Notas, or null when
 * the engine cannot run here. */
export async function ratingQueuePage(
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<RatingQueue | null> {
  const queue = await ratings.queue(owner.person)
  if (queue.exitCode !== 0) {
    logEngineError(queue)
    return null
  }
  return queue.output
}

/** The film card of the rating screen, or null when the film is not in the
 * Catálogo or the engine cannot run (logged: the card does without it). */
export async function filmCardOf(
  film: string,
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<FilmCard | null> {
  const card = await ratings.card(film, owner.person)
  if (card.exitCode !== 0) {
    logEngineError(card)
    return null
  }
  return card.output
}

/** The logged-in Dono's Nota of each of `films` that has one, 1 to 10;
 * none when the engine cannot run (logged: the screen does without). */
export async function myRatingsOf(
  films: readonly string[],
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<Readonly<Record<string, number>>> {
  if (films.length === 0) return {}
  const found = await ratings.ratingsOf(owner.person, films)
  if (found.exitCode !== 0) {
    logEngineError(found)
    return {}
  }
  return found.output
}

function ratingsRefusalOf(outcome: { output: ErrorOutput }): RatingRefusal {
  const { code } = outcome.output.error
  if (code === 'unknown_target') return 'alvo'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** `POST /notas/enviar`: writes the form's Notas to the logged-in Dono, who signs the commit, and goes back to the screen
 * saying how many (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this site: the page gate does not cover
 * this route. */
export async function rateAction(
  request: RateCommand,
  owner: Rater | null,
  ratings: Ratings,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const given = parseRatings(request.data)
  if (given === null) return destination(`${RATINGS_PATH}?erro=pedido`)
  const outcome = await ratings.rate(given, poster)
  if (outcome.exitCode !== 0)
    return destination(`${RATINGS_PATH}?erro=${ratingsRefusalOf(outcome)}`)
  return destination(`${RATINGS_PATH}?feito=${outcome.output.added}`)
}

/** A page of the titles she may pick as Favoritos (#3197) for the site, as the logged-in Dono; it throws when there is
 * none, and the screen says so. */
export async function appFavoriteTitles(
  { person, ...asked }: { person: string } & FavoriteAsk,
  owner: string,
) {
  const ask = favoriteAsk(asked)
  if (!ask) throw new Error('title search required')
  const page = await favoriteTitles(appEngine(), person, ask, { owner })
  if (page.exitCode === 0) return page.output
  logEngineError(page)
  throw new Error('favorite titles unavailable')
}

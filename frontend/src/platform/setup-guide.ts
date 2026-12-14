import type { SetupSkipCommand } from '#/content/people-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
import type { DatabaseSync } from 'node:sqlite'
import {
  chosenReactions,
  filmCovers,
  requestToday,
  SETUP_STEPS,
  type BillboardReaction,
  staleSessions,
  type StaleSession,
  type SetupStep,
  type SetupStepState,
  fewRatings,
  shelfPage,
  shelves,
  type Engine,
  type RecommendedFilm,
  type ShelfKey,
} from '@filmes/engine'
import { openAuthDatabase } from './auth-database'
import { appSetupGuide, type Owner, type SetupGuideSource } from './people'
import { serverEnv } from './server-env'
import { appEngine, logEngineError } from './engine'
import { appSessionList, valueOf, type SessionItem } from './sessions'

// The home (#143, map #140): the Guia de início while a step is pending and
// not skipped, the latest Sessão the Dono was in, and the MCP connector's
// address. The engine says which steps are done and keeps the skipped ones
// in her Pessoa file (`setupGuideFromEngine`, `people.ts`); the connector
// step is done when `auth.sqlite` holds an OAuth grant for her email (the
// Claude app connected as her). A skip posts to `/inicio/pular`, signed by
// her, and goes back home. Server only.

/** A step as the home shows it. */
export type SetupStepView = SetupStepState

/** The Sessão the home shows. */
export type LatestSession = SessionItem

/** Where the Dono stands in the guide: every step, done, skipped or
 * pending, her Notas toward the 10 of Meu gosto, and whether she has
 * fewer than the ruler's minimum, which calls her to the rating mode
 * (#571). */
export type SetupView = {
  steps: SetupStepView[]
  ratings: number
  /** `[rating_percentile] min_ratings`, the one goal of Notas (#923). */
  needed: number
  fewRatings: boolean
}

/** What the home shows. */
export type HomeData = {
  /** The Dono's slug: her Pessoa and import pages. */
  person: string
  /** The guide, also once complete (the home hides it then); null when the
   * engine cannot say. */
  setup: SetupView | null
  /** The latest Sessão she was in still to tell, else the latest one;
   * null with none. */
  latest: LatestSession | null
  /** Where the Claude app connects (`/mcp`); null without `APP_ORIGIN`. */
  mcpUrl: string | null
  /** Today (`YYYY-MM-DD`), so the latest Sessão says "Hoje" or "Ontem";
   * null when the engine cannot say. */
  today: string | null
  /** The latest Sessão's covers by IMDb id; a film missing or null has
   * none, and its row shows the tape's spine. */
  covers: Record<string, string | null>
  /** Her open Sessões from before today, the latest first: the home asks
   * how each went (#546). */
  stale: StaleSession[]
  /** The counted latest Sessão's chosen film: each Presente's Nota
   * prevista beside what she gave (#1459). Absent while open, for "não
   * vimos nada" or when the engine cannot say. */
  reactions?: readonly BillboardReaction[]
}

/** What the home asks the engine besides the guide and the Sessions:
 * today's date, the latest Sessão's covers and her stale Sessões. */
export interface HomeShelf {
  today(): Promise<string | null>
  covers(films: readonly string[]): Promise<Record<string, string | null>>
  stale(person: string): Promise<StaleSession[]>
  /** The chosen film's reactions of counted Sessão `session`; null when
   * there are none or the engine cannot say. */
  reactions?(session: string): Promise<readonly BillboardReaction[] | null>
}

const NO_SHELF: HomeShelf = {
  today: async () => null,
  covers: async () => ({}),
  stale: async () => [],
}

/** The Claude app holds a connection (an OAuth grant) for the email. */
function hasConnector(
  db: Pick<DatabaseSync, 'prepare'>,
  email: string,
): boolean {
  return (
    db
      .prepare(
        'SELECT 1 FROM oauth_grants WHERE lower(email) = lower(?) LIMIT 1',
      )
      .get(email) !== undefined
  )
}

/** The guide and the connector's address, as the home and Meu gosto
 * show them (#222): what the engine cannot say is null. */
async function startData(
  owner: Owner,
  source: SetupGuideSource,
  origin: string | undefined,
): Promise<Pick<HomeData, 'setup' | 'mcpUrl'>> {
  const guide = valueOf(await source.guide(owner))
  return {
    setup: guide && {
      steps: guide.steps.map((s) => ({ ...s })),
      ratings: guide.ratings,
      needed: guide.needed,
      fewRatings: guide.fewRatings,
    },
    mcpUrl: origin === undefined ? null : `${origin}/mcp`,
  }
}

/** The films whose covers the latest Sessão shows: its list, and the
 * chosen film when the list does not have it (#1459). */
const coverFilms = (s: SessionItem) => {
  const films = s.recommendation.map((f) => f.id)
  return s.chosen === null || films.includes(s.chosen.id)
    ? films
    : [...films, s.chosen.id]
}

/** What `/` shows to the logged-in Dono, from the guide and every Sessão
 * (the latest first; null when the engine could not list them). The home
 * never fails: what the engine cannot say is left out. */
export async function homeData(
  owner: Owner,
  source: SetupGuideSource,
  sessions: readonly SessionItem[] | null,
  origin: string | undefined,
  shelf: HomeShelf = NO_SHELF,
): Promise<HomeData> {
  const seen = sessions ?? []
  const attended = seen.filter((s) =>
    s.attendees.some((a) => a.person === owner.person),
  )
  // The ones she was in; with none, the ones she opened: a Dono who only
  // opened Sessões for the child she cares for is past the start too, and
  // her home shows them, not the first visit's guide (#1223). Never the
  // others her Conta sees (a Dono of before keeps every Pessoa, #815).
  const mine =
    attended.length > 0
      ? attended
      : seen.filter((s) => s.opener === owner.person)
  // The latest still to tell comes first (#272): it is the one waiting
  // for her, with "Contar como foi" at hand.
  const latest = mine.find((s) => s.open) ?? mine[0] ?? null
  const told = latest !== null && !latest.open && latest.chosen !== null
  const [start, today, covers, stale, reactions] = await Promise.all([
    startData(owner, source, origin),
    shelf.today(),
    latest ? shelf.covers(coverFilms(latest)) : {},
    shelf.stale(owner.person),
    told && shelf.reactions ? shelf.reactions(latest.id) : null,
  ])
  return {
    person: owner.person,
    ...start,
    latest,
    today,
    covers,
    stale,
    ...(reactions !== null && reactions.length > 0 && { reactions }),
  }
}

const isSetupStep = (value: unknown): value is SetupStep =>
  typeof value === 'string' &&
  (SETUP_STEPS as readonly string[]).includes(value)

/** `POST /inicio/pular`: keeps the form's step (`passo`) skipped, as the
 * logged-in Dono, and goes back home. Only a Dono, and only a form of this
 * site. A step it does not know writes nothing. */
async function setupSkipAction(
  request: SetupSkipCommand,
  owner: Owner | null,
  source: SetupGuideSource,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const step = request.data.step
  if (isSetupStep(step)) valueOf(await source.skip(poster, step))
  return destination('/')
}

// --- the app's -----------------------------------------------------------------

/** Whether the Claude app connected with the email, from `auth.sqlite`. */
function appConnected(email: string): boolean {
  const db = openAuthDatabase(serverEnv().AUTH_DATABASE_PATH)
  try {
    return hasConnector(db, email)
  } finally {
    db.close()
  }
}

/** Her stale Sessões from the app's engine; none when it cannot say. */
async function appStaleSessions(person: string) {
  return [
    ...(valueOf(await appEngine().run(staleSessions, { owner: person }))
      ?.sessions ?? []),
  ]
}

/** Today and the covers from the app's engine. */
const appShelf: HomeShelf = {
  today: async () => valueOf(await appEngine().run(requestToday)),
  covers: async (films) =>
    valueOf(await appEngine().run(filmCovers({ films }))) ?? {},
  stale: appStaleSessions,
  reactions: async (session) =>
    valueOf(await appEngine().run(chosenReactions({ session }))),
}

/** Her stale Sessões and today, for Nova Sessão (#546). */
export const appStale = async (person: string) => {
  const [sessions, today] = await Promise.all([
    appStaleSessions(person),
    appShelf.today(),
  ])
  return { sessions, today }
}

/** The home for the app, for the logged-in Dono. */
export const appHome = async (owner: Owner) =>
  homeData(
    owner,
    appSetupGuide(appConnected),
    await appSessionList(owner.person),
    serverEnv().APP_ORIGIN,
    appShelf,
  )

/** Meu gosto's part of the guide for the app, for the logged-in Dono. */
export const appMyStart = (owner: Owner) =>
  startData(owner, appSetupGuide(appConnected), serverEnv().APP_ORIGIN)

/** The skip form's route for the app. */
export const serveSetupSkip = async (request: SetupSkipCommand) => {
  const { owner, origin } = await identity(request.http)
  return setupSkipAction(request, owner, appSetupGuide(appConnected), origin)
}

// The home's Prateleiras (#654): the engine's `shelves` (#653) for the
// logged-in Dono, each film with its cover (`filmCovers`). A Dono with
// fewer Notas than `[rating_percentile] min_ratings` gets none: her
// Recomendação still reads her on the population's scale, and the home
// leaves the rows out. Each film carries her Nota prevista, when the
// taste neighbours give one (#1228). Each shelf keeps up to 100 films, and
// `shelfPageView` reads them a page at a time, for the row that loads more
// and the shelf's own page (#1479). Server only.

/** A film on a shelf, as the home draws it. */
export type ShelfFilm = {
  readonly id: string
  readonly title: string
  readonly year: number | null
  /** The TMDB poster, or null: the tape shows the title instead. */
  readonly poster: string | null
  /** Her Nota prevista, 1 to 10, or null when none. */
  readonly predicted: number | null
  /** How sure it is, 0 to 1 (#1702), or null with no Nota prevista. */
  readonly confidence: number | null
}

/** One row of the home. */
export type ShelfView = {
  readonly key: ShelfKey
  readonly title: string
  /** Its name in the address: `/prateleiras/<slug>`. */
  readonly slug: string
  /** How many films it keeps, past the ones the row shows. */
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
}

/** A page of one shelf, and the cursor of the next (null on the last). */
export type ShelfPageView = {
  readonly key: ShelfKey
  readonly title: string
  readonly slug: string
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
  readonly next: number | null
}

export type HomeShelves = {
  /** She has fewer Notas than the minimum: the home shows no row. */
  readonly hidden: boolean
  readonly shelves: ReadonlyArray<ShelfView>
}

const NONE: HomeShelves = { hidden: false, shelves: [] }

/** Her shelves; none when the engine refused them (the log says why). */
async function homeShelves(
  engine: Engine,
  person: string,
): Promise<HomeShelves> {
  const options = { owner: person }
  const few = valueOf(await engine.run(fewRatings({ person }), options))
  if (few === null) return NONE
  if (few) return { hidden: true, shelves: [] }
  const out = valueOf(await engine.run(shelves({ person }), options))
  if (out === null) return NONE
  const draw = await drawing(
    engine,
    out.person,
    out.shelves.flatMap((s) => s.films),
  )
  return {
    hidden: false,
    shelves: out.shelves.map((s) => ({
      key: s.key,
      title: s.title,
      slug: s.slug,
      total: s.total,
      films: s.films.map(draw),
    })),
  }
}

/** How each film of `films` is drawn for `person`: covers never fail, a
 * film with none shows its title on the tape. */
async function drawing(
  engine: Engine,
  person: string,
  films: ReadonlyArray<RecommendedFilm>,
) {
  const ids = [...new Set(films.map((f) => f.id))]
  const covers = valueOf(await engine.run(filmCovers({ films: ids }))) ?? {}
  return (f: RecommendedFilm): ShelfFilm => ({
    id: f.id,
    title: f.title,
    year: f.year,
    poster: covers[f.id] ?? null,
    predicted: f.predictedRating?.[person]?.value ?? null,
    confidence: f.predictedRating?.[person]?.confidence ?? null,
  })
}

/** A page of her shelf `slug` from `cursor`; 'unknown' for a shelf she
 * has none of today, null when the engine refused (the log says why). */
async function shelfPageView(
  engine: Engine,
  person: string,
  request: { slug: string; cursor: number; size: number },
): Promise<ShelfPageView | 'unknown' | null> {
  const outcome = await engine.run(
    shelfPage({
      person,
      shelf: request.slug,
      cursor: request.cursor,
      size: request.size,
    }),
    { owner: person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'not_found') return 'unknown'
    logEngineError(outcome)
    return null
  }
  const page = outcome.output
  const draw = await drawing(engine, page.person, page.films)
  return {
    key: page.shelf.key,
    title: page.shelf.title,
    slug: page.shelf.slug,
    total: page.shelf.total,
    films: page.films.map(draw),
    next: page.next,
  }
}

export const appHomeShelves = (person: string) =>
  homeShelves(appEngine(), person)

export const appShelfPage = (
  person: string,
  request: { slug: string; cursor: number; size: number },
) => shelfPageView(appEngine(), person, request)

import { childRating } from './child-profile'
import { redoBillboard } from './billboard-redo'
import { episodeReceipt, validRequestId } from './episode-marks'
import { noticeOf, runFilmAction } from './film-action'
import { playbackFractions } from './playback-fractions'
import { titlePageOf } from './title-page'
import {
  householdView,
  includesTitle,
  episodeAvailability,
  addonHousehold,
  episodeHouseholds,
  hasFilmSource,
  playingHouseholds,
} from './households'
import {
  contentNotes,
  type ContentNotes,
  type Engine,
  type ErrorOutput,
  type Outcome,
  filmCovers,
  filmPage,
  playbackGate,
  playbackPositions,
  unfinishedFilms,
  audioProfile,
  listHouseholds,
  listsWithFilm,
  type FilmPage,
  type ListsWithFilm,
  namePage,
  type NamePage,
  nameBiography,
  type NameBiography,
  predictionBreakdown,
  type PredictionBreakdown,
  ADDITION_FIELDS,
  answerBillboard,
  billboard,
  readRequest,
  type Billboard,
  listSessions,
  sessionDeletion,
  readSession,
  sharedTurnOf,
  sharedPlanOf,
  waitingOf,
  type WaitingAnswers,
  readVisiblePeople,
  markEpisodes,
  ratePart,
  type RatePartResult,
  showParts,
  progress,
  requestToday,
  showEpisodes,
  seasonPreviews,
  unmarkEpisodes,
  type EpisodeJson,
  type ProgressResult,
  type ShowEpisodesResult,
  type UnmarkEpisodesResult,
} from '@filmes/engine'
import { type SessionLinkSearch, ownVotePath } from '#/content/paths'
import { appEngine, logEngineError, appLinkEngine } from './engine'
import { playableHere, serverEnv } from './server-env'
import {
  signedSession,
  linkAttendee,
  closedSessionLink,
  issueSessionLink,
  joinCodeFor,
  resolveSessionLink,
  cardSigned,
  sessionCardView,
  sessionLinkCard,
  type WantedList,
} from './session-link'
import type { FilmActionCommand, ShowActionCommand } from '#/content/gallery'
import {
  type Result,
  authorize,
  actingIdentity,
  isResult,
  destination,
  failureOf,
} from './form-post'
import {
  parseFilmAction,
  type FilmAction,
  parseShowAction,
  showDoneQuery,
  showPagePath,
  SEASONS_ANCHOR,
  whereOf,
  type ShowAction,
  type ShowFormWhere,
  type ShowDone,
} from '#/content/person-action'
import { type FilmRefusal } from '#/content/film-search'
import type { SeasonSelection } from '#/content/season-previews'
import type { Owner } from './owners'
import { makeUnseenSends, type UnseenSends } from './unsee'
import {
  appPeople,
  type People,
  ownerAuthor,
  type Owner as ShowProgressOwner,
} from './people'
import { firstTitleIds, nameTitles } from '#/content/name-grid'
import {
  nameCardFilmIds,
  namePreview,
  type NamePreview,
} from '#/ui/name-preview'
import type {
  PairwiseAnswerCommand,
  VotesCommand,
} from '#/content/session-link'
import type {
  PairwiseDecisionCommand,
  ReplyCommand,
} from '#/content/session-mutations'
import type { ReplyRefusal, SessionNotice } from '#/content/owner'
import { ownNominatePath } from '#/content/catalog-search'
import { appNotes, type Note, type Notes } from './operations'
import { isSetupWarning } from '#/content/warnings'
import {
  pairwiseAnswerAction,
  pairwiseDecisionAction,
  pairwisePage,
  pairwiseWaiting,
  saveNoByLink,
  settledWrites,
  swipeTutorialDoneByLink,
  undoNoByLink,
  voteAction,
  voteBatch,
  voteDeck,
} from './session-votes'
import {
  pageReading,
  type PageReading,
  sessionPage,
  sessionsFromEngine,
  type Sessions,
  type SessionItem,
  openRequested,
  personSessions,
} from './sessions'
import { cartazWanted } from './lists'
import type { SessionView } from '@filmes/finder/session-view'
import { sessionView } from './session-view'
import { similarCards, similarThemeCards } from './similar-titles'
import { withMarks } from './title-cards'

// The Notas de conteúdo of one film (#639), for the section that loads them when it opens: the film sheet of the Link
// da Sessão, and any Dono page. Server only. Does the Dog Die is a network source, so only a Dono or whoever holds a
// signed Session link may ask.

/** Who asks: a logged-in Dono, or the link of the page. */
export type NotesAsker = {
  readonly owner: boolean
  readonly link: SessionLinkSearch | null
  readonly database: string
}

/** The film's notes, or null: the asker may not, or the engine refused
 * (a film out of the Catálogo). */
async function contentNotesFor(
  engine: Engine,
  film: string,
  { owner, link, database }: NotesAsker,
): Promise<ContentNotes | null> {
  if (!owner && (link === null || signedSession(link, database) === null))
    return null
  const outcome = await engine.run(contentNotes({ film }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** `contentNotesFor`, for the app. */
export const appContentNotes = (
  film: string,
  asker: Omit<NotesAsker, 'database'>,
) =>
  contentNotesFor(appEngine(), film, {
    ...asker,
    database: serverEnv().AUTH_DATABASE_PATH,
  })

// The film page's actions (#473): a Nota, a Veto on the film or one taken out, a Declarado about it (or a change to
// one, #1542), the film on her Lista do Finder or off it (#970). Each is a `pessoa` action the engine already has,
// run through `People` as the logged-in Dono on herself, who signs the commit; then back to `/filme/<id>`, which
// reads the change. Server only.

function refusalOf(outcome: { output: ErrorOutput }): FilmRefusal {
  const { code } = outcome.output.error
  if (code === 'invalid_usage') return 'pedido'
  if (code.startsWith('unknown_') || code.startsWith('ambiguous_'))
    return 'item'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Não vi and its "Desfazer" (#2029): not `pessoa` actions, but the held removal of `unsee.ts`. Não vi's notice carries
 * the hold's due time (`ate`, epoch ms), so the page's "Desfazer" goes when the server's hold does. */
async function unseeAction(
  action: Extract<FilmAction, { kind: 'unsee' | 'restore' }>,
  unseen: UnseenSends,
  owner: Owner,
  film: string,
): Promise<string> {
  if (action.kind === 'unsee') {
    const done = await unseen.unsee(owner, film)
    if (done.exitCode === 0)
      return `feito=nao-vi&ate=${Date.parse(done.output.due)}`
    if (done.output.error.reason === 'seen_elsewhere') return 'erro=visto-fora'
    return `erro=${refusalOf(done)}`
  }
  const back = await unseen.restore(owner, film)
  if (back === 'restored') return 'feito=desfeito'
  if (back === 'expired') return 'erro=expirou'
  return `erro=${back.exitCode === 0 ? 'falha' : refusalOf(back)}`
}

let processUnseenSends: UnseenSends | undefined

/** The process's Não vi and the timer of its sends to Trakt, on the app's engine. */
export const appUnseenSends = (): UnseenSends =>
  (processUnseenSends ??= makeUnseenSends(appEngine()))

/** `POST /filme/<id>/acao`: runs the form's action as the logged-in Dono
 * on herself and goes back to the film's page saying what happened
 * (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this
 * site: the page gate does not cover this route. */
async function filmAction(
  request: FilmActionCommand,
  film: string,
  owner: Owner | null,
  people: People,
  origin: string | undefined,
  unseen: UnseenSends,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  return applyFilmAction(request.data, film, poster, people, unseen)
}
export async function applyFilmAction(
  data: FilmActionCommand['data'],
  film: string,
  poster: Owner,
  people: People,
  unseen: UnseenSends,
) {
  const back = (query: string) =>
    destination(`/filme/${encodeURIComponent(film)}?${query}`)
  const action = parseFilmAction(data)
  if (action === null) return back('erro=pedido')
  if (action.kind === 'unsee' || action.kind === 'restore')
    return back(await unseeAction(action, unseen, poster, film))
  const outcome = await runFilmAction(people, poster, action, film)
  if (outcome.exitCode !== 0) return back(`erro=${refusalOf(outcome)}`)
  const notice = outcome.output === 'igual' ? 'igual' : noticeOf(action)
  return back(`feito=${notice}`)
}

/** The action route for the app: the logged-in Dono, the process's
 * engine. */
export const serveFilmAction = async (
  request: FilmActionCommand,
  film: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return filmAction(request, film, owner, appPeople(), origin, appUnseenSends())
}

// The film page (#472): what `/filme/<id>` shows, from the engine's `filmPage`, with the logged-in Dono's own Fatos
// and Nota prevista (nobody logged in reads the Catálogo's part alone, #1175), and "Amigos que viram"
// (`friendsWatched`, #600), and Onde assistir (`watchProviders`, #990), and the Listas the film is in with who has it
// among the Favoritos (`listsWithFilm`, `favoritedBy`, #1174).

/** The page of film `id` for `viewer`, or the Catálogo's part alone
 * without one (#1175); `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). */
async function filmPageFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<FilmPage | 'unknown' | null> {
  const outcome =
    viewer === null
      ? await run(filmPage({ id }))
      : await run(filmPage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) {
    const page = outcome.output
    if (viewer && page.viewer) {
      const context = await playbackContext(run, id, viewer)
      if (!context) return page
      const playback =
        page.kind === 'show'
          ? await showPlayback(run, page, viewer, context)
          : await filmPlayback(run, id, viewer, context)
      return {
        ...page,
        viewer: {
          ...page.viewer,
          playbackFraction: context.saved?.fraction,
          ...context.off,
          ...context.terms,
          ...playback,
        },
      }
    }
    return page
  }
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

function assignEpisodeHouseholds(
  page: FilmPage,
  households: Record<string, string>,
  addon: string | undefined,
) {
  const seen = new Set<string>()
  for (const season of page.seasons) {
    for (const episode of season.episodes) {
      const key = `${episode.season}:${episode.number}`
      if (seen.has(key)) delete households[key]
      else if (addon) households[key] = addon
      seen.add(key)
    }
  }
}

/** Whether she has the Termos de reprodução to accept before the Casa plays. */
async function owesTerms(
  run: Engine['run'],
  household: string | undefined,
  viewer: string,
) {
  if (household === undefined) return false
  const gate = await run(playbackGate(household, [viewer]), { owner: viewer })
  return gate.exitCode === 0 && gate.output === 'terms'
}

async function playbackContext(run: Engine['run'], id: string, viewer: string) {
  const owner = { owner: viewer }
  const [saved, houses, audio] = await Promise.all([
    run(playbackPositions(id), owner),
    run(listHouseholds({}), owner),
    run(audioProfile({ person: viewer }), owner),
  ])
  if (houses.exitCode !== 0 || saved.exitCode !== 0 || audio.exitCode !== 0)
    return
  const households = playableHere(houses.output.households)
  const members = await playingHouseholds(run, households)
  // Her Casas exist, and none plays.
  const closed = households.length > 0 && members.length === 0
  const terms = await owesTerms(run, members[0]?.household, viewer)
  return {
    members,
    off: closed ? { playbackOff: true as const } : {},
    terms: terms ? { playbackTerms: true as const } : {},
    profile: audio.output.profile,
    saved: saved.output[id],
  }
}

type PlaybackContext = NonNullable<Awaited<ReturnType<typeof playbackContext>>>

async function showPlayback(
  run: Engine['run'],
  page: FilmPage,
  viewer: string,
  { members, saved, profile }: PlaybackContext,
) {
  const [households, addon] = await Promise.all([
    episodeHouseholds(run, viewer, page.id, members, saved?.household),
    addonHousehold(run, viewer, members, saved?.household),
  ])
  assignEpisodeHouseholds(page, households, addon)
  const episodePlayback = Object.keys(households).length
    ? {
        households,
        profile,
        ...(!saved?.dismissed &&
          saved?.episode && { interrupted: saved.episode }),
      }
    : undefined
  return { episodePlayback }
}

async function responseSession(run: Engine['run'], id: string, viewer: string) {
  const sessions = await run(listSessions, { owner: viewer })
  if (sessions.exitCode !== 0) return
  return sessions.output.sessions.find(
    (s) =>
      s.open &&
      s.tonight === id &&
      Array.isArray(s.attendees) &&
      s.attendees.includes(viewer),
  )
}

async function filmHousehold(
  run: Engine['run'],
  id: string,
  viewer: string,
  { members, saved }: PlaybackContext,
) {
  const addon = await addonHousehold(run, viewer, members, saved?.household)
  const available = members.filter((h) => hasFilmSource(h.household, id))
  const house =
    available.find((h) => h.household === saved?.household) ?? available[0]
  return house?.household ?? addon
}

async function filmPlayback(
  run: Engine['run'],
  id: string,
  viewer: string,
  context: PlaybackContext,
) {
  const household = await filmHousehold(run, id, viewer, context)
  if (!household) return { playbackPosition: undefined }
  const { saved, profile } = context
  const active = await responseSession(run, id, viewer)
  return {
    playbackPosition: {
      household,
      ...(active && { responseSession: active.id }),
      // Removed from Continuar assistindo, it plays from the start.
      position:
        saved?.household === household && !saved.dismissed ? saved.position : 0,
      profile,
    },
  }
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appFilmPage = (id: string, owner: Owner | null) =>
  filmPageFor(appEngine().run, id, owner?.person ?? null)

/** The title page (#2153): what `filmPage` gives the web, with where she
 * can play it, and the view model the app reads too, built from it; the
 * process's engine, the logged-in Dono or nobody. `friends` asks for
 * "Amigos que viram". */
export async function appTitleBundle(
  id: string,
  owner: Owner | null,
  friends: boolean,
) {
  const engine = appEngine()
  const page = await filmPageFor(engine.run, id, owner?.person ?? null)
  if (page === null || page === 'unknown') return { page, view: null }
  const view = await titlePageOf(engine, page, {
    owner,
    friends,
    log: logEngineError,
  })
  if (
    page.kind === 'show' &&
    owner &&
    page.viewer &&
    !(await childRating(engine, owner))
  ) {
    return {
      page: {
        ...page,
        viewer: { ...page.viewer, episodeComments: true as const },
      },
      view,
    }
  }
  return { page, view }
}

/** The Parecidos of title `id` (#2978) for the page on the site; none when
 * they cannot be read, and then the page has no such tab. */
export async function appSimilarTitles(id: string, viewer: string | null) {
  const log = logEngineError
  const cards = await similarCards(appEngine(), id, viewer, { log })
  return cards === 'unknown' || cards === null ? [] : cards
}

/** The same Parecidos in rows by theme (#3842); none when they cannot be
 * read, and then the tab has the one view. */
export async function appSimilarThemes(id: string, viewer: string | null) {
  const log = logEngineError
  const rows = await similarThemeCards(appEngine(), id, viewer, { log })
  return rows === 'unknown' || rows === null ? [] : rows
}

/** A page of every public Lista with film `id` that `viewer` may see
 * (#1174); `unknown` out of the Catálogo, null when the engine failed
 * (logged). */
async function filmListsFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
  page: number,
): Promise<ListsWithFilm | 'unknown' | null> {
  const outcome = await run(listsWithFilm({ film: id, viewer, page }))
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return null
  }
  return outcome.output.title === null ? 'unknown' : outcome.output
}

/** The page of the film's Listas for the app. */
export const appFilmLists = (id: string, viewer: string | null, page: number) =>
  filmListsFor(appEngine().run, id, viewer, page)

// The name page (#474): what `/nome/<id>` shows, from the engine's `namePage`, with the logged-in Dono's marks on
// each film, and the posters of the first titles of its grid (#3179).

/** The page of name `id` for `viewer`, or the Catálogo's part alone
 * without one (#1633); `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). */
async function namePageFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<NamePage | 'unknown' | null> {
  const outcome =
    viewer === null
      ? await run(namePage({ id }))
      : await run(namePage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
}

/** What the screen gets: the page, or null, the posters by film id of
 * its first titles and of its link preview's card (none where TMDB has none),
 * and that preview (#1996), from the Catálogo's part alone. */
interface NameRead {
  readonly page: NamePage | null
  readonly covers: Readonly<Record<string, string | null>>
  readonly preview: NamePreview | null
}

/** The page and its first posters; `unknown` as `namePageFor`. */
async function nameReadFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<NameRead | 'unknown'> {
  const page = await namePageFor(run, id, viewer)
  if (page === 'unknown') return page
  if (page === null) return { page, covers: {}, preview: null }
  const films = [...new Set([...firstTitleIds(page), ...nameCardFilmIds(page)])]
  const read = await run(filmCovers({ films }))
  const covers = read.exitCode === 0 ? read.output : {}
  return { page, covers, preview: namePreview(page, covers) }
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appNamePage = (id: string, owner: Owner | null) =>
  nameReadFor(appEngine().run, id, owner?.person ?? null)

/** The posters of titles of the name `id`, which the grid asks for as it
 * nears them (#3179). Anyone reads the page, so a title that is not the
 * name's is not asked of TMDB. */
export async function appNameCovers(
  id: string,
  titles: readonly string[],
): Promise<Readonly<Record<string, string | null>>> {
  const { run } = appEngine()
  const page = await namePageFor(run, id, null)
  if (page === null || page === 'unknown') return {}
  const own = new Set(nameTitles(page).map((film) => film.id))
  const films = titles.filter((film) => own.has(film))
  if (films.length === 0) return {}
  const read = await run(filmCovers({ films }))
  return read.exitCode === 0 ? read.output : {}
}

/** The whole biography of the name `id` (#3837), for whoever looks; null
 * with none, on an id out of the Catálogo and when the engine failed
 * (logged). */
export async function appNameBiography(
  id: string,
): Promise<NameBiography | null> {
  const outcome = await appEngine().run(nameBiography({ id }))
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code !== 'unknown_target') logEngineError(outcome)
  return null
}

// How a Nota prevista came about (#651), for the panel its line opens on the Cartaz and in the film sheet. Server
// only. A Dono may ask for any Pessoa, as her Cartaz shows everyone's; the Link da Sessão only for the Presente it
// names, as its sheet shows her own.

const mayAsk = async (
  engine: Engine,
  person: string,
  { owner, link, database }: NotesAsker,
) =>
  owner ||
  (link !== null && (await linkAttendee(link, engine, database)) === person)

/** The breakdown, or null: the asker may not, or the engine refused (a
 * film out of the Catálogo). */
async function breakdownFor(
  engine: Engine,
  person: string,
  film: string,
  asker: NotesAsker,
): Promise<PredictionBreakdown | null> {
  if (!(await mayAsk(engine, person, asker))) return null
  const outcome = await engine.run(predictionBreakdown({ person, film }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** `breakdownFor`, for the app. */
export const appPredictionBreakdown = (
  person: string,
  film: string,
  asker: Omit<NotesAsker, 'database'>,
) =>
  breakdownFor(appEngine(), person, film, {
    ...asker,
    database: serverEnv().AUTH_DATABASE_PATH,
  })

// The Cartaz [billboard] on the web (#114): a Session's page shows the engine's `billboardModel`, and the Cartaz's
// Enviar posts its text to `/sessoes/<id>/responder`. There the reply is recorded as the logged-in Dono
// (`answerBillboard`); when a film left the screen (Já vi, Trocar), acrescentar came or the Dono chose other Climas
// or another Painel (#495), the Recomendação is redone with the films that stay (`recommendSession` with `keep`, from
// the request the current version asked, `sessionRedoRequest`, and the Climas and the Painel the reply chose, with
// the films the Dono brought back past a tag Restrição, #538). The page then shows the new version: the kept films at
// their number, and on top how many left and came in.
//
// The acrescentar is read by the Leitura do pedido (#200) and what it understood goes into the redo request (the
// engine's `ADDITION_FIELDS` and `withAddition`): Presentes and Climas added, a Restrição added or replacing the same
// one, a Parecido replacing the one there; how many films, the Regra and "de" are not read from it. An acrescentar
// with nothing understood redoes nothing by itself. A list filter it reads ("nada de animação", #1073) is not applied
// either: the page says so and leads to Editar o pedido filled with it (#1221). An exclusion that is the only thing
// left unread applies in one tap, "Tirar animação e refazer" (`confirmar=filtros`, #1411): the reading then takes the
// list filters too, and the redo merges them as the filter sheet does. It is never read for taste: gosto permanente
// is written only after the Dono's yes, and on the web that yes is hers on the Pessoa's page. The page says so.
// Server only.

/** What a reply did: redone or only noted, and what to tell the Dono. */
export type ReplyDone = { regenerated: boolean; note: Note }

/** What the Cartaz needs from the engine. */
export interface Billboards {
  /** The Cartaz of the Session and the sources' warnings. */
  model(id: string): Promise<Outcome<{ model: Billboard; warnings: string[] }>>
  /** Records the reply as the Dono `owner` (a slug) and, if it asks,
   * redoes the Recomendação. `stage` says which step failed. */
  answer(
    id: string,
    text: string,
    owner: string,
    options?: { readonly filters?: boolean },
  ): Promise<Outcome<ReplyDone> & { stage?: 'answer' | 'redo' }>
  /** The runs of words of an acrescentar the Leitura do pedido does not
   * take (#272), read before anything is recorded; none when the engine
   * cannot read it here. `filters`: the ones it read as a list filter
   * ("nada de animação"), which only Editar o pedido applies (#1221), or
   * the reply's own button, for an exclusion (#1411). */
  unread?(addition: string, owner: string): Promise<UnreadAddition>
}

/** The acrescentar's words left out of the redo: not understood, or a
 * list filter (#1073), which the acrescentar does not apply (#1221). */
export type UnreadAddition = {
  readonly words: readonly string[]
  readonly filters: readonly string[]
  /** What the list filters take out, as the Cartaz names it ("animação"),
   * when every one of them only excludes (#1411); empty otherwise. */
  readonly excluded: readonly string[]
}

/** What an understood list filter takes out ("sem Animação" is
 * "animação"), or null when it also includes or is "só de uma tag". */
const excludedOf = (item: {
  readonly label: string
  readonly request: { readonly filters?: { readonly include?: unknown } }
}): string[] | null => {
  const { filters } = item.request
  if (!filters || filters.include || !item.label.startsWith('sem ')) return null
  return item.label
    .slice('sem '.length)
    .split(', ')
    .map((name) => name.charAt(0).toLocaleLowerCase('pt-BR') + name.slice(1))
}

/** The reading of an acrescentar asks for the list filters too, only to
 * tell them apart from the words not understood (#1221). */
const UNREAD_FIELDS = [...ADDITION_FIELDS, 'filters'] as const

/** The Cartaz as `viewer` (the logged-in Dono's slug) sees it: she is
 * "Você". */
function billboardsFromEngine(
  engine: Engine,
  viewer: string | null = null,
): Billboards {
  const run = engine.run
  return {
    async model(id) {
      const made = await run(
        billboard({ session: id }),
        viewer === null ? {} : { owner: viewer },
      )
      if (made.exitCode !== 0) return made
      return {
        exitCode: 0,
        output: {
          model: made.output.billboard,
          warnings: [...made.output.warnings],
        },
      }
    },
    async unread(addition, owner) {
      const read = await run(
        readRequest({ text: addition, fields: UNREAD_FIELDS }),
        { owner },
      )
      if (read.exitCode !== 0) {
        logEngineError(read)
        return { words: [], filters: [], excluded: [] }
      }
      const { notUnderstood, understood } = read.output
      const filters = understood.filter((item) => item.field === 'filters')
      const excluded = filters.map(excludedOf)
      return {
        words: notUnderstood,
        filters: filters.map((item) => item.words),
        excluded: excluded.every((names) => names !== null)
          ? [...new Set(excluded.flat())]
          : [],
      }
    },
    async answer(id, text, owner, options = {}) {
      // Each engine call in a function of its own, so `Server-Timing`
      // names it (#1084): `replyMarks`, `replyAddition`, `redoRequest`,
      // `redoList`.
      const replyMarks = () =>
        run(answerBillboard({ session: id, text }), { owner })
      const reply = await replyMarks()
      if (reply.exitCode !== 0) return { ...reply, stage: 'answer' }
      const { moods, panel, dropped, warnings, addition } = reply.output
      const { bringBack } = reply.output
      // "Tirar animação e refazer" applies the list filters too (#1411).
      const fields = options.filters ? UNREAD_FIELDS : ADDITION_FIELDS
      const replyAddition = (words: string) =>
        run(readRequest({ text: words, fields }), { owner })
      const read = addition === null ? null : await replyAddition(addition)
      if (read !== null && read.exitCode !== 0) logEngineError(read)
      const reading = read?.exitCode === 0 ? read.output : null
      const note = (more: readonly string[] = []): Note => ({
        warnings: [...warnings, ...more],
        addition,
        ...(reading && { reading: pageReading(reading) }),
      })
      // The web decides here, by the Leitura do pedido (#184, 2026-11-26):
      // an acrescentar with nothing understood and no film dropped does not
      // redo. The MCP keeps `answerBillboard`'s own `regenerate`, since
      // there Claude reads the acrescentar.
      const regenerate =
        dropped.length > 0 ||
        moods !== null ||
        bringBack.length > 0 ||
        panel !== null ||
        (reading?.understood.length ?? 0) > 0
      if (!regenerate)
        return { exitCode: 0, output: { regenerated: false, note: note() } }
      const redone = await redoBillboard(engine, owner, reply.output, reading)
      if (redone.exitCode !== 0) return { ...redone, stage: 'redo' }
      return {
        exitCode: 0,
        output: { regenerated: true, note: note(redone.output.warnings) },
      }
    },
  }
}

/** What `/sessoes/<id>` shows: the Session, its Cartaz (null when the
 * engine could not make it: the reason is in the log), and what the last
 * reply or the form had to say. */
export type CartazPage = {
  fractions?: Record<string, number>
  session: SessionItem
  billboard: Billboard | null
  warnings: string[]
  addition: string | null
  /** What the reading made of the acrescentar (#200). */
  reading?: PageReading
  sessionLink?: string | null
  /** The code typed on `/participar` instead of the link (#646), with it. */
  joinCode?: string | null
  /** Her own swipe on the link, for the Cartaz's Votar (#376): only for
   * a Dono among the Presentes. With the JavaScript, Votar opens the
   * same-phone turns instead (#1530); the link is the way before it. */
  voteLink?: string | null
  /** She sent her Votos. */
  voted?: boolean
  /** Her own Indicação on the link (#506), as `voteLink`. */
  nominateLink?: string | null
  deletion?: { hasFacts: boolean }
  /** The Presentes' Perguntas par a par that wait for the Dono (#181). */
  pairwise?: ReadonlyArray<WaitingAnswers>
  /** The Presentes whose page the Conta opens (#1090, #516): the head
   * links only these. Absent, every one. */
  personPages?: ReadonlyArray<string>
  /** Back from her own reply (`?desde=`): the version it answered, for
   * "Refeito" (#1092). */
  since?: number
  /** The Lista da Casa lists each card toggles (#502), folded into the
   * Session page load to avoid a sequential RPC. */
  wanted?: WantedList[]
  /** The Sessão's view model (#2156, ADR 0017): what the phone and the
   * TV read of it too. */
  view?: SessionView
}

export async function cartazPage(
  id: string,
  note: string | undefined,
  sessions: Sessions,
  billboards: Billboards,
  notes: Notes,
): Promise<CartazPage | 'unknown' | null> {
  const [session, made] = await Promise.all([
    sessionPage(id, sessions),
    billboards.model(id),
  ])
  if (session === null || session === 'unknown') return session
  if (made.exitCode !== 0) logEngineError(made)
  const recalled = notes.recall(note)
  const warnings = [
    ...(recalled?.warnings ?? []),
    ...(made.exitCode === 0 ? made.output.warnings : []),
  ]
  logSetupWarnings(warnings)
  return {
    session,
    billboard: made.exitCode === 0 ? made.output.model : null,
    warnings: [...new Set(warnings)],
    addition: recalled?.addition ?? null,
    ...(recalled?.reading && { reading: recalled.reading }),
  }
}

/** The setup warnings already in the log: once per process each. */
const loggedSetup = new Set<string>()

/** A source with no key: the Cartaz says it in plain words (#1036), and
 * the variable to set goes to the server's log, once. */
function logSetupWarnings(warnings: readonly string[]) {
  for (const warning of warnings) {
    if (!isSetupWarning(warning) || loggedSetup.has(warning)) continue
    loggedSetup.add(warning)
    console.warn(`engine: ${warning}`)
  }
}

/** Why the reply was refused. */
function billboardRefusalOf(
  outcome: { output: ErrorOutput },
  stage: 'answer' | 'redo' | undefined,
): ReplyRefusal {
  const { code } = outcome.output.error
  if (stage === 'answer' && code === 'invalid_usage') return 'texto'
  if (code === 'closed_session') return 'fechada'
  logEngineError(outcome)
  return stage === 'redo' ? 'regerar' : failureOf(outcome)
}

/** The version a reply's text answers: its header, `#cartaz <id> v<n>`. */
const repliedVersion = (text: string): number | null => {
  const version = /^#cartaz \S+ v(\d+)\b/u.exec(text.trim())?.[1]
  return version === undefined ? null : Number(version)
}

/** The page's query that asks about the acrescentar's words the reading
 * does not take (`erro=leitura`), or null when there is none to ask. */
async function unreadQuery(
  addition: string | undefined | null,
  owner: string,
  billboards: Billboards,
): Promise<string | null> {
  if (typeof addition !== 'string' || addition.trim() === '') return null
  if (!billboards.unread) return null
  const { words, filters, excluded } = await billboards.unread(addition, owner)
  if (words.length === 0 && filters.length === 0) return null
  const query = new URLSearchParams({ erro: 'leitura' })
  for (const word of words) query.append('palavra', word)
  for (const filter of filters) query.append('filtro', filter)
  for (const name of excluded) query.append('tirar', name)
  return query.toString()
}

/** `POST /sessoes/<id>/responder`: records the Cartaz's text and, when it asks, redoes the Recomendação; back to the
 * Session's page with what happened (`?feito=`, `?nota=`) or why not (`?erro=`). Only a Dono, and only a form of this site. */
export async function replyAction(
  request: ReplyCommand,
  owner: { readonly person: string } | null,
  id: string,
  billboards: Billboards,
  notes: Notes,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = `/sessoes/${encodeURIComponent(id)}`
  const { text, addition, confirmed } = request.data
  // Only the header: nothing was marked.
  if (typeof text !== 'string' || !text.trim().includes('\n'))
    return destination(`${page}?erro=nada`)
  // An acrescentar with words the reading does not take stops here, before
  // anything is recorded, until the Dono sends it as it is (#272) or
  // applies the exclusion it read (`filtros`, #1411).
  const asked = await unreadQuery(
    confirmed === 'sim' || confirmed === 'filtros' ? null : addition,
    poster.person,
    billboards,
  )
  if (asked !== null) return destination(`${page}?${asked}`)
  // A form sends its line breaks as CRLF.
  const done = await billboards.answer(
    id,
    text.replaceAll('\r\n', '\n'),
    poster.person,
    { filters: confirmed === 'filtros' },
  )
  if (done.exitCode !== 0)
    return destination(`${page}?erro=${billboardRefusalOf(done, done.stage)}`)
  const feito: SessionNotice = done.output.regenerated ? 'regerada' : 'anotada'
  const token = notes.remember(done.output.note)
  // The version she answered: "Refeito" counts from it (#1092), also
  // when another Dono's reply made a version in between.
  const since = done.output.regenerated ? repliedVersion(text) : null
  return destination(
    `${page}?feito=${feito}${token ? `&nota=${token}` : ''}${since === null ? '' : `&desde=${since}`}`,
  )
}

// --- the app's -----------------------------------------------------------------

const appBillboards = () => billboardsFromEngine(appEngine())

/** One Session's page for the app, as the logged-in Dono `viewer` sees
 * it. */
async function withOpenSessionLinks(
  page: CartazPage,
  id: string,
  viewer: string,
  sessionLink: string | null,
  engine: ReturnType<typeof appEngine>,
): Promise<CartazPage> {
  // Every Dono among the Presentes votes and nominates as herself, not
  // only the one who opened it (#1076).
  const attends = page.session.attendees.some((p) => p.person === viewer)
  const tonight = page.billboard?.tonight
  const voted = tonight !== undefined && !tonight.waiting.includes(viewer)
  return {
    ...page,
    sessionLink,
    joinCode: sessionLink ? await joinCodeFor(id, engine) : null,
    voteLink: sessionLink && attends ? ownVotePath(sessionLink, viewer) : null,
    voted,
    nominateLink:
      sessionLink && attends ? ownNominatePath(sessionLink, viewer) : null,
  }
}

/** The Sessão's view model as the Dono `viewer` sees it (#2156); null
 * without a Cartaz. Hers to confirm while she is among the Presentes. */
async function personSessionView(
  engine: Engine,
  page: CartazPage,
  viewer: string,
): Promise<SessionView | null> {
  if (!page.billboard) return null
  const read = await engine.run(readSession(page.session.id), {
    owner: viewer,
  })
  if (read.exitCode !== 0) return null
  const attends = page.session.attendees.some((p) => p.person === viewer)
  return sessionView(
    engine,
    {
      billboard: page.billboard,
      waiting: waitingOf(read.output.frontmatter),
      sharedPlan: sharedPlanOf(read.output.frontmatter),
      shared: sharedTurnOf(read.output.frontmatter),
      date: page.session.date,
      canConfirm: attends,
      canShareVoting: attends,
    },
    { kind: 'person', person: viewer },
  )
}

export async function appCartazPage(
  id: string,
  note: string | undefined,
  viewer: string,
): Promise<CartazPage | 'unknown' | null> {
  const engine = appEngine()
  // The phone's Votos still in flight land first (#1584).
  await settledWrites(id)
  const made = await cartazPage(
    id,
    note,
    sessionsFromEngine(engine, viewer),
    billboardsFromEngine(engine, viewer),
    appNotes(),
  )
  if (!made || made === 'unknown') return made
  const { APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv()
  const [fractions, deletion, visible, pairwise, wanted, sessionLink] =
    await Promise.all([
      playbackFractions(
        engine,
        viewer,
        made.billboard?.films.map((f) => f.id) ?? [],
      ),
      made.session.attendees.some((person) => person.owner)
        ? engine.run(sessionDeletion(id), { owner: viewer })
        : null,
      engine.run(readVisiblePeople, { owner: viewer }),
      pairwiseWaiting(id, engine),
      made.billboard
        ? cartazWanted(
            engine,
            { person: viewer },
            made.billboard.household ?? null,
          )
        : Promise.resolve([]),
      made.session.open
        ? issueSessionLink(id, viewer, engine, AUTH_DATABASE_PATH, APP_ORIGIN)
        : Promise.resolve(null),
    ])
  const page: CartazPage = {
    fractions,
    ...made,
    pairwise,
    wanted,
    // The head links a Presente to her page only where it opens (#1090).
    personPages:
      visible.exitCode === 0 ? visible.output.map((p) => p.slug) : [],
    ...(deletion?.exitCode === 0 && { deletion: deletion.output }),
  }
  const view = await personSessionView(engine, page, viewer)
  if (view) page.view = view
  // A told Session is a record: only its own reactions, never the
  // Satisfação of now, which later Sessions change (#272). Contar and the
  // next Nova Sessão show that.
  if (!page.session.open) return page
  return withOpenSessionLinks(page, id, viewer, sessionLink, engine)
}

/** O que assistir? from the phone with her Conta (#2172): the Presentes and her
 * words, opened as the web's Recomendar já opens them, as `person`. */
export const openAsked = (
  engine: Engine,
  person: string,
  form: Parameters<typeof openRequested>[0],
) => openRequested(form, person, personSessions(engine, person))

/** The public page of a Link da Sessão, for the app, as `viewer` (the
 * logged-in Dono's Pessoa, or null) opens it. */
export const appSessionLink = (
  search: SessionLinkSearch,
  viewer: string | null,
) =>
  resolveSessionLink(
    search,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** The Link da Sessão's preview card (#1997) of the open `session`, whose
 * link the page already checked; null when it closed meanwhile. */
export async function appSessionCard(session: string) {
  const view = await sessionCardView(session, appLinkEngine())
  return view && sessionLinkCard(session, view, serverEnv().AUTH_DATABASE_PATH)
}

/** The card of `session` and what it shows, when `chave` is its card key
 * and the Session is open; null otherwise (the card route's 404). */
export async function appSessionCardView(session: string, chave: string) {
  const database = serverEnv().AUTH_DATABASE_PATH
  if (!cardSigned(session, chave, database)) return null
  const view = await sessionCardView(session, appLinkEngine())
  const card = view && sessionLinkCard(session, view, database)
  return view && card ? { view, card } : null
}

/** A link issued for a Session that closed since (#275), for the app. */
export const appClosedSessionLink = (search: SessionLinkSearch) =>
  closedSessionLink(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The group swipe's deck (#182), for the app, as `viewer` opens it. */
export const appVoteDeck = (
  search: SessionLinkSearch & { fora?: string | undefined },
  viewer: string | null,
) => voteDeck(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The swipe's tutorial done or skipped (#1341), for the app. */
export const appSwipeTutorialDone = (
  search: SessionLinkSearch,
  viewer: string | null,
) =>
  swipeTutorialDoneByLink(
    search,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** Her não saved at once (#1586), or its Desfazer, for the app. */
export const appVoteNo = (
  search: SessionLinkSearch,
  film: string,
  undo: boolean,
  viewer: string | null,
) =>
  (undo ? undoNoByLink : saveNoByLink)(
    search,
    film,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    viewer,
  )

/** Her next batch (#1586), after the redos queued before it, for the
 * app. */
export const appVoteBatch = (
  search: SessionLinkSearch,
  viewer: string | null,
) => voteBatch(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH, viewer)

/** The group swipe's post (#182), for the app: the logged-in Dono, if
 * any, is who may vote as the opener (#376). */
export const serveVotes = async (request: VotesCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return voteAction(
    request,
    appLinkEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}

/** The reply's route for the app. */
export const serveReply = async (request: ReplyCommand, id: string) => {
  const { owner, origin } = await actingIdentity(request.http)
  return replyAction(request, owner, id, appBillboards(), appNotes(), origin)
}

// --- the Perguntas par a par's (#181) ---------------------------------------

/** The Perguntas par a par page of a Link da Sessão, for the app. */
export const appPairwisePage = (search: SessionLinkSearch) =>
  pairwisePage(search, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The route of a Presente's answer, for the app. */
export const servePairwiseAnswer = (request: PairwiseAnswerCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return pairwiseAnswerAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The route of the Dono's decision on the answers, for the app. */
export const servePairwiseDecision = async (
  request: PairwiseDecisionCommand,
  id: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return pairwiseDecisionAction(request, owner, id, appEngine(), origin)
}

// Continuar assistindo (#520): a Pessoa's shows in progress, each with the next episode, the episodes the marking
// sheet offers and the cover, and the shows she finished. The home shows the logged-in Dono's; her page, hers. The
// forms post to `/series/marcar`: "Vi" marks up to the next episode, the sheet up to the one picked, and the undo
// takes out what a marking marked. Each write is signed by the Dono who posted. Server only.

/** A show of hers on the page. */
export type ShowEntry = {
  show: string
  title: string
  secondTitle?: string
  /** The TMDB poster; null for none (the row shows the title). */
  cover: string | null
  last: EpisodeJson
}

/** A show in progress: the next episode and what the sheet offers. */
export type WatchingShow = ShowEntry & {
  next: EpisodeJson
  /** In watching order, seasons from 1. */
  episodes: EpisodeJson[]
}

/** Her shows: in progress (the latest watched first) and finished. */
export type ShowsView = {
  person: string
  watching: WatchingShow[]
  finished: ShowEntry[]
}

type By = { person: string; author: { name: string; email: string } }

/** What the list and the forms need from the engine. */
interface ShowShelf {
  progress(person: string): Promise<Outcome<ProgressResult>>
  episodes(show: string, person: string): Promise<Outcome<ShowEpisodesResult>>
  covers(ids: readonly string[]): Promise<Record<string, string | null>>
  mark(
    input: By & {
      show: string
      receipt?: string
      date?: string
    } & ({ upTo: string } | { episodes: string[] }),
  ): Promise<Outcome<{ marked: readonly EpisodeJson[] }>>
  ratePart(
    input: By & { show: string; episodes: string[]; rating: number | null },
  ): Promise<Outcome<RatePartResult>>
  /** Today, for the episode "Vi" marks; null when the engine cannot say
   * (the episode goes "sem data"). */
  today(): Promise<string | null>
  unmark(
    input: By & { episodes: string[]; receipt?: string },
  ): Promise<Outcome<Pick<UnmarkEpisodesResult, 'removed'>>>
}

/** Her shows, or null when the engine cannot say (the page does without). */
async function showsOf(
  person: string,
  shelf: ShowShelf,
): Promise<ShowsView | null> {
  const read = await shelf.progress(person)
  if (read.exitCode !== 0) {
    logEngineError(read)
    return null
  }
  const { shows, finished } = read.output
  const [covers, episodes] = await Promise.all([
    shelf.covers([...shows, ...finished].map((s) => s.show)),
    Promise.all(shows.map((s) => shelf.episodes(s.show, person))),
  ])
  const entry = (s: {
    show: string
    title: string
    secondTitle?: string
    last: EpisodeJson
  }) => ({
    show: s.show,
    title: s.title,
    secondTitle: s.secondTitle,
    cover: covers[s.show] ?? null,
    last: s.last,
  })
  return {
    person: read.output.person,
    watching: shows.map((s, i) => {
      const list = episodes[i]
      return {
        ...entry(s),
        next: s.next,
        // Without the list, the sheet offers the next episode alone.
        episodes: list?.exitCode === 0 ? [...list.output.episodes] : [s.next],
      }
    }),
    finished: finished.map(entry),
  }
}

/** Runs the form's marking as the Dono and says what happened. */
async function act(
  action: ShowAction,
  owner: ShowProgressOwner,
  shelf: ShowShelf,
  operation?: string,
): Promise<ShowDone> {
  const receipt =
    operation &&
    episodeReceipt(owner.person, [action.person, action.show], operation)
  const by = { person: action.person, author: ownerAuthor(owner) }
  if (action.kind === 'ratePart') {
    const { show, episodes, rating } = action
    const done = await shelf.ratePart({ ...by, show, episodes, rating })
    if (done.exitCode === 0) return { kind: 'rated', show }
    logEngineError(done)
    return { kind: 'refused', show }
  }
  if (action.kind !== 'undo') {
    const date =
      action.kind === 'mark' && action.now ? await shelf.today() : null
    const done = await shelf.mark({
      ...by,
      show: action.show,
      ...(action.kind === 'mark'
        ? { upTo: action.upTo }
        : { episodes: action.episodes }),
      receipt,
      ...(date !== null && { date }),
    })
    if (done.exitCode !== 0) {
      logEngineError(done)
      return { kind: 'refused', show: action.show }
    }
    return {
      kind: 'marked',
      show: action.show,
      ...(operation && { receipt: operation }),
      episodes: done.output.marked.map((e) => e.episode),
    }
  }
  const done = await shelf.unmark({ ...by, receipt, episodes: action.episodes })
  if (done.exitCode !== 0) {
    logEngineError(done)
    return { kind: 'refused', show: action.show }
  }
  return { kind: 'undone', show: action.show }
}

async function markOnce(
  action: ShowAction,
  owner: ShowProgressOwner,
  shelf: ShowShelf,
  requestId?: string,
): Promise<ShowDone> {
  if (requestId === undefined) return act(action, owner, shelf)
  if (!validRequestId(requestId)) return { kind: 'refused', show: action.show }
  return act(
    action,
    owner,
    shelf,
    action.kind === 'undo'
      ? requestId
      : episodeReceipt(owner.person, action, requestId),
  )
}

/** Where the list is on the page: the answer comes back there. On the
 * show's page, its seasons (#529). */
const anchorOf = (where: ShowFormWhere) =>
  where === 'titulo' ? SEASONS_ANCHOR : 'continuar-assistindo'

/** `POST /series/marcar`: marks her episodes (or undoes a marking) as the
 * logged-in Dono and goes back to the page the form names, saying what
 * happened. Only a Dono, and only a form of this site. */
async function showAction(
  request: ShowActionCommand,
  owner: ShowProgressOwner | null,
  shelf: ShowShelf,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const person = form.person?.trim() || undefined
  const where = whereOf(form)
  const show = form.show?.trim() || ''
  const path = (who: string) =>
    showPagePath(where, who, who === poster.person, show)
  const action = parseShowAction(form)
  if (!action) return destination(person === undefined ? '/' : path(person))
  const done = await markOnce(action, poster, shelf, form.requestId)
  const query = new URLSearchParams(showDoneQuery(done))
  return destination(
    `${path(action.person)}?${query.toString()}#${anchorOf(where)}`,
  )
}

// --- the app's -----------------------------------------------------------------

function showShelfFromEngine(engine: Engine): ShowShelf {
  return {
    progress: (person) => engine.run(progress({ person })),
    episodes: (show, person) =>
      engine.run(showEpisodes({ show, viewer: { person } })),
    covers: async (ids) => {
      const read = await engine.run(filmCovers({ films: ids }))
      return read.exitCode === 0 ? read.output : {}
    },
    mark: (input) => engine.run(markEpisodes(input)),
    ratePart: (input) =>
      engine.run(ratePart({ ...input, source: 'página da série' })),
    today: async () => {
      const read = await engine.run(requestToday)
      return read.exitCode === 0 ? read.output : null
    },
    unmark: (input) => engine.run(unmarkEpisodes(input)),
  }
}

const appShelf = () => showShelfFromEngine(appEngine())

/** Her shows for the app. */
export async function appUnfinishedFilms(owner: string) {
  const engine = appEngine()
  const result = await engine.run(unfinishedFilms(episodeAvailability()), {
    owner,
  })
  if (result.exitCode !== 0) return []
  const films = result.output.filter(
    (f) =>
      f.episode ||
      hasFilmSource(f.household, f.id) ||
      process.env.FILMES_PLAYBACK_SOURCES === undefined,
  )
  return withMarks(engine, owner, films)
}

export const appPlaybackFractions = (owner: string) =>
  playbackFractions(appEngine(), owner)

export const appShows = (person: string) => showsOf(person, appShelf())

/** The marking route for the app: the logged-in Dono, the process's
 * engine. */
export const serveShowAction = async (request: ShowActionCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return showAction(request, owner, appShelf(), origin)
}

/** The parts of a show with her Notas of them (#4189); null when they were not read. */
export async function appShowParts(owner: Owner | null, show: string) {
  // As with a season's details, a visitor asks TMDB for nothing.
  if (!owner) return null
  const { person } = owner
  const read = await appEngine().run(showParts({ show, person }), {
    owner: person,
  })
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** What TMDB says of a season's episodes over the Catálogo's, and whether it
 * failed at part of it; null when it was not read. */
export async function appSeasonPreviews(
  request: Request,
  owner: Owner | null,
  {
    show,
    season,
    reveal,
    household,
  }: {
    show: string
    season: number
    reveal?: string
    household?: SeasonSelection
  },
) {
  // The visitor can browse catalog episodes without contacting TMDB.
  if (!household && !owner) return null
  let attendees: string[] = owner ? [owner.person] : []
  let visible: Set<string> | undefined
  if (household) {
    const view = await householdView(
      request,
      household.person,
      household.session,
      household.explore,
      show,
      'refresh',
    )
    if (!view?.selected || !includesTitle(view.selected, show)) return null
    attendees = view.selected.viewers.map((viewer) => viewer.person)
    const chosen = view.selected.seasons.find((s) => s.number === season)
    if (!chosen) return null
    visible = new Set(chosen.episodes.map((e) => e.episode))
  }
  const result = await appEngine().run(
    seasonPreviews(show, season, { attendees, reveal }),
  )
  if (result.exitCode !== 0) {
    console.error(`engine: season details: ${result.output.error.code}`)
    return null
  }
  return {
    episodes: result.output.episodes.filter(
      (e) => !visible || visible.has(e.episode),
    ),
    sourceFailed: 'sourceFailed' in result.output,
  }
}

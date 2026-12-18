import { playbackFractions } from './playback-fractions'
import type { TitlePage } from '@filmes/finder/title-page'
import { buildTitlePage } from './title-page'
import {
  episodeAvailability,
  addonHousehold,
  episodeHouseholds,
  hasFilmSource,
} from './households'
import {
  contentNotes,
  type ContentNotes,
  type Engine,
  type ErrorOutput,
  type Outcome,
  filmCovers,
  favoritedBy,
  filmPage,
  playbackPositions,
  unfinishedFilms,
  audioProfile,
  listHouseholds,
  friendsWatched,
  listsWithFilm,
  watchProviders,
  type FavoritedBy,
  type FilmPage,
  type FriendsWatched,
  type ListsWithFilm,
  type WatchProviders,
  namePage,
  type NamePage,
  predictionBreakdown,
  type PredictionBreakdown,
  ADDITION_FIELDS,
  answerBillboard,
  billboard,
  readRequest,
  recommendSession,
  sessionRedoRequest,
  withAddition,
  type Billboard,
  sessionDeletion,
  type WaitingAnswers,
  readVisiblePeople,
  markEpisodes,
  progress,
  requestToday,
  showEpisodes,
  unmarkEpisodes,
  type EpisodeJson,
  type ProgressResult,
  type ShowEpisodesResult,
  type UnmarkEpisodesResult,
} from '@filmes/engine'
import { type SessionLinkSearch, ownVotePath } from '#/content/paths'
import { appEngine, logEngineError, appLinkEngine } from './engine'
import { serverEnv } from './server-env'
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
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
import {
  parseFilmAction,
  TODAY,
  type FilmAction,
  type FilmNotice,
  type FilmRefusal,
  type PersonAction,
  type PersonDone,
  parseShowAction,
  showDoneQuery,
  showPagePath,
  SEASONS_ANCHOR,
  whereOf,
  type ShowAction,
  type ShowFormWhere,
  type ShowDone,
} from '#/content/person-action'
import type { Owner } from './owners'
import { makeUnseenSends, type UnseenSends } from './unsee'
import {
  appPeople,
  type People,
  ownerAuthor,
  type Owner as ShowProgressOwner,
} from './people'
import { shelfFilmIds } from '#/content/gallery-search'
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
import { isSetupWarning } from '#/content/form-fields'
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
} from './sessions'
import { cartazWanted } from './lists'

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

/** Where what the page writes says it came from. */
const SOURCE = 'página do filme'

/** A film action made of `pessoa` actions: all but Não vi and its "Desfazer" (`unseeAction`). */
export type PersonFilmAction = Exclude<
  FilmAction,
  { kind: 'unsee' | 'restore' }
>

const NOTICES: Record<PersonFilmAction['kind'], FilmNotice> = {
  rate: 'nota',
  veto: 'vetado',
  unveto: 'veto-removido',
  state: 'declarado',
  want: 'na-lista',
  unwant: 'fora-da-lista',
  watch: 'vez',
}

const rating = (r: number) => `${r}/10`

/** A Nota: a new one is a watch of today (#1742), whose form changes the day; one that replaces another edits it. */
function rateActions(
  action: Extract<FilmAction, { kind: 'rate' }>,
  film: string,
): PersonAction[] {
  if (action.replaces !== undefined)
    return [
      {
        kind: 'edit',
        what: 'seen',
        id: action.replaces,
        rating: rating(action.rating),
        source: SOURCE,
      },
    ]
  return [
    {
      kind: 'seen',
      film,
      rating: rating(action.rating),
      source: SOURCE,
      watched: TODAY,
    },
  ]
}

/** A Declarado on the film, new or replacing hers. */
function stateActions(
  action: Extract<FilmAction, { kind: 'state' }>,
  film: string,
): PersonAction[] {
  if (action.replaces !== undefined)
    return [
      {
        kind: 'edit',
        what: 'stated',
        id: action.replaces,
        text: action.text,
        target: film,
        reaction: action.reaction,
        source: SOURCE,
      },
    ]
  return [
    {
      kind: 'state',
      text: action.text,
      target: film,
      ...(action.reaction === null ? {} : { reaction: action.reaction }),
      source: SOURCE,
    },
  ]
}

/** The `pessoa` actions that make up the film action, run in turn. */
function personActions(action: PersonFilmAction, film: string): PersonAction[] {
  switch (action.kind) {
    case 'rate':
      return rateActions(action, film)
    case 'veto':
      return [{ kind: 'veto', text: action.text, target: film, group: false }]
    case 'unveto':
      return [{ kind: 'remove', what: 'veto', id: action.id }]
    case 'state':
      return stateActions(action, film)
    case 'watch': {
      const { kind: _kind, id, ...watch } = action
      if (!id) return [{ kind: 'seen', film, source: SOURCE, ...watch }]
      return [{ kind: 'edit', what: 'seen', id, ...watch }]
    }
    case 'want':
      return [{ kind: 'want', film }]
    case 'unwant':
      return [{ kind: 'unwant', film }]
  }
}

/** Runs the actions in turn, stopping at the first refusal. A Nota that
 * replaces one out of her file (an import's) cannot edit it: it is a new
 * Nota, today's, which wins. */
async function run(
  people: People,
  owner: Owner,
  action: PersonFilmAction,
  film: string,
): Promise<Outcome<PersonDone>> {
  let done: Outcome<PersonDone> = { exitCode: 0, output: 'igual' }
  for (const step of personActions(action, film)) {
    done = await people.act(owner.person, step, owner)
    if (
      done.exitCode !== 0 &&
      done.output.error.code === 'unknown_seen' &&
      action.kind === 'rate'
    )
      return run(people, owner, { ...action, replaces: undefined }, film)
    if (done.exitCode !== 0) return done
  }
  return done
}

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
  const back = (query: string) =>
    destination(`/filme/${encodeURIComponent(film)}?${query}`)
  const action = parseFilmAction(request.data)
  if (action === null) return back('erro=pedido')
  if (action.kind === 'unsee' || action.kind === 'restore')
    return back(await unseeAction(action, unseen, poster, film))
  const answer = await personFilmAction(people, poster, action, film)
  return back(
    'notice' in answer ? `feito=${answer.notice}` : `erro=${answer.refusal}`,
  )
}

/** A film action of hers that is `pessoa` actions, run as `owner` on
 * herself: what happened, or why not. The web's page and the app's title
 * page (#2153) both run it. */
export async function personFilmAction(
  people: People,
  owner: Owner,
  action: PersonFilmAction,
  film: string,
): Promise<{ notice: FilmNotice } | { refusal: FilmRefusal }> {
  const outcome = await run(people, owner, action, film)
  if (outcome.exitCode !== 0) return { refusal: refusalOf(outcome) }
  return {
    notice: outcome.output === 'igual' ? 'igual' : NOTICES[action.kind],
  }
}

/** The action route for the app: the logged-in Dono, the process's
 * engine. */
export const serveFilmAction = async (
  request: FilmActionCommand,
  film: string,
) => {
  const { owner, origin } = await identity(request.http)
  return filmAction(request, film, owner, appPeople(), origin, appUnseenSends())
}

// The posters of the films a Catálogo search found (#924), for the small cover of each result row. Server only.

/** The posters of `films` by id; none where TMDB has none or fails. */
const searchCovers = async (
  run: Engine['run'],
  films: readonly string[],
): Promise<Readonly<Record<string, string | null>>> => {
  const covers = await run(filmCovers({ films }))
  return covers.exitCode === 0 ? covers.output : {}
}

/** `searchCovers` on the app's engine. */
export const appSearchCovers = (films: readonly string[]) =>
  searchCovers(appEngine().run, films)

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

function excludeAmbiguousEpisodes(
  page: FilmPage,
  households: Record<string, string>,
) {
  const seen = new Set<string>()
  for (const season of page.seasons) {
    for (const episode of season.episodes) {
      const key = `${episode.season}:${episode.number}`
      if (seen.has(key)) delete households[key]
      seen.add(key)
    }
  }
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
  return {
    members: houses.output.households,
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
  if (addon)
    for (const season of page.seasons)
      for (const e of season.episodes)
        households[e.season + ':' + e.number] = addon
  excludeAmbiguousEpisodes(page, households)
  const episodePlayback = Object.keys(households).length
    ? { households, profile }
    : undefined
  return { episodePlayback }
}

async function filmPlayback(
  run: Engine['run'],
  id: string,
  viewer: string,
  { members, saved, profile }: PlaybackContext,
) {
  const addon = await addonHousehold(run, viewer, members, saved?.household)
  const available = members.filter((h) => hasFilmSource(h.household, id))
  const house =
    available.find((h) => h.household === saved?.household) ?? available[0]
  const household = house?.household ?? addon
  return {
    playbackPosition: household
      ? {
          household,
          // Removed from Continuar assistindo, it plays from the start.
          position:
            saved?.household === household && !saved.dismissed
              ? saved.position
              : 0,
          profile,
        }
      : undefined,
  }
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appFilmPage = (id: string, owner: Owner | null) =>
  filmPageFor(appEngine().run, id, owner?.person ?? null)

/** What the Pessoas `viewer` follows left public about film `id`; null
 * when the engine failed (logged). */
async function friendsWatchedFor(
  run: Engine['run'],
  id: string,
  viewer: string,
): Promise<FriendsWatched | null> {
  const outcome = await run(friendsWatched({ film: id, viewer }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** "Amigos que viram" for the app: the process's engine, the logged-in
 * Dono. */
export const appFriendsWatched = (id: string, owner: Owner) =>
  friendsWatchedFor(appEngine().run, id, owner.person)

/** Where to watch film `id` in Brazil (#990); null when TMDB did not
 * answer, does not know the film, or the engine failed (logged). */
async function watchProvidersFor(
  run: Engine['run'],
  id: string,
): Promise<WatchProviders | null> {
  const outcome = await run(watchProviders({ film: id }))
  if (outcome.exitCode === 0) return outcome.output.watchProviders
  if (outcome.output.error.code !== 'unknown_target') logEngineError(outcome)
  return null
}

/** Onde assistir for the app: the process's engine. */
export const appWatchProviders = (id: string) =>
  watchProvidersFor(appEngine().run, id)

/** How many Listas the film page names before "Ver todas" (#1174). */
const FILM_PAGE_LISTS = 5

/** The public Listas a film is in and who has it among the Favoritos
 * (#1174), as the viewer may see them. */
export type FilmSocial = {
  lists: ListsWithFilm
  favorites: FavoritedBy
}

/** "Em N Listas" and "Nos Favoritos de" of film `id` for `viewer`; null
 * when the engine failed (logged). */
async function filmSocialFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<FilmSocial | null> {
  const [lists, favorites] = await Promise.all([
    run(listsWithFilm({ film: id, viewer, pageSize: FILM_PAGE_LISTS })),
    run(favoritedBy({ film: id, viewer })),
  ])
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  if (favorites.exitCode !== 0) {
    logEngineError(favorites)
    return null
  }
  return { lists: lists.output, favorites: favorites.output }
}

/** The film's social block for the app: the process's engine. */
export const appFilmSocial = (id: string, viewer: string | null) =>
  filmSocialFor(appEngine().run, id, viewer)

/** The title page's view model (#2153, ADR 0017) of what the page already
 * read, with her Nota prevista's breakdown: what the phone and the TV get
 * from `titulo` for the same Pessoa. */
export async function appTitleView(
  page: FilmPage,
  read: {
    friends: FriendsWatched | null
    providers: WatchProviders | null
    social: FilmSocial | null
  },
  viewer: string | null,
): Promise<TitlePage> {
  const engine = appEngine()
  const breakdown =
    viewer === null
      ? null
      : await engine.run(predictionBreakdown({ person: viewer, film: page.id }))
  const parts = {
    page,
    friends: read.friends,
    providers: read.providers,
    lists: read.social?.lists ?? null,
    breakdown: breakdown?.exitCode === 0 ? breakdown.output : null,
  }
  return buildTitlePage(engine, viewer, parts, logEngineError)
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
// each film, and the posters of the films its shelves show (#1368).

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
 * its shelves and of its link preview's card (none where TMDB has none),
 * and that preview (#1996), from the Catálogo's part alone. */
interface NameRead {
  readonly page: NamePage | null
  readonly covers: Readonly<Record<string, string | null>>
  readonly preview: NamePreview | null
}

/** The page and its shelves' posters; `unknown` as `namePageFor`. */
async function nameReadFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<NameRead | 'unknown'> {
  const page = await namePageFor(run, id, viewer)
  if (page === 'unknown') return page
  if (page === null) return { page, covers: {}, preview: null }
  const films = [...new Set([...shelfFilmIds(page), ...nameCardFilmIds(page)])]
  const read = await run(filmCovers({ films }))
  const covers = read.exitCode === 0 ? read.output : {}
  return { page, covers, preview: namePreview(page, covers) }
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appNamePage = (id: string, owner: Owner | null) =>
  nameReadFor(appEngine().run, id, owner?.person ?? null)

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
      const { keep, moods, panel, dropped, warnings, addition, comments } =
        reply.output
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
      const redoRequest = () => run(sessionRedoRequest(id))
      const asked = await redoRequest()
      if (asked.exitCode !== 0) return { ...asked, stage: 'redo' }
      const chosen = {
        ...asked.output,
        ...(moods !== null && { moods: [...moods] }),
        ...(panel !== null && { panel }),
      }
      const redoList = (request: Parameters<typeof recommendSession>[0]) =>
        run(recommendSession(request), { owner })
      const redone = await redoList({
        ...(reading ? withAddition(chosen, reading.request) : chosen),
        keep: [keep.join(',')],
        // Trazer de volta (#538): the films come in at the end.
        ...(bringBack.length > 0 && { bringBack: [...bringBack] }),
        refillComments: comments.flatMap(({ comment }) => comment ?? []),
      })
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
  // A told Session is a record: only its own reactions, never the
  // Satisfação of now, which later Sessions change (#272). Contar and the
  // next Nova Sessão show that.
  if (!page.session.open) return page
  return withOpenSessionLinks(page, id, viewer, sessionLink, engine)
}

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
  const { owner, origin } = await identity(request.http)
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
  const { owner, origin } = await identity(request.http)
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
  const { owner, origin } = await identity(request.http)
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
  /** The TMDB poster; null for none (the row shows the tape's spine). */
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
  episodes(show: string): Promise<Outcome<ShowEpisodesResult>>
  covers(ids: readonly string[]): Promise<Record<string, string | null>>
  mark(
    input: By & { show: string; upTo: string; date?: string },
  ): Promise<Outcome<{ marked: readonly EpisodeJson[] }>>
  /** Today, for the episode "Vi" marks; null when the engine cannot say
   * (the episode goes "sem data"). */
  today(): Promise<string | null>
  unmark(
    input: By & { episodes: string[] },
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
    Promise.all(shows.map((s) => shelf.episodes(s.show))),
  ])
  const entry = (s: { show: string; title: string; last: EpisodeJson }) => ({
    show: s.show,
    title: s.title,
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
): Promise<ShowDone> {
  const by = { person: action.person, author: ownerAuthor(owner) }
  if (action.kind === 'mark') {
    const date = action.now ? await shelf.today() : null
    const done = await shelf.mark({
      ...by,
      show: action.show,
      upTo: action.upTo,
      ...(date !== null && { date }),
    })
    if (done.exitCode !== 0) {
      logEngineError(done)
      return { kind: 'refused', show: action.show }
    }
    return {
      kind: 'marked',
      show: action.show,
      episodes: done.output.marked.map((e) => e.episode),
    }
  }
  const done = await shelf.unmark({ ...by, episodes: action.episodes })
  if (done.exitCode !== 0) {
    logEngineError(done)
    return { kind: 'refused', show: action.show }
  }
  return { kind: 'undone', show: action.show }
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
  const done = await act(action, poster, shelf)
  const query = new URLSearchParams(showDoneQuery(done))
  return destination(
    `${path(action.person)}?${query.toString()}#${anchorOf(where)}`,
  )
}

// --- the app's -----------------------------------------------------------------

function showShelfFromEngine(engine: Engine): ShowShelf {
  return {
    progress: (person) => engine.run(progress({ person })),
    episodes: (show) => engine.run(showEpisodes({ show })),
    covers: async (ids) => {
      const read = await engine.run(filmCovers({ films: ids }))
      return read.exitCode === 0 ? read.output : {}
    },
    mark: (input) => engine.run(markEpisodes(input)),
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
  const result = await appEngine().run(unfinishedFilms(episodeAvailability()), {
    owner,
  })
  return result.exitCode === 0
    ? result.output.filter(
        (f) =>
          f.episode ||
          hasFilmSource(f.household, f.id) ||
          process.env.FILMES_PLAYBACK_SOURCES === undefined,
      )
    : []
}

export const appPlaybackFractions = (owner: string) =>
  playbackFractions(appEngine(), owner)

export const appShows = (person: string) => showsOf(person, appShelf())

/** The marking route for the app: the logged-in Dono, the process's
 * engine. */
export const serveShowAction = async (request: ShowActionCommand) => {
  const { owner, origin } = await identity(request.http)
  return showAction(request, owner, appShelf(), origin)
}

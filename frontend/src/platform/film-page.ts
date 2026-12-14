import {
  contentNotes,
  type ContentNotes,
  type Engine,
  type ErrorOutput,
  type Outcome,
  filmCovers,
  favoritedBy,
  filmPage,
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
} from '@filmes/engine'
import type { SessionLinkSearch } from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { serverEnv } from './server-env'
import { signedSession, linkAttendee } from './session-link'
import type { FilmActionCommand } from '#/content/catalog-mutations'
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
  type FilmAction,
  type FilmNotice,
  type FilmRefusal,
} from '#/content/film-action'
import type { PersonAction, PersonDone } from '#/content/person-action'
import type { Owner } from './owners'
import { appPeople, type People } from './people'
import { shelfFilmIds } from '#/content/name-shelves'

// The Notas de conteúdo of one film (#639), for the section that loads them
// when it opens: the film sheet of the Link da Sessão, and any Dono page.
// Server only. Does the Dog Die is a network source, so only a Dono or
// whoever holds a signed Session link may ask.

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

// The film page's actions (#473): a Nota, a Veto on the film or one taken
// out, a Declarado about it (or a change to one, #1542), the film on her
// Lista do filmes or off it (#970).
// Each is a `pessoa` action the engine already has, run through `People`
// as the logged-in Dono on herself, who signs the commit; then back to
// `/filme/<id>`, which reads the change. Server only.

/** Where what the page writes says it came from. */
const SOURCE = 'página do filme'

const NOTICES: Record<FilmAction['kind'], FilmNotice> = {
  rate: 'nota',
  veto: 'vetado',
  unveto: 'veto-removido',
  state: 'declarado',
  want: 'na-lista',
  unwant: 'fora-da-lista',
}

/** The `pessoa` actions that make up the film action, run in turn. */
function personActions(action: FilmAction, film: string): PersonAction[] {
  const rating = (r: number) => `${r}/10`
  switch (action.kind) {
    case 'rate':
      return action.replaces === undefined
        ? [
            {
              kind: 'seen',
              film,
              rating: rating(action.rating),
              source: SOURCE,
            },
          ]
        : [
            {
              kind: 'edit',
              what: 'seen',
              id: action.replaces,
              rating: rating(action.rating),
              source: SOURCE,
            },
          ]
    case 'veto':
      return [{ kind: 'veto', text: action.text, target: film, group: false }]
    case 'unveto':
      return [{ kind: 'remove', what: 'veto', id: action.id }]
    case 'state':
      return action.replaces === undefined
        ? [
            {
              kind: 'state',
              text: action.text,
              target: film,
              ...(action.reaction === null
                ? {}
                : { reaction: action.reaction }),
              source: SOURCE,
            },
          ]
        : [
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
  action: FilmAction,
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
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`/filme/${encodeURIComponent(film)}?${query}`)
  const action = parseFilmAction(request.data)
  if (action === null) return back('erro=pedido')
  const outcome = await run(people, poster, action, film)
  if (outcome.exitCode !== 0) return back(`erro=${refusalOf(outcome)}`)
  const notice = outcome.output === 'igual' ? 'igual' : NOTICES[action.kind]
  return back(`feito=${notice}`)
}

/** The action route for the app: the logged-in Dono, the process's
 * engine. */
export const serveFilmAction = async (
  request: FilmActionCommand,
  film: string,
) => {
  const { owner, origin } = await identity(request.http)
  return filmAction(request, film, owner, appPeople(), origin)
}

// The posters of the films a Catálogo search found (#924), for the small
// cover of each result row. Server only.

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

// The film page (#472): what `/filme/<id>` shows, from the engine's
// `filmPage`, with the logged-in Dono's own Fatos and Nota prevista (nobody
// logged in reads the Catálogo's part alone, #1175), and
// "Amigos que viram" (`friendsWatched`, #600), and Onde assistir
// (`watchProviders`, #990), and the Listas the film is in with who has it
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
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  logEngineError(outcome)
  return null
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

// The name page (#474): what `/nome/<id>` shows, from the engine's
// `namePage`, with the logged-in Dono's marks on each film, and the
// posters of the films its shelves show (#1368).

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

/** What the screen gets: the page, or null, and the shelves' posters by
 * film id (none where TMDB has none). */
interface NameRead {
  readonly page: NamePage | null
  readonly covers: Readonly<Record<string, string | null>>
}

/** The page and its shelves' posters; `unknown` as `namePageFor`. */
async function nameReadFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
): Promise<NameRead | 'unknown'> {
  const page = await namePageFor(run, id, viewer)
  if (page === 'unknown') return page
  if (page === null) return { page, covers: {} }
  const covers = await run(filmCovers({ films: shelfFilmIds(page) }))
  return { page, covers: covers.exitCode === 0 ? covers.output : {} }
}

/** The page for the app: the process's engine, the logged-in Dono or
 * nobody. */
export const appNamePage = (id: string, owner: Owner | null) =>
  nameReadFor(appEngine().run, id, owner?.person ?? null)

// How a Nota prevista came about (#651), for the panel its line opens on
// the Cartaz and in the film sheet. Server only. A Dono may ask for any
// Pessoa, as her Cartaz shows everyone's; the Link da Sessão only for the
// Presente it names, as its sheet shows her own.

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

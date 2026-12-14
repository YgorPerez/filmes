import type {
  HouseholdListCommand,
  LinkListCommand,
  HouseholdShowsCommand,
} from '#/content/list-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
} from './form-post'
import {
  addToHouseholdList,
  householdSeen,
  listHouseholds,
  readHouseholdList,
  removeFromHouseholdList,
  type Engine,
  type HouseholdListFilm,
  type Outcome,
  filmCovers,
  householdProgress,
  markHouseholdEpisodes,
  requestToday,
  showEpisodes,
  unmarkHouseholdEpisodes,
  type EpisodeJson,
  type HouseholdProgressResult,
  type MarkHouseholdEpisodesResult,
  type ShowEpisodesResult,
} from '@filmes/engine'
import {
  householdPath,
  HOUSEHOLDS_PATH,
  noFilmPicked,
  parseHouseholdListForm,
  type HouseholdListForm,
  HOUSEHOLD_SHOWS_ANCHOR,
} from '#/content/household-form'
import { appEngine, logEngineError } from './engine'
import { type WantedList, resolveSessionLink } from './session-link'
import { WANTED_COPY } from '#/ui/household-list-wanted'
import { shortDate } from '#/ui/dates'
import type { Owner } from './owners'
import { fromThisSite, serverEnv } from './server-env'
import {
  sessionLinkSearch,
  sessionLinkPath,
} from '#/content/session-link-address'
import {
  parseShowMarking,
  showDoneQuery,
  type ShowDone,
  type ShowMarking,
} from '#/content/show-progress'
import type { ShowEntry, WatchingShow } from './show-progress'

// The Lista da Casa (#502) in the app: its section on the Casa's page; the "Queremos ver" of each Cartaz
// card; and the posts that put a film on it or take it off. A Dono posts
// as herself; a Presente posts from the Link da Sessão
// (`household-list.ts`). Server only.

/** The list's section of a Casa's page: its films, the latest first. */
export type HouseholdListSection = {
  films: readonly HouseholdListFilm[]
}

const failed = (outcome: Outcome<unknown>): null => {
  if (outcome.exitCode !== 0) logEngineError(outcome)
  return null
}

/** The section of `/casas/<slug>`; null when the engine cannot run (the
 * Casa itself the page already read). */
async function householdListSection(
  engine: Engine,
  household: string,
  owner: Owner,
): Promise<HouseholdListSection | null> {
  const list = await engine.run(readHouseholdList({ household }), {
    owner: owner.person,
  })
  // A Casa she is not in is the page's 404: nothing to log.
  if (list.exitCode !== 0)
    return list.output.error.code === 'unknown_household' ? null : failed(list)
  return { films: list.output.films }
}

/** What the Queremos ver search says beside each film members saw
 * (#1104): "vocês viram em 8 dez 2026", "Iara viu em ...". Empty when
 * nobody saw them or the engine cannot say. */
async function householdSeenLines(
  engine: Engine,
  household: string,
  films: readonly string[],
  owner: Owner,
): Promise<Record<string, string>> {
  const seen = await engine.run(householdSeen({ household, films }), {
    owner: owner.person,
  })
  if (seen.exitCode !== 0) {
    if (seen.output.error.code !== 'unknown_household') failed(seen)
    return {}
  }
  const { members } = seen.output
  return Object.fromEntries(
    Object.entries(seen.output.films).map(([film, by]) => {
      const date = shortDate(
        by
          .map((p) => p.date)
          .toSorted()
          .at(-1) ?? '',
      )
      const everyone = members.length > 1 && by.length === members.length
      const names = by.map((p) => (p.person === owner.person ? null : p.name))
      return [film, WANTED_COPY.seen(everyone ? 'all' : names, date)]
    }),
  )
}

/** The lists a Cartaz card toggles, for the Dono: the Session's Casa's
 * when it has one she is in, else each of her Casas'. Empty when she is in
 * none, or the engine cannot run. */
export async function cartazWanted(
  engine: Engine,
  owner: Pick<Owner, 'person'>,
  household: string | null,
): Promise<WantedList[]> {
  const as = { owner: owner.person }
  const mine = await engine.run(listHouseholds({}), as)
  if (mine.exitCode !== 0) return failed(mine) ?? []
  const casas = mine.output.households.filter(
    (h) => household === null || h.household === household,
  )
  const loaded = await Promise.all(
    casas.map(async (h) => ({
      h,
      list: await engine.run(readHouseholdList({ household: h.household }), as),
    })),
  )
  const lists: WantedList[] = []
  for (const { h, list } of loaded) {
    if (list.exitCode !== 0) return failed(list) ?? []
    lists.push({
      household: h.household,
      name: h.name,
      films: list.output.films.map((f) => f.film),
    })
  }
  return lists
}

/** Puts the film on the list or takes it off, by `person` or the Dono. */
const changeList = (
  engine: Engine,
  household: string,
  form: HouseholdListForm,
  owner: string,
  person?: string,
) => {
  const input = {
    household,
    film: form.film,
    ...(person !== undefined && { person }),
  }
  return engine.run(
    form.add ? addToHouseholdList(input) : removeFromHouseholdList(input),
    { owner },
  )
}

/** `POST /casas/<slug>/lista`: puts the form's film on the Casa's list or
 * takes it off, as the logged-in Dono, and goes back to `volta` or the
 * Casa's page (`?lista=posto|tirado`); a failure goes to the Casa's page,
 * which says so (`?lista=falha`, or `filme` with no film picked). A Casa she cannot
 * see goes to the list of Casas, as its other forms. */
export async function householdListAction(
  request: HouseholdListCommand,
  household: string,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = householdPath(household)
  const posted = request.data
  const form = parseHouseholdListForm(posted)
  if (form === null)
    return destination(
      `${page}?lista=${noFilmPicked(posted) ? 'filme' : 'falha'}`,
    )
  const done = await changeList(engine, household, form, poster.person)
  if (done.exitCode !== 0) {
    if (done.output.error.code === 'unknown_household')
      return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
    logEngineError(done)
    return destination(`${page}?lista=falha`)
  }
  return destination(
    form.back ?? `${page}?lista=${form.add ? 'posto' : 'tirado'}`,
  )
}

// --- the app's ---------------------------------------------------------------

export const appHouseholdListSection = (household: string, owner: Owner) =>
  householdListSection(appEngine(), household, owner)

export const appHouseholdSeenLines = (
  household: string,
  films: readonly string[],
  owner: Owner,
) => householdSeenLines(appEngine(), household, films, owner)

export const serveHouseholdList = async (
  request: HouseholdListCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdListAction(request, household, owner, appEngine(), origin)
}

// "Queremos ver" on the Link da Sessão (#502): a Presente of the Session's
// Casa puts a film on the Lista da Casa, or takes it off, from the film
// sheet. The post revalidates the link (`resolveSessionLink`) and takes the
// Session, the Presente and the Casa from it, never from the form; the
// Session's Dono signs the change (ADR 0005). Server only.

/** `POST /participar/lista`: changes the list as the link's Presente and
 * goes back to `volta`, else the link's film list; `lista=falha` after it
 * when the engine refused. A link that no longer opens, or a Presente not
 * in the Session's Casa, goes to `/participar`. */
export async function linkListAction(
  request: LinkListCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session?.trim() || undefined,
    chave: form.token?.trim() || undefined,
    presente: form.person?.trim() || undefined,
  })
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected || !link.wanted || !search.chave)
    return destination('/participar')
  const home = sessionLinkPath(link.session, search.chave, link.selected.person)
  const asked = parseHouseholdListForm(form)
  const back = asked?.back ?? home
  if (asked === null) return destination(`${home}&lista=falha`)
  const done = await changeList(
    engine,
    link.wanted.list.household,
    asked,
    link.wanted.signer,
    link.selected.person,
  )
  if (done.exitCode === 0) return destination(back)
  logEngineError(done)
  return destination(`${home}&lista=falha`)
}

/** The route's, for the app. */
export const serveLinkList = async (request: LinkListCommand) => {
  const { owner, origin } = await identity(request.http)
  return linkListAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}

// The Progresso da Casa in the app (#526): the "Continuar assistindo" of a
// Casa's page, each show with the Casa's next episode, the episodes its
// marking sheet offers and the cover; and `POST /casas/<slug>/series`,
// where "Vimos", the sheet and the undo post. A marking there is "pela
// Casa": the engine marks each member too. Each write is signed by the
// Dono who posted. Server only.

/** The Casa's shows: in progress (the latest first) and finished. */
export type HouseholdShowsView = {
  household: string
  watching: WatchingShow[]
  finished: ShowEntry[]
}

/** What the section and the forms need from the engine, as the Dono. */
interface HouseholdShelf {
  progress(household: string): Promise<Outcome<HouseholdProgressResult>>
  episodes(show: string): Promise<Outcome<ShowEpisodesResult>>
  covers(ids: readonly string[]): Promise<Record<string, string | null>>
  mark(input: {
    household: string
    show: string
    upTo: string
    date?: string
  }): Promise<Outcome<Pick<MarkHouseholdEpisodesResult, 'marked'>>>
  unmark(input: {
    household: string
    show: string
    episodes: string[]
  }): Promise<Outcome<unknown>>
  /** Today, for "Vimos"; null when the engine cannot say ("sem data"). */
  today(): Promise<string | null>
}

/** The Casa's shows, or null when the engine cannot say (the page does
 * without the section). */
async function householdShowsOf(
  household: string,
  shelf: HouseholdShelf,
): Promise<HouseholdShowsView | null> {
  const read = await shelf.progress(household)
  if (read.exitCode !== 0) {
    // A Casa she is not in is the page's 404: nothing to log.
    if (read.output.error.code !== 'unknown_household') logEngineError(read)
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
    household: read.output.household,
    watching: shows.flatMap((s, i) => {
      if (s.next === null) return []
      const list = episodes[i]
      return [
        {
          ...entry(s),
          next: s.next,
          // Without the list, the sheet offers the next episode alone.
          episodes: list?.exitCode === 0 ? [...list.output.episodes] : [s.next],
        },
      ]
    }),
    finished: finished.map(entry),
  }
}

/** Runs the form's marking "pela Casa" and says what happened; null when
 * the Casa is not hers. */
async function act(
  household: string,
  marking: ShowMarking,
  shelf: HouseholdShelf,
): Promise<ShowDone | null> {
  const refused = (done: Outcome<unknown>): ShowDone | null => {
    if (done.exitCode === 0) return null
    if (done.output.error.code === 'unknown_household') return null
    logEngineError(done)
    return { kind: 'refused', show: marking.show }
  }
  if (marking.kind === 'mark') {
    const date = marking.now ? await shelf.today() : null
    const done = await shelf.mark({
      household,
      show: marking.show,
      upTo: marking.upTo,
      ...(date !== null && { date }),
    })
    if (done.exitCode !== 0) return refused(done)
    return {
      kind: 'marked',
      show: marking.show,
      episodes: done.output.marked.map((e) => e.episode),
    }
  }
  const done = await shelf.unmark({
    household,
    show: marking.show,
    episodes: marking.episodes,
  })
  return done.exitCode !== 0
    ? refused(done)
    : { kind: 'undone', show: marking.show }
}

/** `POST /casas/<slug>/series`: marks the Casa's episodes (or undoes a
 * marking) as the logged-in Dono and goes back to the Casa's page, saying
 * what happened. A Casa she cannot see goes to the list of Casas, as the
 * Casa's other forms. Only a Dono, and only a form of this site. */
async function householdShowAction(
  request: HouseholdShowsCommand,
  household: string,
  owner: Owner | null,
  shelf: HouseholdShelf,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = householdPath(household)
  const marking = parseShowMarking(request.data)
  if (marking === null) return destination(page)
  const done = await act(household, marking, shelf)
  if (done === null) return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  const query = new URLSearchParams(showDoneQuery(done))
  return destination(`${page}?${query.toString()}#${HOUSEHOLD_SHOWS_ANCHOR}`)
}

// --- the app's ---------------------------------------------------------------

function householdShelfFromEngine(
  engine: Engine,
  owner: string,
): HouseholdShelf {
  const as = { owner }
  return {
    progress: (household) => engine.run(householdProgress({ household }), as),
    episodes: (show) => engine.run(showEpisodes({ show })),
    covers: async (ids) => {
      const read = await engine.run(filmCovers({ films: ids }))
      return read.exitCode === 0 ? read.output : {}
    },
    mark: (input) => engine.run(markHouseholdEpisodes(input), as),
    unmark: (input) => engine.run(unmarkHouseholdEpisodes(input), as),
    today: async () => {
      const read = await engine.run(requestToday)
      return read.exitCode === 0 ? read.output : null
    },
  }
}

/** The Casa's shows for the app, as the Dono sees them. */
export const appHouseholdShows = (household: string, owner: Owner) =>
  householdShowsOf(
    household,
    householdShelfFromEngine(appEngine(), owner.person),
  )

/** The marking route for the app: the logged-in Dono, the process's
 * engine. */
export const serveHouseholdShows = async (
  request: HouseholdShowsCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdShowAction(
    request,
    household,
    owner,
    householdShelfFromEngine(appEngine(), owner?.person ?? ''),
    origin,
  )
}

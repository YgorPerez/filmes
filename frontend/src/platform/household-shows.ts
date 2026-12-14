import type { HouseholdShowsCommand } from '#/content/household-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
// The Progresso da Casa in the app (#526): the "Continuar assistindo" of a
// Casa's page, each show with the Casa's next episode, the episodes its
// marking sheet offers and the cover; and `POST /casas/<slug>/series`,
// where "Vimos", the sheet and the undo post. A marking there is "pela
// Casa": the engine marks each member too. Each write is signed by the
// Dono who posted. Server only.

import {
  filmCovers,
  householdProgress,
  markHouseholdEpisodes,
  requestToday,
  showEpisodes,
  unmarkHouseholdEpisodes,
  type EpisodeJson,
  type Engine,
  type HouseholdProgressResult,
  type MarkHouseholdEpisodesResult,
  type Outcome,
  type ShowEpisodesResult,
} from '@filmes/engine'
import {
  HOUSEHOLD_SHOWS_ANCHOR,
  householdPath,
  HOUSEHOLDS_PATH,
} from '#/content/household-form'
import {
  parseShowMarking,
  showDoneQuery,
  type ShowDone,
  type ShowMarking,
} from '#/content/show-progress'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import type { ShowEntry, WatchingShow } from './show-progress'

/** The Casa's shows: in progress (the latest first) and finished. */
export type HouseholdShowsView = {
  household: string
  watching: WatchingShow[]
  finished: ShowEntry[]
}

/** What the section and the forms need from the engine, as the Dono. */
export interface HouseholdShelf {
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
export async function householdShowsOf(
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
export async function householdShowAction(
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

export function householdShelfFromEngine(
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

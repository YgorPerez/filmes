import type { ShowActionCommand } from '#/content/catalog-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
// Continuar assistindo (#520): a Pessoa's shows in progress, each with the
// next episode, the episodes the marking sheet offers and the cover, and the
// shows she finished. The home shows the logged-in Dono's; her page, hers.
// The forms post to `/series/marcar`: "Vi" marks up to the next episode,
// the sheet up to the one picked, and the undo takes out what a marking
// marked. Each write is signed by the Dono who posted. Server only.

import {
  filmCovers,
  markEpisodes,
  progress,
  requestToday,
  showEpisodes,
  unmarkEpisodes,
  type EpisodeJson,
  type Engine,
  type Outcome,
  type ProgressResult,
  type ShowEpisodesResult,
  type UnmarkEpisodesResult,
} from '@filmes/engine'
import {
  parseShowAction,
  showDoneQuery,
  showPagePath,
  SEASONS_ANCHOR,
  whereOf,
  type ShowAction,
  type ShowFormWhere,
  type ShowDone,
} from '#/content/show-progress'
import { appEngine, logEngineError } from './engine'
import { ownerAuthor, type Owner } from './people'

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
export interface ShowShelf {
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
export async function showsOf(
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
  owner: Owner,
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
export async function showAction(
  request: ShowActionCommand,
  owner: Owner | null,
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

export function showShelfFromEngine(engine: Engine): ShowShelf {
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
export const appShows = (person: string) => showsOf(person, appShelf())

/** The marking route for the app: the logged-in Dono, the process's
 * engine. */
export const serveShowAction = async (request: ShowActionCommand) => {
  const { owner, origin } = await identity(request.http)
  return showAction(request, owner, appShelf(), origin)
}

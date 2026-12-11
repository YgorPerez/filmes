// Hoje é este [tonight] (#398, map #395): once every Presente has sent her
// Votos on the Link da Sessão, the Cartaz and the link suggest the first
// film of the group order, the current screen without what the Votos and
// the Vi gestures took out, that someone said yes to; with a Todos
// toparam, its first film, so the two never disagree (#1075). Before
// that, the Dono may ask for the suggestion from the Votos so far: the
// same film, computed the same way.
//
// A Dono among the Presentes confirms it. That records the film in the
// Session's `tonight` (the film, its title, who confirmed and when), which
// closes the Votos (`castVotes` refuses with `votes_closed`) and fills the
// Filme escolhido of "Contar como foi". It is no Feedback: the Session
// stays open until the Feedback is recorded, which may still name another
// film. `tonight` sits outside the versions, so a redo keeps it.
//
//     tonight: {film: tt9000101, title: Fronteira, by: bruno, date: '2026-11-20'}
//
// Todos toparam [allYes] (#647): the films every Presente sent a yes to,
// that no one swapped or saw, in the group order. They show at once, before
// the last one finishes voting, and a Dono confirms one the same way. They
// are computed from the Votos; nothing new is stored, and they change no
// order. A Session of one Presente has none, nor one already confirmed.
//
// The match (#1511): `castVotes` confirms by itself the first film every
// Presente said yes to (`tonight` with `match: true`), so a Todos toparam
// mostly shows only after a Dono undid a match. Undoing (`reopenVotes`, a
// Dono among the Presentes) takes `tonight` away, which opens the Votos
// again, and keeps its film in `match_undone`: it is never a match again.

import { Effect } from 'effect'
import { authorOf, DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import type { YamlMapping, YamlValue } from '../data/yaml.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { attendingOwner } from './attending-owner.ts'
import {
  currentVersion,
  isOpen,
  readOpenSession,
  readSession,
  sessionAttendees,
  sessionRelative,
  shownFilms,
  storedTonight,
  writeSession,
  type ShownFilm,
} from './file.ts'
import {
  latestVotes,
  leaving,
  sessionVoters,
  undoneMatches,
  yesFromAnyone,
} from './votes.ts'

/** Tonight's film of an open Session: the one a Dono confirmed, or the
 * suggestion. */
export interface Tonight {
  readonly film: string
  /** As the screen keeps it; its IMDb id when it has none. */
  readonly title: string
  /** A Dono confirmed it: the Votos are closed. */
  readonly confirmed: boolean
  /** The Presentes (slugs) who have sent no Votos yet, in order. Empty:
   * everyone voted, and the suggestion shows by itself. */
  readonly waiting: ReadonlyArray<string>
  /** Todos toparam (#647): the films every Presente sent a yes to, in the
   * group order. Empty once confirmed. */
  readonly allYes: ReadonlyArray<string>
  /** The Votos' match confirmed it, not a Dono (#1511). */
  readonly match?: true
}

/** The screen's title, or the IMDb id when it has none. */
const titleOf = (film: ShownFilm): string => film.title ?? film.id

/** Tonight's film of the Session whose frontmatter is `front`: the
 * confirmed one, else the first film of the group order from the Votos so
 * far, which before any Voto is the first of the current order. Null for a
 * closed Session or with nothing left on the screen. */
export const tonightOf = (front: YamlMapping): Tonight | null => {
  if (!isOpen(front)) return null
  const voters = sessionVoters(front)
  const waiting = sessionAttendees(front).filter((slug) => !voters.has(slug))
  const confirmed = storedTonight(front)
  if (confirmed !== null)
    return { ...confirmed, confirmed: true, waiting, allYes: [] }
  const screen = shownFilms(currentVersion(front))
  const { keep } = leaving(front, screen)
  const allYes = allYesOf(front, keep)
  const film = screen.find((f) => f.id === suggestionOf(front, keep, allYes))
  if (film === undefined) return null
  return {
    film: film.id,
    title: titleOf(film),
    confirmed: false,
    waiting,
    allYes,
  }
}

/** The suggestion among `keep` (#1075): the first Todos toparam, else the
 * first film with a yes. Before any Voto, the first of the order; once
 * there are Votos, never a film nobody said yes to. */
const suggestionOf = (
  front: YamlMapping,
  keep: ReadonlyArray<string>,
  allYes: ReadonlyArray<string>,
): string | undefined => {
  if (allYes[0] !== undefined) return allYes[0]
  if (sessionVoters(front).size === 0) return keep[0]
  const yes = yesFromAnyone(front)
  return keep.find((film) => yes.has(film))
}

/** The films of `keep` (in its order) every Presente's standing Votos say
 * yes to; none with a single Presente. */
const allYesOf = (
  front: YamlMapping,
  keep: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const attendees = sessionAttendees(front)
  if (attendees.length < 2) return []
  const votes = attendees.map((slug) => latestVotes(front, slug))
  return keep.filter((film) => votes.every((v) => v.get(film) === 'yes'))
}

/** Tonight's film of a Session, read from its file. */
export const sessionTonight = (
  session: string,
): Effect.Effect<Tonight | null, EngineError, EngineServices> =>
  Effect.map(readSession(session), ({ frontmatter }) => tonightOf(frontmatter))

export interface ConfirmTonightRequest {
  /** The Session's id. */
  readonly session: string
  /** The film the Dono confirms: an IMDb id of the current screen that no
   * Voto or Vi took out (the suggestion, as she saw it). */
  readonly film: string
}

export interface ConfirmTonight {
  readonly session: { readonly id: string; readonly file: string }
  readonly film: string
  readonly title: string
}

/** Runs `body` in one commit by a Dono among the Presentes of open
 * Session `id` (the logged-in `Owner`), on the Session read again under
 * the write. `closed` says why a told Session refuses. */
const byAttendingOwner = <A, E, R>(
  id: string,
  action: string,
  closed: string,
  message: string,
  body: (
    open: Effect.Success<ReturnType<typeof readOpenSession>>,
    owner: Effect.Success<ReturnType<typeof attendingOwner>>,
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const owner = yield* attendingOwner(
      (yield* readSession(id)).frontmatter,
      action,
    )
    const writer = yield* DataStore
    return yield* writer.transaction(
      { author: authorOf(owner), message },
      () =>
        Effect.gen(function* () {
          const open = yield* readOpenSession(id, closed)
          yield* attendingOwner(open.front, action)
          return yield* body(open, owner)
        }),
    )
  })

/** Confirms tonight's film, by a Dono among the Presentes (the logged-in
 * `Owner`): records it in `tonight` and closes the Votos. Confirming again
 * replaces the film. One commit, by her. */
export const confirmTonight = (
  request: ConfirmTonightRequest,
): Effect.Effect<
  ConfirmTonight,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const id = request.session
    const { today } = yield* Run
    // Read again under the write: a Voto may have changed the screen.
    return yield* byAttendingOwner(
      id,
      'escolher o filme de hoje para',
      'o filme de hoje vai no Feedback',
      `confirm tonight ${id}`,
      ({ session, front }, owner) =>
        Effect.gen(function* () {
          const screen = shownFilms(currentVersion(front))
          const film = screen.find((f) => f.id === request.film)
          if (
            film === undefined ||
            !leaving(front, screen).keep.includes(film.id)
          )
            return yield* engineError(
              'invalid_usage',
              `${request.film} não está mais na lista da Sessão ${id}`,
            )
          const result: ConfirmTonight = {
            session: { id, file: sessionRelative(id) },
            film: film.id,
            title: titleOf(film),
          }
          // Already tonight's film (the match, #1511, which the phone
          // confirms after it): it stays as it was, the match too.
          if (storedTonight(front)?.film === film.id) return result
          front.set(
            'tonight',
            new Map<string, YamlValue>([
              ['film', film.id],
              ['title', titleOf(film)],
              ['by', owner.slug],
              ['date', today],
            ]),
          )
          yield* writeSession(id, front, session.body)
          return result
        }),
    )
  })

export interface ReopenVotes {
  readonly session: { readonly id: string; readonly file: string }
  /** The film that was tonight's. */
  readonly film: string
}

/** Undoes tonight's film (#1511), by a Dono among the Presentes (the
 * logged-in `Owner`): takes `tonight` away, which opens the Votos again,
 * and keeps the film in `match_undone`, so the Votos never make it a
 * match again. One commit, by her. */
export const reopenVotes = (request: {
  readonly session: string
}): Effect.Effect<
  ReopenVotes,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const id = request.session
    return yield* byAttendingOwner(
      id,
      'reabrir os Votos da',
      'os Votos não reabrem',
      `reopen votes ${id}`,
      ({ session, front }) =>
        Effect.gen(function* () {
          const confirmed = storedTonight(front)
          if (confirmed === null)
            return yield* engineError(
              'invalid_usage',
              `os Votos da Sessão ${id} estão abertos`,
              'votes_open',
            )
          front.delete('tonight')
          front.set('match_undone', [
            ...new Set([...undoneMatches(front), confirmed.film]),
          ])
          yield* writeSession(id, front, session.body)
          const result: ReopenVotes = {
            session: { id, file: sessionRelative(id) },
            film: confirmed.film,
          }
          return result
        }),
    )
  })

// Desfazer a saved não (#1586, map #1503). On the swipe, each não is saved
// the moment it is tapped (`castVotes` with that one Voto): it is her
// Trocado at once, and the Session is redone with the films that stay.
// Her Desfazer on that card takes it back on the server:
//
// - her Votos on the film go, in whichever version holds them, so she has
//   no Voto on it and is dealt it again;
// - the film leaves `swapped` of each version her não went to, unless
//   another Presente's standing Voto on it is a não too (Um não basta: his
//   still takes it out);
// - a film still on the current screen (the redo did not run yet) just
//   stays; one a redo already took out comes back after the screen's films
//   (`bringBack`, #538), a place more, and whoever asked redoes the Session
//   with it.
//
// Only a não: a sim, a Vi or a Nunca mais (her Veto is written at once,
// #400) is no saved não, and `invalid_usage` with `not_a_no` says so.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { sessionOwner } from './feedback.ts'
import {
  currentVersion,
  readOpenSession,
  sessionVersions,
  sessionAttendees,
  sessionRelative,
  shownFilms,
  storedTonight,
  writeSession,
} from './file.ts'
import { authorFor } from './open.ts'
import { latestVotes, leaving } from './votes.ts'

export interface UndoNoRequest {
  /** The Session's id. */
  readonly session: string
  /** The Presente whose não it was (a slug). */
  readonly person: string
  /** The film she said não to. */
  readonly film: string
}

export interface UndoNo {
  readonly session: { readonly id: string; readonly file: string }
  readonly currentVersion: number
  /** The film left the screen with her não: redo the Session with
   * `keep` and `bringBack`. */
  readonly regenerate: boolean
  /** The ids that stay, in the current screen's order. */
  readonly keep: ReadonlyArray<string>
  /** The film, when a redo already took it out; else empty. */
  readonly bringBack: ReadonlyArray<string>
  /** The films of the current screen the redo after her não brought in,
   * in its place: the swipe drops the cards of them she has not reached.
   * Empty when the film never left. */
  readonly replacements: ReadonlyArray<string>
}

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && value !== null && isSequence(value) ? value : []

const voteOf = (value: YamlValue) => {
  const json = yamlToJson(value) as Record<string, unknown> | null
  return {
    person: typeof json?.person === 'string' ? json.person : '',
    film: typeof json?.film === 'string' ? json.film : '',
  }
}

/** `version` without `person`'s Votos on `film`, and without the film in
 * its `swapped` when her não put it there and `others` don't keep it. */
const withoutHerNo = (
  version: YamlMapping,
  person: string,
  film: string,
  others: boolean,
): Map<string, YamlValue> => {
  const next = new Map<string, YamlValue>(version)
  const votes = listOf(version.get('votes'))
  const kept = votes.filter((v) => {
    const { person: who, film: on } = voteOf(v)
    return !(who === person && on === film)
  })
  if (kept.length < votes.length) next.set('votes', kept)
  if (others) return next
  return withoutHerSwap(next, film, kept.length < votes.length)
}

/** `next` without `film` among the Trocados her não made: where her não
 * went (`voted`), the film leaves `swapped`; a redo after it recorded it in
 * `dropped` as swapped, which Fora da Sessão reads too. */
const withoutHerSwap = (
  next: Map<string, YamlValue>,
  film: string,
  voted: boolean,
): Map<string, YamlValue> => {
  const swapped = listOf(next.get('swapped')).map(pyStrValue)
  if (voted && swapped.includes(film))
    next.set(
      'swapped',
      swapped.filter((id) => id !== film),
    )
  const dropped = listOf(next.get('dropped'))
  const stays = dropped.filter(
    (item) =>
      !(
        isMapping(item) &&
        pyStrValue(item.get('id') ?? null) === film &&
        item.get('cause') === 'swapped'
      ),
  )
  if (stays.length < dropped.length) next.set('dropped', stays)
  return next
}

/** The films the version after the one holding `person`'s não on `film`
 * brought in that are still on the current screen; none when her não is
 * in the current version. */
const replacementsOf = (front: YamlMapping, person: string, film: string) => {
  const versions = sessionVersions(front)
  const at = versions.findLastIndex((version) =>
    listOf(version.get('votes')).some((v) => {
      const vote = voteOf(v)
      return vote.person === person && vote.film === film
    }),
  )
  const before = versions[at]
  const after = versions[at + 1]
  if (at < 0 || before === undefined || after === undefined) return []
  const was = new Set(shownFilms(before).map((f) => f.id))
  const now = new Set(shownFilms(currentVersion(front)).map((f) => f.id))
  return shownFilms(after)
    .map((f) => f.id)
    .filter((id) => !was.has(id) && now.has(id))
}

/** Whether some other Presente's standing Voto on `film` is a não. */
const noFromOthers = (front: YamlMapping, person: string, film: string) =>
  sessionAttendees(front).some(
    (other) => other !== person && latestVotes(front, other).get(film) === 'no',
  )

/** Refuses unless `person`, a Presente of open Session `id`, has a
 * standing não on `film` and the Votos are still open. */
const checkHerNo = (
  id: string,
  front: YamlMapping,
  person: string,
  film: string,
) =>
  Effect.gen(function* () {
    const confirmed = storedTonight(front)
    if (confirmed !== null)
      return yield* engineError(
        'closed_session',
        `os Votos da Sessão ${id} fecharam: hoje é ${confirmed.title}`,
        'votes_closed',
      )
    if (!sessionAttendees(front).includes(person))
      return yield* engineError(
        'invalid_usage',
        `${person} não está entre os Presentes da Sessão ${id}`,
      )
    if (latestVotes(front, person).get(film) !== 'no')
      return yield* engineError(
        'invalid_usage',
        `${person} não disse não a ${film} na Sessão ${id}`,
        'not_a_no',
      )
  })

const undo = (request: UndoNoRequest) =>
  Effect.gen(function* () {
    const { session: id, person, film } = request
    const { session, front } = yield* readOpenSession(
      id,
      'o Voto não vale mais',
    )
    yield* checkHerNo(id, front, person, film)
    const others = noFromOthers(front, person, film)
    const replacements = replacementsOf(front, person, film)
    const top = withoutHerNo(front, person, film, others)
    const versions = listOf(front.get('versions'))
    if (versions.length > 0)
      top.set(
        'versions',
        versions.map((v) =>
          isMapping(v) ? withoutHerNo(v, person, film, others) : v,
        ),
      )
    yield* writeSession(id, top, session.body)
    return undoneOf(id, top, film, others, replacements)
  })

/** What undoing the não on `film` in Session `id`, now `top`, asks of the
 * screen: the film back by a redo unless `others` keep it out or it never
 * left. */
const undoneOf = (
  id: string,
  top: YamlMapping,
  film: string,
  others: boolean,
  replacements: ReadonlyArray<string>,
): UndoNo => {
  const screen = shownFilms(currentVersion(top))
  const { keep } = leaving(top, screen)
  const back = others || screen.some((f) => f.id === film) ? [] : [film]
  return {
    session: { id, file: sessionRelative(id) },
    currentVersion: listOf(top.get('versions')).length + 1,
    regenerate: back.length > 0,
    keep,
    bringBack: back,
    replacements: back.length > 0 ? replacements : [],
  }
}

/** Takes back `person`'s saved não on `film` (#1586). One commit. */
export const undoNo = (
  request: UndoNoRequest,
): Effect.Effect<
  UndoNo,
  EngineError | SqliteError | GitError,
  EngineServices
> =>
  Effect.gen(function* () {
    const owner = yield* sessionOwner(request.session)
    const author = yield* authorFor(owner)
    return yield* (yield* DataStore).transactionFiles(
      { author, message: `undo no session ${request.session}` },
      () => undo(request),
    )
  })

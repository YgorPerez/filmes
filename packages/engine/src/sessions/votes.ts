// The Votos of the group swipe (#182): each Presente says yes or no to the
// films of the screen, one at a time, on the Link da Sessão.
//
// - The Votos go in `votes` of the current version. For the count, each
//   Presente's latest submission replaces her earlier votes (#205).
// - A no is a Trocar from that Presente: the film goes in `swapped` of the
//   current version and never comes back in the Session (#66).
// - After the deck, each Presente may send her Ordem (#379): her yes films
//   in the order she wants them, kept with her latest submission. The
//   kept films go by the lowest sum of positions over the Presentes who
//   ranked, at the numbers the kept films had; a film a ranker has not
//   placed counts as the middle of her list, and one nobody said yes to
//   as after her list (#1075). Ties, or nobody ranked yet:
//   the Regra de escolha (the redo breaks them). A changed order calls
//   for a redo even when every film stays (#205), and so does a new Ordem
//   that leaves a tie for the Regra to break.
// - A film no longer on the current screen is skipped, with a warning: the
//   deck was of an older version and another Presente's no redid it.
// - Votos are no Fato: no Nota, no Declarado, nothing about taste. The
//   exception is her Nunca mais (`never`, #400): a no that also records a
//   film Veto on her at once (`never-again.ts`), since she speaks for
//   herself.
// - Once a Dono confirms tonight's film (Hoje é este, #398), the Votos are
//   closed: a submission is refused with `votes_closed`.
// - The first film of the screen every Presente's standing Votos say yes
//   to is the match (#1511): the submission that makes it records it as
//   tonight's film at once (`tonight` with `match: true`), which closes
//   the Votos. A film whose match a Dono undid (`reopenVotes`, kept in
//   `match_undone`) is never a match again. With no match, the Ordem stays
//   the fallback.
// - The same submission carries the Presente's Vi e gostei / Vi e não
//   gostei (`seen`, `seen-gestures.ts`), which are no Voto: the film leaves
//   as a Já vi, and her taste is written now (the Session's Dono) or after
//   the Dono's yes (a guest). A gesture wins over a Voto on the same film.
// - And her Já vi, mas reveria (`rewatch`, `people/rewatch.ts`, #401) from
//   the film sheet: written or waiting like a gesture, but the film stays
//   and her Voto on it counts. A gesture on the same film wins over it.
//
// It regenerates nothing. Like the Cartaz's reply (`answerBillboard`), it
// returns `regenerate`, `keep` and `dropped`, and whoever asked redoes the
// Session with `recommendSession({ session, keep })`.

import { Effect, Schema } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { DropCause } from '../recommendation/kept.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { sessionOwner } from './feedback.ts'
import {
  currentVersion,
  sessionVersions,
  readOpenSession,
  sessionAttendees,
  sessionRelative,
  shownFilms,
  storedTonight,
  writeSession,
  type ShownFilm,
} from './file.ts'
import { authorFor } from './open.ts'
import { resolvePerson } from '../people/people.ts'
import { recordNeverAgain, type NeverAgainVeto } from '../people/never-again.ts'
import {
  addGestures,
  gesturedFilms,
  gesturers,
  recordGestures,
  type SeenGesture,
  type StoredSeen,
} from './seen-gestures.ts'

/** A Presente's answer to one film. */
export type VoteValue = 'yes' | 'no'

export interface CastVotesRequest {
  /** The Session's id. */
  readonly session: string
  /** The Presente who votes (a slug). */
  readonly person: string
  /** The version whose screen the Presente saw. */
  readonly version: number
  readonly votes: ReadonlyArray<{
    readonly film: string
    readonly vote: VoteValue
  }>
  /** Her Vi e gostei / Vi e não gostei on films of the screen (#378). */
  readonly seen?: ReadonlyArray<SeenGesture>
  /** Her Nunca mais (#400): a no, and a film Veto on her. It wins over a
   * Voto on the same film; a gesture wins over it. */
  readonly never?: ReadonlyArray<string>
  /** The films she saw and would rewatch (#401). */
  readonly rewatch?: ReadonlyArray<string>
  /** Her Ordem (#379): her yes films, the one she wants most first. Only
   * films she says yes to in this submission count. */
  readonly ranking?: ReadonlyArray<string>
}

export interface CastVotes {
  readonly session: { readonly id: string; readonly file: string }
  readonly version: number
  readonly currentVersion: number
  /** A film was swapped or the yes votes changed the screen's order. */
  readonly regenerate: boolean
  /** The ids that stay, in the current screen's order. */
  readonly keep: ReadonlyArray<string>
  /** What left the current screen: each no is `swapped`, each Vi e
   * gostei / Vi e não gostei is `seen`. */
  readonly dropped: ReadonlyArray<ShownFilm & DropCause>
  /** The film Vetos her Nunca mais recorded (#400). */
  readonly vetoes: ReadonlyArray<NeverAgainVeto>
  /** The match (#1511): the first film every Presente said yes to, now
   * tonight's film; null without one. */
  readonly match: { readonly film: string; readonly title: string } | null
  readonly warnings: ReadonlyArray<string>
}

const invalid = (message: string) => engineError('invalid_usage', message)

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  pyTruthy(value) && isSequence(value) ? value : []

/** A Voto as the Session keeps it. Legacy votes have no submission boundary. */
const StoredVote = Schema.Struct({
  person: Schema.String,
  film: Schema.String,
  vote: Schema.Literals(['yes', 'no']),
  date: Schema.optionalKey(Schema.String),
  replaces: Schema.optionalKey(Schema.Boolean),
  /** The Ordem of the submission this Voto opens (#379). */
  ranking: Schema.optionalKey(Schema.Array(Schema.String)),
})
type StoredVote = typeof StoredVote.Type
const isStoredVote = Schema.is(StoredVote)

export const storedVotes = (version: YamlMapping): StoredVote[] =>
  listOf(version.get('votes')).map(yamlToJson).filter(isStoredVote)

/** The Votos of every version of the Session, oldest first. */
const sessionVotes = (front: YamlMapping): StoredVote[] =>
  sessionVersions(front).flatMap(storedVotes)

/** The Presentes who have voted: who sent her Votos form in the Session,
 * in any version, even with only a Vi e gostei, a Vi e não gostei or a
 * Reveria in it (#397, #398). Hoje é este waits for them, and the Link da
 * Sessão shows them the group's order. */
export const sessionVoters = (front: YamlMapping): ReadonlySet<string> =>
  new Set([...sessionVotes(front).map((v) => v.person), ...gesturers(front)])

/** The films `person` already voted on in the Session, in any version. */
export const votedBy = (
  front: YamlMapping,
  person: string,
): ReadonlySet<string> =>
  new Set(
    sessionVotes(front)
      .filter((v) => v.person === person)
      .map((v) => v.film),
  )

/** `person`'s standing Votos: her latest submission, film by film (#275). */
export const latestVotes = (
  front: YamlMapping,
  person: string,
): ReadonlyMap<string, VoteValue> => {
  let votes = new Map<string, VoteValue>()
  for (const { person: who, film, vote, replaces } of sessionVotes(front)) {
    if (who !== person) continue
    if (replaces) votes = new Map()
    votes.set(film, vote)
  }
  return votes
}

/** The films every Presente who voted in the Session says yes to, by her
 * standing Votos (#537). */
export const yesFromEveryVoter = (front: YamlMapping): ReadonlySet<string> => {
  const voters = [...new Set(sessionVotes(front).map((v) => v.person))]
  const [first, ...rest] = voters.map((person) => latestVotes(front, person))
  return new Set(
    [...(first ?? [])]
      .filter(
        ([film, vote]) =>
          vote === 'yes' && rest.every((votes) => votes.get(film) === 'yes'),
      )
      .map(([film]) => film),
  )
}

/** The films of the current screen that came in after `person`'s last
 * Voto in the Session: none shown in or before the version her last
 * submission went to. Before her first Voto nothing is new to her (#380).
 * A film that left and came back is not new. */
export const newSinceVote = (
  front: YamlMapping,
  person: string,
): ReadonlySet<string> => {
  const versions = sessionVersions(front)
  const last = versions.findLastIndex((version) =>
    storedVotes(version).some((v) => v.person === person),
  )
  if (last < 0) return new Set()
  const seen = new Set(
    versions.slice(0, last + 1).flatMap((v) => shownFilms(v).map((f) => f.id)),
  )
  return new Set(
    shownFilms(currentVersion(front))
      .map((f) => f.id)
      .filter((id) => !seen.has(id)),
  )
}

/** `person`'s Ordem (#379): the one of her latest submission, or null when
 * that submission had none. */
export const latestRanking = (
  front: YamlMapping,
  person: string,
): ReadonlyArray<string> | null => {
  let ranking: ReadonlyArray<string> | null = null
  for (const vote of sessionVotes(front))
    if (vote.person === person && vote.replaces) ranking = vote.ranking ?? null
  return ranking
}

/** The films some Presente's standing Votos say yes to (#1075). */
export const yesFromAnyone = (front: YamlMapping): ReadonlySet<string> => {
  const people = new Set(sessionVotes(front).map((v) => v.person))
  return new Set(
    [...people].flatMap((person) =>
      [...latestVotes(front, person)]
        .filter(([, vote]) => vote === 'yes')
        .map(([film]) => film),
    ),
  )
}

/** Film → the sum of its positions over the Presentes who ranked, for
 * `films` (#379). Each Ordem counts only its films among `films`, from 1;
 * a film she has not placed counts as the middle of her list, and one no
 * one's standing Votos say yes to as just after it (#1075), so it never
 * beats a film every ranker placed. Undefined when nobody ranked any of
 * them. */
export const rankSums = (
  front: YamlMapping,
  films: ReadonlyArray<string>,
): ReadonlyMap<string, number> | undefined => {
  const people = new Set(sessionVotes(front).map((v) => v.person))
  const orders = [...people]
    .map((person) => latestRanking(front, person) ?? [])
    .map((ranking) => ranking.filter((film) => films.includes(film)))
    .filter((ranking) => ranking.length > 0)
  if (orders.length === 0) return undefined
  const yes = yesFromAnyone(front)
  const unplaced = (film: string, length: number) =>
    yes.has(film) ? (length + 1) / 2 : length + 1
  return new Map(
    films.map((film) => [
      film,
      orders.reduce((sum, ranking) => {
        const at = ranking.indexOf(film)
        return sum + (at === -1 ? unplaced(film, ranking.length) : at + 1)
      }, 0),
    ]),
  )
}

/** Lowest sum first. Ties keep the given order. */
export const orderByRanking = <A>(
  items: ReadonlyArray<A>,
  sums: ReadonlyMap<string, number>,
  idOf: (item: A) => string,
): A[] =>
  items.toSorted((a, b) => (sums.get(idOf(a)) ?? 0) - (sums.get(idOf(b)) ?? 0))

const hasTie = (sums: ReadonlyMap<string, number>): boolean =>
  new Set(sums.values()).size < sums.size

/** Reads the Session the Votos are for: open, with the version asked and
 * `person` among its Presentes. */
const openForVotes = (request: CastVotesRequest) =>
  Effect.gen(function* () {
    const id = request.session
    const { session, front } = yield* readOpenSession(
      id,
      'o Voto não vale mais',
    )
    const confirmed = storedTonight(front)
    if (confirmed !== null)
      return yield* engineError(
        'closed_session',
        `os Votos da Sessão ${id} fecharam: hoje é ${confirmed.title}`,
        'votes_closed',
      )
    const current = currentVersion(front)
    const currentNumber = listOf(front.get('versions')).length + 1
    if (!(request.version >= 1 && request.version <= currentNumber))
      return yield* invalid(
        `a Sessão ${id} não tem a versão ${request.version}`,
      )
    const attendees = listOf(current.get('attendees')).map((v) => pyStrValue(v))
    if (!attendees.includes(request.person))
      return yield* invalid(
        `${request.person} não está entre os Presentes da Sessão ${id}`,
      )
    return { session, front, current, currentNumber }
  })

/** Adds the Votos cast to `front`, a no as a Trocado, and her Ordem on
 * the submission's first Voto. */
const addVotes = (
  front: Map<string, YamlValue>,
  person: string,
  cast: ReadonlyMap<string, VoteValue>,
  ranking: ReadonlyArray<string>,
  today: string,
): void => {
  front.set('votes', [
    ...listOf(front.get('votes')),
    ...[...cast].map(
      ([film, vote], i) =>
        new Map<string, YamlValue>([
          ['person', person],
          ['film', film],
          ['vote', vote],
          ['date', today],
          ...(i === 0 ? ([['replaces', true]] as const) : []),
          ...(i === 0 && ranking.length > 0
            ? ([['ranking', [...ranking]]] as const)
            : []),
        ]),
    ),
  ])
  const no = [...cast].filter(([, v]) => v === 'no').map(([f]) => f)
  if (no.length > 0) {
    const swapped = listOf(front.get('swapped')).map(pyStrValue)
    front.set(
      'swapped',
      [...new Set([...swapped, ...no])].sort((a, b) => compareTuple([a], [b])),
    )
  }
}

/** The Votos and gestures of the request on the current screen; the
 * others are warned about. A gesture wins over a Voto on the same film. */
const onTheScreen = (
  request: CastVotesRequest,
  screen: ReadonlyArray<ShownFilm>,
  currentNumber: number,
) => {
  const onScreen = new Set(screen.map((f) => f.id))
  const warnings: string[] = []
  const off = (what: string, film: string) =>
    warnings.push(
      `${what} ${film} ignorado: o filme não está mais na tela da versão ${currentNumber}`,
    )
  const seen = new Map<string, SeenGesture>()
  for (const gesture of request.seen ?? [])
    if (onScreen.has(gesture.film)) seen.set(gesture.film, gesture)
    else off('vi', gesture.film)
  const rewatch = new Map<string, StoredSeen>()
  for (const film of request.rewatch ?? [])
    if (!onScreen.has(film)) off('reveria', film)
    else if (!seen.has(film)) rewatch.set(film, { film, reaction: 'rewatch' })
  const never = new Set<string>()
  for (const film of request.never ?? [])
    if (!onScreen.has(film)) off('nunca mais em', film)
    else if (!seen.has(film) && !rewatch.has(film)) never.add(film)
  const cast = new Map<string, VoteValue>()
  for (const { film, vote } of request.votes)
    if (!onScreen.has(film)) off('voto em', film)
    else if (!seen.has(film) && !never.has(film)) cast.set(film, vote)
  for (const film of never) cast.set(film, 'no')
  return {
    cast,
    seen: [...seen.values(), ...rewatch.values()],
    never: [...never],
    warnings,
  }
}

/** What leaves the current screen and what stays, in its order. */
export const leaving = (
  front: YamlMapping,
  screen: ReadonlyArray<ShownFilm>,
) => {
  const dropped: Array<ShownFilm & DropCause> = []
  const keep: string[] = []
  // What this version swapped or saw before stays out too: a redo that
  // failed after an earlier no is done now.
  const out = new Set(listOf(front.get('swapped')).map(pyStrValue))
  const gestured = gesturedFilms(front)
  for (const film of screen) {
    const people = gestured.get(film.id)
    if (people !== undefined) dropped.push({ ...film, cause: 'seen', people })
    else if (out.has(film.id)) dropped.push({ ...film, cause: 'swapped' })
    else keep.push(film.id)
  }
  return { dropped, keep }
}

/** Whether the Ordens change the order of what stays; `newRanking` is
 * whether this envio changed hers, which a tie leaves for the redo's Regra
 * to break. */
const reorders = (
  front: Parameters<typeof rankSums>[0],
  keep: readonly string[],
  newRanking: boolean,
) => {
  const sums = rankSums(front, keep)
  return (
    sums !== undefined &&
    (orderByRanking(keep, sums, (film) => film).some(
      (film, i) => film !== keep[i],
    ) ||
      // Only the redo knows the Regra that breaks a tie.
      (hasTie(sums) && newRanking))
  )
}

/** The films whose match a Dono undid (#1511). */
export const undoneMatches = (front: YamlMapping): ReadonlySet<string> =>
  new Set(listOf(front.get('match_undone')).map(pyStrValue))

/** The films of `keep` that every one of `people`'s standing Votos says
 * yes to, but those whose match a Dono undid (#1511). */
const yesFromAll = (
  front: YamlMapping,
  people: ReadonlyArray<string>,
  keep: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const votes = people.map((person) => latestVotes(front, person))
  const undone = undoneMatches(front)
  return keep.filter(
    (film) => !undone.has(film) && votes.every((v) => v.get(film) === 'yes'),
  )
}

/** The match among `keep` (#1511): its first film every Presente's
 * standing Votos say yes to, but one whose match a Dono undid. */
const matchOf = (
  front: YamlMapping,
  keep: ReadonlyArray<string>,
): string | undefined => {
  const attendees = sessionAttendees(front)
  if (attendees.length === 0) return undefined
  return yesFromAll(front, attendees, keep)[0]
}

/** The films of the current screen whose match waits only on `person`
 * (#1511): every other Presente's standing Votos say yes to them, and no
 * Dono undid their match. Her yes on one ends the voting. */
export const matchWaitsOn = (
  front: YamlMapping,
  person: string,
): ReadonlySet<string> => {
  const others = sessionAttendees(front).filter((slug) => slug !== person)
  const { keep } = leaving(front, shownFilms(currentVersion(front)))
  return new Set(yesFromAll(front, others, keep))
}

/** Records the match as tonight's film (#1511), found by `person`'s
 * submission: it closes the Votos. */
const recordMatch = (
  front: Map<string, YamlValue>,
  film: ShownFilm,
  person: string,
  today: string,
): void => {
  front.set(
    'tonight',
    new Map<string, YamlValue>([
      ['film', film.id],
      ['title', film.title ?? film.id],
      ['by', person],
      ['date', today],
      ['match', true],
    ]),
  )
}

/** Her seen gestures (#1511): in her file now when she is the Session's
 * Dono, and in the Session's file always. */
const recordSeen = (
  db: Connection | null,
  request: CastVotesRequest,
  front: Map<string, YamlValue>,
  seen: ReadonlyArray<StoredSeen>,
  today: string,
  owner: string | undefined,
) =>
  Effect.gen(function* () {
    const byOwner = request.person === owner
    if (byOwner && seen.length > 0)
      yield* recordGestures(db, {
        person: yield* resolvePerson(request.person),
        gestures: seen,
        session: request.session,
        today,
      })
    addGestures(front, request.person, seen, today, byOwner ? today : null)
  })

/** Her Ordem: the films of `ranking` she said yes to, once each. */
const yesRanking = (
  request: CastVotesRequest,
  cast: ReadonlyMap<string, VoteValue>,
): ReadonlyArray<string> => [
  ...new Set(
    (request.ranking ?? []).filter((film) => cast.get(film) === 'yes'),
  ),
]

/** Records the Votos and gestures inside the write. `owner` is the
 * Session's Dono, whose gestures go into her file now. */
const recordVotes = (
  db: Connection | null,
  request: CastVotesRequest,
  today: string,
  owner: string | undefined,
) =>
  Effect.gen(function* () {
    const id = request.session
    const { session, front, current, currentNumber } =
      yield* openForVotes(request)

    const screen = shownFilms(current)
    const { cast, seen, never, warnings } = onTheScreen(
      request,
      screen,
      currentNumber,
    )
    const vetoes = yield* recordNeverAgain(
      db,
      never.map((film) => ({ person: request.person, film })),
      today,
    )
    yield* recordSeen(db, request, front, seen, today, owner)
    const ranking = yesRanking(request, cast)
    const before = latestRanking(front, request.person) ?? []
    if (cast.size > 0) addVotes(front, request.person, cast, ranking, today)
    const { dropped, keep } = leaving(front, screen)
    const matched =
      cast.size > 0
        ? screen.find((f) => f.id === matchOf(front, keep))
        : undefined
    if (matched !== undefined)
      recordMatch(front, matched, request.person, today)
    if (cast.size > 0 || seen.length > 0)
      yield* writeSession(id, front, session.body)

    const reordered = reorders(
      front,
      keep,
      cast.size > 0 && ranking.join() !== before.join(),
    )
    const result: CastVotes = {
      session: { id, file: sessionRelative(id) },
      version: request.version,
      currentVersion: currentNumber,
      regenerate: dropped.length > 0 || reordered,
      keep,
      dropped,
      vetoes,
      match:
        matched === undefined
          ? null
          : { film: matched.id, title: matched.title ?? matched.id },
      warnings,
    }
    return result
  })

/** Records a Presente's Votos on the current screen and says whether the
 * Session must be regenerated and what stays. One commit. */
export const castVotes = (
  request: CastVotesRequest,
): Effect.Effect<
  CastVotes,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const id = request.session
    const { today } = yield* Run
    const writer = yield* DataStore
    const owner = yield* sessionOwner(id)
    const author = yield* authorFor(owner)
    return yield* writer.transactionFiles(
      { author, message: `vote session ${id}` },
      (db) => recordVotes(db, request, today, owner),
    )
  })

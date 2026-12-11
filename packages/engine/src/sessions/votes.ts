// The Votos of the group swipe (#182): each Presente says yes or no to the
// films of the screen, one at a time, on the Link da Sessão.
//
// - The Votos go in `votes` of the current version. They add up over the
//   Session (#1529): each Presente votes turn after turn, and her later
//   Voto on a film replaces her earlier one on it. A submission of before
//   2026-12-11 that opened with `replaces` no longer wipes her earlier ones.
// - A no is a Trocar from that Presente: the film goes in `swapped` of the
//   current version and never comes back in the Session (#66).
// - The voting loops until a match (#1529): each Presente is dealt a turn
//   of the list's size (`turnSize`), and her deck (`nextDeck`) starts with
//   the films others said yes to and nobody turned down, filled with the
//   films nobody voted on yet, in the screen's (the Regra's) order. Her
//   turn ends once she answered every film of it and gave a yes; with only
//   nãos she is dealt more (`turnDone`). There is no Ordem any more: a
//   submission of before keeps its `ranking`, which only the Estatísticas
//   read (`latestRanking`). With no match when the films run out, the film
//   with the most yes wins (`mostYes`), a tie by the screen's order.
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
//   `match_undone`) is never a match again.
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
  isMapping,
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
  /** The films of the deck she was dealt (#1529), for `turnDone`; without
   * it, the films this submission answers. */
  readonly deck?: ReadonlyArray<string>
}

export interface CastVotes {
  readonly session: { readonly id: string; readonly file: string }
  readonly version: number
  readonly currentVersion: number
  /** A film left the screen: a no, or a Vi e gostei / Vi e não gostei. */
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
  /** Her turn is over (#1529): she answered every film of her deck and
   * gave at least one yes. False: deal her `nextDeck` again after the
   * redo, in the same turn. */
  readonly turnDone: boolean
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
  /** A submission of before #1529 opened with it. */
  replaces: Schema.optionalKey(Schema.Boolean),
  /** The Ordem of a submission of before #1529 (#379). */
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

/** `person`'s standing Votos: her latest Voto on each film she voted on
 * in the Session, in any submission (#1529). */
export const latestVotes = (
  front: YamlMapping,
  person: string,
): ReadonlyMap<string, VoteValue> => {
  const votes = new Map<string, VoteValue>()
  for (const { person: who, film, vote } of sessionVotes(front))
    if (who === person) votes.set(film, vote)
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

/** `person`'s Ordem of a submission of before #1529 (#379), which only
 * the Estatísticas read (Puxou a escolha): the one of her latest
 * submission, or null when that submission had none. No Voto carries one
 * any more. */
export const latestRanking = (
  front: YamlMapping,
  person: string,
): ReadonlyArray<string> | null => {
  let ranking: ReadonlyArray<string> | null = null
  for (const vote of sessionVotes(front))
    if (vote.person === person && vote.replaces) ranking = vote.ranking ?? null
  return ranking
}

/** Film → who said yes to it, by each Presente's standing Votos. */
export const yesBy = (front: YamlMapping): ReadonlyMap<string, string[]> => {
  const yes = new Map<string, string[]>()
  for (const person of new Set(sessionVotes(front).map((v) => v.person)))
    for (const [film, vote] of latestVotes(front, person))
      if (vote === 'yes') yes.set(film, [...(yes.get(film) ?? []), person])
  return yes
}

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

/** Adds the Votos cast to `front`, a no as a Trocado. */
const addVotes = (
  front: Map<string, YamlValue>,
  person: string,
  cast: ReadonlyMap<string, VoteValue>,
  today: string,
): void => {
  front.set('votes', [
    ...listOf(front.get('votes')),
    ...[...cast].map(
      ([film, vote]) =>
        new Map<string, YamlValue>([
          ['person', person],
          ['film', film],
          ['vote', vote],
          ['date', today],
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

/** The first film of the current screen every one of `people`'s standing
 * Votos say yes to, but one whose match a Dono undid (#1530): on the same
 * phone, the match of the Presentes here once someone is away; undefined
 * without one. */
export const matchAmong = (
  front: YamlMapping,
  people: ReadonlyArray<string>,
): string | undefined => {
  if (people.length === 0) return undefined
  const { keep } = leaving(front, shownFilms(currentVersion(front)))
  return yesFromAll(front, people, keep)[0]
}

/** A turn's size when the Session says nothing: the default list. */
const DEFAULT_TURN = 5

/** The size of a turn (#1529): the list asked when the Session opened,
 * its first version's (`quantos`, 5 by default), even when it came up
 * short. */
export const turnSize = (front: YamlMapping): number => {
  const first = sessionVersions(front)[0]
  const shortfall = first?.get('shortfall')
  const asked = isMapping(shortfall)
    ? Number(pyStrValue(shortfall.get('asked') ?? null))
    : Number.NaN
  if (Number.isInteger(asked) && asked > 0) return asked
  const films = first === undefined ? [] : listOf(first.get('recommendation'))
  return films.length > 0 ? films.length : DEFAULT_TURN
}

/** A film of a deck (#1529), with who said yes to it before her. */
export interface DealtFilm extends ShownFilm {
  /** The Presentes (slugs) whose standing Votos say yes to it; empty for
   * a film nobody voted on yet. */
  readonly yes: ReadonlyArray<string>
}

/** The deck `person` is dealt now (#1529), at most `size` films: first
 * the films of the current screen others said yes to, which nobody turned
 * down (a no takes the film out for everyone), then the films nobody voted
 * on yet, each part in the screen's order (the Regra's). Never a film she
 * already voted on, nor one a Vi took out. The same rule deals a turn on
 * the same phone and a round on the Link da Sessão. Empty once tonight's
 * film is confirmed, or when nothing is left for her. */
export const nextDeck = (
  front: YamlMapping,
  person: string,
  size: number = turnSize(front),
): ReadonlyArray<DealtFilm> => {
  if (storedTonight(front) !== null) return []
  const screen = shownFilms(currentVersion(front))
  const { keep } = leaving(front, screen)
  const stays = new Set(keep)
  const mine = votedBy(front, person)
  const yes = yesBy(front)
  const open = screen.filter((f) => stays.has(f.id) && !mine.has(f.id))
  return [
    ...open.filter((f) => yes.has(f.id)),
    ...open.filter((f) => !yes.has(f.id)),
  ]
    .slice(0, Math.max(size, 0))
    .map((f) => ({ ...f, yes: yes.get(f.id) ?? [] }))
}

/** Her answers to a deck: Votos, Vi gestures and Nunca mais. */
export interface TurnAnswers {
  readonly votes: ReadonlyArray<{
    readonly film: string
    readonly vote: VoteValue
  }>
  readonly seen?: ReadonlyArray<string>
  readonly never?: ReadonlyArray<string>
}

/** The films a submission answers, in its order. */
const answered = (request: CastVotesRequest): ReadonlyArray<string> => [
  ...new Set([
    ...request.votes.map((v) => v.film),
    ...(request.seen ?? []).map((g) => g.film),
    ...(request.never ?? []),
  ]),
]

/** Whether her turn is over (#1529): every film of `deck` has an answer
 * (a Voto, a Vi or a Nunca mais) and at least one of them is a yes that a
 * Vi or a Nunca mais did not override. With only nãos (or Vis), she is
 * dealt more films in the same turn. An empty deck is no turn. `castVotes`
 * reads her standing Votos and Vis, so a deck answered over several
 * submissions counts. */
export const turnDone = (
  deck: ReadonlyArray<string>,
  answers: TurnAnswers,
): boolean => {
  if (deck.length === 0) return false
  const seen = new Set(answers.seen ?? [])
  const never = new Set(answers.never ?? [])
  const voted = new Set(answers.votes.map((v) => v.film))
  const yes = answers.votes.some(
    (v) => v.vote === 'yes' && !seen.has(v.film) && !never.has(v.film),
  )
  return (
    yes &&
    deck.every((film) => voted.has(film) || seen.has(film) || never.has(film))
  )
}

/** The film with the most yes on the current screen (#1529), when the
 * films run out without a match: a tie goes to the screen's order (the
 * engine's). Only the yes of `people` count (all the Presentes by
 * default; on the same phone, those here). Never a film nobody said yes
 * to: undefined with no yes. */
export const mostYes = (
  front: YamlMapping,
  people: ReadonlyArray<string> = sessionAttendees(front),
): ShownFilm | undefined => {
  const screen = shownFilms(currentVersion(front))
  const { keep } = leaving(front, screen)
  const yes = new Map(
    [...yesBy(front)].map(([film, who]) => [
      film,
      who.filter((person) => people.includes(person)),
    ]),
  )
  let best: ShownFilm | undefined
  let most = 0
  for (const film of screen) {
    const count = keep.includes(film.id) ? (yes.get(film.id)?.length ?? 0) : 0
    if (count > most) {
      best = film
      most = count
    }
  }
  return best
}

/** Whether the voting ran out (#1529): no film of tonight yet, and none
 * of `people` (all the Presentes by default; on the same phone, those
 * here) has a film left to be dealt. Then `mostYes` wins. */
export const votingRanOut = (
  front: YamlMapping,
  people: ReadonlyArray<string> = sessionAttendees(front),
): boolean =>
  storedTonight(front) === null &&
  people.every(
    (person) => nextDeck(front, person, Number.MAX_SAFE_INTEGER).length === 0,
  )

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
    if (cast.size > 0) addVotes(front, request.person, cast, today)
    const { dropped, keep } = leaving(front, screen)
    const matched =
      cast.size > 0
        ? screen.find((f) => f.id === matchOf(front, keep))
        : undefined
    if (matched !== undefined)
      recordMatch(front, matched, request.person, today)
    if (cast.size > 0 || seen.length > 0)
      yield* writeSession(id, front, session.body)

    const result: CastVotes = {
      session: { id, file: sessionRelative(id) },
      version: request.version,
      currentVersion: currentNumber,
      regenerate: dropped.length > 0,
      keep,
      dropped,
      vetoes,
      match:
        matched === undefined
          ? null
          : { film: matched.id, title: matched.title ?? matched.id },
      turnDone: turnDone(request.deck ?? answered(request), {
        votes: [...latestVotes(front, request.person)].map(([film, vote]) => ({
          film,
          vote,
        })),
        seen: [...gesturedFilms(front)]
          .filter(([, people]) => people.includes(request.person))
          .map(([film]) => film),
      }),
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

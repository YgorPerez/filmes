import { observeVoting } from './voting-report.ts'
import { Effect, Schema } from 'effect'
import { compareTuple, pyFloat } from '../compat/text.ts'
import { DataStore, authorOf } from '../data/DataStore.ts'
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
import type { VotingDeckEntry } from '../recommendation/ranking.ts'
import type { DropCause } from '../recommendation/kept.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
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
  readAnySession,
  sessionIds,
  storedBets,
  isOpen,
  readSession,
} from './file.ts'
import { attendingOwner, toYaml } from './directory.ts'
import { resolvePerson } from '../people/people.ts'
import { recordNeverAgain, type NeverAgainVeto } from '../people/actions.ts'
import {
  addGestures,
  gesturedFilms,
  gesturers,
  recordGestures,
  type SeenGesture,
  type StoredSeen,
  ratingValue,
  reactions,
} from './facts.ts'
import { ratingDecay } from '../evidence/wording.ts'
import {
  isHighRating,
  ratingAtPercentile,
  ratingStrength,
} from '../evidence/ruler.ts'
import { scaleOf, type Round } from '../recommendation/preferences.ts'
import { num, text } from '../sqlite/row.ts'

// The Votos of the group swipe (#182): each Presente says yes or no to the films of the screen, one at a time, on
// the Link da Sessão.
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
//   and her Voto on it counts. Only a shared love with an explicit rewatch response keeps both.
//
// It regenerates nothing. Like the Cartaz's reply (`answerBillboard`), it returns `regenerate`, `keep` and
// `dropped`, and whoever asked redoes the Session with `recommendSession({ session, keep })`.

/** A Presente's answer to one film. */
export type VoteValue = 'yes' | 'no'

export type SharedAction =
  | 'retry'
  | 'start'
  | 'begin'
  | 'answer'
  | 'undo'
  | 'pass'

const StoredTurn = Schema.Struct({
  order: Schema.Array(Schema.String),
  films: Schema.Array(Schema.String),
  answers: Schema.Array(
    Schema.Literals([
      'yes',
      'want',
      'willing',
      'no',
      'like',
      'dislike',
      'love',
      'love-want',
      'love-willing',
      'hate',
      'never',
    ]),
  ),
  rated: Schema.optionalKey(Schema.Array(Schema.String)),
  rewatch: Schema.Array(Schema.String),
  handoff: Schema.Boolean,
  choosing: Schema.optionalKey(Schema.Boolean),
})
type StoredTurn = typeof StoredTurn.Type
const isTurn = Schema.is(StoredTurn)
function readTurn(front: YamlMapping) {
  const raw = front.get('shared_turn')
  const turn = raw && yamlToJson(raw)
  return isTurn(turn) ? turn : undefined
}

const accepts = (answer: StoredTurn['answers'][number] | undefined) =>
  answer === 'yes' ||
  answer === 'want' ||
  answer === 'willing' ||
  answer === 'love-want' ||
  answer === 'love-willing'

function votingProgress(turn: StoredTurn | undefined) {
  if (!turn) return undefined
  const remaining = turn.order.length
  const matches =
    turn.choosing || !remaining
      ? turn.films.length
      : remaining === 1
        ? turn.answers.filter(accepts).length
        : 0
  return { remaining, matches, paused: !turn.films.length }
}

function visibleTurn(turn: StoredTurn) {
  const accepted = turn.answers.filter(accepts).length
  return {
    person: turn.order[0]!,
    films: [...turn.films],
    at: turn.answers.length,
    handoff: turn.handoff,
    accepted,
  }
}

export function votingDeckOf(front: YamlMapping) {
  const stored = front.get('voting_deck')
  return isSequence(stored)
    ? shownFilms(new Map([['shown', stored]]))
    : shownFilms(currentVersion(front))
}
export function sharedPlanOf(front: YamlMapping) {
  const attendees = sessionAttendees(front).length
  const { keep } = leaving(front, votingDeckOf(front))
  return { size: keep.length, goal: Math.max(3, Math.min(8, attendees)) }
}

function retryStarters(front: YamlMapping, turn: StoredTurn) {
  if (!votingDeckOf(front).length) return []
  return turn.order.length > 1 ? turn.order.slice(1) : sessionAttendees(front)
}

export function sharedTurnOf(front: YamlMapping) {
  const turn = readTurn(front)
  if (!turn || !turn.order.length || storedTonight(front)) return undefined
  return {
    ...visibleTurn(turn),
    ...(!turn.films.length && { retry: retryStarters(front, turn) }),
    ...(turn.order.length === sessionAttendees(front).length && {
      goal: sharedPlanOf(front).goal,
    }),
    ...(turn.choosing && { choosing: true as const }),
    canPass:
      turn.order.length === sessionAttendees(front).length &&
      turn.answers.some(accepts),
  }
}
export type SharedTurn = NonNullable<ReturnType<typeof sharedTurnOf>>

function saveTurn(front: Map<string, YamlValue>, turn: StoredTurn) {
  front.set('shared_turn', new Map<string, YamlValue>(Object.entries(turn)))
}

// Answers stay undoable until handoff. Commit the whole turn through the
// ordinary vote/gesture writer, in the same transaction as the next deck.
function advanceShared(
  front: Map<string, YamlValue>,
  request: CastVotesRequest,
) {
  const { person, shared } = request
  const turn = readTurn(front)
  if (shared === 'start') {
    if (turn) return null
    const first = firstTurn(front, person)
    if (!first) return null
    saveTurn(front, first)
    return pendingVotes(request)
  }
  if (turn?.order[0] !== person || turn.choosing) return null
  const film = turn.films[turn.answers.length]
  if (!film || film !== request.deck?.[0]) return null
  return updateTurn(front, request, turn, film)
}

function updateTurn(
  front: Map<string, YamlValue>,
  request: CastVotesRequest,
  turn: StoredTurn,
  film: string,
) {
  const { shared } = request
  if (turn.handoff || shared === 'undo') {
    const next = resumeTurn(turn, shared)
    if (!next) return null
    saveTurn(front, next)
    return pendingVotes(request)
  }
  if (shared === 'pass' && sharedTurnOf(front)?.canPass)
    return finishTurn(front, request, turn)
  if (shared !== 'answer') return null
  return answerTurn(front, request, turn, film)
}

function answerTurn(
  front: Map<string, YamlValue>,
  request: CastVotesRequest,
  turn: StoredTurn,
  film: string,
) {
  const answer = answerFor(request, film)
  if (!answer) return null
  const answers: StoredTurn['answers'] = [...turn.answers, answer]
  const rewatch =
    accepts(answer) && request.rewatch?.includes(film)
      ? [...turn.rewatch, film]
      : turn.rewatch
  // Older saved turns may contain two-way reactions with no rating intent.
  const rated = request.seen?.some((g) => g.film === film)
    ? [...(turn.rated ?? []), film]
    : (turn.rated ?? [])
  const next = { ...turn, answers, rewatch, rated }
  if (answers.length === turn.films.length)
    return finishTurn(front, request, next)
  saveTurn(front, next)
  return pendingVotes(request)
}

function pendingVotes(request: CastVotesRequest) {
  return { ...request, votes: [], seen: [], never: [], rewatch: [] }
}

function firstTurn(front: YamlMapping, person: string): StoredTurn | null {
  const attendees = sessionAttendees(front)
  if (attendees.length < 2 || sessionVoters(front).size) return null
  return firstTurnFor(
    attendees,
    person,
    leaving(front, votingDeckOf(front)).keep,
  )
}

function firstTurnFor(
  attendees: string[],
  person: string,
  films: string[],
): StoredTurn {
  return {
    order: [person, ...attendees.filter((p) => p !== person)],
    films,
    answers: [],
    rewatch: [],
    handoff: false,
  }
}

function resumeTurn(
  turn: StoredTurn,
  action: SharedAction | undefined,
): StoredTurn | null {
  if (turn.handoff)
    return action === 'begin' ? { ...turn, handoff: false } : null
  if (!turn.answers.length) return null
  const answers = turn.answers.slice(0, -1)
  return {
    ...turn,
    answers,
    rated: turn.rated?.filter((id) => id !== turn.films[answers.length]) ?? [],
    rewatch: turn.rewatch.filter((id) => id !== turn.films[answers.length]),
  }
}

function reactionAnswer(
  reaction: SeenGesture['reaction'],
  rewatch: boolean,
  vote: CastVotesRequest['votes'][number] | undefined,
) {
  if (reaction !== 'love' || !rewatch) return reaction
  if (vote?.vote !== 'yes') return 'love'
  if (vote.response === 'want') return 'love-want'
  if (vote.response === 'willing') return 'love-willing'
  return 'love'
}

function answerFor(request: CastVotesRequest, film: string) {
  const vote = request.votes.find((v) => v.film === film)
  const reaction = request.seen?.find((g) => g.film === film)?.reaction
  if (reaction)
    return reactionAnswer(reaction, !!request.rewatch?.includes(film), vote)
  if (request.never?.includes(film)) return 'never'
  return vote?.vote === 'yes' ? (vote.response ?? 'yes') : vote?.vote
}

function seenAnswer(answer: StoredTurn['answers'][number]) {
  return (
    answer === 'love' ||
    answer === 'hate' ||
    answer === 'like' ||
    answer === 'dislike'
  )
}

function finishTurn(
  front: Map<string, YamlValue>,
  request: CastVotesRequest,
  { films, order, answers, rewatch, rated }: StoredTurn,
) {
  const survivors = films.filter((_, i) => accepts(answers[i]))
  const choosing = order.length === 1 && survivors.length > 1
  saveTurn(front, {
    ...(choosing && { choosing: true }),
    order: survivors.length && !choosing ? order.slice(1) : order,
    films: survivors,
    answers: [],
    rewatch: [],
    handoff: !choosing && survivors.length > 0,
  })
  const votes: Array<CastVotesRequest['votes'][number]> = []
  const seen: SeenGesture[] = []
  const never: string[] = []
  answers.forEach((answer, i) => {
    const id = films[i]!
    const proposed = rated?.includes(id) ?? false
    if (answer === 'love-want' || answer === 'love-willing') {
      seen.push({ film: id, rated: proposed, reaction: 'love' })
      votes.push({
        film: id,
        vote: 'yes',
        response: answer === 'love-want' ? 'want' : 'willing',
      })
    } else if (answer === 'never') never.push(id)
    else if (seenAnswer(answer))
      seen.push({ film: id, rated: proposed, reaction: answer })
    else if (answer === 'want' || answer === 'willing')
      votes.push({ film: id, vote: 'yes', response: answer })
    else votes.push({ film: id, vote: answer })
  })
  return {
    ...request,
    votes,
    seen,
    never,
    // Older pending turns may still carry rewatch alongside a refusal.
    rewatch: rewatch.filter((id) => survivors.includes(id)),
    deck: films,
  }
}

export interface CastVotesRequest {
  readonly shared?: SharedAction
  /** The Session's id. */
  readonly session: string
  /** The Presente who votes (a slug). */
  readonly person: string
  /** The version whose screen the Presente saw. */
  readonly version: number
  readonly votes: ReadonlyArray<{
    readonly film: string
    readonly vote: VoteValue
    readonly response?: 'want' | 'willing'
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
  readonly shared?: SharedTurn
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
  response: Schema.optionalKey(Schema.Literals(['want', 'willing'])),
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

/** Only explicit shared answers may name a voter. A later independent
 * answer supersedes one without disclosing the new vote. */
export function sharedResponses(front: YamlMapping) {
  const films = new Map<string, Map<string, 'want' | 'willing'>>()
  const deck = new Set(votingDeckOf(front).map((f) => f.id))
  for (const { film, person, vote, response } of sessionVotes(front)) {
    if (front.has('shared_turn') && !deck.has(film)) continue
    const answers = films.get(film) ?? new Map<string, 'want' | 'willing'>()
    if (vote === 'yes' && response) answers.set(person, response)
    else answers.delete(person)
    if (answers.size) films.set(film, answers)
    else films.delete(film)
  }
  return Object.fromEntries(
    [...films].map(
      ([film, answers]) => [film, Object.fromEntries(answers)] as const,
    ),
  )
}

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
const yesBy = (front: YamlMapping): ReadonlyMap<string, string[]> => {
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
  { person, votes }: CastVotesRequest,
  cast: ReadonlyMap<string, VoteValue>,
  today: string,
): void => {
  const responses = new Map(votes.map((v) => [v.film, v.response]))
  front.set('votes', [
    ...listOf(front.get('votes')),
    ...[...cast].map(
      ([film, vote]) =>
        new Map<string, YamlValue>([
          ['person', person],
          ['film', film],
          ['vote', vote],
          ...(vote === 'yes' && responses.get(film)
            ? [['response', responses.get(film)!] as const]
            : []),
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
    else if (request.shared && seen.get(film)?.reaction === 'love') {
      rewatch.set(film, {
        film,
        reaction: 'love',
        rated: seen.get(film)?.rated ?? false,
        rewatch: true,
      })
      seen.delete(film)
    } else if (!seen.has(film)) rewatch.set(film, { film, reaction: 'rewatch' })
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
const undoneMatches = (front: YamlMapping): ReadonlySet<string> =>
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

function submissionDone(
  front: YamlMapping,
  request: CastVotesRequest,
  shared: SharedTurn | undefined,
) {
  return request.shared
    ? !shared || shared.choosing || shared.handoff || shared.films.length === 0
    : turnDone(request.deck ?? answered(request), {
        votes: [...latestVotes(front, request.person)].map(([film, vote]) => ({
          film,
          vote,
        })),
        seen: [...gesturedFilms(front)]
          .filter(([, people]) => people.includes(request.person))
          .map(([film]) => film),
      })
}

function resolveMatch(
  front: Map<string, YamlValue>,
  ballot: CastVotesRequest,
  keep: readonly string[],
) {
  const turn = ballot.shared && readTurn(front)
  if (!turn?.choosing) return matchOf(front, keep)
  const responses = sharedResponses(front)
  const wants = (id: string) =>
    Object.values(responses[id] ?? {}).filter((v) => v === 'want').length
  // The survivors are still in deck order. Stable sorting preserves ties.
  saveTurn(front, {
    ...turn,
    films: [...turn.films].sort((a, b) => wants(b) - wants(a)),
  })
  return undefined
}

function applyVotes(
  front: Map<string, YamlValue>,
  ballot: CastVotesRequest,
  cast: ReadonlyMap<string, VoteValue>,
  screen: ReadonlyArray<ShownFilm>,
  today: string,
) {
  if (cast.size > 0) addVotes(front, ballot, cast, today)
  const { dropped, keep } = leaving(front, screen)
  const match = cast.size ? resolveMatch(front, ballot, keep) : undefined
  const matched = screen.find((film) => film.id === match)
  if (matched !== undefined) recordMatch(front, matched, ballot.person, today)
  return {
    dropped,
    keep,
    match:
      matched === undefined
        ? null
        : { film: matched.id, title: matched.title ?? matched.id },
  }
}

type PreparedRetry = {
  version: number
  deck: readonly VotingDeckEntry[]
}

function sharedBallot(
  request: CastVotesRequest,
  front: Map<string, YamlValue>,
  current: YamlMapping,
  version: number,
  retry: PreparedRetry | undefined,
) {
  if (request.shared === 'retry') {
    if (
      retry?.version !== version ||
      !sharedTurnOf(front)?.retry?.includes(request.person)
    )
      return { screen: [], ballot: null }
    front.set('voting_deck', toYaml(retry.deck))
    const screen = votingDeckOf(front)
    const films = leaving(front, screen).keep
    if (films.length)
      saveTurn(
        front,
        firstTurnFor(sessionAttendees(front), request.person, films),
      )
    return { screen, ballot: pendingVotes(request) }
  }
  const screen = request.shared ? votingDeckOf(front) : shownFilms(current)
  const ballot = request.shared ? advanceShared(front, request) : request
  return { screen, ballot }
}

// Ranking can consult sources. Keep it outside the write and recheck the
// paused turn and billboard version before replacing the deck.
export const retryOptions = Effect.fnUntraced(function* (
  request: CastVotesRequest,
) {
  const { front, current, currentNumber } = yield* openForVotes(request)
  if (!sharedTurnOf(front)?.retry?.includes(request.person))
    return yield* invalid('Esta Vez já mudou.')
  const keep = leaving(front, shownFilms(current)).keep
  const unreviewed = leaving(front, votingDeckOf(front)).keep
  const excluded = new Set([
    ...sessionVotes(front).map((v) => v.film),
    ...gesturedFilms(front).keys(),
    ...listOf(front.get('swapped')).map(pyStrValue),
  ])
  return { version: currentNumber, keep, unreviewed, excluded }
})

/** Records the Votos and gestures inside the write. `owner` is the
 * Session's Dono, whose gestures go into her file now. */
export const recordVotes = (
  db: Connection | null,
  request: CastVotesRequest,
  today: string,
  owner: string | undefined,
  retry: PreparedRetry | undefined,
) =>
  Effect.gen(function* () {
    const id = request.session
    const { session, front, current, currentNumber } =
      yield* openForVotes(request)

    const { screen, ballot } = sharedBallot(
      request,
      front,
      current,
      currentNumber,
      retry,
    )
    if (!ballot)
      return yield* invalid('Esta Vez já mudou. Abra a votação novamente.')
    const { cast, seen, never, warnings } = onTheScreen(
      ballot,
      screen,
      currentNumber,
    )
    const vetoes = yield* recordNeverAgain(
      db,
      never.map((film) => ({ person: request.person, film })),
      today,
    )
    yield* recordSeen(db, request, front, seen, today, owner)
    const { dropped, match } = applyVotes(front, ballot, cast, screen, today)
    const changed = cast.size > 0 || seen.length > 0
    if (!request.shared && changed) front.delete('shared_turn')
    if (request.shared || changed) {
      yield* observeVoting(
        front,
        request.shared,
        today,
        votingProgress(readTurn(front)),
      )
      yield* writeSession(id, front, session.body)
    }

    const shared = sharedTurnOf(front)
    const billboard = leaving(front, shownFilms(current))
    const result: CastVotes = {
      ...(shared && { shared }),
      session: { id, file: sessionRelative(id) },
      version: request.version,
      currentVersion: currentNumber,
      regenerate: billboard.dropped.length > 0,
      keep: billboard.keep,
      dropped,
      vetoes,
      match,
      turnDone: submissionDone(front, request, shared),
      warnings,
    }
    return result
  })

// Bet outcomes are derived from Session files. A film carried across versions counts once per Presente; another
// Session can teach it again.

export interface BetRecord {
  /** The decayed weights, for the posterior. */
  readonly successes: number
  readonly failures: number
  /** How many outcomes of each, undecayed (#525). */
  readonly hits: number
  readonly misses: number
}

const BetMark = Schema.Struct({
  person: Schema.String,
  film: Schema.String,
  rating: Schema.NullOr(
    Schema.Finite.check(Schema.isBetween({ minimum: 0.5, maximum: 5 })),
  ),
  kind: Schema.Literals(['seen', 'swapped']),
  date: Schema.String,
})
type BetMark = typeof BetMark.Type
const isBetMark = Schema.is(BetMark)

const list = (value: YamlValue | undefined) => (isSequence(value) ? value : [])
const strings = (value: YamlValue | undefined) => list(value).map(pyStrValue)

const betMarks = (version: YamlMapping) =>
  list(version.get('bet_marks')).map(yamlToJson).filter(isBetMark)

/** Record the Dono's Trocar and a rated Já vi on the Session itself.
 * These are the two actions whose attribution or Nota was not otherwise
 * recoverable from its versions. Re-sending a mark keeps its date. */
export const recordBetMarks = (
  front: Map<string, YamlValue>,
  marks: ReadonlyArray<BetMark>,
): boolean => {
  if (marks.length === 0) return false
  const versions = sessionVersions(front)
  const bets = new Set(
    versions.flatMap((v) => storedBets(v).map((bet) => bet.get('id'))),
  )
  const earlier = versions.flatMap(betMarks)
  const added: YamlMapping[] = []
  for (const { person, film, kind, rating, date } of marks) {
    if (!bets.has(film)) continue
    const previous = earlier.findLast(
      (m) => m.person === person && m.film === film && m.kind === kind,
    )
    if (previous?.rating === rating) continue
    added.push(
      new Map<string, YamlValue>([
        ['person', person],
        ['film', film],
        ['kind', kind],
        ['rating', rating === null ? null : pyFloat(rating)],
        ['date', date],
      ]),
    )
  }
  if (!added.length) return false
  front.set('bet_marks', [...list(front.get('bet_marks')), ...added])
  return true
}

/** What reading the outcomes needs of a round: whom the Apostas were
 * shown to, their Escalas and today. */
type BetView = Pick<Round, 'db' | 'today' | 'attendees' | 'scales'>

interface Outcome {
  readonly success: boolean
  readonly date: string
}

const isSeenDrop = Schema.is(
  Schema.Struct({
    cause: Schema.Literal('seen'),
    id: Schema.String,
    people: Schema.Array(Schema.String),
  }),
)

/** The Nota from when the film was on screen. A later re-rating or a
 * Nota from before the film was an Aposta cannot explain this drop. */
const ratingForDrop = (
  round: BetView,
  person: string,
  film: string,
  since: string,
  until: string,
) =>
  round.db.get(
    `SELECT nota, data FROM notas
     WHERE pessoa = ? AND filme_id = ? AND tipo = 'nota' AND data BETWEEN ? AND ?
     ORDER BY data DESC, fato_id LIMIT 1`,
    person,
    film,
    since,
    until,
  )

const seenKey = (person: string, film: string) => JSON.stringify([person, film])

/** Each Presente's outcome per film, of the films she was shown as an
 * Aposta: the latest by date, none after today. */
const outcomeCollector = (round: BetView) => {
  const shown = new Map<string, Map<string, string>>()
  const outcomes = new Map<string, Map<string, Outcome>>()
  const put = (person: string, film: string, outcome: Outcome) => {
    if (
      !shown.get(film)?.has(person) ||
      !Number.isFinite(Date.parse(outcome.date)) ||
      outcome.date > round.today
    )
      return
    const films = outcomes.get(person) ?? new Map<string, Outcome>()
    const previous = films.get(film)
    if (!previous || previous.date <= outcome.date) {
      films.set(film, outcome)
      outcomes.set(person, films)
    }
  }
  const putRating = (
    person: string,
    film: string,
    rating: number,
    date: string,
  ) => {
    const scale = scaleOf(round, person)
    if (isHighRating(scale, rating)) put(person, film, { success: true, date })
    else if (ratingStrength(scale, rating)[1] < 0)
      put(person, film, { success: false, date })
  }
  return { shown, outcomes, put, putRating }
}

type OutcomeCollector = ReturnType<typeof outcomeCollector>

/** The version's Apostas, as shown to its Presentes from its date: each
 * once per film and Presente. */
const showBet = (
  { shown }: OutcomeCollector,
  version: YamlMapping,
  attendees: ReadonlySet<string>,
  date: string,
): void => {
  for (const bet of storedBets(version)) {
    const film = pyStrValue(bet.get('id') ?? null)
    const people = shown.get(film) ?? new Map<string, string>()
    for (const person of strings(version.get('attendees')))
      if (attendees.has(person) && !people.has(person)) people.set(person, date)
    shown.set(film, people)
  }
}

/** The Já vi drops of the version, by the Nota from when the film was on
 * screen; a Já vi the Session marked itself is read from its mark. */
const seenDropOutcomes = (
  collector: OutcomeCollector,
  round: BetView,
  version: YamlMapping,
  date: string,
  latestSeen: ReadonlyMap<string, unknown>,
) =>
  Effect.gen(function* () {
    for (const drop of list(version.get('dropped'))
      .map(yamlToJson)
      .filter(isSeenDrop)) {
      for (const person of drop.people) {
        const since = collector.shown.get(drop.id)?.get(person)
        if (since === undefined || latestSeen.has(seenKey(person, drop.id)))
          continue
        const note = yield* ratingForDrop(round, person, drop.id, since, date)
        if (note !== undefined)
          collector.putRating(
            person,
            drop.id,
            num(note, 'nota'),
            text(note, 'data'),
          )
      }
    }
  })

/** The reactions to the chosen film, when it was an Aposta: a success at
 * or above the median of the Presente's scale. */
const chosenOutcomes = (
  collector: OutcomeCollector,
  round: BetView,
  id: string,
  front: YamlMapping,
) =>
  Effect.gen(function* () {
    const { shown, put } = collector
    const chosen = front.get('chosen')
    if (typeof chosen === 'string' && shown.has(chosen))
      for (const reaction of yield* reactions(id, front)) {
        if (!shown.get(chosen)?.has(reaction.person)) continue
        const median = ratingAtPercentile(scaleOf(round, reaction.person), 0.5)
        if (reaction.value >= (median === null ? 0.5 : ratingValue(median)))
          put(reaction.person, chosen, { success: true, date: reaction.date })
      }
  })

const sessionOutcomes = (id: string, front: YamlMapping, round: BetView) =>
  Effect.gen(function* () {
    const attendees = new Set(round.attendees)
    const collector = outcomeCollector(round)
    const { shown, put, putRating } = collector

    const versions = sessionVersions(front)
    const marks = versions.map(betMarks)
    const latestSeen = new Map(
      marks
        .flat()
        .filter((mark) => mark.kind === 'seen')
        .map((mark) => [seenKey(mark.person, mark.film), mark]),
    )
    for (const [index, version] of versions.entries()) {
      const date = pyStrValue(version.get('date') ?? null)
      showBet(collector, version, attendees, date)
      if (!shown.size) continue
      yield* seenDropOutcomes(collector, round, version, date, latestSeen)
      for (const vote of storedVotes(version)) {
        if (vote.vote !== 'no') continue
        put(vote.person, vote.film, { success: false, date: vote.date ?? date })
      }
      for (const mark of marks[index] ?? []) {
        if (mark.kind === 'swapped') {
          put(mark.person, mark.film, { success: false, date: mark.date })
        } else if (
          latestSeen.get(seenKey(mark.person, mark.film)) === mark &&
          mark.rating !== null &&
          attendees.has(mark.person)
        ) {
          putRating(mark.person, mark.film, mark.rating, mark.date)
        }
      }
    }

    yield* chosenOutcomes(collector, round, id, front)
    return collector.outcomes
  })

/** How many acertos and fracassos each Presente of the view had in these
 * Sessions, one per film and Presente in each, without the Decaimento. */
export const betCounts = (
  view: BetView,
  sessions: ReadonlyArray<{ readonly id: string; readonly front: YamlMapping }>,
) =>
  Effect.gen(function* () {
    const counts = new Map<
      string,
      { readonly successes: number; readonly failures: number }
    >()
    for (const { id, front } of sessions)
      for (const [person, films] of yield* sessionOutcomes(id, front, view)) {
        const { successes, failures } = counts.get(person) ?? {
          successes: 0,
          failures: 0,
        }
        const won = [...films.values()].filter((o) => o.success).length
        counts.set(person, {
          successes: successes + won,
          failures: failures + films.size - won,
        })
      }
    return counts
  })

/** Only other Sessions inform this draw. Redoing this Session still uses
 * the same record and seed, while its own Trocar and Já vi exclude films. */
export const readBetRecord = (round: Round, currentSession?: string) =>
  Effect.gen(function* () {
    const records = new Map<string, BetRecord>()
    const ids = yield* sessionIds.pipe(Effect.orElseSucceed(() => []))
    for (const id of ids) {
      if (id === currentSession) continue
      const history = yield* Effect.gen(function* () {
        const { frontmatter } = yield* readAnySession(id)
        return yield* sessionOutcomes(id, frontmatter, round)
      }).pipe(Effect.orElseSucceed(() => null))
      if (history === null) continue
      for (const [person, films] of history) {
        let { successes, failures, hits, misses } = records.get(person) ?? {
          successes: 0,
          failures: 0,
          hits: 0,
          misses: 0,
        }
        for (const { success, date } of films.values()) {
          const weight = ratingDecay(
            date,
            round.today,
            round.weights.rating_decay,
          )
          if (success) {
            successes += weight
            hits += 1
          } else {
            failures += weight
            misses += 1
          }
        }
        records.set(person, { successes, failures, hits, misses })
      }
    }
    return records
  })

// Hoje é este [tonight] (#398, map #395): once every Presente has sent her Votos on the Link da Sessão, the Cartaz
// and the link suggest the film of the current screen (without what the Votos and the Vi gestures took out) with
// the most yes, a tie by the screen's order (#1529: there is no Ordem any more); with a Todos toparam, its first
// film, so the two never disagree (#1075). Before that, the Dono may ask for the suggestion from the Votos so far:
// the same film, computed the same way.
//
// A Dono among the Presentes confirms it. That records the film in the Session's `tonight` (the film, its title,
// who confirmed and when), which closes the Votos (`castVotes` refuses with `votes_closed`) and fills the Filme
// escolhido of "Contar como foi". It is no Feedback: the Session stays open until the Feedback is recorded, which
// may still name another film. `tonight` sits outside the versions, so a redo keeps it.
//
//     tonight: {film: tt9000101, title: Fronteira, by: bruno, date: '2026-11-20'}
//
// Todos toparam [allYes] (#647): the films every Presente sent a yes to, that no one swapped or saw, in the group
// order. They show at once, before the last one finishes voting, and a Dono confirms one the same way. They are
// computed from the Votos; nothing new is stored, and they change no order. A Session of one Presente has none, nor
// one already confirmed.
//
// The match (#1511): `castVotes` confirms by itself the first film every Presente said yes to (`tonight` with
// `match: true`), so a Todos toparam mostly shows only after a Dono undid a match. Undoing (`reopenVotes`, a Dono
// among the Presentes) takes `tonight` away, which opens the Votos again, and keeps its film in `match_undone`: it
// is never a match again.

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
   * screen's order. Empty once confirmed. */
  readonly allYes: ReadonlyArray<string>
  /** The Votos' match confirmed it, not a Dono (#1511). */
  readonly match?: true
}

/** The screen's title, or the IMDb id when it has none. */
const titleOf = (film: ShownFilm): string => film.title ?? film.id

/** Tonight's film of the Session whose frontmatter is `front`: the
 * confirmed one, else the film with the most yes from the Votos so far,
 * which before any Voto is the first of the screen. Null for a closed
 * Session or with nothing left on the screen. */
export const tonightOf = (front: YamlMapping): Tonight | null => {
  if (!isOpen(front)) return null
  const waiting = waitingOf(front)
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
 * film with the most yes, a tie by the screen's order (#1529). Before any
 * Voto, the first of the screen; once there are Votos, never a film nobody
 * said yes to. */
const suggestionOf = (
  front: YamlMapping,
  keep: ReadonlyArray<string>,
  allYes: ReadonlyArray<string>,
): string | undefined => {
  if (allYes[0] !== undefined) return allYes[0]
  if (sessionVoters(front).size === 0) return keep[0]
  return mostYes(front)?.id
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

/** The Presentes of a Session who sent no Votos yet, in its order (#2156):
 * what "Faltam os Votos de …" names, also before any yes gives a
 * suggestion. */
export const sessionWaiting = (
  session: string,
): Effect.Effect<ReadonlyArray<string>, EngineError, EngineServices> =>
  Effect.map(readSession(session), ({ frontmatter }) => waitingOf(frontmatter))

/** `person`'s standing Votos in a Session, by film (#2172): what the
 * phone and the TV mark on each card. */
export const sessionVotesOf = (
  session: string,
  person: string,
): Effect.Effect<
  Readonly<Record<string, VoteValue>>,
  EngineError,
  EngineServices
> =>
  Effect.map(readSession(session), ({ frontmatter }) =>
    Object.fromEntries(latestVotes(frontmatter, person)),
  )

/** The Presentes of the Session whose frontmatter is `front` who sent no
 * Votos yet. */
export const waitingOf = (front: YamlMapping): string[] => {
  const voters = sessionVoters(front)
  return sessionAttendees(front).filter((slug) => !voters.has(slug))
}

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
    return yield* writer.transaction({ author: authorOf(owner), message }, () =>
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
    // Read again under the write: a Voto may have changed the screen.
    return yield* byAttendingOwner(
      id,
      'escolher o filme de hoje para',
      'o filme de hoje vai no Feedback',
      `confirm tonight ${id}`,
      (open, owner) => confirmOpenTonight(request, open, owner.slug),
    )
  })

/** Caller has authorized the current screen under the write lock. */
export const confirmOpenTonight = Effect.fnUntraced(function* (
  request: ConfirmTonightRequest,
  { session, front }: Effect.Success<ReturnType<typeof readOpenSession>>,
  by: string,
) {
  const id = request.session
  const { today } = yield* Run
  const turn = readTurn(front)
  const tonight = storedTonight(front)
  if (turn?.order.length && !turn.choosing && !tonight)
    return yield* engineError(
      'invalid_usage',
      'A votação compartilhada ainda não terminou.',
    )
  // A lone automatic match can be an extra outside the billboard.
  const screen =
    turn?.choosing || (turn && tonight?.film === request.film)
      ? votingDeckOf(front)
      : shownFilms(currentVersion(front))
  const film = screen.find((f) => f.id === request.film)
  if (
    film === undefined ||
    !leaving(front, screen).keep.includes(film.id) ||
    (turn?.choosing && !turn.films.includes(film.id))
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
  if (tonight?.film === film.id) return result
  front.set(
    'tonight',
    new Map<string, YamlValue>([
      ['film', film.id],
      ['title', titleOf(film)],
      ['by', by],
      ['date', today],
    ]),
  )
  yield* observeVoting(front, 'confirm', today, votingProgress(turn))
  yield* writeSession(id, front, session.body)
  return result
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

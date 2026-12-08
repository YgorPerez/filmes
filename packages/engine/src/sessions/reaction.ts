// One Presente's Nota without the form (#579, map #457): the Como foi page
// records just hers. A Session with no Feedback gets one, with the film and
// only her reaction; a told Session keeps its Feedback and gets hers added
// or replaced. Her Nota is a reaction like the form's, so the Fato, the
// Satisfação, the Histórico de apostas and the Envio ao Trakt follow from
// the file. "Não vi" records nothing.

import { Effect } from 'effect'
import { pyFloat } from '../compat/fact-id.ts'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { readRating } from '../data/rating.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { syncSession } from './database.ts'
import { sessionOwner, setChosen } from './feedback.ts'
import {
  isOpen,
  readSession,
  sessionAttendees,
  sessionRelative,
  sessionVersions,
  shownFilms,
  storedTonight,
  writeSession,
} from './file.ts'
import { authorFor } from './open.ts'
import { syncTraktFeedback, traktSent } from './trakt.ts'

export interface AddReactionRequest {
  /** The Session's id. */
  readonly session: string
  /** The Presente's slug. */
  readonly person: string
  /** The film she watched (IMDb id): the Session's `tonight` or a film it
   * showed; in a told Session, its chosen film. */
  readonly film: string
  /** Her Nota from 1 to 10, or `not_seen`: she did not watch it. */
  readonly rating: number | 'not_seen'
  /** The Dono who signs the commit (slug); by default the logged-in one,
   * else the Session's. */
  readonly author?: string
}

export interface AddReactionResult {
  readonly session: { readonly id: string; readonly file: string }
  readonly person: string
  readonly film: string
  /** False for `not_seen`: nothing was written. */
  readonly recorded: boolean
  readonly warnings?: ReadonlyArray<string>
}

/** The Session, with a deleted one refused as closed. */
const readReactable = (id: string) =>
  readSession(id).pipe(
    Effect.catchIf(
      (e) => e.code === 'deleted_session',
      () =>
        Effect.fail(
          engineError('closed_session', `a Sessão ${id} foi excluída`),
        ),
    ),
  )

/** The films she may have watched: in a told Session, its chosen film;
 * in an open one, tonight's and every film any version showed. */
const sessionFilms = (front: YamlMapping): ReadonlySet<string> => {
  if (!isOpen(front)) {
    const chosen = front.get('chosen')
    return new Set(pyTruthy(chosen) ? [pyStrValue(chosen ?? null)] : [])
  }
  const tonight = storedTonight(front)
  return new Set([
    ...(tonight === null ? [] : [tonight.film]),
    ...sessionVersions(front).flatMap((v) => shownFilms(v).map((f) => f.id)),
  ])
}

/** Checks she was there and the film is the Session's. */
const check = (id: string, front: YamlMapping, request: AddReactionRequest) =>
  Effect.gen(function* () {
    if (!sessionAttendees(front).includes(request.person))
      return yield* engineError(
        'not_found',
        `${request.person} não está entre os Presentes da Sessão ${id}`,
      )
    if (!sessionFilms(front).has(request.film))
      return yield* engineError(
        'invalid_usage',
        `${request.film} não é o filme da Sessão ${id}`,
      )
    return !isOpen(front)
  })

/** Her reaction as the file keeps it, with the comment she had. */
const reactionOf = (
  person: string,
  rating: number,
  before: YamlMapping | undefined,
) =>
  Effect.gen(function* () {
    if (!Number.isInteger(rating))
      return yield* engineError(
        'invalid_usage',
        `nota de 1 a 10 inteira: ${rating}`,
      )
    const read = yield* readRating(`${rating}/10`)
    const reaction = new Map<string, YamlValue>([
      ['person', person],
      ['kind', 'rating'],
      ['rating', pyFloat(read.rating)],
      ['original_rating', read.tenScale],
    ])
    const comment = before?.get('comment')
    if (comment !== undefined) reaction.set('comment', comment)
    return reaction
  })

/** The Feedback with her reaction added, or in place of hers. */
const withReaction = (
  feedback: YamlValue | undefined,
  person: string,
  reaction: (
    before: YamlMapping | undefined,
  ) => Effect.Effect<YamlMapping, EngineError>,
) =>
  Effect.gen(function* () {
    const old = isMapping(feedback) ? feedback : new Map<string, YamlValue>()
    const list = old.get('reactions')
    const reactions = isSequence(list) ? list : []
    const index = reactions.findIndex(
      (r) => isMapping(r) && r.get('person') === person,
    )
    const before = reactions[index]
    const mine = yield* reaction(isMapping(before) ? before : undefined)
    return new Map<string, YamlValue>([
      ...old,
      [
        'reactions',
        index === -1
          ? [...reactions, mine]
          : reactions.map((r, i) => (i === index ? mine : r)),
      ],
    ])
  })

const writeReaction = (request: AddReactionRequest, today: string) =>
  Effect.gen(function* () {
    const id = request.session
    const { frontmatter, body } = yield* readReactable(id)
    const told = yield* check(id, frontmatter, request)
    const front = new Map(frontmatter)
    if (!told) {
      setChosen(front, request.film)
      front.set(
        'feedback',
        // `partial`: the form has not told it yet, and merges (#1074).
        new Map<string, YamlValue>([
          ['recorded_on', today],
          ['partial', true],
        ]),
      )
    }
    const rating = request.rating as number
    front.set(
      'feedback',
      yield* withReaction(front.get('feedback'), request.person, (before) =>
        reactionOf(request.person, rating, before),
      ),
    )
    return { front, body }
  })

/** Records one Presente's Nota in a Session's Feedback: one commit, then
 * the Envio ao Trakt of what changed. */
export const addReaction = (
  request: AddReactionRequest,
): Effect.Effect<
  AddReactionResult,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const id = request.session
    const { frontmatter } = yield* readReactable(id)
    const told = yield* check(id, frontmatter, request)
    const result: AddReactionResult = {
      session: { id, file: sessionRelative(id) },
      person: request.person,
      film: request.film,
      recorded: request.rating !== 'not_seen',
    }
    if (request.rating === 'not_seen') return result
    const { today } = yield* Run
    const author = yield* authorFor(request.author ?? (yield* sessionOwner(id)))
    const sent = told ? yield* traktSent(id) : null
    yield* (yield* DataStore).transaction(
      { author, message: `reaction ${id} ${request.person}` },
      (db) =>
        Effect.gen(function* () {
          // Read again under the write: another reaction may have landed.
          const { front, body } = yield* writeReaction(request, today)
          yield* syncSession(db, id, front)
          yield* writeSession(id, front, body)
        }),
    )
    const warnings = yield* syncTraktFeedback(id, sent)
    return warnings.length > 0 ? { ...result, warnings } : result
  })

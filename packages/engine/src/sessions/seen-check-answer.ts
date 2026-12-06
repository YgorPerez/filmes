// Quem já viu? answered (#543): what a Presente marked on the Session's
// grid (`seen-check.ts`) is recorded in one commit (`recordSeenBatch`) and
// the Session is redone keeping the Mantidos, the films on the screen she
// did not mark. A Dono among the Presentes answers for any of them in the
// app; on the Link da Sessão, with no one logged in, the Presente answers
// for herself, like her Nunca mais, and the commit is signed by the
// Session's Dono. The Fora da Sessão keeps every marked film out of the
// next version, on the screen or not.

import { Effect } from 'effect'
import {
  recordSeenBatch,
  type SeenBatchResult,
  type SeenFilm,
} from '../people/seen-batch.ts'
import { resolvePerson } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Owner.ts'
import { attendingOwner } from './attending-owner.ts'
import { sessionOwner } from './feedback.ts'
import { currentVersion, sessionAttendees, shownFilms } from './file.ts'
import { authorFor, type SessionRecommendation } from './open.ts'
import { openSessionFront, recommendSession } from './redo.ts'
import { sessionRedoRequest } from './redo-request.ts'

export interface SeenCheckAnswer {
  readonly session: string
  /** Slug, name or alias of the Presente who saw them. */
  readonly person: string
  readonly films: ReadonlyArray<SeenFilm>
}

export interface SeenCheckAnswered extends SeenBatchResult {
  /** The Session redone; null when nothing she marked was new. */
  readonly redone: SessionRecommendation | null
}

/** Records the films Presente `person` marked on Session `session`'s Quem
 * já viu? and redoes it keeping the films she did not mark; no redo when
 * nothing was new and none of them is on the screen. */
export const answerSeenCheck = (answer: SeenCheckAnswer) =>
  Effect.gen(function* () {
    const { session } = answer
    const front = yield* openSessionFront(session)
    if ((yield* Owner) !== null) yield* attendingOwner(front, 'marcar')
    const { slug } = yield* resolvePerson(answer.person)
    if (!sessionAttendees(front).includes(slug))
      return yield* engineError(
        'invalid_usage',
        `${slug} não está entre os Presentes da Sessão ${session}`,
      )
    const author = yield* authorFor(yield* sessionOwner(session))
    const recorded = yield* recordSeenBatch({
      person: slug,
      films: answer.films,
      author,
    })
    const marked = new Set(answer.films.map((f) => f.film))
    const shown = shownFilms(currentVersion(front)).map((f) => f.id)
    const keep = shown.filter((id) => !marked.has(id))
    // A film on the screen she had already seen leaves too.
    if (recorded.added === 0 && keep.length === shown.length)
      return { ...recorded, redone: null } satisfies SeenCheckAnswered
    const redone = yield* recommendSession({
      ...(yield* sessionRedoRequest(session)),
      keep: [keep.join(',')],
    })
    return { ...recorded, redone } satisfies SeenCheckAnswered
  })

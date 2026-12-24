import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { authorFor } from './directory.ts'
import { sessionOwner } from './feedback.ts'
import { readSession, sessionVersions } from './file.ts'
import { retryDeck } from './redo.ts'
import {
  recordVotes,
  retryOptions,
  type CastVotesRequest,
  type CastVotes,
} from './votes.ts'

const prepareRetry = Effect.fnUntraced(function* (request: CastVotesRequest) {
  const { version, keep, ...options } = yield* retryOptions(request)
  const deck = yield* retryDeck(request.session, version, keep, options)
  return { version, deck }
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
    const retry =
      request.shared === 'retry' ? yield* prepareRetry(request) : undefined
    return yield* writer.transactionFiles(
      { author, message: `vote session ${id}` },
      (db) => recordVotes(db, request, today, owner, retry),
    )
  })

/** `castVotes` on the Session's current version (#2172): the phone and
 * the TV send each Voto the moment she taps it, on the list they show now. */
export const castVotesNow = (request: Omit<CastVotesRequest, 'version'>) =>
  Effect.flatMap(readSession(request.session), ({ frontmatter }) =>
    castVotes({ ...request, version: sessionVersions(frontmatter).length }),
  )

// The join code of an open Session from before #646, given on demand: the
// Cartaz asks for it when it shows the QR.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { sessionOwner } from './feedback.ts'
import { isOpen, readOpenSession, readSession, writeSession } from './file.ts'
import { joinCodeOf, newJoinCode } from './join-code.ts'
import { authorFor } from './open.ts'

/** The open Session's code, given one now when it has none (a Session
 * opened before #646); null for a told Session. */
export const sessionJoinCode = (id: string) =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(id)
    if (!isOpen(frontmatter)) return null
    const kept = joinCodeOf(frontmatter)
    if (kept !== null) return kept
    const store = yield* DataStore
    return yield* store.transaction(
      {
        author: yield* authorFor(yield* sessionOwner(id)),
        message: `join code for session ${id}`,
      },
      () =>
        Effect.gen(function* () {
          // Read again under the write: another request may have given it.
          const { session, front } = yield* readOpenSession(
            id,
            'não tem código',
          )
          const again = joinCodeOf(front)
          if (again !== null) return again
          const code = yield* newJoinCode
          front.set('join_code', code)
          yield* writeSession(id, front, session.body)
          return code
        }),
    )
  })

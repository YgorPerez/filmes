// The Link da Sessão (#396) in the answers of `recommend` and `billboard`:
// the Dono opens the Cartaz in the app with it, and the Presentes vote
// there (#899). The chat has no screen of its own.

import { isOpen, readSession, sessionJoinCode } from '@filmes/engine'
import { Effect } from 'effect'
import { requestOwner, type ToolContext } from './tool.ts'

/** The link, only for the Dono who opened the Session and while it is
 * open, as on the Session's page; null otherwise. */
const linkFor = (session: string, sign: ToolContext['sessionLink']) =>
  sign === undefined
    ? Effect.succeed(null)
    : Effect.gen(function* () {
        const { frontmatter } = yield* readSession(session)
        const owner = yield* requestOwner
        return isOpen(frontmatter) && frontmatter.get('owner') === owner.slug
          ? sign(session)
          : null
      }).pipe(Effect.orElseSucceed(() => null))

/** `result` with `sessionLink` and `joinCode`, the code typed on
 * `/participar` instead of the link (#646), when the caller may have
 * them. */
export const withSessionLink = <A extends object>(
  result: A,
  session: string,
  sign: ToolContext['sessionLink'],
) =>
  Effect.gen(function* () {
    const link = yield* linkFor(session, sign)
    if (link === null) return result
    const joinCode = yield* sessionJoinCode(session).pipe(
      Effect.orElseSucceed(() => null),
    )
    return {
      ...result,
      sessionLink: link,
      ...(joinCode !== null && { joinCode }),
    }
  })

// Who got an Aviso of a Session, so no one gets it twice: the kind's field
// in the Session file, `{<slug>: <date>}` (`reminded:` for the Lembrete).

import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { isMapping, type YamlValue } from '../data/yaml.ts'
import { readSessionFile, writeSession } from '../sessions/file.ts'
import { engineError } from '../runtime/EngineError.ts'
import { notificationKind } from './kinds/index.ts'

export interface MarkNotifiedRequest {
  readonly kind: string
  readonly session: string
  readonly person: string
  /** `YYYY-MM-DD`. */
  readonly date: string
}

/** The Session field of `kind`; a kind about no Session has none. */
const sessionField = (kind: string) =>
  Effect.flatMap(notificationKind(kind), ({ field }) =>
    field === null
      ? engineError('invalid_usage', `o Aviso '${kind}' não é de uma Sessão`)
      : Effect.succeed(field),
  )

/** Records that `person` got the Aviso `kind` of `session` on `date`, in
 * one commit by the engine; true when this call marked her. Marking again
 * keeps the first date and gives false: the daily sender marks before it
 * sends, so two processes never send her the same Aviso. */
export const markNotified = (request: MarkNotifiedRequest) =>
  Effect.gen(function* () {
    const field = yield* sessionField(request.kind)
    const store = yield* DataStore
    return yield* store.transaction(
      {
        author: ENGINE_AUTHOR,
        message: `${request.kind} ${request.person} in session ${request.session}`,
      },
      () =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSessionFile(request.session)
          const before = frontmatter.get(field)
          const notified = new Map<string, YamlValue>(
            isMapping(before) ? before : [],
          )
          if (notified.has(request.person)) return false
          notified.set(request.person, request.date)
          const front = new Map(frontmatter)
          front.set(field, notified)
          yield* writeSession(request.session, front, body)
          return true
        }),
    )
  })

/** Takes back the mark of `person`, when an Aviso marked for her reached
 * none of her browsers: the next day's run tries again. */
export const unmarkNotified = (request: Omit<MarkNotifiedRequest, 'date'>) =>
  Effect.gen(function* () {
    const field = yield* sessionField(request.kind)
    const store = yield* DataStore
    yield* store.transaction(
      {
        author: ENGINE_AUTHOR,
        message: `${request.kind} ${request.person} in session ${request.session} not delivered`,
      },
      () =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSessionFile(request.session)
          const before = frontmatter.get(field)
          if (!isMapping(before) || !before.has(request.person)) return
          const notified = new Map<string, YamlValue>(before)
          notified.delete(request.person)
          const front = new Map(frontmatter)
          if (notified.size === 0) front.delete(field)
          else front.set(field, notified)
          yield* writeSession(request.session, front, body)
        }),
    )
  })

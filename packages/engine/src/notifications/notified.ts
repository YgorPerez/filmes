// Who got an Aviso of a Session, so no one gets it twice: the kind's field
// in the Session file, `{<slug>: <date>}` (`reminded:` for the Lembrete).

import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { isMapping, type YamlValue } from '../data/yaml.ts'
import { readSessionFile, writeSession } from '../sessions/file.ts'
import { notificationKind } from './kinds/index.ts'

export interface MarkNotifiedRequest {
  readonly kind: string
  readonly session: string
  readonly person: string
  /** `YYYY-MM-DD`. */
  readonly date: string
}

/** Records that `person` got the Aviso `kind` of `session` on `date`, in
 * one commit by the engine. Marking again keeps the first date. */
export const markNotified = (request: MarkNotifiedRequest) =>
  Effect.gen(function* () {
    const { field } = yield* notificationKind(request.kind)
    const store = yield* DataStore
    yield* store.transaction(
      {
        author: ENGINE_AUTHOR,
        message: `${request.kind} ${request.person} in session ${request.session}`,
      },
      () =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSessionFile(request.session)
          const before = frontmatter.get(field)
          const notified = new Map<YamlValue, YamlValue>(
            isMapping(before) ? before : [],
          )
          if (notified.has(request.person)) return
          notified.set(request.person, request.date)
          const front = new Map(frontmatter)
          front.set(field, notified)
          yield* writeSession(request.session, front, body)
        }),
    )
  })

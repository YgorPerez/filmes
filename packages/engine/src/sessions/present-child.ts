// A child among the Presentes turns on the `child` Restrição by itself
// (#1116, map #1070): when the request says nothing of a child, the
// Session takes the youngest Presente who is a child (`birth_year:` on her
// file, `people/child-age.ts`) and asks `child` with her age. A request
// that sets `child` itself wins, `false` too: that is the Dono turning it
// off for the night, which the version stores and every refazer keeps.
// The MCP's `recommend`, the app's Nova Sessão and every refazer go
// through here, so the rule is the same everywhere.

import { Effect } from 'effect'
import type { YamlMapping } from '../data/yaml.ts'
import { youngestChild } from '../people/child-age.ts'
import { resolveAttendees } from '../recommendation/attendees.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { currentVersion } from './file.ts'
import type { RecommendSessionRequest } from './open.ts'
import { versionRequest } from './redo-request.ts'

/** `request` with the `child` its Presentes ask: the youngest child's age
 * when the request says nothing and, in a refazer (`front`, the Session
 * redone), its current version did not turn it off. */
export const withPresentChild = <R extends RecommendSessionRequest>(
  request: R,
  front: YamlMapping | undefined,
) =>
  Effect.gen(function* () {
    if (request.child !== undefined) return request
    const current =
      front === undefined ? undefined : versionRequest(currentVersion(front))
    if (current?.child === false) return { ...request, child: false as const }
    const names = request.attendees ?? current?.attendees ?? []
    const slugs = yield* (yield* Sqlite).read((db) =>
      resolveAttendees(db, names),
    )
    const youngest = yield* youngestChild(slugs)
    return youngest === null ? request : { ...request, child: youngest.age }
  })

/** For Editar Presentes (#371): a refazer's `child` with the group
 * `people` now. A child who comes in younger than the age asked brings
 * it down to hers; off stays off, and with nothing asked the refazer
 * takes the youngest itself (`withPresentChild`). */
export const childForGroup = (
  child: number | false | undefined,
  people: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    if (typeof child !== 'number') return child
    const youngest = yield* youngestChild(people)
    return youngest === null ? child : Math.min(child, youngest.age)
  })

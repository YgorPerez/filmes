import { Effect } from 'effect'
import type { NumberBase } from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import { agreements } from './service-agreement.ts'
import { readServiceList } from './service-list.ts'
import { readUndo } from './service-undo.ts'

/** The titles the Finder believes she has on a service, by its number: the ones
 * of its last read, the ones just sent there, and the ones an undo may take
 * back. A whole list that lacks one of them may have it out of sight. */
export const knownThere = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  base: NumberBase,
) {
  const known = new Set<string>()
  const add = (
    ids: Readonly<Record<string, string | undefined>> | undefined,
  ) => {
    const id = ids?.[base]
    if (id !== undefined) known.add(id)
  }
  for (const { via, ids } of yield* readServiceList(slug, service))
    if (via === 'account') add(ids)
  for (const { awaiting } of (yield* agreements(slug)).values()) {
    const waits = awaiting?.[service]
    if (typeof waits === 'object' && waits !== null) add(waits.ids)
  }
  for (const { title } of (yield* readUndo(slug, service))?.sent ?? [])
    add(title.ids)
  return known
})

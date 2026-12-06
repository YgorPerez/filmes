// An Aviso [notification] (map #457): what the daily sender pushes to one
// Pessoa about one Session. Each kind is a file in `kinds/`, listed in
// `kinds/index.ts`; it says which Avisos are due today and in which field
// of the Session file a sent one is remembered (`notified.ts`).

import type { Effect } from 'effect'
import { isMapping, pyStrValue, type YamlMapping } from '../data/yaml.ts'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'

/** Where tapping the Aviso leads: the Como foi page of the Session and the
 * Pessoa (`quickReaction`), Contar como foi of the Session (`tell`), or
 * the Session link with the Pessoa chosen (`sessionLink`). The sender
 * builds the URL. */
export type NotificationTarget = 'quickReaction' | 'tell' | 'sessionLink'

export interface Notification {
  readonly kind: string
  readonly session: string
  /** The Pessoa's slug. */
  readonly person: string
  readonly title: string
  readonly body: string
  readonly target: NotificationTarget
  /** One per Session and kind: a newer Aviso replaces the older one. */
  readonly tag: string
}

export interface NotificationKind {
  readonly name: string
  /** The Session field that remembers who got it, `{slug: date}`. */
  readonly field: string
  readonly due: (
    today: string,
  ) => Effect.Effect<
    ReadonlyArray<Notification>,
    EngineError | SqliteError,
    DataStore | Sqlite
  >
}

/** The slugs the Session's `field` says were notified. */
export const notifiedIn = (
  front: YamlMapping,
  field: string,
): ReadonlySet<string> => {
  const notified = front.get(field)
  return new Set(
    isMapping(notified) ? [...notified.keys()].map(pyStrValue) : [],
  )
}

// An Aviso [notification] (map #457): what the daily sender pushes to one
// Pessoa about one Session, or about one film (the Chegou, #657). Each kind
// is a file in `kinds/`, listed in `kinds/index.ts`; it says which Avisos
// are due today and in which field of the Session file a sent one is
// remembered (`notified.ts`), or remembers them itself.

import type { Effect } from 'effect'
import { isMapping, pyStrValue, type YamlMapping } from '../data/yaml.ts'
import type { GitError } from '../data/git.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'

/** Where tapping an Aviso about a Session leads: the Como foi page of the
 * Session and the Pessoa (`quickReaction`), Contar como foi of the Session
 * (`tell`), or the Session link with the Pessoa chosen (`sessionLink`); an
 * Aviso about a film leads to the film's page (`film`, the Chegou, #657).
 * The sender builds the URL. */
export type NotificationTarget =
  | 'quickReaction'
  | 'tell'
  | 'sessionLink'
  | 'film'

interface NotificationBase {
  readonly kind: string
  /** The Pessoa's slug. */
  readonly person: string
  readonly title: string
  readonly body: string
  /** One per subject and kind: a newer Aviso replaces the older one. */
  readonly tag: string
}

/** An Aviso about a Session, remembered in its file (`notified.ts`). */
export interface SessionNotification extends NotificationBase {
  readonly session: string
  readonly target: Exclude<NotificationTarget, 'film'>
}

/** An Aviso about a film, which its kind remembered when it found it due:
 * the sender marks no Session for it. */
export interface FilmNotification extends NotificationBase {
  readonly session: null
  readonly film: string
  readonly target: 'film'
}

export type Notification = SessionNotification | FilmNotification

export interface NotificationKind {
  readonly name: string
  /** The Session field that remembers who got it, `{slug: date}`; null
   * for a kind whose Avisos are about no Session. */
  readonly field: string | null
  /** The Avisos due `today`. A kind with no Session field remembers what
   * it found here, so calling it again the same day finds nothing new. */
  readonly due: (
    today: string,
  ) => Effect.Effect<
    ReadonlyArray<Notification>,
    EngineError | SqliteError | GitError,
    EngineServices | Run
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

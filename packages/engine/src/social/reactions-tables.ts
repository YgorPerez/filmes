// The Curtidas and the Comentários públicos in the derived database (#601):
// a rebuild loads them all (the step `71_hearts_comments`), the start-up
// reload too, and each write syncs its own rows.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { loadPublicComments } from './comments.ts'
import { loadHearts } from './hearts.ts'

/** `hearts` and `public_comments` from the documents, over what was there. */
export const loadHeartsComments = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.andThen(loadHearts(db), loadPublicComments(db))

/** The reload's step, in its own write. */
export const reloadHeartsComments: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadHeartsComments))

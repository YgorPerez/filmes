import { Effect } from 'effect'
import { readAccounts, writeAccounts } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { isTestedTvKind, type TestedTvKind } from './tv-kinds.ts'

// The kinds of TV on which some Casa watched a title whole (#4028, spec
// #4020): the guide says "em teste" on the others. `proven_tv_kinds` in
// users.sqlite keeps the kind and the first day, and nothing of the Casa, the
// person or the title.

/** The proven ones, for anyone. */
export const provenTvKinds = readAccounts((db): TestedTvKind[] =>
  db
    .prepare('SELECT kind FROM proven_tv_kinds ORDER BY kind')
    .all()
    .map((row) => row['kind'])
    .filter(isTestedTvKind),
)

/** Keeps the first day of a kind. Server only, for a caller that proved it is
 * a paired device. */
export const proveTvKind = Effect.fnUntraced(function* (kind: unknown) {
  if (!isTestedTvKind(kind))
    return yield* engineError('invalid_usage', 'tipo de TV desconhecido')
  // Almost every title that ends finds its kind proven, and writes nothing.
  if ((yield* provenTvKinds).includes(kind)) return { kind }
  const { today } = yield* Run
  yield* writeAccounts((db) =>
    db
      .prepare(
        'INSERT OR IGNORE INTO proven_tv_kinds (kind, proven_on) VALUES (?, ?)',
      )
      .run(kind, today),
  )
  return { kind }
})

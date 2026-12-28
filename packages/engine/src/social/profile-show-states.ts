import { Effect } from 'effect'
import { titleKindOf } from '../catalog/title-kind.ts'
import type { DataStore } from '../data/DataStore.ts'
import {
  statedShowsOf,
  type StatedShow,
} from '../episodes/show-state-actions.ts'
import { readShowStates } from '../episodes/show-states.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { visibilityFor, type ViewAs, type Viewer } from './visibility.ts'

// Pausadas and Larguei on her Perfil (#4190). They say what she watched, so they follow her Histórico there: the Perfil's
// Visibilidade, her switch "Mostrar meu Histórico no Perfil", and no show with a "só eu" Fato of hers.

/** Of `shows`, the ones with a Fato only she reads. */
const PRIVATE = `SELECT DISTINCT filme_id AS show FROM ja_vistos
  WHERE pessoa = ? AND filme_id IN (SELECT value FROM json_each(?))
    AND fato_id IN (SELECT fato_id FROM private_facts)`

const withoutPrivate = Effect.fnUntraced(function* (
  db: Connection,
  person: string,
  shows: readonly StatedShow[],
) {
  const rows = yield* db.all(
    PRIVATE,
    person,
    JSON.stringify(shows.map(({ show }) => show)),
  )
  const hers = new Set(rows.map((row) => text(row, 'show')))
  return shows.filter(({ show }) => !hers.has(show))
})

/** A show of the list; the day she said it stays with her. */
export type ProfileStatedShow = Omit<StatedShow, 'date' | 'state'>

export interface ProfileShowStates {
  /** The newest first, as `left`. */
  readonly paused: readonly ProfileStatedShow[]
  readonly left: readonly ProfileStatedShow[]
}

export interface ProfileShowStatesInput {
  /** Her slug. */
  readonly handle: string
  readonly viewer: Viewer
  /** As one of her followers (#1683). */
  readonly as?: ViewAs
}

/** The shows she paused and the ones she left, as the viewer may see them. A Perfil the viewer does not see is
 * `not_found`; the switch off is two empty lists. */
export const profileShowStates = (
  input: ProfileShowStatesInput,
): Effect.Effect<
  ProfileShowStates,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { handle, viewer, as } = input
    const rule = yield* visibilityFor(viewer, as)
    if (!rule.canSeeProfile(handle))
      return yield* engineError(
        'not_found',
        `nenhum Perfil se chama '${handle}'`,
      )
    const hers = viewer === handle && !rule.asFollower
    const { profile } = yield* readPersonBySlug(handle)
    const marks =
      hers || profile.showHistory ? yield* readShowStates(handle) : []
    const shows = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const all = yield* statedShowsOf(db, marks)
        return hers ? all : yield* withoutPrivate(db, handle, all)
      }),
    )
    const of = (wanted: StatedShow['state']) =>
      shows
        .filter(({ state }) => state === wanted)
        .map(
          ({ show, title, secondTitle, year, ...kind }): ProfileStatedShow => ({
            show,
            title,
            ...(secondTitle !== undefined && { secondTitle }),
            year,
            ...titleKindOf(kind),
          }),
        )
    return { paused: of('paused'), left: of('left') }
  })

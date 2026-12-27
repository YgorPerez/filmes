import { Effect } from 'effect'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { filmCovers, peoplePhotos } from './film-page.ts'
import { creditedName, tmdbNumberOf } from './tmdb-credits.ts'

// The image of a reason's card (#4527), by the id the reason names: the poster of a title or the face of a person.
// The card asks for it after the page is drawn, so TMDB holds nobody up. The address is open to all, so only an id
// the Catálogo has is asked of TMDB.

export interface ReasonImageRequest {
  /** A title (tt...), a person of Wikidata (Q...) or one only TMDB has
   * (tmdb-person-...). */
  readonly id: string
}

const inCatalog = (db: Connection, id: string) =>
  db.get(
    'SELECT 1 FROM filmes WHERE id = ?1 UNION ALL SELECT 1 FROM entidades WHERE id = ?1',
    id,
  )

/** The face of someone only TMDB has, whom a stored title credits. */
const creditedFace = (tmdbId: number) =>
  Effect.gen(function* () {
    const name = yield* (yield* Sqlite).read((db) =>
      creditedName(db, 'person', tmdbId),
    )
    if (name === undefined) return null
    const entry = yield* (yield* Tmdb).person({ tmdbId, credited: true })
    return entry === null || entry.adult ? null : entry.person.photo
  })

/** The image's address on TMDB; null with none, for an id out of the Catálogo
 * and while TMDB is out. */
export const reasonImage = ({
  id,
}: ReasonImageRequest): Effect.Effect<
  string | null,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const tmdbId = tmdbNumberOf('person', id)
    if (tmdbId !== undefined) return yield* creditedFace(tmdbId)
    const known = yield* (yield* Sqlite).read((db) => inCatalog(db, id))
    if (known === undefined) return null
    const found = id.startsWith('tt')
      ? yield* filmCovers({ films: [id] })
      : yield* peoplePhotos({ people: [id] })
    return found[id] ?? null
  })

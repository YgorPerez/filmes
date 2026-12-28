import { type Named, namesFor } from '../catalog/title.ts'
import { animeOf } from '../catalog/title-kind.ts'
import { Effect } from 'effect'
import { resolvePerson } from '../people/people.ts'
import {
  engineError,
  Environment,
  type EngineError,
} from '../runtime/EngineError.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { cachedRead, Owner } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  catalogFilm,
  chooseCandidates,
  type Candidate,
  type TitleKind,
} from './candidates.ts'
import { similarOrder } from './constraints/index.ts'
import { applyVetoes } from './vetoes.ts'

// The Parecidos of a title's page (#2978, map #2937 D25): the Candidatos of its kind that would pass the Parecido with
// it alone, the most similar first, as a Sessão parecida ranks them before anyone's taste counts. Who looks loses what
// a Veto of hers removes, and keeps what she saw: the page marks it.

/** How many the page shows: whole lines in 2, 3, 4, 6 and 8 columns. */
const SHOWN = 24

/** How many the list reads on to, and its filters narrow (#3841). */
const LISTED = 100

/** How many of a title's are kept while the file is the same: the page's,
 * with room for what her Vetos remove. */
const KEPT = 200

export interface SimilarTitlesRequest {
  /** The title's IMDb id. */
  readonly film: string
  /** The logged-in Pessoa's slug; without it, no Veto counts. */
  readonly viewer?: string | undefined
}

export type SimilarTitle = Pick<
  Candidate,
  'id' | 'year' | 'imdbRating' | 'kind' | 'anime'
> &
  Named

/** The ids of what is most like `film`. It measures every Candidato, so once
 * per database file (`Connection.memo`). */
const mostSimilar = (
  db: Connection,
  film: string,
  kind: TitleKind,
): Effect.Effect<ReadonlyArray<string>, SqliteError, Environment> =>
  db.memo(
    `similar-titles:${film}`,
    Effect.gen(function* () {
      const { weights } = yield* Environment
      const candidates = yield* chooseCandidates(db, weights, kind)
      const { ordered } = yield* similarOrder(db, [film], weights, candidates)
      return ordered.slice(0, KEPT)
    }),
  )

/** Every title kept as most like `film`, in the Parecido's order, without
 * what a Veto of hers removes: what each view of the tab starts from. */
export const keptSimilar = ({
  film,
  viewer,
}: SimilarTitlesRequest): Effect.Effect<
  ReadonlyArray<SimilarTitle>,
  EngineError | SqliteError,
  EngineServices
> =>
  Effect.gen(function* () {
    const attendees =
      viewer === undefined ? [] : [(yield* resolvePerson(viewer)).slug]
    const { weights } = yield* Environment
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const title = yield* catalogFilm(db, film)
        if (title === undefined)
          return yield* engineError(
            'unknown_target',
            `filme fora do Catálogo: ${film}`,
          )
        const { kind } = title
        const candidates = yield* chooseCandidates(db, weights, kind)
        const similar = new Map(
          (yield* mostSimilar(db, film, kind)).flatMap((id) => {
            const candidate = candidates.get(id)
            return candidate ? [[id, candidate] as const] : []
          }),
        )
        const { remaining } = yield* applyVetoes(
          db,
          attendees,
          similar,
          weights,
        )
        const names = yield* db.titleNames
        return [...remaining.values()].map((similar) => ({
          id: similar.id,
          ...namesFor(similar, names),
          year: similar.year,
          imdbRating: similar.imdbRating,
          kind: similar.kind,
          ...animeOf(similar),
        }))
      }),
    )
  })

/** The titles most like `film`, in the Parecido's order; none when nothing is.
 * Fails `unknown_target` on an id out of the Catálogo. */
export const similarTitles = (request: SimilarTitlesRequest) =>
  cachedRead(
    'similarTitles',
    request,
    { perViewer: true, scope: { viewer: true } },
    Effect.map(keptSimilar(request), (titles) => titles.slice(0, SHOWN)),
  )

/** The ids of the `LISTED` titles most like `film`, in the Parecido's order,
 * without what a Veto of whoever is logged in removes: the title's own list
 * in Explorar's reads (`browseCatalog`, `within`). */
export const similarList = (film: string) =>
  Effect.flatMap(Owner, (owner) =>
    cachedRead(
      'similarList',
      film,
      { perViewer: true, scope: { viewer: true } },
      Effect.map(keptSimilar({ film, viewer: owner ?? undefined }), (titles) =>
        titles.slice(0, LISTED).map(({ id }) => id),
      ),
    ),
  )

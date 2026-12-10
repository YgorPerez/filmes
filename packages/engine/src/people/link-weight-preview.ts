// The preview of an elo weight (#544, #1300): before a weight of Como o app
// escolhe is saved, the Pessoa's solo top list now and with the new weight,
// so she sees what it moves. Nothing is written; the override lives only
// in the round.

import { Effect } from 'effect'
import type { Link } from '../evidence/strength.ts'
import { DataStore } from '../data/DataStore.ts'
import {
  defaultValues,
  foldAdjustments,
  valuesOf,
} from '../recommendation/choice-settings.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { readConstraints } from '../recommendation/constraints/index.ts'
import { rank, type RecommendedFilm } from '../recommendation/recommend.ts'
import { resolvePerson } from './people.ts'

export interface LinkWeightPreviewInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly link: Link
  /** The weight she is about to choose. */
  readonly weight: number
  /** How long each list is; `PREVIEW_SIZE` by default. */
  readonly count?: number
}

/** Her solo top 10, the lists the screen shows. */
export const PREVIEW_SIZE = 10

/** A film of one of the two lists. `change` is `out` on a film of `now`
 * that is not in `after`, `in` on a film of `after` not in `now`. */
export interface LinkWeightPreviewFilm {
  readonly position: number
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly change: 'in' | 'out' | null
}

export interface LinkWeightPreview {
  readonly person: string
  readonly link: Link
  /** Her saved weight for the elo (the default when she set none). */
  readonly from: number
  readonly weight: number
  /** Her solo top `count`, as it is. */
  readonly now: ReadonlyArray<LinkWeightPreviewFilm>
  /** The same, with the new weight. */
  readonly after: ReadonlyArray<LinkWeightPreviewFilm>
}

const marked = (
  films: ReadonlyArray<RecommendedFilm>,
  other: ReadonlyArray<RecommendedFilm>,
  change: 'in' | 'out',
): LinkWeightPreviewFilm[] => {
  const ids = new Set(other.map((f) => f.id))
  return films.map((f) => ({
    position: f.position,
    id: f.id,
    title: f.title,
    year: f.year,
    change: ids.has(f.id) ? null : change,
  }))
}

/** Her solo Recomendação with and without the new weight, without saving
 * it. The Regra and the elo weight's rule are the usual ones. */
export const previewLinkWeight = (
  input: LinkWeightPreviewInput,
): Effect.Effect<
  LinkWeightPreview,
  EngineError | SqliteError,
  EngineServices | Run | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const defaults = defaultValues((yield* Environment).weights)
    const from =
      valuesOf(
        defaults,
        foldAdjustments(defaults, person.settings, person.adjustments),
      ).links[input.link] ?? 0
    const options = {
      attendees: [person.slug],
      count: input.count ?? PREVIEW_SIZE,
      // What a Sessão of hers would show: the films she saw stay out (#996).
      constraints: yield* readConstraints({ unseen: true }),
    }
    const [now, after] = yield* (yield* Sqlite).read((db) =>
      Effect.all([
        rank(db, options),
        rank(db, {
          ...options,
          linkWeight: {
            person: person.slug,
            link: input.link,
            weight: input.weight,
          },
        }),
      ]),
    )
    return {
      person: person.slug,
      link: input.link,
      from,
      weight: input.weight,
      now: marked(now.films, after.films, 'out'),
      after: marked(after.films, now.films, 'in'),
    }
  })

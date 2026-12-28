import { Effect, Schema } from 'effect'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

// The Nota da parte [part rating] (#4189): her `part-ratings/<slug>.json` on the DataStore, a list, the newest first.
//
// The anime map redraws the parts of a show each day, so a Nota keeps the Episódios its part had, by their tconsts, and
// never an id of the map. The part it is of now is the one that has more than half of them.

const PartRatingSchema = Schema.Struct({
  /** The Série de TV (tt...), the entry shown of the work. */
  show: Schema.String,
  /** The Episódios the part had (tt...), in watching order. */
  episodes: Schema.NonEmptyArray(Schema.String),
  /** 1 to 10. */
  rating: Schema.Int,
  /** The day she gave it. */
  date: Schema.String,
  /** The instant she gave it, in ms. */
  at: Schema.Finite,
  source: Schema.String,
})
export type PartRating = typeof PartRatingSchema.Type

const decode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(PartRatingSchema)),
)

const FOLDER = 'part-ratings'
export const partRatingsFile = (slug: string) => `${FOLDER}/${slug}.json`

/** The Notas of a file's text; `file` names it in an error. */
export const parsePartRatings = (
  file: string,
  text: string,
): Effect.Effect<readonly PartRating[], EngineError> =>
  Effect.mapError(decode(text), () =>
    engineError('invalid_data', `${file}: não é uma lista de Notas de partes`),
  )

/** Her Notas of parts, the newest first; none without a file. */
export const readPartRatings = (
  slug: string,
): Effect.Effect<readonly PartRating[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = partRatingsFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    return yield* parsePartRatings(yield* store.locate(path), text)
  })

/** Writes them whole; none removes the file. */
export const writePartRatings = (
  slug: string,
  ratings: readonly PartRating[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    ratings.length === 0
      ? store.remove(partRatingsFile(slug))
      : store.write(
          partRatingsFile(slug),
          `${JSON.stringify(
            ratings.toSorted((a, b) => b.at - a.at),
            null,
            2,
          )}\n`,
        ),
  )

/** The slugs that have a file. */
export const partRatingSlugs: Effect.Effect<
  readonly string[],
  EngineError,
  DataStore
> = Effect.map(
  Effect.flatMap(DataStore, (store) => store.list(FOLDER)),
  (paths) =>
    paths.flatMap((path) => /^[^/]+\/([^/]+)\.json$/.exec(path)?.[1] ?? []),
)

/** How many of the Nota's Episódios are in `episodes`, when more than half are: then it is of that part. */
const sharedWith = (
  { shownEpisode }: OtherReleases,
  episodes: readonly string[],
  rating: PartRating,
) => {
  const part = new Set(episodes.map(shownEpisode))
  const shared = rating.episodes.filter((e) => part.has(shownEpisode(e))).length
  return shared * 2 > rating.episodes.length ? shared : 0
}

export const isOfPart = (
  releases: OtherReleases,
  episodes: readonly string[],
  rating: PartRating,
) => sharedWith(releases, episodes, rating) > 0

/** Her Nota of the part with `episodes`: with several, as when the map joined two parts, the one that has more of them,
 * then the newest. */
export const ratingOfPart = (
  releases: OtherReleases,
  ratings: readonly PartRating[],
  episodes: readonly string[],
): PartRating | undefined =>
  ratings
    .map((rating) => ({
      rating,
      shared: sharedWith(releases, episodes, rating),
    }))
    .filter(({ shared }) => shared > 0)
    .toSorted((a, b) => b.shared - a.shared || b.rating.at - a.rating.at)[0]
    ?.rating

/** The mean of a show's Notas of parts, each with the weight of its Episódios, 1 to 10 with one decimal. An Episódio in
 * two of them has the newest one, so none counts twice. */
export const meanPartRating = (
  { shownEpisode }: OtherReleases,
  newestFirst: readonly PartRating[],
): number => {
  const byEpisode = new Map<string, number>()
  for (const { episodes, rating } of newestFirst.toReversed())
    for (const episode of episodes) byEpisode.set(shownEpisode(episode), rating)
  const sum = [...byEpisode.values()].reduce((total, n) => total + n, 0)
  return Math.round((sum / byEpisode.size) * 10) / 10
}

import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import {
  Tmdb,
  TMDB_ATTRIBUTION,
  type TitleVideo,
  type VideoType,
} from '../sources/Tmdb.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'

// The videos of a title besides its trailer (#3838): teasers, clips, behind the scenes and its other trailers, from the
// answer of TMDB the trailer comes from. Never saved in a Session.

export type { TitleVideo, VideoType }

export interface OtherVideosRequest {
  /** The title's Catálogo id (tt...). */
  readonly film: string
}

export interface OtherVideos {
  readonly film: string
  /** The Portuguese ones first, then the English ones, each by type. */
  readonly videos: ReadonlyArray<TitleVideo>
  /** TMDB's notice, when it has any. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

/** The title's videos without the trailer its page shows. Fails
 * `unknown_target` on an id out of the Catálogo; none without TMDB. */
export const otherVideos = ({
  film,
}: OtherVideosRequest): Effect.Effect<
  OtherVideos,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const known = yield* (yield* Sqlite).read((db) =>
      db.get('SELECT 1 FROM filmes WHERE id = ?', film),
    )
    if (known === undefined)
      return yield* engineError(
        'unknown_target',
        `${film} não está no Catálogo`,
      )
    const videos = (yield* (yield* Tmdb).videos(film)).others
    return {
      film,
      videos,
      attributions: videos.length > 0 ? [TMDB_ATTRIBUTION] : [],
    }
  })

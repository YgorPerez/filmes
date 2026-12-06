// Episodes an import brings into a Pessoa's episode history (#514): the
// Trakt export and the TV Time backups (#517). Each resolved episode becomes a
// line of her `episodes/<slug>.md` with the import's Fonte, so an episode
// seen in two imports, or marked by hand, stays one Fato. A line she
// already has keeps its date and Fonte; the import's rating replaces the
// line's only when the line has none or came from the same Fonte, so a
// rating given by hand is never overwritten.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { syncEpisodes } from './facts.ts'
import { readHistory, writeHistory, type WatchedEpisode } from './history.ts'

/** A resolved episode of an import. */
export interface ImportedEpisode {
  /** The Série de TV (tt...) and its title. */
  readonly show: string
  readonly showLabel: string
  /** The episode (tt...) and its label ("T1E2 A Maré Volta"). */
  readonly episode: string
  readonly episodeLabel: string
  /** YYYY-MM-DD; the day of the import when `undated`. */
  readonly date: string
  /** The import has no day she watched it (a TV Time Liberator episode
   * with no `watched_at`, #517): the line says `sem data`. */
  readonly undated?: boolean
  /** Her episode rating, 1 to 10. */
  readonly rating: number | null
}

interface EpisodesMerged {
  /** Episodes that came into her history. */
  readonly added: number
  /** Episode ratings the import set or changed, new episodes included. */
  readonly rated: number
}

const lineOf = (e: ImportedEpisode, source: string): WatchedEpisode => ({
  ...e,
  undated: e.undated ?? false,
  source,
})

/** Merges the episodes into her history and syncs her episode rows (and
 * her derived Notas, which a show Nota of the import may now replace). */
export const mergeImportedEpisodes = (
  db: Connection,
  slug: string,
  source: string,
  episodes: readonly ImportedEpisode[],
): Effect.Effect<EpisodesMerged, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const lines = [...(yield* readHistory(slug))]
    const at = new Map(lines.map((line, i) => [line.episode, i]))
    let added = 0
    let rated = 0
    for (const e of episodes) {
      const i = at.get(e.episode)
      if (i === undefined) {
        at.set(e.episode, lines.push(lineOf(e, source)) - 1)
        added += 1
        if (e.rating !== null) rated += 1
        continue
      }
      const line = lines[i]!
      const mayRate = line.rating === null || line.source === source
      if (e.rating === null || line.rating === e.rating || !mayRate) continue
      lines[i] = { ...line, rating: e.rating }
      rated += 1
    }
    if (added > 0 || rated > 0) yield* writeHistory(slug, lines)
    yield* syncEpisodes(db, slug)
    return { added, rated }
  })

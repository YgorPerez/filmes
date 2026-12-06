// The Fatos of the episode history in the database (#513). Each watched
// episode is a row of `episodios_vistos`; each Série de TV with one is a
// Já visto of hers (the `ja_vistos` view has a row per show, so the Já
// visto signal and `unseen` read it as any film's); and a show she did not rate
// gets a derived Nota from 3 or more rated episodes (`notas`): the median
// of her episode ratings, dated at the latest of them, with that one's
// Fonte. The derived Nota is refreshed whenever her rows change, so a Nota
// of the show itself, from any source, replaces it.

import { Effect } from 'effect'
import { factId } from '../compat/fact-id.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { historySlugs, readHistory, type WatchedEpisode } from './history.ts'

/** Rated episodes a show needs for a derived Nota. */
const DERIVED_RATING_MIN = 3

const watchedId = (slug: string, episode: string): string =>
  factId('episodios_vistos', slug, episode)

const showSeenId = (slug: string, show: string): string =>
  factId('series_vistas', slug, show)

const derivedId = (slug: string, show: string): string =>
  factId('notas_de_episodios', slug, show)

const median = (sorted: readonly number[]): number => {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** The latest of the episodes, by date then by line. */
const latest = (episodes: readonly WatchedEpisode[]): WatchedEpisode =>
  episodes.reduce((a, b) => (b.date >= a.date ? b : a))

const insertWatched = (
  db: Connection,
  slug: string,
  history: readonly WatchedEpisode[],
) =>
  Effect.forEach(
    history,
    (e) =>
      db.run(
        `INSERT OR IGNORE INTO episodios_vistos
         (fato_id, pessoa, serie_id, serie_fato_id, episodio_id, data, sem_data, fonte, nota)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        watchedId(slug, e.episode),
        slug,
        e.show,
        showSeenId(slug, e.show),
        e.episode,
        e.date,
        e.undated ? 1 : 0,
        e.source,
        e.rating,
      ),
    { discard: true },
  )

/** The derived Notas of her shows with no Nota of their own. */
const refreshDerived = (
  db: Connection,
  slug: string,
  history: readonly WatchedEpisode[],
) =>
  Effect.gen(function* () {
    yield* db.run(
      "DELETE FROM notas WHERE pessoa = ? AND fato_id LIKE 'notas_de_episodios:%'",
      slug,
    )
    const rated = history.filter((e) => e.rating !== null)
    for (const [show, episodes] of Map.groupBy(rated, (e) => e.show)) {
      if (episodes.length < DERIVED_RATING_MIN) continue
      const own = yield* db.get(
        'SELECT 1 AS found FROM notas WHERE pessoa = ? AND filme_id = ?',
        slug,
        show,
      )
      if (own !== undefined) continue
      const last = latest(episodes)
      const ratings = episodes.map((e) => e.rating!).sort((a, b) => a - b)
      yield* db.run(
        "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, ?, ?, ?, ?, 'nota')",
        derivedId(slug, show),
        slug,
        show,
        median(ratings) / 2,
        last.date,
        last.source,
      )
    }
  })

/** Replaces her episode rows with her file's, and her derived Notas. */
export const syncEpisodes = (
  db: Connection,
  slug: string,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const history = yield* readHistory(slug)
    yield* db.run('DELETE FROM episodios_vistos WHERE pessoa = ?', slug)
    yield* insertWatched(db, slug, history)
    yield* refreshDerived(db, slug, history)
  })

/** Every history file, as a rebuild or the start-up reload loads them;
 * after the Notas of the imports and the Sessions, which a derived Nota
 * yields to. */
export const loadEpisodes = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.flatMap(historySlugs, (slugs) =>
    Effect.forEach(slugs, (slug) => syncEpisodes(db, slug), { discard: true }),
  )

/** The start-up reload's step: every history, in its own write. */
export const reloadEpisodes: Effect.Effect<
  void,
  EngineError | SqliteError,
  Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadEpisodes))

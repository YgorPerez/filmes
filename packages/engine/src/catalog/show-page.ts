// What the title page (#529) adds for a Série de TV: its seasons with their
// episodes, in watching order (seasons from 1, numbered: the episodes a
// Pessoa marks up to, #520), and the viewer's place in it. Specials
// (season 0) and unnumbered episodes are left out, as in the Progresso.

import { Effect } from 'effect'
import { orderedEpisodes, type EpisodeJson } from '../episodes/actions.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** An episode as the page lists it. */
export interface PageEpisode extends EpisodeJson {
  readonly year: number | null
  /** In minutes. */
  readonly runtime: number | null
}

export interface ShowSeason {
  readonly number: number
  readonly episodes: ReadonlyArray<PageEpisode>
}

/** The viewer's place in a show. */
export interface ShowPageProgress {
  /** The episodes she watched, in watching order. */
  readonly watched: ReadonlyArray<string>
  /** "T1E2": the furthest she watched; null before the first. */
  readonly last: string | null
  /** The one after it (T1E1 before the first); null when she finished. */
  readonly next: EpisodeJson | null
}

/** The seasons of show `id`, each with its episodes. */
const seasonsOf = (
  db: Connection,
  id: string,
): Effect.Effect<ShowSeason[], SqliteError> =>
  Effect.gen(function* () {
    const episodes = yield* orderedEpisodes(db, id)
    const extra = new Map(
      (yield* db.all(
        'SELECT id, ano, duracao_min FROM episodios WHERE serie_id = ?',
        id,
      )).map((row) => [
        text(row, 'id'),
        { year: numOrNull(row, 'ano'), runtime: numOrNull(row, 'duracao_min') },
      ]),
    )
    const seasons = new Map<number, PageEpisode[]>()
    for (const episode of episodes) {
      const season = episode.season ?? 0
      seasons.set(season, [
        ...(seasons.get(season) ?? []),
        { ...episode, ...extra.get(episode.episode)! },
      ])
    }
    return [...seasons].map(([number, list]) => ({ number, episodes: list }))
  })

/** Where `person` is in show `id`. */
export const showPageProgress = (
  db: Connection,
  person: string,
  id: string,
): Effect.Effect<ShowPageProgress, SqliteError> =>
  Effect.gen(function* () {
    const seen = new Set(
      (yield* db.all(
        'SELECT episodio_id FROM episodios_vistos WHERE pessoa = ? AND serie_id = ?',
        person,
        id,
      )).map((row) => text(row, 'episodio_id')),
    )
    const episodes = yield* orderedEpisodes(db, id)
    const at = episodes.findLastIndex((e) => seen.has(e.episode))
    return {
      watched: episodes
        .filter((e) => seen.has(e.episode))
        .map((e) => e.episode),
      last: episodes[at]?.code ?? null,
      next: episodes[at + 1] ?? null,
    }
  })

/** What the page says of a title's kind: a show's last year and seasons;
 * a film has neither. */
export const titleKindPart = (
  db: Connection,
  film: { readonly id: string; readonly kind: 'film' | 'show' },
): Effect.Effect<
  {
    kind: 'film' | 'show'
    endYear: number | null
    seasons: ReadonlyArray<ShowSeason>
  },
  SqliteError
> =>
  film.kind === 'film'
    ? Effect.succeed({ kind: 'film', endYear: null, seasons: [] })
    : Effect.gen(function* () {
        const row = yield* db.get(
          'SELECT ano_fim FROM filmes WHERE id = ?',
          film.id,
        )
        return {
          kind: 'show',
          endYear: row === undefined ? null : numOrNull(row, 'ano_fim'),
          seasons: yield* seasonsOf(db, film.id),
        }
      })

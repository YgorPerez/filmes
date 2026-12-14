// Séries de TV [show] (#629, map #586): her shows in the period, apart
// from the films, which the other sections count alone. A period reads her
// episode history (#513): all time every Episódio visto, a year only those
// with a watch day in it (an episode marked "sem data" is in no year, as a
// Já visto without a day is in no calendar). An episode's time is its own
// runtime, else the show's, else it counts apart. All time, her shows are
// her Já vistos of a show (a Nota of the show alone counts); in a year,
// the shows of her episodes there. She started a show in the year of her
// first dated episode of it, and finished it on the day she watched its
// last numbered episode (specials out).

import { Effect } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import { orderedEpisodes } from '../../episodes/actions.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num, numOrNull, text } from '../../sqlite/row.ts'
import { IS_SHOW, type FilmSet } from '../film-set.ts'
import { ranking, type RankingTuning, type StatsRanking } from '../ranking.ts'
import { genres } from './genres.ts'
import { scaleRatingOf } from './ratings.ts'

export interface StatsShow {
  readonly showId: string
  readonly title: string | null
  /** Its first and last years; `endYear` null while it runs. */
  readonly year: number | null
  readonly endYear: number | null
  /** Her episodes of it in the period. */
  readonly episodes: number
  readonly minutes: number
  /** Her Nota of the show on 1 to 10; null when she gave none. */
  readonly rating: number | null
}

export interface FinishedShowStat {
  readonly showId: string
  readonly title: string | null
  /** The day she watched its last episode, `YYYY-MM-DD`. */
  readonly date: string
}

export interface StatsShows {
  /** Her shows: all time her Já vistos of a show, a year those with an
   * episode in it. */
  readonly shows: number
  /** Her Episódios vistos in the period. */
  readonly episodes: number
  /** The time of those episodes. */
  readonly minutes: number
  /** Episodes without a runtime of their own or of the show. */
  readonly withoutDuration: number
  /** Shows whose first dated episode is in the period. */
  readonly started: number
  /** Shows whose last numbered episode she watched in the period, the
   * latest first. */
  readonly finished: ReadonlyArray<FinishedShowStat>
  /** A year's 12 months; none all time. */
  readonly months: ReadonlyArray<{
    readonly month: string
    readonly episodes: number
  }>
  /** Every year with a dated episode, the oldest first, with its count:
   * all time's columns, and the year tabs. */
  readonly years: ReadonlyArray<{
    readonly year: number
    readonly episodes: number
  }>
  /** The `[stats] top` shows with the most episodes, ties by title. */
  readonly mostWatched: ReadonlyArray<StatsShow>
  readonly creators: StatsRanking
  readonly genres: StatsRanking
}

/** Her episodes, with the period's day and runtime. */
const EPISODES = `
SELECT v.serie_id, v.episodio_id, v.data, v.sem_data,
       coalesce(e.duracao_min, f.duracao_min) AS duracao
FROM episodios_vistos v
LEFT JOIN episodios e ON e.id = v.episodio_id
LEFT JOIN filmes f ON f.id = v.serie_id
WHERE v.pessoa = ?1
ORDER BY v.data, v.episodio_id
`

/** Her Já vistos of a show; `?2` is 1 for the public set. */
const SEEN_SHOWS = `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?1
  AND NOT (?2 AND fato_id IN (SELECT fato_id FROM diary_entries
    WHERE visibility = 'private' UNION ALL SELECT fato_id FROM watch_notes
    WHERE visibility = 'private'))
  AND ${IS_SHOW}`

const showsOf = (set: FilmSet) => `
SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano, f.ano_fim,
       ${scaleRatingOf(set, 'f.id')} AS nota
FROM json_each(?2) j JOIN filmes f ON f.id = j.value
`

const CREATORS = `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = 'criador'
  AND a.filme_id IN (SELECT value FROM json_each(?2))
`

interface Episode {
  readonly show: string
  readonly episode: string
  readonly date: string
  readonly undated: boolean
  readonly minutes: number | null
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  String(i + 1).padStart(2, '0'),
)

const inPeriod = (set: FilmSet) => (e: Episode) =>
  set.year === null || (!e.undated && e.date.startsWith(`${set.year}-`))

const count = <K>(keys: ReadonlyArray<K>): Map<K, number> => {
  const counts = new Map<K, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return counts
}

/** The day she watched each show's last numbered episode, when she did. */
const finishedOn = (
  db: Connection,
  shows: ReadonlyArray<string>,
  mine: ReadonlyArray<Episode>,
) =>
  Effect.map(
    Effect.forEach(shows, (show) =>
      Effect.map(orderedEpisodes(db, show), (episodes) => {
        const last = episodes.at(-1)
        const seen = mine.find(
          (e) => e.show === show && e.episode === last?.episode,
        )
        return seen === undefined ? [] : [{ show, seen }]
      }),
    ),
    (found) => found.flat(),
  )

/** Her episodes and shows of the period, kept to the set's Lista. */
const herShows = (db: Connection, set: FilmSet) =>
  Effect.gen(function* () {
    const within = set.within === null ? null : new Set(set.within)
    const kept = (show: string) => within === null || within.has(show)
    const all: ReadonlyArray<Episode> = (yield* db.all(EPISODES, set.person))
      .map((row) => ({
        show: text(row, 'serie_id'),
        episode: text(row, 'episodio_id'),
        date: text(row, 'data'),
        undated: num(row, 'sem_data') === 1,
        minutes: numOrNull(row, 'duracao'),
      }))
      .filter((e) => kept(e.show))
    const episodes = all.filter(inPeriod(set))
    const ids =
      set.year === null
        ? (yield* db.all(
            SEEN_SHOWS,
            set.person,
            set.audience === 'public' ? 1 : 0,
          ))
            .map((row) => text(row, 'filme_id'))
            .filter(kept)
        : [...new Set(episodes.map((e) => e.show))]
    return { all, episodes, ids }
  })

/** The years of her dated episodes, the oldest first, with their count. */
const yearsOf = (all: ReadonlyArray<Episode>) =>
  [
    ...count(
      all.filter((e) => !e.undated).map((e) => Number(e.date.slice(0, 4))),
    ),
  ]
    .toSorted(([a], [b]) => a - b)
    .map(([year, n]) => ({ year, episodes: n }))

/** Whether she has an episode in the period (a Nota of a show alone
 * brings no Séries tab, #1106), and the years of her episodes:
 * what the page's tabs read when it counts only the films (#1085), without
 * the rest of the section. */
export const showsPresence = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<
  { readonly any: boolean; readonly years: ReadonlyArray<number> },
  SqliteError
> =>
  Effect.map(herShows(db, set), ({ all, episodes }) => ({
    any: episodes.length > 0,
    years: yearsOf(all).map((y) => y.year),
  }))

/** The section of a set that counts no show: the page asked for the films
 * only (#1085). */
export const noShows = (set: FilmSet): StatsShows => ({
  shows: 0,
  episodes: 0,
  minutes: 0,
  withoutDuration: 0,
  started: 0,
  finished: [],
  months:
    set.year === null
      ? []
      : MONTHS.map((m) => ({ month: `${set.year}-${m}`, episodes: 0 })),
  years: [],
  mostWatched: [],
  creators: { mostWatched: [], highestRated: [] },
  genres: { mostWatched: [], highestRated: [] },
})

export const shows = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsShows, SqliteError> =>
  Effect.gen(function* () {
    const { all, episodes, ids } = yield* herShows(db, set)
    const showSet = { ...set, films: ids.toSorted(), repeats: [] }
    const perShow = count(episodes.map((e) => e.show))
    const minutesOf = (list: ReadonlyArray<Episode>) =>
      list.reduce((sum, e) => sum + (e.minutes ?? 0), 0)

    const dated = all.filter((e) => !e.undated)
    const firstDay = new Map<string, string>()
    for (const e of dated)
      if (!firstDay.has(e.show)) firstDay.set(e.show, e.date)
    const started = [...firstDay.values()].filter(
      (date) => set.year === null || date.startsWith(`${set.year}-`),
    ).length

    const finished = (yield* finishedOn(
      db,
      [...new Set(all.map((e) => e.show))],
      all,
    ))
      .filter(({ seen }) => inPeriod(set)(seen))
      .toSorted(
        (a, b) =>
          b.seen.date.localeCompare(a.seen.date) ||
          a.show.localeCompare(b.show),
      )

    const rows = yield* db.all(
      showsOf(set),
      set.person,
      JSON.stringify(showSet.films),
    )
    const info = new Map(rows.map((row) => [text(row, 'id'), row] as const))
    const titleOf = (show: string) => {
      const row = info.get(show)
      return row === undefined ? null : text(row, 'titulo')
    }
    const mostWatched = [...perShow]
      .map(([showId, n]): StatsShow => {
        const row = info.get(showId)
        const rating = row === undefined ? null : numOrNull(row, 'nota')
        return {
          showId,
          title: titleOf(showId),
          year: row === undefined ? null : numOrNull(row, 'ano'),
          endYear: row === undefined ? null : numOrNull(row, 'ano_fim'),
          episodes: n,
          minutes: minutesOf(episodes.filter((e) => e.show === showId)),
          rating: rating === null ? null : rating * 2,
        }
      })
      .toSorted(
        (a, b) =>
          b.episodes - a.episodes ||
          (a.title ?? a.showId).localeCompare(b.title ?? b.showId, 'pt-BR'),
      )
      .slice(0, tuning.top)

    const byMonth = count(episodes.map((e) => e.date.slice(5, 7)))
    return {
      shows: ids.length,
      episodes: episodes.length,
      minutes: minutesOf(episodes),
      withoutDuration: episodes.filter((e) => e.minutes === null).length,
      started,
      finished: finished.map(({ show, seen }) => ({
        showId: show,
        title: titleOf(show),
        date: seen.date,
      })),
      months:
        set.year === null
          ? []
          : MONTHS.map((m) => ({
              month: `${set.year}-${m}`,
              episodes: byMonth.get(m) ?? 0,
            })),
      years: yearsOf(all),
      mostWatched,
      creators: yield* ranking(db, showSet, CREATORS, tuning),
      genres: yield* genres(db, showSet, tuning),
    }
  })

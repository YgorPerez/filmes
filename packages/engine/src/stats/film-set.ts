// The film set of the Estatísticas (#610, map #586): the period picks the
// films and the viewings a section counts, and every section reads only
// that. All time, the films are her distinct Já vistos and the repeats
// every Reprise she has. A year (#614) is her Assistidas of that year: the
// films are the distinct ones, and every viewing after a film's first in
// the year is a repeat, so a Reprise of a film first seen before the year
// counts its runtime once there. A Lista (#631) narrows either to its films.
// The public set (#630) leaves out what only her private Diário entries
// and "só eu" app watches (#1742) give: those Assistidas, and the films only
// they make Já vistos.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { num, text } from '../sqlite/row.ts'

/** The period a stats page covers: all time or one calendar year. */
export type StatsPeriod = 'all' | { readonly year: number }

/** One Assistida of the set. */
export interface Viewing {
  readonly film: string
  /** Her watch day, `YYYY-MM-DD`. */
  readonly date: string
  /** A Reprise: the Rewatch flag or an earlier Assistida of the film. */
  readonly repeat: boolean
}

/** Who reads the set: she herself, or anyone (no private Diário entry). */
export type StatsAudience = 'self' | 'public'

export interface FilmSet {
  readonly person: string
  readonly audience: StatsAudience
  /** The year of the period; null all time. */
  readonly year: number | null
  /** Her films in the period, each once. */
  readonly films: ReadonlyArray<string>
  /** The film of each extra viewing counted in the time, once each. */
  readonly repeats: ReadonlyArray<string>
  /** Her Assistidas in the period, by day. */
  readonly viewings: ReadonlyArray<Viewing>
  /** The Lista's titles when the set was narrowed to one (#631), shows
   * included (#629); null for all of hers. */
  readonly within: ReadonlyArray<string> | null
}

/** Leaves out the Séries de TV (#507): the Estatísticas count films; a
 * Nota of a show is a Já visto too. Their own stats are #629's. A lookup
 * of each of her films by its key, not a list of every show of the
 * Catalog, which read the whole `filmes` table on each query (#1085). */
export const NOT_SHOW = `NOT EXISTS (SELECT 1 FROM filmes s
  WHERE s.id = filme_id AND s.kind = 'show')`

/** Only the Séries de TV, by the same lookup as `NOT_SHOW`. */
export const IS_SHOW = `EXISTS (SELECT 1 FROM filmes s
  WHERE s.id = filme_id AND s.kind = 'show')`

/** `?2` is 1 for the public set. */
const SEEN = `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?1
  AND NOT (?2 AND fato_id IN (SELECT fato_id FROM diary_entries
    WHERE visibility = 'private' UNION ALL SELECT fato_id FROM watch_notes
    WHERE visibility = 'private'))
  AND ${NOT_SHOW} ORDER BY filme_id`

const REPEATS = `SELECT filme_id FROM assistidas WHERE pessoa = ?1 AND reprise
  AND NOT (?2 AND privada) AND ${NOT_SHOW}
  ORDER BY data, filme_id`

/** The Assistidas of `?2`'s year (all when null); `?3` is 1 for public. */
const VIEWINGS = `SELECT filme_id, data, reprise FROM assistidas
  WHERE pessoa = ?1 AND (?2 IS NULL OR substr(data, 1, 4) = ?2)
    AND NOT (?3 AND privada) AND ${NOT_SHOW}
  ORDER BY data, filme_id`

const allViewings = (
  db: Connection,
  person: string,
  year: number | null,
  open: number,
): Effect.Effect<ReadonlyArray<Viewing>, SqliteError> =>
  Effect.map(
    db.all(VIEWINGS, person, year === null ? null : String(year), open),
    (rows) =>
      rows.map((row) => ({
        film: text(row, 'filme_id'),
        date: text(row, 'data'),
        repeat: num(row, 'reprise') === 1,
      })),
  )

/** Distinct films of the viewings, and every viewing after a film's first. */
const ofYear = (viewings: ReadonlyArray<Viewing>) => {
  const films = new Set<string>()
  const repeats: Array<string> = []
  for (const { film } of viewings)
    if (films.has(film)) repeats.push(film)
    else films.add(film)
  return { films: [...films].sort(), repeats }
}

/** Her film set for the period, as `audience` may see it. */
export const filmSet = (
  db: Connection,
  person: string,
  period: StatsPeriod,
  audience: StatsAudience = 'self',
): Effect.Effect<FilmSet, SqliteError> =>
  Effect.gen(function* () {
    const year = period === 'all' ? null : period.year
    const open = audience === 'public' ? 1 : 0
    const viewings = yield* allViewings(db, person, year, open)
    const base = { person, audience, year, viewings, within: null }
    if (year !== null) return { ...base, ...ofYear(viewings) }
    const ids = (sql: string) =>
      Effect.map(db.all(sql, person, open), (rows) =>
        rows.map((row) => text(row, 'filme_id')),
      )
    const films = yield* ids(SEEN)
    return { ...base, films, repeats: yield* ids(REPEATS) }
  })

/** The set with only `films`: a Lista's films she saw in the period, and
 * their viewings and repeats. */
export const narrowTo = (
  set: FilmSet,
  films: ReadonlyArray<string>,
): FilmSet => {
  const kept = new Set(films)
  return {
    ...set,
    within: films,
    films: set.films.filter((film) => kept.has(film)),
    repeats: set.repeats.filter((film) => kept.has(film)),
    viewings: set.viewings.filter((viewing) => kept.has(viewing.film)),
  }
}

/** `films`, bound as one parameter for `IN (SELECT value FROM
 * json_each(?))`. */
export const asJson = (films: ReadonlyArray<string>): string =>
  JSON.stringify(films)

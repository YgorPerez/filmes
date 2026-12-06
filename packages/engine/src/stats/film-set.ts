// The film set of the Estatísticas (#610, map #586): the period picks the
// films and the viewings a section counts, and every section reads only
// that. All time, the films are her distinct Já vistos and the repeats
// every Reprise she has. A year (#614) is her Assistidas of that year: the
// films are the distinct ones, and every viewing after a film's first in
// the year is a repeat, so a Reprise of a film first seen before the year
// counts its runtime once there. A Lista (#631) narrows either to its films.
// The public scope (#627) is what her Perfil shows: her private Diário
// entries (#592) are not in it, neither as a Já visto nor as a Nota.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { num, text } from '../sqlite/row.ts'

/** The period a stats page covers: all time or one calendar year. */
export type StatsPeriod = 'all' | { readonly year: number }

/** Whose eyes the set is for: hers, or anyone's on her Perfil (#627). */
export type StatsScope = 'own' | 'public'

/** The Fatos of the private Diário entries, which the public scope leaves
 * out. */
export const PRIVATE_DIARY = `SELECT fato_id FROM diary_entries
  WHERE visibility = 'private'`

/** One Assistida of the set. */
export interface Viewing {
  readonly film: string
  /** Her watch day, `YYYY-MM-DD`. */
  readonly date: string
  /** A Reprise: the Rewatch flag or an earlier Assistida of the film. */
  readonly repeat: boolean
}

export interface FilmSet {
  readonly person: string
  readonly scope: StatsScope
  /** The year of the period; null all time. */
  readonly year: number | null
  /** Her films in the period, each once. */
  readonly films: ReadonlyArray<string>
  /** The film of each extra viewing counted in the time, once each. */
  readonly repeats: ReadonlyArray<string>
  /** Her Assistidas in the period, by day. */
  readonly viewings: ReadonlyArray<Viewing>
}

const SEEN = `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?1
  ORDER BY filme_id`

const PUBLIC_SEEN = `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?1
  AND fato_id NOT IN (${PRIVATE_DIARY}) ORDER BY filme_id`

const REPEATS = `SELECT filme_id FROM assistidas WHERE pessoa = ?1 AND reprise
  ORDER BY data, filme_id`

const VIEWINGS = `SELECT filme_id, data, reprise FROM assistidas
  WHERE pessoa = ?1 AND (?2 IS NULL OR substr(data, 1, 4) = ?2)
  ORDER BY data, filme_id`

const allViewings = (
  db: Connection,
  person: string,
  year: number | null,
): Effect.Effect<ReadonlyArray<Viewing>, SqliteError> =>
  Effect.map(
    db.all(VIEWINGS, person, year === null ? null : String(year)),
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

/** Her film set for the period. The Assistidas hold no Diário entry yet
 * (#630 adds them, and keeps the private ones out of the public scope). */
export const filmSet = (
  db: Connection,
  person: string,
  period: StatsPeriod,
  scope: StatsScope = 'own',
): Effect.Effect<FilmSet, SqliteError> =>
  Effect.gen(function* () {
    const year = period === 'all' ? null : period.year
    const viewings = yield* allViewings(db, person, year)
    if (year !== null)
      return { person, scope, year, viewings, ...ofYear(viewings) }
    const ids = (sql: string) =>
      Effect.map(db.all(sql, person), (rows) =>
        rows.map((row) => text(row, 'filme_id')),
      )
    const films = yield* ids(scope === 'own' ? SEEN : PUBLIC_SEEN)
    return {
      person,
      scope,
      year,
      viewings,
      films,
      repeats: yield* ids(REPEATS),
    }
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
    films: set.films.filter((film) => kept.has(film)),
    repeats: set.repeats.filter((film) => kept.has(film)),
    viewings: set.viewings.filter((viewing) => kept.has(viewing.film)),
  }
}

/** `films`, bound as one parameter for `IN (SELECT value FROM
 * json_each(?))`. */
export const asJson = (films: ReadonlyArray<string>): string =>
  JSON.stringify(films)

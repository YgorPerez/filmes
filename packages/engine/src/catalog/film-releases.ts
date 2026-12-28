import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import {
  brCinemaDate,
  brDigitalDate,
  RELEASE_TYPES,
  Tmdb,
  TMDB_ATTRIBUTION,
  type CountryRelease,
} from '../sources/Tmdb.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import { countryOf } from './country.ts'
import { storedReleases } from './film-details.ts'

// When a film opens (#3812): in Brazil, in cinemas and on digital, and in every country by type of release. The
// dates come, the first there is, from the answer the Lançamentos cached (so both say the same day), from the extras
// `update` prefetched, or from TMDB's extras; those near today are asked again (#4133). A Série de TV has none. Never saved in a Session.

/** TMDB's types of release, by its number less one. */
const TYPES = [
  'premiere',
  'limited',
  'theatrical',
  'digital',
  'physical',
  'tv',
] as const
export type ReleaseType = (typeof TYPES)[number]

export interface FilmReleasesRequest {
  /** The film's Catálogo id (tt...). */
  readonly film: string
}

/** A release in one country, Brazil too. */
export interface FilmRelease {
  /** The country's, as `countryOf` gives it (`US`, `SUHH`). */
  readonly code: string
  /** The country's name in Portuguese. */
  readonly country: string
  readonly type: ReleaseType
  /** `YYYY-MM-DD`. */
  readonly date: string
  /** The country's own age rating ("PG-13"), of this release or else of
   * another one there; null with none. */
  readonly rating: string | null
}

export interface FilmReleases {
  readonly film: string
  /** Brazil's dates, `YYYY-MM-DD`; null for one TMDB does not have, never
   * another country's. `cinema` is the date the Lançamentos show. */
  readonly brazil: {
    readonly cinema: string | null
    readonly digital: string | null
  }
  /** Every country's, by type (premiere first), then date, then the
   * country's name. */
  readonly releases: ReadonlyArray<FilmRelease>
  /** TMDB's notice, when it has any date. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

/** The age rating of each country: its theatrical one, else the first of
 * the other types'. */
const ratingsOf = (releases: ReadonlyArray<CountryRelease>) => {
  const ratings = new Map<string, string>()
  for (const type of RELEASE_TYPES)
    for (const release of releases)
      if (
        release.type === type &&
        release.certification !== '' &&
        !ratings.has(release.country)
      )
        ratings.set(release.country, release.certification)
  return ratings
}

const everyRelease = (
  releases: ReadonlyArray<CountryRelease>,
): FilmRelease[] => {
  const ratings = ratingsOf(releases)
  // TMDB repeats a date for each festival or version, told apart by a note.
  const once = new Map<string, CountryRelease>()
  for (const release of releases) {
    const key = `${release.country} ${release.type} ${release.date}`
    if (!once.get(key)?.certification) once.set(key, release)
  }
  return [...once.values()]
    .map((release) => ({
      ...release,
      ...(countryOf(release.country) ?? {
        code: release.country,
        name: release.country,
      }),
    }))
    .toSorted(
      (a, b) =>
        a.type - b.type ||
        a.date.localeCompare(b.date) ||
        a.name.localeCompare(b.name, 'pt-BR'),
    )
    .map(({ country, code, name, type, date, certification }) => ({
      code,
      country: name,
      type: TYPES[type - 1]!,
      date,
      rating: certification || (ratings.get(country) ?? null),
    }))
}

/** When the film opens, in Brazil and in every country. Fails `unknown_target` on
 * an id out of the Catálogo; without TMDB's dates, all of it is empty. */
export const filmReleases = ({
  film,
}: FilmReleasesRequest): Effect.Effect<
  FilmReleases,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const { show, stored } = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const row = yield* db.get('SELECT kind FROM filmes WHERE id = ?', film)
        if (row === undefined)
          return yield* engineError(
            'unknown_target',
            `${film} não está no Catálogo`,
          )
        return {
          show: text(row, 'kind') === 'show',
          stored: yield* storedReleases(db, film),
        }
      }),
    )
    const tmdb = yield* Tmdb
    const releases = show
      ? []
      : yield* tmdb.currentReleases(
          film,
          (yield* tmdb.cachedReleases(film)) ??
            stored ??
            (yield* tmdb.extras(film))?.releases ??
            [],
        )
    return {
      film,
      brazil: {
        cinema: brCinemaDate(releases),
        digital: brDigitalDate(releases),
      },
      releases: everyRelease(releases),
      attributions: releases.length > 0 ? [TMDB_ATTRIBUTION] : [],
    }
  })

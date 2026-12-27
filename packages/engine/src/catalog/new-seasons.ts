import { Effect } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import type { Today } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import {
  field,
  jsonText,
  list,
  ON_DEMAND_CONCURRENCY,
} from '../sources/Source.ts'
import { posterUrl, Tmdb } from '../sources/Tmdb.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  readApart,
  showFields,
  type ShowPremiere,
  type Window,
} from './show-premieres.ts'

// The new seasons among the Lançamentos (#4085, spec #4076): from the second on, one that opens in their window. Those
// of the shows on a service in Brazil, or among the most popular, are for everyone, and are read with the window. Those
// of the shows a Pessoa follows are hers alone (`followedSeasons`), and never join what is shared. What TMDB says of a
// show is kept by show, so two who follow it ask once.

/** A season of a show about to open or just out. The title, the genres and
 * the popularity are the show's; the date is the season's. */
export interface NewSeason extends ShowPremiere {
  /** 2 and up. */
  readonly season: number
}

/** How many shows a page may ask TMDB about for one Pessoa, up to three
 * questions each; the rest wait for the next read. */
const ASKED_BY_A_READ = 20
/** The same for the daily read, for the shows of everyone. */
const ASKED_BY_THE_DAY = 500

/** The season of `sheet` (`Tmdb.showSeasons`) a list says of it: the last to
 * open until `today`, else the next one. */
const seasonOf = (sheet: unknown, { from, to }: Window, today: string) => {
  const opens = list(field(sheet, 'seasons'))
    .map((row) => ({
      season: Number(field(row, 'season_number')),
      date: jsonText(field(row, 'air_date')),
      poster: posterUrl(field(row, 'poster_path')),
    }))
    .filter(({ season, date }) => season > 1 && date >= from && date <= to)
    .toSorted((a, b) => a.season - b.season)
  return (
    opens.findLast(({ date }) => date <= today) ??
    opens.find(({ date }) => date > today)
  )
}

/** The new season `sheet` tells of, before who offers it. */
const newSeasonOf = (
  sheet: unknown,
  window: Window,
  today: string,
): Omit<NewSeason, 'offers'> | undefined => {
  const season = seasonOf(sheet, window, today)
  const show = showFields({
    ...(sheet as object),
    // A sheet names its genres, where a list only numbers them.
    genre_ids: list(field(sheet, 'genres')).map((genre) => field(genre, 'id')),
  })
  if (season === undefined || show === undefined) return undefined
  return {
    ...show,
    ...season,
    poster: season.poster ?? show.poster,
    tconst: jsonText(field(field(sheet, 'external_ids'), 'imdb_id')) || null,
  }
}

const withOffers = (season: Omit<NewSeason, 'offers'>, asks: boolean) =>
  Effect.gen(function* () {
    const offers = asks
      ? yield* (yield* Tmdb).premiereWatchProviders(season.tmdbId)
      : null
    return { ...season, offers }
  })

const readNewSeasons = (window: Window) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const { today } = yield* Run
    const { popular } = (yield* Environment).weights.show_premieres
    // Whether each show is on a service in Brazil.
    const shows = new Map<number, boolean>()
    for (const which of ['on-service', { popular }] as const)
      for (const show of list(yield* tmdb.airingShows(window, which))) {
        const id = field(show, 'id')
        // One that opened in the window is a premiere.
        if (
          Number.isSafeInteger(id) &&
          !shows.has(Number(id)) &&
          jsonText(field(show, 'first_air_date')) < window.from
        )
          shows.set(Number(id), which === 'on-service')
      }
    const seasons = yield* Effect.forEach(
      shows,
      ([id, onService]) =>
        Effect.gen(function* () {
          const season = newSeasonOf(yield* tmdb.showSeasons(id), window, today)
          return season && (yield* withOffers(season, onService))
        }),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return seasons.filter((season) => season !== undefined)
  })

/** The new seasons of `window` that everyone gets, by the rule of the show
 * premieres. */
export const newSeasons = (
  window: Window,
): Effect.Effect<
  ReadonlyArray<NewSeason>,
  never,
  Tmdb | Environment | Today | Run
> => readApart('tmdb-seasons', 'the new seasons', readNewSeasons(window))

/** The shows someone follows: in progress, finished or on her Watchlist, the
 * latest she touched first; `person` null, of everyone. The entry shown
 * stands for a work the IMDb lists twice. */
const followedShows = (person: string | null) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT m.filme_id, max(m.data) AS day FROM (
             SELECT pessoa, filme_id, data FROM ja_vistos
             UNION ALL
             SELECT pessoa, filme_id, data FROM watchlist
           ) m JOIN filmes f ON f.id = m.filme_id AND f.kind = 'show'
           WHERE ?1 IS NULL OR m.pessoa = ?1
           GROUP BY m.filme_id ORDER BY day DESC, m.filme_id`,
          person,
        ),
        (rows) => {
          const { shown } = db.releases()
          return [...new Set(rows.map((row) => shown(text(row, 'filme_id'))))]
        },
      ),
    ),
  )

/** The new seasons of `shows` whose answers the cache has, and the shows it
 * lacks one of: the id, the seasons, or who offers a new one. */
const keptSeasons = (shows: ReadonlyArray<string>, window: Window) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const { today } = yield* Run
    const sheets = yield* tmdb.cachedShowSeasons(shows)
    const seasons = shows.flatMap((tconst) => {
      const season = newSeasonOf(sheets.get(tconst), window, today)
      return season === undefined ? [] : [{ ...season, tconst }]
    })
    const offered = yield* tmdb.cachedOffers(
      seasons.map((season) => season.tmdbId),
    )
    const unoffered = new Set(
      seasons
        .filter((season) => !offered.has(season.tmdbId))
        .map((season) => season.tconst),
    )
    return {
      kept: seasons.filter((season) => !unoffered.has(season.tconst)),
      missing: shows.filter(
        (tconst) => !sheets.has(tconst) || unoffered.has(tconst),
      ),
    }
  })

const askSeason = (tconst: string, window: Window) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const sheet = yield* (yield* Tmdb).showSeasonsOf(tconst)
    const season = newSeasonOf(sheet, window, today)
    return season && (yield* withOffers({ ...season, tconst }, true))
  })

/** The new seasons of `window` of the shows she follows, for her alone: the
 * caller keeps them by viewer. A read asks TMDB about `ASKED_BY_A_READ` shows
 * at most, and one that left some out is not kept. */
export const followedSeasons = (
  person: string,
  window: Window,
): Effect.Effect<
  ReadonlyArray<NewSeason>,
  never,
  Sqlite | Tmdb | Environment | Today | Run
> =>
  Effect.gen(function* () {
    const outer = yield* Run
    return yield* readApart(
      'tmdb-followed-seasons',
      'the seasons of the shows someone follows',
      Effect.gen(function* () {
        const { kept, missing } = yield* keptSeasons(
          yield* followedShows(person),
          window,
        )
        if (missing.length > ASKED_BY_A_READ)
          yield* outer.disableSource('tmdb-followed-seasons-left')
        const asked = yield* Effect.forEach(
          missing.slice(0, ASKED_BY_A_READ),
          (tconst) => askSeason(tconst, window),
          { concurrency: ON_DEMAND_CONCURRENCY },
        )
        return [
          ...(yield* Effect.forEach(kept, (season) =>
            withOffers(season, true),
          )),
          ...asked.filter((season) => season !== undefined),
        ]
      }),
    )
  })

/** Asks TMDB ahead about the shows anyone follows whose answer is missing or
 * a week old, so a page seldom does. */
export const refreshFollowedSeasons = (window: Window) =>
  readApart(
    'tmdb-followed-seasons',
    'the seasons of the shows people follow',
    Effect.gen(function* () {
      const { missing } = yield* keptSeasons(yield* followedShows(null), window)
      return yield* Effect.forEach(
        missing.slice(0, ASKED_BY_THE_DAY),
        (tconst) => askSeason(tconst, window),
        { concurrency: ON_DEMAND_CONCURRENCY },
      )
    }),
  )

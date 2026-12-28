import { Effect } from 'effect'
import type { Environment } from '../runtime/EngineError.ts'
import type { Today } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { BACKGROUND_CONCURRENCY } from '../runtime/BackgroundReads.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { posterUrl, Tmdb, type Window } from '../sources/Tmdb.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import {
  apart,
  readApart,
  relevantShows,
  showFields,
  type ShowPremiere,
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

/** How many shows one read for a Pessoa asks TMDB about, up to three questions
 * each; the rest wait for the next. */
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
    // One that opened in the window is a premiere.
    const shows = [...(yield* relevantShows(tmdb.airingShows, window))].filter(
      ([, { show }]) => jsonText(field(show, 'first_air_date')) < window.from,
    )
    const seasons = yield* Effect.forEach(
      shows,
      ([id, { onService }]) =>
        Effect.gen(function* () {
          const season = newSeasonOf(yield* tmdb.showSeasons(id), window, today)
          return season && (yield* withOffers(season, onService))
        }),
      { concurrency: BACKGROUND_CONCURRENCY },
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
export const followedShows = (person: string | null) =>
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

/** What of the new seasons of the shows she follows is known without asking
 * TMDB, for her alone: the caller keeps them by viewer. `missing` are the shows
 * nothing is known of yet, the latest she touched first. */
export const followedSeasons = (person: string, window: Window) =>
  Effect.gen(function* () {
    const { kept, missing } = yield* keptSeasons(
      yield* followedShows(person),
      window,
    )
    const seasons = yield* Effect.forEach(kept, (season) =>
      withOffers(season, true),
    )
    return { seasons, missing }
  })

const askSeasons = (shows: ReadonlyArray<string>, window: Window) =>
  Effect.forEach(shows, (tconst) => askSeason(tconst, window), {
    concurrency: BACKGROUND_CONCURRENCY,
    discard: true,
  })

/** Asks TMDB about the first of `shows`, so the next read of
 * `followedSeasons` has them. */
export const askFollowedSeasons = (
  shows: ReadonlyArray<string>,
  window: Window,
) =>
  apart(
    'the seasons of the shows someone follows',
    askSeasons(shows.slice(0, ASKED_BY_A_READ), window),
  ).pipe(
    Effect.map(({ failure }) => ({
      value: undefined,
      complete: failure === undefined,
    })),
  )

/** Asks TMDB ahead about the shows anyone follows whose answer is missing or
 * a week old. False when it did not answer about all of them. */
export const refreshFollowedSeasons = (window: Window) =>
  apart(
    'the seasons of the shows people follow',
    Effect.gen(function* () {
      const { missing } = yield* keptSeasons(yield* followedShows(null), window)
      yield* askSeasons(missing.slice(0, ASKED_BY_THE_DAY), window)
    }),
  ).pipe(Effect.map(({ failure }) => failure === undefined))

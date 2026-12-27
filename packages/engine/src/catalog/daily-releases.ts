import { Clock, Effect, Layer } from 'effect'
import { delayToHour, sleepWithoutHolding } from '../data/transfer.ts'
import { Environment } from '../runtime/EngineError.ts'
import { addDays } from '../compat/days.ts'
import { broadcasts } from '../sources/simkl-calendar.ts'
import { Run } from '../runtime/Run.ts'
import { refreshAddedEpisodes } from './added-episodes.ts'
import { refreshAgeRatings } from './additions.ts'
import { refreshFollowedSeasons } from './new-seasons.ts'
import { refreshWindow, releaseWindow } from './release-window.ts'

// The daily read of the Lançamentos (#4082): a title joins the Catálogo when the list is read, so the app reads it
// once a day by itself, whether or not someone opens it. It then asks for the added shows' Episódios and their IMDb ids
// (#4083), for the Brazilian rating of the added titles that joined with none, and about the new seasons of the shows
// people follow (#4085), so that their pages find the answers kept.
//
// A deploy ends the process that was waiting for the hour, and each push is one. So a new process also reads, a while
// after it starts: what the last one already read that day is kept, and is not asked again.

/** The hour of the read, in São Paulo: before the nightly backup, which then
 * has what joined. */
const READ_HOUR = 3
const RETRY_MS = 60 * 60 * 1000
/** After the warm-up, which the deploy waits for, and its swap. */
const AFTER_START_MS = 5 * 60 * 1000

/** Reads the Lançamentos of the day, for everyone and for each who follows a
 * show, and waits for it: no page does. False when a source did not answer. */
export const refreshReleases = Effect.gen(function* () {
  const whole = yield* refreshWindow
  const { today } = yield* Run
  return (yield* refreshFollowedSeasons(releaseWindow(today))) && whole
})

const readAll = Effect.gen(function* () {
  const listed = yield* refreshReleases
  // Progress can see upcoming broadcasts before anyone opens the calendar.
  const { today } = yield* Run
  yield* broadcasts(addDays(today, -1), addDays(today, 33)).pipe(
    Effect.provide(Run.layer, { local: true }),
  )
  const rated = yield* refreshAgeRatings
  return (yield* refreshAddedEpisodes()) && listed && rated
}).pipe(
  // A new one each day, with that day's Hoje and no source off.
  Effect.provide(Run.layer, { local: true }),
  Effect.catchCause((cause) =>
    Effect.as(
      Effect.logError('Lançamentos: the daily read failed', cause),
      false,
    ),
  ),
)

const schedule = Effect.gen(function* () {
  let wait = AFTER_START_MS
  while (true) {
    const untilHour = delayToHour(yield* Clock.currentTimeMillis, READ_HOUR)
    yield* sleepWithoutHolding(Math.min(wait, untilHour))
    wait = (yield* readAll) ? Infinity : RETRY_MS
  }
})

/** The daily read of the process, with a TMDB key; nothing otherwise. */
export const dailyReleasesLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys['FILMES_TMDB_CHAVE'] !== undefined)
      yield* Effect.forkScoped(schedule)
  }),
)

import { Clock, Effect, Layer } from 'effect'
import { delayToHour, sleepWithoutHolding } from '../data/transfer.ts'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { refreshAddedEpisodes } from './added-episodes.ts'
import { releases, releaseWindow } from './availability.ts'
import { refreshFollowedSeasons } from './new-seasons.ts'

// The daily read of the Lançamentos (#4082): a title joins the Catálogo when the list is read, so the app reads it
// once a day by itself, whether or not someone opens it. It then asks for the added shows' Episódios and their IMDb ids
// (#4083), and about the new seasons of the shows people follow (#4085), so that their pages find the answers kept.

/** The hour of the read, in São Paulo: before the nightly backup, which then
 * has what joined. */
const READ_HOUR = 3
const RETRY_MS = 60 * 60 * 1000

/** Reads the list; false when a source did not answer. */
const readReleases = Effect.gen(function* () {
  yield* releases({})
  yield* refreshFollowedSeasons(releaseWindow((yield* Run).today))
  return (yield* (yield* Run).failedSources) === 0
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

const readAll = Effect.gen(function* () {
  const listed = yield* readReleases
  return (yield* refreshAddedEpisodes()) && listed
})

const schedule = Effect.gen(function* () {
  let read = true
  while (true) {
    const now = yield* Clock.currentTimeMillis
    yield* sleepWithoutHolding(read ? delayToHour(now, READ_HOUR) : RETRY_MS)
    read = yield* readAll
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

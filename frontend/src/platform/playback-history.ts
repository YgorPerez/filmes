// The anonymous history (#2576, map #2567) as the playback routes use it: the
// standing a resolver ranks by, and the report of one attempt. Server only.
import {
  aggregates,
  playbackContextOf,
  playbackOutcomeOf,
  type PlaybackRoute,
} from '../../server/playback-aggregates'

/** How each provider played on devices and networks like the one asking; a
 * client that does not say its own is neutral. */
export function playbackHistory(value: unknown) {
  const context = playbackContextOf(value)
  return (
    context && ((route: PlaybackRoute) => aggregates.standing(context, route))
  )
}

/** Keeps the coarse counts of a client's report of how a source played, and
 * nothing more; false when the body is no report. */
export function recordOutcome(body: unknown) {
  const outcome = playbackOutcomeOf(body)
  if (outcome) aggregates.record(outcome)
  return Boolean(outcome)
}

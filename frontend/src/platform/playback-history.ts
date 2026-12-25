// The anonymous history (#2576, map #2567) as the playback routes use it: the
// standing a resolver ranks by, and the report of one attempt. Server only.
import {
  aggregates,
  failureLine,
  playbackContextOf,
  playbackOutcomeOf,
  type PlaybackRoute,
} from '../../server/playback-aggregates'
import { recordPlay } from '../../server/playback-stages'

/** How each provider played on devices and networks like the one asking; a
 * client that does not say its own is neutral. */
export function playbackHistory(value: unknown) {
  const context = playbackContextOf(value)
  return (
    context && ((route: PlaybackRoute) => aggregates.standing(context, route))
  )
}

/** Keeps the coarse counts of a client's report of how a source played, or of
 * how long a play took to start (#3236), and nothing more, with why a source failed in the log; false when the body
 * is no report. */
export function recordOutcome(body: unknown) {
  if (recordPlay(body)) return true
  const outcome = playbackOutcomeOf(body)
  if (outcome) aggregates.record(outcome)
  const failure = outcome && failureLine(outcome)
  if (failure) console.warn(failure)
  return Boolean(outcome)
}

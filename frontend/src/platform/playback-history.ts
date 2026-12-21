// The anonymous history (#2576, map #2567) as the playback routes use it: the
// standing a resolver ranks by, and the report of one attempt. Server only.
import {
  aggregates,
  playbackContextOf,
  playbackOutcomeOf,
  type PlaybackRoute,
} from '../../server/playback-aggregates'
import { invalid } from './app-reply'

/** How each provider played on devices and networks like the one asking; a
 * client that does not say its own is neutral. */
export function playbackHistory(value: unknown) {
  const context = playbackContextOf(value)
  return (
    context && ((route: PlaybackRoute) => aggregates.standing(context, route))
  )
}

/** A client's report of how a source played: only the coarse counts are
 * kept. */
export function recordOutcome(body: unknown) {
  const outcome = playbackOutcomeOf(body)
  if (!outcome) return invalid()
  aggregates.record(outcome)
  return new Response(null, { status: 204 })
}

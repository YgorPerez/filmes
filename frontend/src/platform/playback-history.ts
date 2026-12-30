// The anonymous history (#2576, map #2567) as the playback routes use it: the
// standing a resolver ranks by, and the report of one attempt. Server only.
import {
  aggregates,
  failureLine,
  playbackContextOf,
  playbackOutcomeOf,
  type PlaybackRoute,
} from '../../server/playback-aggregates'
import { recordDelivery } from '../../server/delivery-history'
import { recordConversion } from '../../server/conversion-counts'
import { recordPlay } from '../../server/playback-stages'
import { TV_REASONS, TV_TROUBLES, type TvTrouble } from '#/content/tv-trouble'

/** How each provider played on devices and networks like the one asking; a
 * client that does not say its own is neutral. */
export function playbackHistory(value: unknown) {
  const context = playbackContextOf(value)
  return (
    context && ((route: PlaybackRoute) => aggregates.standing(context, route))
  )
}

const isListed = (list: readonly string[], value: unknown): value is string =>
  typeof value === 'string' && list.includes(value)

/** The line for what went wrong on the page of a TV; none when `body` is
 * another report, or says what is on no list. */
function troubleLine(body: unknown) {
  const { trouble, reason, status } = (body ?? {}) as Partial<TvTrouble>
  if (!isListed(TV_TROUBLES, trouble)) return undefined
  const isStatus = Number.isInteger(status) && status! >= 100 && status! <= 599
  const why = isListed(TV_REASONS, reason) ? reason : 'other'
  return `TV page: ${trouble} ${isStatus ? status : why}`
}

/** Keeps the coarse counts of a client's report of how a source played, or of
 * how long a play took to start (#3236), and nothing more, with why a source failed in the log; false when the body
 * is no report. */
export function recordOutcome(body: unknown) {
  if (
    typeof body === 'object' &&
    body &&
    'deliveryAttempt' in body &&
    'deliveryResult' in body
  )
    return recordDelivery(
      body.deliveryAttempt,
      body.deliveryResult,
      'deliveryPath' in body ? body.deliveryPath : undefined,
      'deliveryRate' in body ? body.deliveryRate : undefined,
    )
  const trouble = troubleLine(body)
  if (trouble) {
    console.warn(trouble)
    return true
  }
  if (recordPlay(body) || recordConversion(body)) return true
  const outcome = playbackOutcomeOf(body)
  if (outcome) aggregates.record(outcome)
  const failure = outcome && failureLine(outcome)
  if (failure) console.warn(failure)
  return Boolean(outcome)
}

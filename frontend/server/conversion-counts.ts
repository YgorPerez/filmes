// How long the converter takes to give the first film of a file on a TV
// (#4758), for the server's anonymous counts (`playback-stages.ts`). Only words
// of fixed lists and a band of time leave this file: never a title, a file, a
// link or who watches.
import { CONVERSION_ENDS, type TvConversion } from '#/content/tv-conversion'
import { object } from '#/platform/is-object'
import { keepConversion } from './playback-stages'

/** In seconds. */
const BANDS = [2, 4, 8, 12, 16, 20]
/** What the page gives a conversion, and gives it after one that failed. */
const WAITS = [20, 8]

/** Counts a TV's report of one conversion; false when the body is none. */
export function recordConversion(body: unknown) {
  if (!object(body) || !object(body.conversion)) return false
  const said = body.conversion as Partial<TvConversion>
  const { mode, ended, ms, wait = 0, waiting } = said
  if (mode !== 'cast' && mode !== 'browser') return false
  if (!ended || !CONVERSION_ENDS.includes(ended)) return false
  if (typeof ms !== 'number' || !(ms >= 0) || typeof waiting !== 'boolean')
    return false
  if (!WAITS.includes(wait)) return false
  // A timer ends a little late: giving up belongs to the band of its limit.
  const upTo = BANDS.find((band) => ms <= band * 1000 || band === wait)!
  const copy = waiting ? 'waiting' : 'none'
  keepConversion({ mode, copy, wait, ended, upTo })
  return true
}

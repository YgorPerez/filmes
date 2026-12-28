// How long the converter takes to give the first film of a file on a TV
// (#4758), for the server's anonymous counts (`playback-stages.ts`). Only words
// of fixed lists and a band of time leave this file: never a title, a file, a
// link or who watches.
import { CONVERSION_ENDS, type TvConversion } from '#/content/tv-conversion'
import { object } from '#/platform/is-object'
import { keepConversion } from './playback-stages'

/** In seconds. The page gives up at 20, the last band. */
const BANDS = [2, 4, 8, 12, 16, 20]

/** Counts a TV's report of one conversion; false when the body is none. */
export function recordConversion(body: unknown) {
  if (!object(body) || !object(body.conversion)) return false
  const { mode, ended, ms, waiting } = body.conversion as Partial<TvConversion>
  if (mode !== 'cast' && mode !== 'browser') return false
  if (!ended || !CONVERSION_ENDS.includes(ended)) return false
  if (typeof ms !== 'number' || !(ms >= 0) || typeof waiting !== 'boolean')
    return false
  const upTo = BANDS.find((band) => ms <= band * 1000) ?? BANDS.at(-1)!
  keepConversion({ mode, copy: waiting ? 'waiting' : 'none', ended, upTo })
  return true
}

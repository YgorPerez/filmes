/** How the wait for the first film of a converted file ended, on the page of a
 * TV or on a Chromecast (#4758). `silent`: nothing usable came within the wait,
 * which includes a refusal that would have come later. `replaced`: another file
 * played before it. */
export const CONVERSION_ENDS = [
  'answered',
  'silent',
  'refused',
  'failed',
  'replaced',
  'left',
] as const

export type TvConversion = {
  mode: 'cast' | 'browser'
  ended: (typeof CONVERSION_ENDS)[number]
  /** From the first request to its first film, or to its end. */
  ms: number
  /** The seconds it was given: fewer after a file that gave nothing (#4173). */
  wait: number
  /** Whether the converter could already give another copy, in the same voice. */
  waiting: boolean
}

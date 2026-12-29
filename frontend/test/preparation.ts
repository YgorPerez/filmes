/** How far a debrid is with a file it was asked to download: in its queue, at a
 * percentage, there, at a standstill, given up on, or taken out of the account
 * by the Casa. */
export type Preparation =
  | 'queued'
  | 'ready'
  | 'stopped'
  | 'refused'
  | 'cancelled'
  | number

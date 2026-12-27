import type { TvTrouble } from '#/content/tv-trouble'
import type { Asking } from './site'

/** Tells the server's log what went wrong while a title plays, since nobody
 * reads the console of a TV: the kind and why, once each, and nothing of the
 * title. */
export function troubles(ask: Asking) {
  const told = new Set<string>()
  return (
    trouble: TvTrouble['trouble'],
    why: Omit<TvTrouble, 'trouble'> = {},
  ) => {
    const said = `${trouble} ${why.status ?? why.reason ?? ''}`
    console.warn('TV page:', said)
    if (told.has(said)) return
    told.add(said)
    void ask('desfecho', { trouble, ...why })
  }
}
export type Troubles = ReturnType<typeof troubles>

import type { TvTrouble } from '#/content/tv-trouble'
import { type Answer, answered, type Asking } from './site'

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
    if (told.has(said)) return
    told.add(said)
    void ask('desfecho', { trouble, ...why })
  }
}
export type Troubles = ReturnType<typeof troubles>

/** A failed request reports only its status, that no reply came, or that none
 * came in its time. */
export function requestFailure(answer: Answer) {
  const said = answered(answer)
  if (typeof said === 'number') return { status: said }
  return { reason: said === 'late' ? said : 'no_answer' }
}

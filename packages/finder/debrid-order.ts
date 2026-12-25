// The order of the Casa's debrid keys (#3447, #3449), on every client: a key
// one place up or down, the service the form starts at, and where the TV's
// remote stands after each change.
import type { DebridService } from './administration'

type Services = readonly DebridService[]

/** `services` with one of them a place up or down. */
export function movedDebrid(
  services: Services,
  service: DebridService,
  way: 'up' | 'down',
): DebridService[] {
  const to = services.indexOf(service) + (way === 'up' ? -1 : 1)
  const others = services.filter((one) => one !== service)
  return [...others.slice(0, to), service, ...others.slice(to)]
}

/** The service the form starts at: one whose key was refused, to paste it
 * again, or else the first the Casa does not have yet. */
export const debridToFill = (
  all: Services,
  saved: Services,
  refused: Services,
): DebridService =>
  refused[0] ?? all.find((service) => !saved.includes(service)) ?? 'real-debrid'

/** What she last did to a key. */
export type DebridStep =
  | { did: 'up' | 'down'; service: DebridService }
  | { did: 'remove'; service: DebridService; index: number }

type Spot = { index: number; on: DebridStep['did'] }

/** Where the remote stands after `step`, once `services` is the order the
 * server answered: with the key she moved, or on the one that took a removed
 * key's place. The button she pressed may be gone, and Android would send the
 * focus to the top of the page. */
export function debridFocus(
  step: DebridStep | undefined,
  services: Services,
): Spot | 'form' | undefined {
  if (!step) return undefined
  const at = services.indexOf(step.service)
  const last = services.length - 1
  if (step.did === 'remove') {
    if (at !== -1) return undefined
    return last < 0
      ? 'form'
      : { index: Math.min(step.index, last), on: 'remove' }
  }
  if (at === -1) return undefined
  if (at === 0) return { index: at, on: 'down' }
  return { index: at, on: at === last ? 'up' : step.did }
}

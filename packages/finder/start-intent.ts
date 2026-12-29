// When she asked for a film whose player is not there yet (#4326): on another
// page, whose load is part of her wait, or in another card of this one. It
// says when, and of which title, only to the player that opens it, and only in
// this tab. Every page loads this one, so it needs only its guard: a tap plays
// whatever happens here.
import { measure } from './playback-start-guard.ts'
import type { StartTrigger } from './playback-start.ts'

/** Milliseconds of a clock that outlives a page load, and that a TV setting
 * its own does not move. */
const ORIGIN = Date.now() - performance.now()
export const startClock = () =>
  measure(() => ORIGIN + performance.now()) ?? Date.now()

const KEY = 'finder:start'
/** A page that takes longer was not opened by that tap. */
const FRESH_MS = 60_000

/** `page`: the path of the page a link opens, which names no film. */
type Title = { page?: string; episode?: string }
type Noted = Title & { at: number; trigger?: StartTrigger }
let noted: Noted | undefined

function storage() {
  try {
    return globalThis.sessionStorage
  } catch {
    // Closed to this page: a tap that opens another one is not known there.
    return undefined
  }
}
function keep(value?: Noted) {
  noted = value
  try {
    if (value) storage()?.setItem(KEY, JSON.stringify(value))
    else storage()?.removeItem(KEY)
  } catch {
    // Full, as above.
  }
}

/** The moment of the tap under way: a busy page hears it late. */
export function tapTime() {
  const now = startClock()
  const age = measure(() => {
    const event = globalThis.window?.event
    return event?.type === 'click' ? performance.now() - event.timeStamp : 0
  })
  return age !== undefined && age > 0 && age < FRESH_MS ? now - age : now
}

export function noteStart(title: Title, trigger?: StartTrigger) {
  keep({ ...title, trigger, at: tapTime() })
}
export const forgetStart = () => keep()

/** What another page of this tab kept. */
function written(): Noted | null {
  try {
    return JSON.parse(storage()?.getItem(KEY) ?? 'null') as Noted | null
  } catch {
    // Not what was written here.
    return null
  }
}

/** The tap that asked for `opened` on this page, once. */
export const takeStart = (opened?: string) => measure(() => taken(opened))
function taken(opened?: string): Omit<Noted, keyof Title> | undefined {
  const kept = noted ?? written()
  keep()
  if (!kept || typeof kept.at !== 'number') return undefined
  const { page, episode, at, trigger } = kept
  const other =
    (page !== undefined && page !== location.pathname) ||
    (episode !== undefined && episode !== opened)
  const age = startClock() - at
  if (other || age < 0 || age > FRESH_MS) return undefined
  return { at, trigger }
}

// Whether the debrid's converter works now, known once for every Casa
// (#4917). A page alone took some 20 seconds a file to find it out. Kept in
// memory, and it says nothing of who asked, nor of what plays: a restart only
// checks again.
//
// What one file did goes elsewhere: #4918 keeps the files the converter failed
// beside this, from the same `converterEnded`.
import type { ConverterVerdict, DebridClient } from './debrid-client'
import { restOf } from './key-rests'

const SECOND = 1000
/** How long each answer is worth. One that could not tell keeps the usual
 * order, and is not asked for again at every play. */
const WORTH: Record<ConverterVerdict, number> = {
  up: 300 * SECOND,
  down: 60 * SECOND,
  unknown: 60 * SECOND,
}
/** What a play waits for a check, counted from the check's start. */
const WAIT_MS = 2 * SECOND
/** Between the checks that pages may cause by what they say. */
const TOLD_EVERY_MS = 10 * SECOND

let kept: { verdict: ConverterVerdict; until: number } | undefined
let checking: { began: number; verdict: Promise<ConverterVerdict> } | undefined
let lastBegan = -Infinity

const known = () => (kept && kept.until > Date.now() ? kept.verdict : undefined)

/** The client whose converter to ask: one whose key works. */
const checker = (clients: readonly DebridClient[]) =>
  clients.find((client) => client.checkConverter && !restOf(client))

function begin(client: DebridClient) {
  if (checking) return checking
  const began = Date.now()
  lastBegan = began
  const check = async () => {
    // It never throws: the client logs why it could not tell.
    const verdict = await client.checkConverter!()
    kept = { verdict, until: Date.now() + WORTH[verdict] }
    checking = undefined
    return verdict
  }
  checking = { began, verdict: check() }
  return checking
}

/** Whether a check found it down, for what must not go by a guess. */
export const converterKnownDown = () => known() === 'down'

/** Whether a play goes by a converter that is down. With nothing known it
 * waits for the one check there is, 2 s at most: with no answer by then it is
 * down for this play alone, and the check goes on for the next. */
export async function converterIsDown(clients: readonly DebridClient[]) {
  const verdict = known()
  if (verdict) return verdict === 'down'
  const client = checker(clients)
  if (!client) return false
  const check = begin(client)
  const left = check.began + WAIT_MS - Date.now()
  if (left <= 0) return true
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<ConverterVerdict>((resolve) => {
    timer = setTimeout(() => resolve('down'), left)
  })
  const said = await Promise.race([check.verdict, late])
  clearTimeout(timer)
  return said === 'down'
}

/** A page says how a real conversion ended: `gave` film, or the service gave
 * none. Its word only takes away what it contradicts, and the server checks
 * by itself: nobody sets the state for the others. */
export function converterEnded(client: DebridClient, gave: boolean) {
  if (known() !== (gave ? 'down' : 'up')) return
  kept = undefined
  if (lastBegan + TOLD_EVERY_MS > Date.now()) return
  const able = checker([client])
  if (able) void begin(able).verdict
}

/** Forgets it all: for tests. */
export function forgetConverterState() {
  kept = undefined
  checking = undefined
  lastBegan = -Infinity
}

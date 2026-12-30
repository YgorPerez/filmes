// Whether the debrid's converter works now, known once for every Casa
// (#4917). A page alone took some 20 seconds a file to find it out. Kept in
// memory, and it says nothing of who asked, nor of what plays: a restart only
// checks again.
//
// What one file did is in `converter-files.ts` (#4918).
import type { ConverterChecks, ConverterVerdict } from './converter-verdict'
import { restOf, type Key } from './key-rests'

/** A key, with what its client may check of the converter. */
export type ConverterKey = Key & ConverterChecks

const SECOND = 1000
/** How long each answer is worth. One that could not tell keeps the usual
 * order, and is not asked for again at every play. */
const WORTH: Record<ConverterVerdict, number> = {
  up: 300 * SECOND,
  down: 60 * SECOND,
  unknown: 60 * SECOND,
}
/** For how long after its end a "down" still orders the plays that a new check
 * would hold (#5921). In an outage a check takes up to 30 s, so each of them
 * waited in vain. Later than that, the outage is likely over. */
const OUTAGE_LASTS_MS = 30 * 60 * SECOND
/** What a play waits for a check, counted from the check's start. */
const WAIT_MS = 2 * SECOND
/** Between the checks that pages may cause by what they say. */
const TOLD_EVERY_MS = 10 * SECOND

let kept: { verdict: ConverterVerdict; until: number } | undefined
let checking: { began: number; verdict: Promise<ConverterVerdict> } | undefined
let lastBegan = -Infinity

const known = () => (kept && kept.until > Date.now() ? kept.verdict : undefined)

/** Whether the last answer, already over, was that it is down. */
const wasDown = () =>
  kept?.verdict === 'down' && kept.until + OUTAGE_LASTS_MS > Date.now()

/** The client whose converter to ask: one whose key works. */
const checker = (clients: readonly ConverterKey[]) =>
  clients.find((client) => client.checkConverter && !restOf(client))

function begin(client: ConverterKey) {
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

/** How long until a page may cause another check. */
const untilNext = () => lastBegan + TOLD_EVERY_MS - Date.now()

/** Whether a check found it down, for what must not go by a guess. */
export const converterKnownDown = () => known() === 'down'

/** A prompt reads the current check, even if the ranking already timed out. */
export const converterDiagnosis = (): ConverterVerdict | 'late' | undefined =>
  checking ? 'late' : known()

/** Ranking only. After 2 s a pending check favors direct files, and at once when
 * the last one found an outage, while the check continues in the background. */
export async function converterIsDown(clients: readonly ConverterKey[]) {
  const verdict = known()
  if (verdict) return verdict === 'down'
  const client = checker(clients)
  if (!client) return false
  const check = begin(client)
  if (wasDown()) return true
  const left = check.began + WAIT_MS - Date.now()
  if (left <= 0) return true
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), left)
  })
  const said = await Promise.race([check.verdict, late])
  clearTimeout(timer)
  return said === 'down' || said === 'late'
}

/** A page says how a real conversion ended: `gave` film, or the service gave
 * none. Its word only takes away what it contradicts, and the server checks
 * by itself: nobody sets the state for the others. */
export function converterEnded(client: ConverterKey, gave: boolean) {
  if (known() !== (gave ? 'down' : 'up')) return
  kept = undefined
  if (untilNext() > 0) return
  const able = checker([client])
  if (able) void begin(able).verdict
}

/** What a check says after a page got nothing of a file (#4918): the one there
 * is, or a new one, once there may be one. An "up" from before says nothing:
 * the outage may have just begun. */
export async function converterVerdict(
  client: ConverterKey,
): Promise<ConverterVerdict> {
  if (checking) return checking.verdict
  const verdict = known()
  if (verdict) return verdict
  const wait = untilNext()
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait).unref())
    return converterVerdict(client)
  }
  const able = checker([client])
  return able ? begin(able).verdict : 'unknown'
}

/** Forgets it all: for tests. */
export function forgetConverterState() {
  kept = undefined
  checking = undefined
  lastBegan = -Infinity
}

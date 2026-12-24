// When the website asks for the Conferência do arquivo (#3318): the server
// looks for a file that plays by itself here, so that the next play of the
// title has one. No play waits for it, and what it answers never changes the
// file on the screen. A page the check is not for (the Motor, the Extension)
// says so itself, in `ask` of its `TitleCheck`.

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useSyncExternalStore,
} from 'react'

/** The file that plays by itself, none found, or no answer at all. */
export type CheckAnswer = { fileId?: string; failed?: true }

/** A title as one page may have it checked. */
export type TitleCheck = {
  /** Who watches what. */
  title: string
  /** What else changes the answer: the language and the quality. What the
   * browser plays is the same in the whole life of a page. */
  about: string
  ask: (signal: AbortSignal) => Promise<CheckAnswer>
}

/** The page has to stay open this long: she may be only passing by. */
const OPENED_MS = 1000
/** How long an answer holds. The server keeps what it learned, but a check
 * that found nothing would open other files each time. */
const RECENT_MS = 3_600_000
/** Past the server's own limit, for an answer that never comes. */
const TIMEOUT_MS = 30_000

type Check = {
  about: string
  stop: AbortController
  /** Undefined while it runs. */
  answer?: CheckAnswer
  at: number
  over: Promise<CheckAnswer>
}
/** The last check of each title, in this page's memory. */
const checks = new Map<string, Check>()
/** How many parts of the page have each title open. */
const open = new Map<string, number>()
const listeners = new Set<() => void>()

function keep(title: string, check?: Check) {
  if (check) checks.set(title, check)
  else checks.delete(title)
  for (const listener of listeners) listener()
}

/** A check that runs ends: its request closes, and the server cleans up. */
function leave(title: string) {
  const check = checks.get(title)
  if (!check || check.answer) return
  check.stop.abort()
  keep(title)
}

/** Holds the title's check until the returned function is called. The player
 * of an Episode gives way to the next one's in one render, so the title is
 * left only once that is over. */
function openTitle(title: string) {
  open.set(title, (open.get(title) ?? 0) + 1)
  // Leaving the site unmounts nothing.
  const gone = () => leave(title)
  window.addEventListener('pagehide', gone)
  return () => {
    window.removeEventListener('pagehide', gone)
    const others = open.get(title)! - 1
    if (others) open.set(title, others)
    else open.delete(title)
    queueMicrotask(() => {
      if (!open.has(title)) leave(title)
    })
  }
}

const holds = ({ answer, at }: Check) =>
  !answer?.failed && Date.now() - at < RECENT_MS

/** Rejects once the check is over, whatever its question waits for. */
const limit = (signal: AbortSignal) =>
  new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason as Error), {
      once: true,
    }),
  )

/** The check that runs for the title, its recent answer unless asked `again`,
 * or a new check. */
function check({ title, about, ask }: TitleCheck, again = false) {
  const last = checks.get(title)
  if (last?.about === about && (!last.answer || (!again && holds(last))))
    return last.over
  leave(title)
  const stop = new AbortController()
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(TIMEOUT_MS)])
  const over = Promise.race([ask(signal), limit(signal)])
    .catch((): CheckAnswer => ({ failed: true }))
    .then((answer) => {
      if (checks.get(title)?.stop === stop)
        keep(title, { about, stop, over, answer, at: Date.now() })
      return answer
    })
  keep(title, { about, stop, over, at: Date.now() })
  return over
}

/** The file a recent check found for the title. */
export function checkedFile({ title, about }: TitleCheck) {
  const last = checks.get(title)
  return last?.about === about && holds(last) ? last.answer?.fileId : undefined
}

function useOpenTitle(title?: string) {
  useEffect(() => (title ? openTitle(title) : undefined), [title])
}

/** Checks `own` once its page has been open for a moment, unless something
 * plays by then: `usePlayingCheck` takes it from there. */
export function useOpenedCheck(own: TitleCheck | undefined, busy: boolean) {
  const title = own?.title
  useOpenTitle(title)
  const opened = useEffectEvent(() => {
    if (own && !busy) void check(own)
  })
  useEffect(() => {
    if (!title) return
    const timer = window.setTimeout(() => opened(), OPENED_MS)
    return () => window.clearTimeout(timer)
  }, [title])
}

/** Once the title plays, checks it if its opening did not, and then the next
 * Episode, one after the other. */
export function usePlayingCheck(
  own: TitleCheck,
  next: TitleCheck | undefined,
  { playing, alone }: { playing: boolean; alone: boolean },
) {
  const following = next?.title
  useOpenTitle(own.title)
  useOpenTitle(following)
  const played = useEffectEvent(async (following?: string) => {
    // It plays by itself already.
    if (!alone) await check(own)
    if (next && following && open.has(following)) await check(next)
  })
  const title = playing ? own.title : undefined
  useEffect(() => {
    if (title) void played(following)
  }, [title, following])
}

function subscribe(change: () => void) {
  listeners.add(change)
  return () => void listeners.delete(change)
}

/** The title's check, for what the player says of it (#3319). */
export function useTitleCheck(title: string) {
  const now = useCallback(() => checks.get(title), [title])
  const last = useSyncExternalStore(subscribe, now, () => undefined)
  return {
    running: last !== undefined && !last.answer,
    answer: last?.answer,
  }
}

/** Asks for a check now, whatever a recent one said, and gives its answer. The
 * one that runs already is it. */
export const checkNow = (own: TitleCheck) => check(own, true)

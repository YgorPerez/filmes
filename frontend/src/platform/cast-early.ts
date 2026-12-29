// The file of a title, looked for while the Chromecast that will play it still starts (#4334, ADR 0014, "The Cast
// receiver"). It goes with the code the sender asked for: the receiver that trades it may take the answer, once, when
// its first request is the very one made here. In any other case that request is resolved as always. The answer, with
// the film's link, stays in this memory. Server only.
import { isDeepStrictEqual } from 'node:util'

export type Body = Record<string, unknown>
/** What was found, for the request `asked`. `take` gives it to the receiver that asks now, or null when it may not
 * have it any more. */
export type Found = {
  asked: Body
  answer: Promise<{
    take: (asking: Request) => Promise<Response | null>
  } | null>
}
type Early = {
  /** The login or the browser it is for. */
  session: string
  play: string
  until: number
  found: Promise<Found | null>
  stop: AbortController
  timer: ReturnType<typeof setTimeout>
}

/** Of everyone together: each is one search on a server of one core. */
const MOST = 4
/** How long the receiver waits for a search that still runs before its own begins beside it (#4334). It is then no more
 * than that later than with no early search, and most were over by then: they take 1.1 s and began over a second before. */
const PATIENCE_MS = 1000
/** By the hash of its code. */
const waiting = new Map<string, Early>()

function forget(code: string) {
  const early = waiting.get(code)
  if (!early) return undefined
  clearTimeout(early.timer)
  waiting.delete(code)
  return early
}
/** Nobody will ask for it: what still runs stops. */
const drop = (code: string) => forget(code)?.stop.abort()

/** Another title, or another person, of the same browser. */
export function dropEarlyOf(session: string) {
  for (const [code, early] of waiting) if (early.session === session) drop(code)
}
export function dropEarly(code: string, session: string) {
  if (waiting.get(code)?.session === session) drop(code)
}

/** Starts to look for the file, unless too many wait. It lasts as long as the code, `ms`. `find` never rejects. */
export function startEarly(
  code: string,
  { session, play, ms }: Pick<Early, 'session' | 'play'> & { ms: number },
  find: (signal: AbortSignal) => Promise<Found | null>,
) {
  if (waiting.size >= MOST) return
  const stop = new AbortController()
  const timer = setTimeout(() => drop(code), ms)
  timer.unref()
  const found = find(stop.signal)
  waiting.set(code, {
    session,
    play,
    until: Date.now() + ms,
    found,
    stop,
    timer,
  })
}

const current = (code: string) => {
  const early = waiting.get(code)
  return early && early.until > Date.now() ? early : undefined
}

/** The id its request has, which the receiver plays by. */
export const earlyPlay = (code: string) => current(code)?.play

/** What the search found, if it was for this very request. */
async function foundFor(asked: Body, search: Early['found']) {
  const found = await search
  return found && isDeepStrictEqual(found.asked, asked) ? found.answer : null
}

/** The answer to the first request of the receiver with this code: what was found for it, or what `now` finds. Its own
 * search begins once the first has nothing to give, or takes too long, and the first of the two with a file answers, or
 * its own when it waits for the download of one.
 * When its own fails, the early one still may have it. That wait needs no limit here: the early one is the same search,
 * with the same limits, and began before the receiver asked. With no file from either, its own failure is the answer. */
export async function takeEarly(
  code: string,
  asked: Body,
  asking: Request,
  now: (signal: AbortSignal) => Promise<Response>,
): Promise<Response> {
  const { signal } = asking
  const there = current(code)
  const early = forget(code)
  if (!early || !there) {
    early?.stop.abort()
    return now(signal)
  }
  const { promise: left, resolve: gone } = Promise.withResolvers<null>()
  const leave = () => {
    early.stop.abort()
    gone(null)
  }
  if (signal.aborted) leave()
  signal.addEventListener('abort', leave, { once: true })
  const { promise: begins, resolve: begin } = Promise.withResolvers<void>()
  const timer = setTimeout(begin, PATIENCE_MS)
  const stop = new AbortController()
  const own = begins.then(() => now(AbortSignal.any([signal, stop.signal])))
  let failed = false
  const fails = () => {
    failed = true
    return null
  }
  // A failure of its own is told below, from `own`, once the early one has nothing either. 409 is none: the debrid
  // downloads the file that plays, and no other one takes its place meanwhile (#4669).
  const answers = ({ status }: Response) => status === 200 || status === 409
  const played = own.then((it) => (answers(it) ? it : fails()), fails)
  try {
    const found = Promise.race([foundFor(asked, early.found), left]).then(
      (it) => {
        if (!it) begin()
        return it
      },
    )
    const won =
      (await Promise.race([found, played])) ?? (await found) ?? (await own)
    clearTimeout(timer)
    if (won instanceof Response) return won
    const failure = failed ? own : undefined
    stop.abort()
    return (await won.take(asking)) ?? (await (failure ?? now(signal)))
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', leave)
    leave()
  }
}

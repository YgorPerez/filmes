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

/** The answer for the first request of the receiver with this code, or null when it is to be resolved now. */
export async function takeEarly(
  code: string,
  asked: Body,
  asking: Request,
): Promise<Response | null> {
  const there = current(code)
  const early = forget(code)
  if (!early || !there) {
    early?.stop.abort()
    return null
  }
  const leave = () => early.stop.abort()
  if (asking.signal.aborted) leave()
  asking.signal.addEventListener('abort', leave, { once: true })
  try {
    const found = await early.found
    if (!found || !isDeepStrictEqual(found.asked, asked)) {
      leave()
      return null
    }
    // It began before this request, and has the same limits: a new one would not end sooner.
    const answer = await found.answer
    return (await answer?.take(asking)) ?? null
  } finally {
    asking.signal.removeEventListener('abort', leave)
  }
}

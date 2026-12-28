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
/** How long the receiver waits for a search that goes on before it makes its own beside it (#4334). One that hangs would
 * end only at the resolver's limit, and the start would be that much later than with no early search. */
const PATIENCE_MS = 2000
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

type Now = (signal: AbortSignal) => Promise<Response>

/** What the search found, if it was for this very request. */
async function foundFor(asked: Body, search: Early['found']) {
  const found = await search
  return found && isDeepStrictEqual(found.asked, asked) ? found.answer : null
}

/** Both searches, and the first to end answers. Null when the first one found nothing to give. */
async function either(
  first: ReturnType<typeof foundFor>,
  asking: Request,
  now: Now,
) {
  const stop = new AbortController()
  const second = now(AbortSignal.any([asking.signal, stop.signal]))
  const won = await Promise.race([first.then((it) => it ?? second), second])
  if (won instanceof Response) return won
  stop.abort()
  // It was stopped, and how it ends says nothing of this play.
  second.catch(() => undefined)
  return won.take(asking)
}

/** The answer to the first request of the receiver with this code: what was found for it, or what `now` finds. */
export async function takeEarly(
  code: string,
  asked: Body,
  asking: Request,
  now: Now,
): Promise<Response> {
  const there = current(code)
  const early = forget(code)
  const { signal } = asking
  if (!early || !there) {
    early?.stop.abort()
    return now(signal)
  }
  const leave = () => early.stop.abort()
  if (signal.aborted) leave()
  signal.addEventListener('abort', leave, { once: true })
  const { promise: late, resolve } = Promise.withResolvers<'late'>()
  const timer = setTimeout(() => resolve('late'), PATIENCE_MS)
  try {
    const first = foundFor(asked, early.found)
    const won = await Promise.race([first, late])
    const answer =
      won === 'late'
        ? await either(first, asking, now)
        : await won?.take(asking)
    return answer ?? (await now(signal))
  } finally {
    clearTimeout(timer)
    // Whatever still runs of it has nobody to answer.
    leave()
    signal.removeEventListener('abort', leave)
  }
}

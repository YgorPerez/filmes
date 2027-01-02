// A file that its debrid is slow to open, told from a service that is down
// (#4673). While another file may play, or another key opens this one, it gets
// half of the time that is left, so that what comes after it has the other
// half. One such file says nothing of the key; a second one, with no answer of
// any kind between them, says that the service is down, and the key rests
// (`keySilent`). What is asked after that has no half long enough to divide
// again: a service that goes on silent takes the rest of the time once, and is
// down as always. Unless another key answered about that very file: then the
// service is not known to be down, and the file is the slow one.
import { DebridFailure, SILENCE_MS, type DebridClient } from './debrid-client'
import { keySilent } from './key-rests'

export const isStalled = (error: unknown) =>
  error instanceof DebridFailure && error.kind === 'file_stalled'

/** The file took its time with the key, which is told as that and not as an
 * outage. */
export function stalledWith(client: DebridClient, file: string) {
  console.warn('Finder resolver file stalled', client.service)
  keySilent(client, file)
  return new DebridFailure('file_stalled')
}

/** What `open` gets, unless it takes its share of the time until `ends` and
 * `givesWay` then. What it does later goes to `keeps`, which may let go of it;
 * with no `keeps` its signal is aborted. A half shorter than the silence that says a service is down is not
 * worth giving: the file keeps all the time. */
export async function unlessStalled<A>(
  work: AbortSignal,
  {
    ends,
    alternativeMs,
    isWaiting,
    client,
    file,
    givesWay,
    keeps,
    stays,
  }: {
    ends: number
    alternativeMs?: number
    /** Whether it waits for what has a time of its own: it then has until the half. */
    isWaiting?: () => boolean
    client: DebridClient
    /** Its id, by which a second silent one is told from it. */
    file: string
    givesWay: () => boolean
    keeps?: (late: { opens: Promise<A>; stop: () => void }) => void
    /** It took its share, and nothing may play in its place. */
    stays?: () => void
  },
  open: (signal: AbortSignal) => Promise<A>,
) {
  const half = (ends - Date.now()) / 2
  const share = alternativeMs ?? half
  if (alternativeMs === undefined && share < SILENCE_MS) return open(work)
  const stall = new AbortController()
  const over = Promise.withResolvers<never>()
  const opens = open(AbortSignal.any([work, stall.signal]))
  let timer: ReturnType<typeof setTimeout>
  const look = (isHalf: boolean) => {
    if (work.aborted) return
    if (!isHalf && isWaiting?.()) {
      timer = setTimeout(() => look(true), half - share)
      return
    }
    if (!givesWay()) return stays?.()
    // Starting a speculative alternative before SILENCE_MS is not evidence
    // of an account outage, even if two viewers do it at once.
    const error =
      share < SILENCE_MS
        ? new DebridFailure('file_stalled')
        : stalledWith(client, file)
    if (share < SILENCE_MS)
      console.info('Finder resolver episode file stalled', client.service)
    over.reject(error)
    const stop = () => stall.abort(error)
    if (keeps) keeps({ opens, stop })
    else stop()
  }
  timer = setTimeout(() => look(share >= half), share)
  try {
    return await Promise.race([opens, over.promise])
  } finally {
    clearTimeout(timer)
  }
}

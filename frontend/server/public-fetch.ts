// Asks for an address that came from outside: every one on the way to the file
// has to be a public one, each redirect too (#3602, #3619). A failure says how
// it failed, and never where.
import { lookup } from 'node:dns/promises'
import { safeAddress } from './direct-http'
import { errorCode } from './error-code'
import { addressOf, publicAddress } from './public-address'

const MOST_REDIRECTS = 3
const REDIRECTS = new Set([301, 302, 303, 307, 308])

type Kind =
  /** An address that is not public, on the way there. */
  | 'unsafe'
  /** It ends at the addon's own address, which may show its key. */
  | 'addon'
  | 'redirects'
  | 'dns'
  | 'timeout'
  | 'unreachable'
  | 'status'
  /** An error page. */
  | 'page'
  /** A video that an addon lists in place of the title's. */
  | 'notice'
  /** The file is there, and this device does not play it. */
  | 'unplayable'

export class LinkFailure extends Error {
  constructor(
    readonly kind: Kind,
    /** The status, or the code of the error. */
    readonly detail?: number | string,
  ) {
    super(kind)
  }
}

export function linkFailureOf(error: unknown, signal: AbortSignal) {
  if (error instanceof LinkFailure) return error
  return signal.aborted
    ? new LinkFailure('timeout')
    : new LinkFailure('unreachable', errorCode(error))
}

/** `work`, or a failure once `signal` aborts: a DNS search cannot be stopped,
 * only left. */
function before<T>(work: Promise<T>, signal: AbortSignal) {
  const { promise, reject } = Promise.withResolvers<never>()
  const stop = () => reject(new LinkFailure('timeout'))
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop, { once: true })
  return Promise.race([work, promise]).finally(() =>
    signal.removeEventListener('abort', stop),
  )
}

/** Refuses a name that leads to this machine or a private network. The name
 * may answer the request itself with another address, but nothing there would
 * have its certificate, and nothing is sent before one. */
async function checkName(url: URL, signal: AbortSignal) {
  if (addressOf(url)) return
  const found = await before(
    lookup(url.hostname, { all: true }).catch((error: unknown) => {
      throw new LinkFailure('dns', errorCode(error))
    }),
    signal,
  )
  if (!found.length || !found.every(({ address }) => publicAddress(address)))
    throw new LinkFailure('unsafe')
}

/** What answers at the end of the redirects from `start`, and where. With
 * `ours`, `start` is an address that a service of the Casa gave us: only the
 * ones it leads to are checked (#5143). */
export async function fetchPublic(
  start: string,
  asked: {
    method: 'HEAD' | 'GET'
    headers: Record<string, string>
    signal: AbortSignal
    ours?: true
    allowRequest?: (url: URL) => boolean
  },
) {
  const { ours, allowRequest, ...request } = asked
  let url = ours ? new URL(start) : safeAddress(start)
  for (let hops = 0; ; hops++) {
    if (!url) throw new LinkFailure('unsafe')
    if (allowRequest && !allowRequest(url)) throw new LinkFailure('addon')
    if (!ours || hops > 0) await checkName(url, asked.signal)
    const reply = await fetch(url.href, { ...request, redirect: 'manual' })
    if (!REDIRECTS.has(reply.status)) return { reply, url }
    // Only where it leads counts; an error here loses nothing.
    reply.body?.cancel().catch(() => {})
    if (hops === MOST_REDIRECTS) throw new LinkFailure('redirects')
    const next = safeAddress(reply.headers.get('location'), url)
    if (allowRequest && next && next.origin !== url.origin) {
      // Only transport headers survive a change of origin.
      request.headers = Object.fromEntries(
        Object.entries(request.headers).filter(([name]) =>
          /^(?:range|accept-encoding|if-match)$/i.test(name),
        ),
      )
    }
    url = next
  }
}

/** How much of the start of a file is read, whatever its host sends. */
const READ_BYTES = 256 * 1024

/** The request headers for the start of a file. */
export const HEADER_REQUEST = {
  Range: `bytes=0-${READ_BYTES - 1}`,
  'Accept-Encoding': 'identity',
}

/** The first bytes of a reply, at most `most`: the rest is refused. Undefined
 * for a reply that is not the start of the file. */
export async function headerBytes(
  reply: Response,
  most = READ_BYTES,
  complete?: (prefix: Uint8Array) => boolean,
) {
  const fromStart =
    reply.status === 200 ||
    (reply.status === 206 &&
      reply.headers.get('Content-Range')?.startsWith('bytes 0-'))
  if (!fromStart) {
    await reply.body?.cancel()
    return undefined
  }
  // Grow geometrically so even byte-sized chunks cost linear work. Clip
  // before copying or checking completion if the host ignored Range.
  let bytes = new Uint8Array()
  let length = 0
  // Leaving the loop cancels the body.
  for await (const chunk of reply.body ?? []) {
    const part = chunk.subarray(0, most - length)
    const next = length + part.length
    if (next > bytes.length) {
      const larger = new Uint8Array(
        Math.min(most, Math.max(next, bytes.length * 2)),
      )
      larger.set(bytes)
      bytes = larger
    }
    bytes.set(part, length)
    length = next
    if (complete?.(bytes.subarray(0, length)) || length >= most) break
  }
  return bytes.subarray(0, length)
}

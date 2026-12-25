// Asks a Direct HTTP link for its file before a player gets it (#3602), so a
// dead one is skipped here. A link comes from outside: every address on the
// way to the file has to be a public one (`direct-http.ts`). The log says how
// a link failed, and never which one.
import { lookup } from 'node:dns/promises'
import { isDirect, isHls, safeAddress, type DirectHttp } from './direct-http'
import { errorCode } from './error-code'
import { addressOf, publicAddress } from './public-address'

/** What is read here of a file of a play, link or not. */
type Stream = {
  hash: string
  direct?: DirectHttp
  filename?: string
  /** The addons that list it, by name. */
  addons: string[]
}

const WAIT_MS = 2500
const MOST_REDIRECTS = 3
const DEAD_MS = 15 * 60_000
const MOST_DEAD = 5000
/** The links one play asks for, over all its requests. */
const MOST_PROBES = 5
const MOST_PLAYS = 500

/** When each link that failed is asked for again, by its hash. */
const dead = new Map<string, number>()
/** How many links each play asked for, the last one to ask at the end. */
const plays = new Map<string, number>()

/** Forgets every link and play: for tests. */
export function forgetDirectLinks() {
  dead.clear()
  plays.clear()
}

function keep<V>(map: Map<string, V>, key: string, value: V, most: number) {
  map.delete(key)
  map.set(key, value)
  const oldest = map.keys().next().value
  if (map.size > most && oldest !== undefined) map.delete(oldest)
}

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
  /** The file is there, and this device does not play it. */
  | 'unplayable'
class ProbeFailure extends Error {
  constructor(
    readonly kind: Kind,
    /** The status, or the code of the error. */
    readonly detail?: number | string,
  ) {
    super(kind)
  }
}

/** `work`, or a failure once `signal` aborts: a DNS search cannot be stopped,
 * only left. */
function before<T>(work: Promise<T>, signal: AbortSignal) {
  const { promise, reject } = Promise.withResolvers<never>()
  const stop = () => reject(new ProbeFailure('timeout'))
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
      throw new ProbeFailure('dns', errorCode(error))
    }),
    signal,
  )
  if (!found.length || !found.every(({ address }) => publicAddress(address)))
    throw new ProbeFailure('unsafe')
}

const REDIRECTS = new Set([301, 302, 303, 307, 308])

/** What answers at the end of the redirects from `start`, and where. */
async function follow(
  start: URL,
  method: 'HEAD' | 'GET',
  headers: Record<string, string>,
  signal: AbortSignal,
) {
  let url = start
  for (let hops = 0; ; hops++) {
    await checkName(url, signal)
    const reply = await fetch(url, {
      method,
      redirect: 'manual',
      headers: method === 'GET' ? { ...headers, Range: 'bytes=0-0' } : headers,
      signal,
    })
    // Only what it says of the file counts; an error here loses nothing.
    reply.body?.cancel().catch(() => {})
    if (!REDIRECTS.has(reply.status)) return { reply, url }
    if (hops === MOST_REDIRECTS) throw new ProbeFailure('redirects')
    const next = safeAddress(reply.headers.get('location'), url)
    if (!next) throw new ProbeFailure('unsafe')
    url = next
  }
}

export type OpenLink = {
  /** Where the file is, after the redirects: what was checked is what
   * plays. */
  url: string
  headers?: Record<string, string>
}

async function probe(
  { url, headers = {}, showsAddon }: DirectHttp,
  signal: AbortSignal,
) {
  const start = new URL(url)
  let found = await follow(start, 'HEAD', headers, signal)
  if (found.reply.status === 405)
    found = await follow(start, 'GET', headers, signal)
  const { reply } = found
  if (!reply.ok) throw new ProbeFailure('status', reply.status)
  const type = reply.headers.get('content-type')?.toLowerCase() ?? ''
  if (type.startsWith('text/html')) throw new ProbeFailure('page')
  // The device gets this address, and not the one the addon listed.
  if (showsAddon(found.url)) throw new ProbeFailure('addon')
  return { url: found.url, type }
}

function failureOf(error: unknown, signal: AbortSignal) {
  if (error instanceof ProbeFailure) return error
  return signal.aborted
    ? new ProbeFailure('timeout')
    : new ProbeFailure('unreachable', errorCode(error))
}

type Device = {
  browser?: boolean
  motor?: boolean
  capabilities?: { linkHeaders?: boolean }
}

/** Whether the device plays what the link turned out to be, where its name
 * did not say. */
function deviceTakes(
  { filename }: Stream,
  { url, type }: { url: URL; type: string },
  { browser, motor, capabilities }: Device,
) {
  // The app knows a list of pieces by the end of its address.
  if (/mpegurl/.test(type) || isHls(url))
    return capabilities?.linkHeaders === true && !browser && isHls(url)
  if (!browser && !motor) return true
  return filename !== undefined || /^video\/(?:mp4|webm)\b/.test(type)
}

type Asked = Device & {
  /** The play the request is part of, when the client names it. */
  play?: string
  /** She picked the file by hand: that one is always asked for. */
  manual?: boolean
  signal?: AbortSignal
}

/** Counts one more link of the play; false once it had all of them. */
function mayAsk({ play, manual }: Asked, inThis: number) {
  const before = play === undefined || manual ? inThis : (plays.get(play) ?? 0)
  if (before >= MOST_PROBES) return false
  if (play !== undefined && !manual) keep(plays, play, before + 1, MOST_PLAYS)
  return true
}

const isDead = ({ hash }: Stream) => (dead.get(hash) ?? 0) > Date.now()

/** The link of `file`, once it answered; undefined for one that does not play,
 * which is not asked for again for a while when it is dead. */
async function openLink(file: Stream, asked: Asked) {
  const deadline = AbortSignal.timeout(WAIT_MS)
  const signal = asked.signal
    ? AbortSignal.any([deadline, asked.signal])
    : deadline
  try {
    const found = await probe(file.direct!, signal)
    if (!deviceTakes(file, found, asked)) throw new ProbeFailure('unplayable')
    return { url: found.url.href, headers: file.direct!.headers }
  } catch (error) {
    // Whoever asked is gone: it says nothing of the link.
    asked.signal?.throwIfAborted()
    const { kind, detail } = failureOf(error, signal)
    if (kind !== 'unplayable')
      keep(dead, file.hash, Date.now() + DEAD_MS, MOST_DEAD)
    console.warn(
      'Finder resolver direct',
      kind,
      ...(kind === 'addon' ? [file.addons[0]] : []),
      ...(detail === undefined ? [] : [detail]),
    )
  }
}

/** The first of `files` that is no link, or whose link answers, and the links
 * before it that do not. One left unasked, with the play's share spent, is
 * passed over too. */
export async function firstAnswering<F extends Stream>(
  files: readonly F[],
  asked: Asked,
): Promise<{ file?: F; link?: OpenLink; failed: F[] }> {
  const failed: F[] = []
  let count = 0
  for (const file of files) {
    if (!isDirect(file)) return { file, failed }
    if (!isDead(file)) {
      if (!mayAsk(asked, count)) continue
      count++
      const link = await openLink(file, asked)
      if (link) return { file, link, failed }
    }
    failed.push(file)
  }
  return { failed }
}

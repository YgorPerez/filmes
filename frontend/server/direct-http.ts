// Direct HTTP (#3602): a stream an addon gives as an `https://` address, with
// no torrent behind it. What is read here decides what the server may ask for
// (`direct-probe.ts`) and what may go to a device.
import { createHash } from 'node:crypto'
import { object } from '#/platform/is-object'
import { addressOf, publicAddress } from './public-address'

export type DirectHttp = {
  url: string
  /** Only the server may use this address. Recheck after redirects. */
  serverOnly?: boolean
  /** The request headers the stream asks for, of the ones that may be sent.
   * There, and maybe empty, whenever it asks for any: a client that sends
   * none does not play it. */
  headers?: Record<string, string>
  /** A list of pieces (HLS), and not one file. */
  hls?: true
  /** The addon says no browser opens it. */
  notWebReady?: true
  /** Whether an address shows the one of the addon that lists the link. Only
   * the server asks: a function goes into no answer and no log. */
  showsAddon: (url: URL) => boolean
  isNotice?: (url: URL) => boolean
}

/** Whether the stream is a link, and not a file somebody has to open. */
export const isDirect = ({ direct }: { direct?: DirectHttp }) =>
  direct !== undefined

const LONGEST = 4096

/** `value`, when it is an address to follow: `https://`, without a user or a
 * password, and not one of this machine or a private network by itself. What
 * its name resolves to is checked when it is asked for. */
export function safeAddress(value: unknown, base?: URL) {
  const url = typeof value === 'string' ? URL.parse(value, base?.href) : null
  if (!url || url.href.length > LONGEST || url.protocol !== 'https:') return
  if (url.username || url.password) return
  const address = addressOf(url)
  const reached = address
    ? publicAddress(address)
    : /\.[a-z][a-z0-9-]*$/i.test(url.hostname) &&
      !/\.(?:localhost|local|internal)$/i.test(url.hostname)
  if (!reached) return
  url.hash = ''
  return url
}

/** The only headers that go on with a link. */
const SENT = ['Referer', 'Origin', 'User-Agent']

/** What `proxyHeaders` asks for: a key or a cookie an addon put there goes no
 * further than this. */
function headersOf(
  hints: Record<string, unknown>,
): Record<string, string> | undefined {
  const { proxyHeaders } = hints
  const asked = object(proxyHeaders) ? proxyHeaders.request : undefined
  if (!object(asked)) return
  const entries = Object.entries(asked)
  if (!entries.length) return
  return Object.fromEntries(
    SENT.flatMap((name) => {
      const value = entries.find(
        ([asks]) => asks.toLowerCase() === name.toLowerCase(),
      )?.[1]
      return typeof value === 'string' && /^[\x20-\x7e]{1,1000}$/.test(value)
        ? [[name, value]]
        : []
    }),
  )
}

/** A shorter part of an addon's path is a word such as `stremio`. */
const SHORTEST_KEY = 8

function decoded(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    // Not an encoding at all: the text is what it is.
    return text
  }
}

/** The parts of an addon's path long enough to be a key, whole and by the
 * settings in them (`debrid=KEY|quality=1080p`). */
const keysIn = (pathname: string) =>
  pathname
    .split('/')
    .map(decoded)
    .flatMap((part) => [part, ...part.split(/[|=,&;]/)])
    .filter((part) => part.length >= SHORTEST_KEY)

const says = (url: URL, part: string) =>
  decoded(url.pathname + url.search).includes(part)

/** Whether the address is on the addon's host and under its path, or has a
 * long part of that path anywhere: the path may be somebody's key
 * (ADR 0006). */
export function showsAddon(url: URL, addon: string) {
  const own = URL.parse(addon)
  if (!own || own.pathname === '/' || url.hostname !== own.hostname)
    return false
  return (
    url.pathname.startsWith(own.pathname) ||
    keysIn(own.pathname).some((key) => says(url, key))
  )
}

/** The last part of the path, when it names a video. */
const videoName = ({ pathname }: URL) =>
  /[^/]+\.(?:mkv|mp4|webm|m4v|avi|mov|ts)$/i.exec(pathname)?.[0]

export const isHls = ({ pathname }: URL) => /\.m3u8?$/i.test(pathname)

export const unsupportedLink = ({ pathname }: URL) =>
  /\.(?:mpd|nzb)$/i.test(pathname)

/** The Direct HTTP stream in `value`, which the addon at `addon` lists; none
 * for anything else. Its hash is its address's. */
export function directOf(value: unknown, addon: string, provider: string) {
  if (!object(value)) return
  const url = safeAddress(value.url)
  // No player here opens DASH, and an NZB is no video: it plays only through a
  // debrid, from `nzbUrl` (#3603).
  if (!url || unsupportedLink(url)) return
  const hints = object(value.behaviorHints) ? value.behaviorHints : {}
  const headers = headersOf(hints)
  const own = URL.parse(addon)
  const keys = keysIn(own?.pathname ?? '')
  // A redirect can copy the configuration into a different host's query.
  const sensitive = (at: URL) =>
    showsAddon(at, addon) || keys.some((key) => says(at, key))
  // These headers would follow every redirect, including off the addon's host.
  for (const value of Object.values(headers ?? {})) {
    const address = URL.parse(value)
    if (address && sensitive(address)) return
    if (keys.some((key) => decoded(value).includes(key))) return
  }
  const direct: DirectHttp = {
    url: url.href,
    serverOnly: sensitive(url) || undefined,
    headers,
    hls: isHls(url) || undefined,
    notWebReady: hints.notWebReady === true || undefined,
    showsAddon: sensitive,
    isNotice: (at) =>
      provider === 'torrentio' &&
      at.origin === own?.origin &&
      /^\/videos\/(?:failed_access|downloading)_v3\.mp4$/.test(at.pathname),
  }
  return {
    source: {
      kind: 'direct' as const,
      hash: createHash('sha256').update(url.href).digest('hex'),
      direct,
    },
    named: videoName(url),
  }
}

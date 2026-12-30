// Direct HTTP (#3602): a stream an addon gives as an `https://` address, with
// no torrent behind it. What is read here decides what the server may ask for
// (`direct-probe.ts`) and what may go to a device.
import { createHash } from 'node:crypto'
import { unescape as decoded } from 'node:querystring'
import { object } from '#/platform/is-object'
import { addressOf, publicAddress } from './public-address'

/** Only the server can bind a listing to a login. JSON never carries it. */
export const playbackAccount = Symbol('playbackAccount')

export type DirectHttp = {
  [playbackAccount]?: string
  /** A deployment credential can mint a private URL even on another host. */
  relay?: boolean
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
  allowRequest?: (url: URL) => boolean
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

// Match the whole preference. The same value in a different setting or
// an opaque segment must still count as a credential.
const publicPreference = (setting: string) =>
  /^(?:sort=(?:size|quality|seeders)|quality=(?:480|720|1080|1440|2160)p)$/.test(
    setting,
  )

// querystring.unescape still decodes a key beside a malformed escape.
// An opaque path segment or a setting value can be a key of any length.
const keysIn = (pathname: string) =>
  pathname
    .split('/')
    .map(decoded)
    .filter((part) => !publicPreference(part))
    .flatMap((part) => [
      part,
      ...part
        .split(/[|,&;]/)
        .filter((setting) => !publicPreference(setting))
        .map((setting) => setting.slice(setting.indexOf('=') + 1)),
    ])
    .filter(Boolean)

/** Only the configured origin may receive its credentials. Even there,
 * an address containing them cannot be handed to a player. */
export function addonPolicy(base: string) {
  const own = URL.parse(base)
  const keys = keysIn(own?.pathname ?? '')
  const containsKey = (text: string) => {
    if (!keys.length) return false
    // A setting can be escaped again inside a filename or redirect. Bound
    // the work on untrusted input and keep deeper nesting private.
    for (let depth = 0; depth < 4; depth++) {
      if (keys.some((key) => text.includes(key))) return true
      const plain = decoded(text)
      if (plain === text) return false
      text = plain
    }
    return true
  }
  const sensitive = (url: URL) =>
    containsKey(url.pathname + url.search) ||
    keys.some((key) => url.hostname.includes(key.toLowerCase()))
  const allowRequest = (url: URL) =>
    url.origin === own?.origin || !sensitive(url)
  const sensitiveText = (value: string) => {
    const address = URL.parse(value)
    return containsKey(value) || (address !== null && sensitive(address))
  }
  return { sensitive, allowRequest, sensitiveText, configured: keys.length > 0 }
}

export function showsAddon(url: URL, addon: string) {
  return addonPolicy(addon).sensitive(url)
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
  const { sensitive, allowRequest, sensitiveText, configured } =
    addonPolicy(addon)
  // These headers follow every redirect and can reach the player.
  if (!allowRequest(url) || Object.values(headers ?? {}).some(sensitiveText))
    return
  const direct: DirectHttp = {
    allowRequest,
    url: url.href,
    relay: configured || undefined,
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

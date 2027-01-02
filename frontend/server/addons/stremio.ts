// A Stremio addon, as source resolution reads it: it lists the torrents and
// the NZBs of a film or an episode, which a debrid turns into a link, and the
// ones that are links already (Direct HTTP, #3602). Each addon is a file in
// this folder, listed in `index.ts`.
import { createHash } from 'node:crypto'
import { languageBase } from '@filmes/finder/source-details'
import {
  addonPolicy,
  directOf,
  playbackAccount,
  type DirectHttp,
} from '../direct-http'
import { streamOffers, type InlineOffers } from '../subtitles/inline'
import type { SourceKind } from '../source-kind'
import { addonAddress } from './address'
import { releaseInfo, type Release } from './release'

export type Media = {
  [playbackAccount]?: string
  film: string
  season?: unknown
  episode?: unknown
  /** `previousAirDate`: when the episode before it in the season aired. */
  catalogEpisode?: {
    episode: string
    airDate?: string
    previousAirDate?: string
  }
  from: number
  quality?: number
}
export type Stream = {
  inline?: InlineOffers
  /** A torrent when it does not say. */
  kind?: SourceKind
  /** The infoHash of a torrent; of an NZB, the MD5 of its link, which is the
   * name TorBox keeps it by; of a Direct HTTP link, the hash of its address. */
  hash: string
  /** The link of an NZB. It may carry the key of its indexer: only the debrid
   * gets it. */
  nzb?: string
  /** The link of a Direct HTTP stream, and of no other. */
  direct?: DirectHttp
  index?: number
  /** The requested episode in provider numbering. */
  episodeCode?: string
  /** Isolate an unconfirmed pack entry until the service lists its files. */
  uncertainFile?: string
  /** Its place, when an addon gave it only after the play had sent the file
   * without one (`source-numbers.ts`). `index` is what its id goes by, and stays
   * missing. */
  place?: number
  resolution?: number
  filename?: string
  /** Episode matching can promote either name to the release. */
  privateNames?: Set<string>
  /** A mapped episode must never fall back to another file by position. */
  exactFilename?: true
  catalogEpisode?: Media['catalogEpisode']
  /** The episode an ambiguous name was proved to be by its publication
   * (`publications/proof.ts`); `release` then says it too. */
  publishedAs?: string
  /** Seeders the addon reported, when it did. */
  seeds?: number
  /** Audio languages, in the profile's codes (`pt-BR`, `en`...). */
  audio: string[]
  ambiguousAudio?: boolean
  assumedEnglish?: boolean
  /** On duplicate listings, keep each addon's hints separate from heard tracks. */
  audioClaims?: Pick<
    Stream,
    'addons' | 'audio' | 'ambiguousAudio' | 'assumedEnglish'
  >[]
  /** The listed `audio` is the English assumed of a release that names no
   * language (#3645); a Dual release that names one is only ambiguous. */
  assumedAudio?: true
  /** Once ranked: the languages its own tracks were found to have. */
  heard?: string[]
  /** Once ranked, on a title that is not in English: its listing names no
   * language, and the server reads the file before it plays (#3778). */
  unstatedAudio?: true
  /** Once ranked: nothing of the Casa or the device plays it here. */
  unplayable?: true
  /** What its tracks say of the picture (`FileTracks`), once they were read. */
  deep?: boolean
  /** The file tracks rule out direct playback on a Cast receiver. */
  castIncompatible?: true
  /** Once ranked: the device has no decoder for its picture (`lacksDecoder`),
   * and it is tried after all the others. */
  unshown?: true
  /** Whether this file's route offers link conversion, independent of the playing one. */
  converts?: boolean
  /** Once ranked: its title says "Multi" or "Dual". `ambiguousAudio` is also
   * set for a title that says nothing (#3662). */
  saysMulti?: boolean
  /** The announce URLs the addon listed, which spare the device the wait
   * for peers through the DHT alone. */
  trackers?: string[]
  /** Its secure WebSocket trackers, the only ones a browser announces to
   * (#2573); never in `trackers`, which a native engine reads. */
  webTrackers?: string[]
  /** HTTPS addresses that serve its files (web seeds, BEP 19). */
  webSeeds?: string[]
  /** The addon marks it private: it is announced only to the trackers it
   * lists (#2814). */
  private?: true
  /** The addons that list the torrent, by name. */
  addons: string[]
} & Release
export type Addon = {
  ownerAccount?: string
  name: string
  /** Its listings may be asked for before a play (#3605). */
  warm?: boolean
  /** The streams the addon offers, best first. A failure throws. `patience`
   * is how long to wait, in milliseconds, in place of a play's wait; the
   * request then ends with it or with `signal`, never later (#3605). */
  streams: (
    media: Media,
    signal: AbortSignal,
    patience?: number,
  ) => Promise<Stream[]>
}
export class AddonFailure extends Error {}
class ListingTooLarge extends AddonFailure {}
class ListingNotice extends AddonFailure {
  readonly raw: number
  constructor(raw: number) {
    super('addon_unavailable')
    this.raw = raw
  }
}
export class AddonTimeout extends AddonFailure {}

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function fileName(hints: unknown) {
  return record(hints) && typeof hints.filename === 'string'
    ? hints.filename
    : undefined
}
function height(label: string) {
  return /\b4k\b|2160p/i.test(label)
    ? 2160
    : Number(/\b(1080|720|576|480|360)p\b/i.exec(label)?.[1]) || undefined
}
/** Spanish as Latin America dubs it (#3645). It is Spanish wherever a language
 * is matched: `languageBase` drops the region. */
const LATIN_SPANISH = 'es-419'
// The flags Torrentio and MediaFusion print; Portugal's flag is how they mark
// Portuguese, Brazilian releases included. One left out makes a release of
// that language pass for English (#3245).
const flags: Record<string, string> = {
  '🇵🇹': 'pt-BR',
  '🇧🇷': 'pt-BR',
  '🇬🇧': 'en',
  '🇺🇸': 'en',
  '🇪🇸': 'es',
  '🇲🇽': LATIN_SPANISH,
  '🇫🇷': 'fr',
  '🇩🇪': 'de',
  '🇮🇹': 'it',
  '🇯🇵': 'ja',
  '🇰🇷': 'ko',
  '🇨🇳': 'zh',
  '🇷🇺': 'ru',
  '🇮🇳': 'hi',
  '🇸🇦': 'ar',
  '🇹🇼': 'zh',
  '🇳🇱': 'nl',
  '🇵🇱': 'pl',
  '🇱🇹': 'lt',
  '🇱🇻': 'lv',
  '🇪🇪': 'et',
  '🇨🇿': 'cs',
  '🇸🇰': 'sk',
  '🇸🇮': 'sl',
  '🇭🇺': 'hu',
  '🇷🇴': 'ro',
  '🇧🇬': 'bg',
  '🇷🇸': 'sr',
  '🇭🇷': 'hr',
  '🇺🇦': 'uk',
  '🇬🇷': 'el',
  '🇩🇰': 'da',
  '🇫🇮': 'fi',
  '🇸🇪': 'sv',
  '🇳🇴': 'no',
  '🇹🇷': 'tr',
  '🇮🇷': 'fa',
  '🇮🇱': 'he',
  '🇻🇳': 'vi',
  '🇮🇩': 'id',
  '🇲🇾': 'ms',
  '🇹🇭': 'th',
}
const words: [RegExp, string][] = [
  [/\bportugu[eê]se?\b|\bpt-?br\b|\bdublad[oa]\b|\bnacional\b/i, 'pt-BR'],
  [/\b(?:eng|english)\b/i, 'en'],
  [/\b(?:jpn|japanese)\b/i, 'ja'],
  // "Spanish Latino" is one track, of Latin America.
  [/\bcastellano\b|(?<!\blatino[ ._-])\bspanish\b(?![ ._-]*latino\b)/i, 'es'],
  [/\blatino\b/i, LATIN_SPANISH],
  [/\b(?:ger|german|deu|deutsch)\b/i, 'de'],
  [/\b(?:ita|italian[oa]?)\b/i, 'it'],
  [/(?:\b|\dx)(?:rus|russian)\b/i, 'ru'],
]
// The language codes release names use, in a subtitle list above all.
const listed: [RegExp, string][] = [
  [/^(?:por|pt-?br|portugu[eê]se?)$/i, 'pt-BR'],
  [/^(?:eng|english)$/i, 'en'],
  [/^(?:spa|esp|spanish|castellano)$/i, 'es'],
  [/^latino$/i, LATIN_SPANISH],
  [/^(?:fre|fra|french)$/i, 'fr'],
  [/^(?:ger|german|deu|deutsch)$/i, 'de'],
  [/^(?:ita|italian[oa]?)$/i, 'it'],
  [/^(?:jpn|japanese)$/i, 'ja'],
  [/^(?:kor|korean)$/i, 'ko'],
  [/^(?:chi|chs|cht|chinese)$/i, 'zh'],
  [/^(?:rus|russian)$/i, 'ru'],
  [/^(?:ukr|ukrainian)$/i, 'uk'],
  [/^(?:hin|hindi)$/i, 'hi'],
  [/^(?:ara|arabic)$/i, 'ar'],
  [/^(?:dut|nld|dutch)$/i, 'nl'],
  [/^(?:pol|polish)$/i, 'pl'],
  [/^(?:lit|lithuanian)$/i, 'lt'],
  [/^(?:lav|latvian)$/i, 'lv'],
  [/^(?:est|estonian)$/i, 'et'],
  [/^(?:cze|ces|czech)$/i, 'cs'],
  [/^(?:slo|slk|slovak)$/i, 'sk'],
  [/^(?:slv|slovenian)$/i, 'sl'],
  [/^(?:hun|hungarian)$/i, 'hu'],
  [/^(?:rum|ron|romanian)$/i, 'ro'],
  [/^(?:bul|bulgarian)$/i, 'bg'],
  [/^(?:srp|serbian)$/i, 'sr'],
  [/^(?:hrv|croatian)$/i, 'hr'],
  [/^(?:gre|ell|greek)$/i, 'el'],
  [/^(?:dan|danish)$/i, 'da'],
  [/^(?:fin|finnish)$/i, 'fi'],
  [/^(?:swe|swedish)$/i, 'sv'],
  [/^(?:nor|norwegian)$/i, 'no'],
  [/^(?:tur|turkish)$/i, 'tr'],
  [/^(?:per|fas|persian|farsi)$/i, 'fa'],
  [/^(?:heb|hebrew)$/i, 'he'],
  [/^(?:vie|vietnamese)$/i, 'vi'],
  [/^(?:ind|indonesian)$/i, 'id'],
  [/^(?:may|msa|malay)$/i, 'ms'],
  [/^(?:tha|thai)$/i, 'th'],
]
/** The code of the language that one word of a release name names. */
export const languageCode = (token: string) =>
  listed.find(([pattern]) => pattern.test(token))?.[1]
const listedCode = (token: string) =>
  Object.hasOwn(flags, token) ? flags[token] : languageCode(token)

/** A subtitle label can introduce a list or follow it. Stop at the next
 * field so "Audio: JPN | ENG Subs" keeps the Japanese dialogue. */
function subtitleLists(text: string) {
  const subtitles = new Set<string>()
  const rest = text
    .replace(/\bsigns?(?:[ ._-]*(?:&|and)[ ._-]*songs?)?\b/gi, 'Subs')
    .replace(/\p{Regional_Indicator}{2}/gu, ' $& ')
    .replace(/\bpt-br\b/gi, 'ptbr')
    .replace(
      /\b(?:[em]?subs?|subtitles?)\b[ \t:.-]*\(([^)\n]*)\)?/gi,
      (_, list: string) => {
        for (const token of list.split(/[\s.,/+&_-]+/)) {
          const code = listedCode(token)
          if (code) subtitles.add(code)
        }
        return ' '
      },
    )
    .split(/[\n|•;[\]]/)
    .map((part) => {
      if (!/\b(?:[em]?subs?|subtitles?)\b/i.test(part)) return part
      const tokens = part.split(/[ \t:.,/+&()_-]+/).filter(Boolean)
      function removeLanguages(index: number, step: number) {
        let i = index
        while (tokens[i]) {
          const code = listedCode(tokens[i]!)
          if (!code) break
          subtitles.add(code)
          tokens[i] = ''
          i += step
        }
        return i !== index
      }
      tokens.forEach((token, i) => {
        if (!/^(?:[em]?subs?|subtitles?)$/i.test(token)) return
        if (!removeLanguages(i + 1, 1) && !/^[em]sub/i.test(token))
          removeLanguages(i - 1, -1)
      })
      return tokens.join(' ')
    })
    .join('\n')
  return { subtitles, rest }
}
/** The audio languages a stream's text names. A Portuguese release marked
 * "legendado" only has Portuguese subtitles, unless it is also
 * dubbed or dual audio. A flag of a language the text lists only as a
 * subtitle (Rutracker's `Sub (Rus Deu)`) is not audio, and a flag never adds
 * another region to a language the words already name. */
function namedLanguages(text: string) {
  const { subtitles, rest } = subtitleLists(text)
  const named = new Set<string>()
  for (const [pattern, code] of words) if (pattern.test(rest)) named.add(code)
  const found = new Set(named)
  const told = new Set([...named, ...subtitles].map(languageBase))
  for (const [flag, code] of Object.entries(flags))
    if (text.includes(flag) && !told.has(languageBase(code))) found.add(code)
  if (/legendad[oa]/i.test(text) && !/\bdublad[oa]\b|\bdual\b/i.test(text))
    found.delete('pt-BR')
  return [...found]
}

/** Ranking assumes English for untagged releases. Subtitle selection needs
 * evidence of the active language, even when only one language is listed. */
function audioOf(text: string) {
  const languages = namedLanguages(text)
  const ambiguousAudio =
    /(?:^|[^a-z])(?:dual|multi)(?:audio)?(?:[^a-z]|$)/i.test(text)
  return {
    audio: languages,
    assumedEnglish: !languages.length || undefined,
    ambiguousAudio: ambiguousAudio || undefined,
  }
}
function seedsOf(text: string) {
  const seeds = /👤\s*(\d+)/u.exec(text)?.[1]
  return seeds === undefined ? undefined : Number(seeds)
}
const text = (v: unknown) => (typeof v === 'string' ? v : '')
const validIndex = (index: unknown) =>
  index === undefined ||
  (typeof index === 'number' && Number.isSafeInteger(index) && index >= 0)
/** At most 30 trackers a torrent; a device announces to each one. */
export const MAX_TRACKERS = 30
/** An indexer's link may carry a key and a whole release name. */
const MAX_NZB_LINK = 2000
/** A literal address a public tracker never has: IPv6, loopback, private,
 * link-local, carrier-grade NAT, unspecified or a `.localhost` name. */
const local =
  /^\[|\.localhost$|^(?:0|10|127)\.|^169\.254\.|^172\.(?:1[6-9]|2\d|3[01])\.|^192\.168\.|^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./
/** A public address of `protocols` (a dotted host, no credential); anything
 * else, a stray `dht:` entry included, is not one. */
function publicUrl(value: string, protocols: RegExp, longest = 200) {
  const url = value.length <= longest ? URL.parse(value) : null
  const fine =
    url !== null &&
    protocols.test(url.protocol) &&
    !url.username &&
    !url.password &&
    url.hostname.includes('.') &&
    !local.test(url.hostname)
  return fine ? url.href : undefined
}
const torrentHash = ({ infoHash: hash }: Record<string, unknown>) =>
  typeof hash === 'string' && /^[a-f0-9]{40}$/i.test(hash)
    ? hash.toLowerCase()
    : undefined
/** The link of an NZB, as the addon wrote it: TorBox hashes it so. */
const nzbLink = ({ nzbUrl: link }: Record<string, unknown>) =>
  typeof link === 'string' && publicUrl(link, /^https?:$/, MAX_NZB_LINK)
    ? link
    : undefined
/** What a stream is of, and what names it: a torrent or an NZB; none for
 * anything else. */
function sourceOf(value: Record<string, unknown>) {
  const infoHash = torrentHash(value)
  if (infoHash) return { hash: infoHash }
  const nzb = nzbLink(value)
  if (!nzb) return
  const hash = createHash('md5').update(nzb).digest('hex')
  return { kind: 'usenet' as const, hash, nzb }
}
/** What only a torrent has. */
const swarmOf = (
  value: Record<string, unknown>,
  all: string,
  policy: ReturnType<typeof addonPolicy>,
) => ({
  seeds: seedsOf(all),
  ...addressesOf(value.sources, policy.sensitiveText),
  private: privateTorrent(value) || undefined,
})
/** Of a Stremio stream's `sources`, the `<prefix><URL>` entries that are
 * public addresses of `protocols`, at most MAX_TRACKERS. */
function sourceUrls(
  sources: unknown,
  prefix: string,
  protocols: RegExp,
  sensitive: (url: string) => boolean,
) {
  if (!Array.isArray(sources)) return
  const found = new Set<string>()
  for (const source of sources) {
    if (typeof source !== 'string' || !source.startsWith(prefix)) continue
    const url = publicUrl(source.slice(prefix.length), protocols)
    if (url && !sensitive(url)) found.add(url)
    if (found.size === MAX_TRACKERS) break
  }
  return found.size ? [...found] : undefined
}
/** A torrent's addresses in a Stremio stream's `sources`: the native
 * trackers (`tracker:` UDP or HTTP), apart from the secure WebSocket ones a
 * browser uses (`tracker:wss:`) and the web seeds (`webseed:https:`). */
function addressesOf(sources: unknown, sensitive: (url: string) => boolean) {
  return {
    trackers: sourceUrls(sources, 'tracker:', /^(?:udp|https?):$/, sensitive),
    webTrackers: sourceUrls(sources, 'tracker:', /^wss:$/, sensitive),
    webSeeds: sourceUrls(sources, 'webseed:', /^https:$/, sensitive),
  }
}
/** Whether the addon says the torrent is private, or lists it with a tracker
 * address that carries somebody's passkey. */
function privateTorrent(value: Record<string, unknown>) {
  const { behaviorHints, sources } = value
  const passkey = /[?&](?:pass|auth|torrent_pass)\w*=|\/[a-z0-9]{32,}\//i
  return (
    value.private === true ||
    (record(behaviorHints) && behaviorHints.private === true) ||
    (Array.isArray(sources) &&
      sources.some(
        (s) =>
          typeof s === 'string' && s.startsWith('tracker:') && passkey.test(s),
      ))
  )
}
/** A video that is not the film, whatever its torrent is called: fakes of a
 * film still in cinemas carry a `readme/readme.mkv` (#3598). */
const notTheFilm = (filename = '') =>
  /(?:^|\/)(?:read[ ._-]?me|sample|trailer)\.\w+$/i.test(filename)
/** What an addon says in place of a video, in a stream that opens the home page
 * of a site: Comet, "Scraping in progress, please try again" (#5104). */
function isNotice(value: unknown) {
  if (!record(value) || sourceOf(value)) return false
  const url = URL.parse(text(value.url))
  return url !== null && url.pathname === '/' && !url.search
}
/** The torrent, the NZB or else the link of a stream, with the name of its
 * file. */
function fileOf(value: Record<string, unknown>, base: string, addon: string) {
  const named = fileName(value.behaviorHints)
  const source = validIndex(value.fileIdx) ? sourceOf(value) : undefined
  if (source)
    return {
      source: { ...source, index: value.fileIdx as number | undefined },
      // Some name the NZB, and not the video in it.
      filename: named?.replace(/\.nzb$/i, ''),
    }
  const link = directOf(value, base, addon)
  return link && { source: link.source, filename: named ?? link.named }
}
function parse(
  value: unknown,
  addon: string,
  base: string,
  policy: ReturnType<typeof addonPolicy>,
): Stream[] {
  if (!record(value) || isNotice(value)) return []
  const found = fileOf(value, base, addon)
  if (!found || notTheFilm(found.filename)) return []
  const { source, filename } = found
  const label = text(value.name)
  const about = text(value.title) || text(value.description)
  const all = [label, text(value.title), text(value.description), filename]
    .filter(Boolean)
    .join('\n')
  const info = releaseInfo(label, about, filename)
  const privateNames = new Set(
    [filename, info.release].filter(
      (name): name is string => !!name && policy.sensitiveText(name),
    ),
  )
  return [
    {
      ...info,
      ...(privateNames.size && { privateNames }),
      addons: [addon],
      ...streamOffers(value.subtitles, addon, base),
      ...source,
      filename,
      resolution: height(label) ?? height(all),
      ...audioOf(all),
      ...(!('kind' in source) && swarmOf(value, all, policy)),
    },
  ]
}
/** The Stremio resource path of a film (`movie/tt1`) or an episode
 * (`series/tt1:1:2`). */
export function resource(media: Media) {
  return media.season === undefined
    ? 'movie/' + media.film
    : 'series/' +
        media.film +
        ':' +
        String(Number(media.season)) +
        ':' +
        String(Number(media.episode))
}

/** The addon at `base`, the address in the environment variable `variable`,
 * which the deploy writes from its secrets (ADR 0006): the code names no
 * addon's address. Missing, or not an addon address, the addon is off, and
 * the log says so by the variable's name, never its value. */
export function configuredAddon(
  name: string,
  variable: string,
  base: string | undefined,
  options?: AddonOptions,
) {
  if (addonAddress(base)) return stremioAddon(name, base, options)
  console.warn(
    `Addon ${name} is off: ${variable} is ${base ? 'not an http(s) address ending in /' : 'not set'}.`,
  )
}

const timedOut = ({ reason }: AbortSignal) =>
  reason instanceof DOMException && reason.name === 'TimeoutError'

function addonFailure(signal: AbortSignal) {
  return timedOut(signal)
    ? new AddonTimeout('addon_unavailable')
    : new AddonCancelled('addon_unavailable')
}
export class AddonCancelled extends AddonFailure {}

/** `work` until `signal` aborts: then a failure, and `work` goes on alone. */
export function addonUntil<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((done, fail) => {
    const stop = () => fail(addonFailure(signal))
    if (signal.aborted) {
      if (timedOut(signal)) stop()
      else fail(signal.reason)
    } else signal.addEventListener('abort', stop, { once: true })
    work.then(done, fail).finally(() => {
      signal.removeEventListener('abort', stop)
    })
  })
}

/** Limit parsing separately so repeated or invalid rows cost no ranking slots. */
const MAX_ROWS = 512
// Keep only counts beside the shared answer, including on cache hits.
const rows = new WeakMap<Stream[], number>()
export function listingRows(streams: Stream[]) {
  const raw = rows.get(streams)
  return raw === undefined
    ? { raw: streams.length, omittedRows: 0 }
    : { raw, omittedRows: Math.max(0, raw - MAX_ROWS) }
}
export function failedListingRows(error: unknown) {
  if (error instanceof ListingTooLarge)
    return { byteLimit: true, limit: 'truncated' } as const
  if (error instanceof ListingNotice) {
    const omittedRows = Math.max(0, error.raw - MAX_ROWS)
    return {
      raw: error.raw,
      omittedRows,
      listed: 0,
      limit: omittedRows ? 'truncated' : 'unknown',
    } as const
  }
  return {}
}
export const MOST_STREAMS = 256

/** Count decoded bytes, including chunked and compressed answers, before JSON. */
async function readListing(
  reply: Response,
  signal: AbortSignal,
): Promise<unknown> {
  if (!reply.body) throw new AddonFailure('addon_unavailable')
  let remaining = 2 * 1024 * 1024
  const limit = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      remaining -= chunk.byteLength
      if (remaining < 0) throw new ListingTooLarge('addon_unavailable')
      controller.enqueue(chunk)
    },
  })
  return new Response(reply.body.pipeThrough(limit, { signal })).json()
}

export type AddonOptions = {
  ownerAccount?: string
  /** How long resolution waits for the answer, in milliseconds: 8 s unless
   * given. Slower is a failure. */
  timeout?: number
  /** Headers of every request. */
  headers?: Record<string, string>
  /** For an addon that drops a search when its client hangs up: how long,
   * in milliseconds, the request goes on after resolution stopped waiting
   * for it, so the addon finishes the search and has the title the next
   * time. Without it, the request ends with the wait. */
  finish?: number
  /** Whether its listings may be asked for before a play. */
  warm?: boolean
}

/** Keeps personal links out of public deduplication, track and failure caches. */
function keepToOwner(streams: Stream[], account: string) {
  for (const stream of streams) {
    if (!stream.direct) continue
    stream.direct[playbackAccount] = account
    stream.hash = createHash('sha256')
      .update(account + ':' + stream.hash)
      .digest('hex')
  }
}

/** An addon that speaks Stremio's stream protocol at `base` (ending in `/`).
 * It sees only the catalog id: no key ever reaches it. Any failure, a slow
 * answer or a throttle included, is an `AddonFailure` of this addon alone. */
export function stremioAddon(
  name: string,
  base: string,
  { timeout = 8000, headers, finish, warm, ownerAccount }: AddonOptions = {},
): Addon {
  const policy = addonPolicy(base)
  async function ask(url: string, signal: AbortSignal) {
    const reply = await fetch(url, { redirect: 'error', headers, signal })
    if (reply.status === 429) throw new AddonFailure('addon_throttled')
    if (!reply.ok) throw new AddonFailure('addon_unavailable')
    const data = await readListing(reply, signal)
    if (!record(data) || !Array.isArray(data.streams))
      throw new AddonFailure('addon_unavailable')
    const streams: unknown[] = data.streams.slice(0, MAX_ROWS)
    // No listing yet: kept as one, it would hide the real one for half an hour.
    if (streams.length && streams.every(isNotice))
      throw new ListingNotice(data.streams.length)
    const parsed = streams.flatMap((s) => parse(s, name, base, policy))
    if (ownerAccount) keepToOwner(parsed, ownerAccount)
    rows.set(parsed, data.streams.length)
    return parsed
  }
  return {
    name,
    ownerAccount,
    warm: ownerAccount ? false : warm,
    async streams(media, signal, patience) {
      if (ownerAccount && media[playbackAccount] !== ownerAccount) return []
      const url = base + 'stream/' + resource(media) + '.json'
      const wait = AbortSignal.any([
        signal,
        AbortSignal.timeout(patience ?? timeout),
      ])
      try {
        return await (finish === undefined || patience !== undefined
          ? ask(url, wait)
          : addonUntil(ask(url, AbortSignal.timeout(finish)), wait))
      } catch (error) {
        if (wait.aborted) throw addonFailure(wait)
        throw error instanceof AddonFailure
          ? error
          : new AddonFailure('addon_unavailable')
      }
    },
  }
}

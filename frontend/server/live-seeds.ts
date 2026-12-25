// How many people share each torrent now, asked of its UDP trackers before
// source resolution ranks (#2814). An addon's own count can be days old. The
// counts only order the list: they never reach a client or a log (#2612).
import { MAX_TRACKERS, type Stream } from './addons/stremio'
import { isDirect } from './direct-http'
import { timed } from './playback-stages'
import { isUsenet } from './source-kind'
import { scrapeTrackers, udp, udpHost, type Transport } from './tracker-scrape'

/** Well-known public trackers, which most public torrents are announced to. */
export const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://explodie.org:6969/announce',
  'udp://tracker.qu.ax:6969/announce',
  'udp://exodus.desync.com:6969/announce',
]

/** A torrent's own trackers with the public ones, which always fit. A private
 * torrent keeps only its own: nobody else may hear of it. */
export function withPublicTrackers(stream: Stream): Stream {
  if (stream.private || isUsenet(stream)) return stream
  const own = stream.trackers ?? []
  const first = own.slice(0, MAX_TRACKERS - PUBLIC_TRACKERS.length)
  const trackers = new Set([...first, ...PUBLIC_TRACKERS, ...own])
  return { ...stream, trackers: [...trackers].slice(0, MAX_TRACKERS) }
}

/** The whole wait, and what is left of it once every torrent has a count. */
const LONGEST_MS = 1000
const GRACE_MS = 200
const COUNT_KEPT_MS = 15 * 60_000
const SILENCE_KEPT_MS = 5 * 60_000
const MOST_KEPT = 5000
/** Per request: torrents asked about, and trackers asked. */
const MOST_HASHES = 280
const MOST_HOSTS = 20

type Known = { expires: number; seeds?: number }
const known = new Map<string, Known>()
const asking = new Map<string, Promise<void>>()

// Tests and the e2e turn it off: they use no network.
const usual = process.env.FILMES_SEED_SCRAPE === 'off' ? undefined : udp
let transport: Transport | undefined = usual

/** Forgets every count and, with `via`, asks through it: for tests. */
export function resetLiveSeeds(via: Transport | undefined = usual) {
  known.clear()
  asking.clear()
  transport = via
}

const publicHosts = new Set(PUBLIC_TRACKERS.map(udpHost))

/** Which torrents to ask of each `host:port`, up to the cap: the public
 * trackers, then the ones most of the torrents list. */
function asksOf(streams: readonly Stream[]) {
  const asks = new Map<string, Set<string>>()
  for (const { hash, trackers = [] } of streams)
    for (const tracker of trackers) {
      const host = udpHost(tracker)
      if (host) asks.set(host, (asks.get(host) ?? new Set()).add(hash))
    }
  return new Map(
    [...asks]
      .toSorted(
        ([one, a], [other, b]) =>
          Number(publicHosts.has(other)) - Number(publicHosts.has(one)) ||
          b.size - a.size,
      )
      .slice(0, MOST_HOSTS)
      .map(([host, hashes]) => [host, [...hashes]]),
  )
}

function keep(hash: string, seeds: number | undefined) {
  known.delete(hash)
  if (known.size >= MOST_KEPT) known.delete(known.keys().next().value!)
  const kept = seeds === undefined ? SILENCE_KEPT_MS : COUNT_KEPT_MS
  known.set(hash, { expires: Date.now() + kept, seeds })
}

/** Asks about `streams` and keeps what the trackers say: the highest count,
 * since one that says 0 may just not know the torrent. For the same reason a
 * 0 does not end the wait early. */
function ask(streams: readonly Stream[], via: Transport) {
  const { promise, resolve } = Promise.withResolvers<void>()
  const counts = new Map<string, number>()
  const missing = new Set(streams.map((s) => s.hash))
  let grace: NodeJS.Timeout | undefined
  const stop = scrapeTrackers(
    asksOf(streams),
    (hash, seeds) => {
      counts.set(hash, Math.max(seeds, counts.get(hash) ?? 0))
      if (seeds > 0) missing.delete(hash)
      if (!missing.size) grace ??= setTimeout(finish, GRACE_MS)
    },
    via,
  )
  const longest = setTimeout(finish, LONGEST_MS)
  function finish() {
    clearTimeout(longest)
    clearTimeout(grace)
    stop()
    for (const { hash } of streams) {
      keep(hash, counts.get(hash))
      asking.delete(hash)
    }
    resolve()
  }
  for (const { hash } of streams) asking.set(hash, promise)
}

/** `streams` with how many people share each one now, in place of the addon's
 * count, which stays when no tracker answers. Only those `wanted` says are
 * asked about. */
export async function withLiveSeeds(
  streams: Stream[],
  wanted: (stream: Stream) => boolean = () => true,
) {
  if (!transport) return streams
  const now = Date.now()
  const asked = streams.filter((s) => !isUsenet(s) && !isDirect(s) && wanted(s))
  const unknown = asked.filter(
    ({ hash }) => !asking.has(hash) && (known.get(hash)?.expires ?? 0) <= now,
  )
  try {
    if (unknown.length && asking.size < MOST_KEPT)
      ask(unknown.slice(0, MOST_HASHES), transport)
  } catch {
    // No socket to be had: the addons' counts order the list.
  }
  const waits = asked.flatMap(({ hash }) => asking.get(hash) ?? [])
  if (waits.length) await timed('seeds', () => Promise.all(waits))
  const live = new Set(asked.map(({ hash }) => hash))
  return streams.map((s) => {
    const seeds = live.has(s.hash) ? known.get(s.hash)?.seeds : undefined
    return seeds === undefined ? s : { ...s, seeds }
  })
}

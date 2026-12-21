// The torrents of a film or an episode, from every addon at once, merged by
// infoHash and ranked for the device and the profile that asked.
import { addons as listed } from './addons/index'
import { hdrFormats } from './addons/release'
import {
  AddonFailure,
  MAX_TRACKERS,
  resource,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'

const kept = 30 * 60_000
const throttled = 60_000
const answers = new Map<string, { expires: number; streams: Stream[] }>()
const pending = new Map<string, Promise<Stream[]>>()
const resting = new Map<string, number>()

/** Forgets every cached answer and throttle: for tests. */
export function forgetAddonAnswers() {
  answers.clear()
  pending.clear()
  resting.clear()
}

async function ask(
  addon: Addon,
  media: Media,
  signal: AbortSignal,
  refresh: boolean,
) {
  const now = Date.now()
  if ((resting.get(addon.name) ?? 0) > now)
    throw new AddonFailure('addon_throttled')
  const ref = addon.name + ' ' + resource(media)
  const cached = answers.get(ref)
  if (!refresh && cached && cached.expires > now) return cached.streams
  // Only the public listing is shared. Ranking, authorization and the
  // provider URL still belong to each playback request.
  const opening = pending.get(ref)
  if (opening) return opening
  return listStreams(addon, media, signal, ref, now)
}

async function listStreams(
  addon: Addon,
  media: Media,
  signal: AbortSignal,
  ref: string,
  now: number,
) {
  const listing = addon.streams(media, signal)
  pending.set(ref, listing)
  try {
    const streams = await listing
    if (answers.size >= 500) answers.delete(answers.keys().next().value!)
    answers.set(ref, { expires: now + kept, streams })
    return streams
  } catch (error) {
    if (error instanceof AddonFailure && error.message === 'addon_throttled')
      resting.set(addon.name, now + throttled)
    throw error
  } finally {
    if (pending.get(ref) === listing) pending.delete(ref)
  }
}

/** Two addons' lists of a torrent's addresses, as one. */
function mergedTrackers(a?: string[], b?: string[]) {
  if (!a || !b) return a ?? b
  return [...new Set([...a, ...b])].slice(0, MAX_TRACKERS)
}

/** `known` with what another addon says of the same torrent: its seeds,
 * audio languages, name and what `known` did not say. */
function merged(known: Stream, stream: Stream): Stream {
  const union = <T>(a: T[] = [], b: T[] = []) => [...new Set([...a, ...b])]
  return {
    ...stream,
    ...Object.fromEntries(
      Object.entries(known).filter(([, value]) => value !== undefined),
    ),
    seeds: Math.max(known.seeds ?? 0, stream.seeds ?? 0) || known.seeds,
    audio: union(known.audio, stream.audio),
    addons: union(known.addons, stream.addons),
    hdr: hdrFormats(union(known.hdr, stream.hdr)),
    trackers: mergedTrackers(known.trackers, stream.trackers),
    webTrackers: mergedTrackers(known.webTrackers, stream.webTrackers),
    webSeeds: mergedTrackers(known.webSeeds, stream.webSeeds),
  } as Stream
}

/** Every addon's streams, one per infoHash: the first addon to list a torrent
 * keeps it, and the others add their seeds, audio languages, names and what
 * it lacked to it. Only every addon failing fails the list. */
export async function discover(
  media: Media,
  signal: AbortSignal,
  from: readonly Addon[] = listed,
  refresh = false,
) {
  const replies = await Promise.allSettled(
    from.map((addon) => ask(addon, media, signal, refresh)),
  )
  const found = new Map<string, Stream>()
  for (const reply of replies) {
    if (reply.status === 'rejected') {
      if (reply.reason instanceof AddonFailure) continue
      throw reply.reason
    }
    for (const stream of reply.value) {
      const known = found.get(stream.hash)
      found.set(stream.hash, known ? merged(known, stream) : { ...stream })
    }
  }
  if (!replies.some((r) => r.status === 'fulfilled'))
    throw new AddonFailure('addon_unavailable')
  return [...found.values()]
}

export type Ranking = {
  /** The profile's audio language (`pt-BR`, `en`...). */
  language: string
  /** The device's maximum height; none prefers the highest. */
  cap?: number
  /** A browser asks: it opens MP4 and WebM, not MKV or AVI. */
  browser?: boolean
  /** The browser's computer runs the Motor do filmes with ffmpeg, which
   * remuxes any file to HLS for it (#1940): every container plays. */
  remux?: boolean
  /** The Casa resolves through Real-Debrid. */
  debrid: boolean
  /** The device plays a bare torrent itself (the Android app's engine). */
  torrents?: boolean
  /** Torrents Real-Debrid already holds for the Casa's account. */
  cached?: ReadonlySet<string>
}

/** Whether a browser opens the file as it is: MP4 and WebM, not MKV or AVI
 * (a release without a file name is given the benefit of the doubt). */
export function browserPlays(stream: Pick<Stream, 'filename'>) {
  return !stream.filename || /\.(?:mp4|m4v|webm|mov)$/i.test(stream.filename)
}

function plays(stream: Stream, ranking: Ranking) {
  const { debrid, browser, torrents, remux } = ranking
  // Without Real-Debrid, only a device with its own torrent engine plays.
  if (!debrid) return torrents === true && !browser
  return !browser || remux === true || browserPlays(stream)
}

const held = (s: Stream, { debrid, cached }: Ranking) =>
  debrid && Boolean(cached?.has(s.hash))

/** The order source choice follows: plays on this device > audio in the
 * profile's language > quality > already cached in
 * Real-Debrid > more seeds. Ties keep the addons' order. */
export function rank(streams: readonly Stream[], ranking: Ranking) {
  const key = (s: Stream) => [
    plays(s, ranking) ? 0 : 1,
    s.audio.includes(ranking.language) ||
    (ranking.language === 'en' && s.assumedEnglish)
      ? 0
      : 1,
    -(s.resolution ?? 0),
    held(s, ranking) ? 0 : 1,
    -(s.seeds ?? 0),
  ]
  const keyed = streams
    .filter(
      (s) => ranking.cap === undefined || (s.resolution ?? 0) <= ranking.cap,
    )
    .map((stream) => ({ stream, key: key(stream) }))
  keyed.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++)
      if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i]
    return 0
  })
  return keyed.map(({ stream: { assumedEnglish, ...stream } }) =>
    assumedEnglish && !stream.audio.length
      ? { ...stream, audio: ['en'], ambiguousAudio: true }
      : stream,
  )
}

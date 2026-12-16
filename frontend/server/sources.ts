// The torrents of a film or an episode, from every addon at once, merged by
// infoHash and ranked for the device and the profile that asked.
import { addons as listed } from './addons/index'
import {
  AddonFailure,
  resource,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'

const kept = 30 * 60_000
const throttled = 60_000
const answers = new Map<string, { expires: number; streams: Stream[] }>()
const resting = new Map<string, number>()

/** Forgets every cached answer and throttle: for tests. */
export function forgetAddonAnswers() {
  answers.clear()
  resting.clear()
}

async function ask(addon: Addon, media: Media, signal: AbortSignal) {
  const now = Date.now()
  if ((resting.get(addon.name) ?? 0) > now)
    throw new AddonFailure('addon_throttled')
  const ref = addon.name + ' ' + resource(media)
  const cached = answers.get(ref)
  if (cached && cached.expires > now) return cached.streams
  try {
    const streams = await addon.streams(media, signal)
    if (answers.size >= 500) answers.delete(answers.keys().next().value!)
    answers.set(ref, { expires: now + kept, streams })
    return streams
  } catch (error) {
    if (error instanceof AddonFailure && error.message === 'addon_throttled')
      resting.set(addon.name, now + throttled)
    throw error
  }
}

/** Every addon's streams, one per infoHash: the first addon to list a torrent
 * keeps it, and the others add their seeds and audio languages to it. Only
 * every addon failing fails the list. */
export async function discover(
  media: Media,
  signal: AbortSignal,
  from: readonly Addon[] = listed,
) {
  const replies = await Promise.allSettled(
    from.map((addon) => ask(addon, media, signal)),
  )
  const merged = new Map<string, Stream>()
  for (const reply of replies) {
    if (reply.status === 'rejected') {
      if (reply.reason instanceof AddonFailure) continue
      throw reply.reason
    }
    for (const stream of reply.value) {
      const known = merged.get(stream.hash)
      if (!known) merged.set(stream.hash, { ...stream })
      else
        merged.set(stream.hash, {
          ...known,
          seeds: Math.max(known.seeds ?? 0, stream.seeds ?? 0) || known.seeds,
          audio: [...new Set([...known.audio, ...stream.audio])],
          resolution: known.resolution ?? stream.resolution,
        })
    }
  }
  if (!replies.some((r) => r.status === 'fulfilled'))
    throw new AddonFailure('addon_unavailable')
  return [...merged.values()]
}

export type Ranking = {
  /** The profile's audio language (`pt-BR`, `en`...). */
  language: string
  /** The device's maximum height; none prefers the highest. */
  cap?: number
  /** A browser asks: it opens MP4 and WebM, not MKV or AVI. */
  browser?: boolean
  /** The Casa resolves through Real-Debrid. */
  debrid: boolean
  /** Torrents Real-Debrid already holds for the Casa's account. */
  cached?: ReadonlySet<string>
}

function plays(stream: Stream, { debrid, browser }: Ranking) {
  // No device of the Finder plays a bare torrent yet.
  if (!debrid) return false
  return (
    !browser ||
    !stream.filename ||
    /\.(?:mp4|m4v|webm|mov)$/i.test(stream.filename)
  )
}

/** The order source choice follows: plays on this device > audio in the
 * profile's language > quality up to the device's cap > already cached in
 * Real-Debrid > more seeds. Ties keep the addons' order. */
export function rank(streams: readonly Stream[], ranking: Ranking) {
  const { cap, cached } = ranking
  const key = (s: Stream) => {
    const height = s.resolution ?? 0
    const over = cap !== undefined && height > cap
    return [
      plays(s, ranking) ? 0 : 1,
      s.audio.includes(ranking.language) ? 0 : 1,
      over ? 1 : 0,
      over ? height : -height,
      ranking.debrid && cached?.has(s.hash) ? 0 : 1,
      -(s.seeds ?? 0),
    ]
  }
  const keyed = streams.map((stream) => ({ stream, key: key(stream) }))
  keyed.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++)
      if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i]
    return 0
  })
  return keyed.map(({ stream }) => stream)
}

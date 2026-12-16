// A Stremio addon, as source resolution reads it: it lists the torrents of a
// film or an episode, and Real-Debrid turns the chosen one into a link. Each
// addon is a file in this folder, listed in `index.ts`.
export type Media = {
  film: string
  season?: unknown
  episode?: unknown
  from: number
  quality?: number
}
export type Stream = {
  hash: string
  index?: number
  resolution?: number
  filename?: string
}
export type Addon = {
  name: string
  /** The streams the addon offers, best first. A failure throws. */
  streams: (media: Media, signal: AbortSignal) => Promise<Stream[]>
}
export class AddonFailure extends Error {}

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function fileName(hints: unknown) {
  return record(hints) && typeof hints.filename === 'string'
    ? hints.filename
    : undefined
}
function height(label: unknown) {
  if (typeof label !== 'string') return
  return /4k/i.test(label)
    ? 2160
    : Number(/(2160|1080|720|480|360)p/i.exec(label)?.[1]) || undefined
}
function parse(value: unknown): Stream[] {
  if (
    !record(value) ||
    typeof value.infoHash !== 'string' ||
    !/^([a-f0-9]{40})$/i.test(value.infoHash)
  )
    return []
  const index = value.fileIdx
  if (
    index !== undefined &&
    !(typeof index === 'number' && Number.isSafeInteger(index) && index >= 0)
  )
    return []
  const filename = fileName(value.behaviorHints)
  const resolution = height(value.name)
  return [{ hash: value.infoHash.toLowerCase(), index, filename, resolution }]
}
/** The Stremio resource path of a film (`movie/tt1`) or an episode
 * (`series/tt1:1:2`). */
function resource(media: Media) {
  return media.season === undefined
    ? 'movie/' + media.film
    : 'series/' +
        media.film +
        ':' +
        String(Number(media.season)) +
        ':' +
        String(Number(media.episode))
}
/** An addon that speaks Stremio's stream protocol at `base` (ending in `/`).
 * It sees only the catalog id: no key ever reaches it. With `timeout`, an
 * addon slower than that many milliseconds counts as down, so one slow
 * addon never holds the others' answer. */
export function stremioAddon(
  name: string,
  base: string,
  { timeout }: { timeout?: number } = {},
): Addon {
  return {
    name,
    async streams(media, signal) {
      const data = await ask(
        base + 'stream/' + resource(media) + '.json',
        timeout === undefined
          ? signal
          : AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
      )
      if (!record(data) || !Array.isArray(data.streams))
        throw new AddonFailure('addon_unavailable')
      return data.streams.slice(0, 30).flatMap(parse)
    },
  }
}
/** The addon's answer. Refused, unreachable, too slow or not JSON is the
 * addon being down. */
async function ask(url: string, signal: AbortSignal): Promise<unknown> {
  try {
    const reply = await fetch(url, { redirect: 'error', signal })
    if (!reply.ok) throw new AddonFailure('addon_unavailable')
    return await reply.json()
  } catch (error) {
    if (error instanceof AddonFailure) throw error
    throw new AddonFailure('addon_unavailable', { cause: error })
  }
}

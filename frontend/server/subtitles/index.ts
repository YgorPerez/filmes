// The external subtitles of a file (#1942): found by its hash or its title,
// downloaded once, kept as WebVTT for every Casa, served by
// `/api/legendas/<id>.vtt`.
import { createHash } from 'node:crypto'
import {
  openSubtitlesV3,
  resource,
  type Offer,
  type SubtitleQuery,
} from './opensubtitles-v3'
import { subtitleStore, type SubtitleStore } from './store'
import { toVtt } from './vtt'

export type { SubtitleQuery } from './opensubtitles-v3'

/** A subtitle as the players get it. */
export type Subtitle = {
  id: string
  url: string
  language: string
  match: Offer['match']
}

/** How many of each match a player gets: enough to try another, few
 * enough for the panel. */
const KEPT = 3
/** A title's lookup is asked again after a week: new subtitles appear. The
 * files themselves are kept forever. */
const LOOKUP_AGE = 7 * 24 * 3600_000
const TIMEOUT = 8000

let shared: SubtitleStore | undefined
const store = () => (shared ??= subtitleStore())

/** Starts from an empty store: for tests. */
export function forgetSubtitles(path = ':memory:') {
  shared = subtitleStore(path)
}

const fileId = (source: string) =>
  createHash('sha256').update(source).digest('hex').slice(0, 32)

function trimmed(offers: Offer[]) {
  const hash = offers.filter((o) => o.match === 'hash').slice(0, KEPT)
  const imdb = offers.filter((o) => o.match === 'imdb').slice(0, KEPT)
  return [...hash, ...imdb]
}

/** The subtitles in `language` for the file, the closest fit first. A source
 * that fails gives none: the film still plays. */
export async function findSubtitles(
  query: SubtitleQuery,
  language: string,
): Promise<Subtitle[]> {
  const key = `v3 ${language} ${resource(query)}`
  const known = store().lookup(key, LOOKUP_AGE)
  let offers: Offer[]
  if (known) offers = JSON.parse(known) as Offer[]
  else {
    try {
      const signal = AbortSignal.timeout(TIMEOUT)
      offers = trimmed(await openSubtitlesV3(query, language, signal))
    } catch {
      return []
    }
    store().keepLookup(key, JSON.stringify(offers))
  }
  return offers.map(({ source, language, match }) => {
    const id = fileId(source)
    store().offer(id, source)
    return { id, url: `/api/legendas/${id}.vtt`, language, match }
  })
}

/** A file's WebVTT, downloaded the first time any Casa asks; null when the
 * id is unknown or the source gives no subtitle. */
export async function subtitleFile(id: string): Promise<string | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null
  const file = store().file(id)
  if (!file) return null
  if (file.vtt !== null) return file.vtt
  try {
    const reply = await fetch(file.source, {
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (!reply.ok) return null
    const vtt = toVtt(await reply.text())
    if (vtt) store().keepFile(id, vtt)
    return vtt
  } catch {
    return null
  }
}

/** The WebVTT kept under `id`, or null: a translation (translate.ts) looks
 * for its own before asking DeepL. */
export const keptSubtitle = (id: string) => store().file(id)?.vtt ?? null

/** Keeps a WebVTT the server made itself (a translation) under `id`, for
 * every Casa; `origin` says what it was made from. */
export function keepSubtitle(id: string, origin: string, vtt: string) {
  store().offer(id, origin)
  store().keepFile(id, vtt)
}

/** The id of a file the server makes from `origin`. */
export const madeSubtitleId = fileId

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
import {
  foundBy,
  forgetOpenSubtitlesCom,
  type LoginReader,
} from './opensubtitles-com'
import { downloadSource, NEXT_SOURCES } from './sources'
import { subtitleStore, type SubtitleStore } from './store'
import { toVtt } from './vtt'

export type { SubtitleQuery } from './opensubtitles-v3'
export type { LoginReader } from './opensubtitles-com'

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
  forgetOpenSubtitlesCom()
}

const fileId = (source: string) =>
  createHash('sha256').update(source).digest('hex').slice(0, 32)

function trimmed(offers: Offer[]) {
  const hash = offers.filter((o) => o.match === 'hash').slice(0, KEPT)
  const imdb = offers.filter((o) => o.match === 'imdb').slice(0, KEPT)
  return [...hash, ...imdb]
}

/** One source's offers, from the cache or asked; null when it failed (not
 * kept: asked again next time). */
async function offersOf(
  name: string,
  query: SubtitleQuery,
  language: string,
  ask: (signal: AbortSignal) => Promise<Offer[]>,
): Promise<Offer[] | null> {
  const key = `${name} ${language} ${resource(query)}`
  const known = store().lookup(key, LOOKUP_AGE)
  if (known) return JSON.parse(known) as Offer[]
  try {
    const offers = trimmed(await ask(AbortSignal.timeout(TIMEOUT)))
    store().keepLookup(key, JSON.stringify(offers))
    return offers
  } catch {
    return null
  }
}

/** The subtitles in `language` for the file, the closest fit first: v3's,
 * else the first of the next sources (#1956) that has one. A source that
 * fails gives none: the film still plays. `login` is the Casa's
 * OpenSubtitles account, which pays the downloads it finds. */
export async function findSubtitles(
  query: SubtitleQuery,
  language: string,
  login?: LoginReader,
): Promise<Subtitle[]> {
  let offers =
    (await offersOf('v3', query, language, (signal) =>
      openSubtitlesV3(query, language, signal),
    )) ?? []
  for (const next of NEXT_SOURCES) {
    if (offers.length) break
    offers =
      (await offersOf(next.name, query, language, (signal) =>
        next.find(query, language, signal),
      )) ?? []
  }
  return offers.map(({ source, language, match }) => {
    const id = fileId(source)
    store().offer(id, source)
    if (login) foundBy(source, login)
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
    const text = await downloadSource(file.source, AbortSignal.timeout(TIMEOUT))
    if (text === null) return null
    const vtt = toVtt(text)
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

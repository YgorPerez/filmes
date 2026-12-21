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
import { byRelease } from './release-match'
import { downloadSource, NEXT_SOURCES } from './sources'
import { subtitleStore, type SubtitleStore } from './store'
import { toVtt } from './vtt'

export type { SubtitleQuery } from './opensubtitles-v3'
export type { LoginReader } from './opensubtitles-com'

/** A subtitle as the players get it. */
export type Subtitle = Omit<Offer, 'source'> & {
  id: string
  url: string
}

const PER_LANGUAGE = 10
const group = (s: { language: string }) =>
  s.language === 'pt' ? 'pt-BR' : s.language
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

/** One source's offers, from the cache or asked; null when it failed (not
 * kept: asked again next time). */
async function offersOf(
  name: string,
  query: SubtitleQuery,
  language: string,
  ask: (signal: AbortSignal) => Promise<Offer[]>,
): Promise<Offer[] | null> {
  const key = `v3 ${name} ${language} ${resource(query)}`
  const known = store().lookup(key, LOOKUP_AGE)
  if (known) return JSON.parse(known) as Offer[]
  try {
    const groups = Map.groupBy(await ask(AbortSignal.timeout(TIMEOUT)), group)
    const offers = Array.from(groups.values()).flatMap((list) =>
      list.slice(0, PER_LANGUAGE),
    )
    store().keepLookup(key, JSON.stringify(offers))
    return offers
  } catch {
    return null
  }
}

/** v3's subtitles in every language, from one request: cached, so asked
 * once for a title. */
const addonOffers = (query: SubtitleQuery) =>
  offersOf('v3', query, '*', (signal) => openSubtitlesV3(query, signal))

/** The subtitles in `language` for the file, the closest fit first (by its
 * hash, then by its release name, #2640): v3's, else the first of the next
 * sources (#1956) that has one. A source that
 * fails gives none: the film still plays. `login` is the Casa's
 * OpenSubtitles account, which pays the downloads it finds. */
export async function findSubtitles(
  query: SubtitleQuery,
  language: string,
  login?: LoginReader,
): Promise<Subtitle[]> {
  const addon = await addonOffers(query)
  let offers = addon?.filter((s) => group(s) === language) ?? []
  for (const next of NEXT_SOURCES) {
    if (offers.length) break
    offers =
      (await offersOf(next.name, query, language, (signal) =>
        next.find(query, language, signal),
      )) ?? []
  }
  return listed(byRelease(offers, query.release), login)
}

function listed(offers: Offer[], login?: LoginReader) {
  return offers.map(({ source, ...details }) => {
    const id = fileId(source)
    store().offer(id, source)
    if (login) foundBy(source, login)
    return { id, url: `/api/legendas/${id}.vtt`, ...details }
  })
}

/** The subtitles past the first language (#2047): each of her other
 * languages as `findSubtitles` finds it, then v3's in every language she did
 * not list, for the list's "Outros idiomas". The other sources are asked
 * only for her languages. */
export async function moreLanguages(
  query: SubtitleQuery,
  primary: string,
  fallbacks: string[],
  login?: LoginReader,
) {
  const others = await Promise.all(
    fallbacks.map((language) => findSubtitles(query, language, login)),
  )
  const hers = new Set([primary, ...fallbacks])
  const rest = (await addonOffers(query))?.filter((s) => !hers.has(group(s)))
  return [...others.flat(), ...listed(byRelease(rest ?? [], query.release))]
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

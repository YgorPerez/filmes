// The external subtitles of a file (#1942): found by its hash or its title,
// downloaded once, kept as WebVTT, served by `/api/legendas/<id>.vtt`. A file
// is kept for every Casa, except OpenSubtitles.com's, which its terms let us
// keep only for the Casa that downloaded it (map #2650): its id names the
// Casa, so another Casa gets another id and downloads its own copy.
import { createHash } from 'node:crypto'
import {
  openSubtitlesV3,
  resource,
  type Offer,
  type SubtitleQuery,
} from './opensubtitles-v3'
import { forgetOpenSubtitlesCom, type LoginReader } from './opensubtitles-com'
import { downloadSource, keptPerCasa, NEXT_SOURCES } from './sources'
import { DEEPL_LANGUAGES } from './deepl'
import { defaultPath, subtitleStore, type SubtitleStore } from './store'
import { toVtt } from './vtt'

export type { SubtitleQuery } from './opensubtitles-v3'
export type { LoginReader } from './opensubtitles-com'

/** The Casa a list is for and, when it linked one, its OpenSubtitles
 * account, which pays the downloads the list leads to. */
export type ForHousehold = { household: string; login?: LoginReader }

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
/** The Casa login that pays each listed file's download, by its id; a
 * restart forgets it and the anonymous quota pays. */
const LOGINS_LIMIT = 2000
const logins = new Map<string, LoginReader>()

const fileId = (source: string) =>
  createHash('sha256').update(source).digest('hex').slice(0, 32)

/** The id of the translation (translate.ts) of the file `id` into
 * `language`. */
export const translationId = (id: string, language: string) =>
  fileId(`deepl ${language} ${id}`)

const opened = (path: string) =>
  subtitleStore(path, (id) =>
    DEEPL_LANGUAGES.map((language) => translationId(id, language)),
  )

let shared: SubtitleStore | undefined
const store = () => (shared ??= opened(defaultPath()))

/** Opens the store, which drops what map #2650 no longer lets it keep
 * before the alignments beside it (sync.ts, local.ts) are read. */
export const openSubtitleStore = () => void store()

/** Starts from an empty store, or the one at `path`: for tests. */
export function forgetSubtitles(path = ':memory:') {
  shared = opened(path)
  logins.clear()
  forgetOpenSubtitlesCom()
}

/** A found file's id: the same for every Casa, or, for a file kept per
 * Casa, the Casa's own. */
const foundId = (source: string, household: string) =>
  fileId(keptPerCasa(source) ? `casa ${household} ${source}` : source)

function payingLogin(id: string, login: LoginReader) {
  logins.delete(id)
  logins.set(id, login)
  if (logins.size > LOGINS_LIMIT) logins.delete(logins.keys().next().value!)
}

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

/** The subtitles in `language` for the file, the closest fit first: v3's,
 * else the first of the next sources (#1956) that has one. A source that
 * fails gives none: the film still plays. */
export async function findSubtitles(
  query: SubtitleQuery,
  language: string,
  asker: ForHousehold,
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
  return listed(offers, asker)
}

function listed(offers: Offer[], { household, login }: ForHousehold) {
  return offers.map(({ source, ...details }) => {
    const id = foundId(source, household)
    store().offer(id, source)
    if (login && keptPerCasa(source)) payingLogin(id, login)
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
  asker: ForHousehold,
) {
  const others = await Promise.all(
    fallbacks.map((language) => findSubtitles(query, language, asker)),
  )
  const hers = new Set([primary, ...fallbacks])
  const rest = (await addonOffers(query))?.filter((s) => !hers.has(group(s)))
  return [...others.flat(), ...listed(rest ?? [], asker)]
}

/** A file's WebVTT, downloaded the first time its id is asked for; null
 * when the id is unknown or the source gives no subtitle. */
export async function subtitleFile(id: string): Promise<string | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null
  const file = store().file(id)
  if (!file) return null
  if (file.vtt !== null) return file.vtt
  try {
    const text = await downloadSource(
      file.source,
      AbortSignal.timeout(TIMEOUT),
      logins.get(id),
    )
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

/** Keeps a WebVTT the server made itself (a translation) under `id`, which
 * says whom it is for; `origin` says what it was made from. */
export function keepSubtitle(id: string, origin: string, vtt: string) {
  store().offer(id, origin)
  store().keepFile(id, vtt)
}

/** The id of a file the server makes from `origin`. */
export const madeSubtitleId = fileId

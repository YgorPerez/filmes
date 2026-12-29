// The external subtitles of a file (#1942): found by its hash or its title,
// downloaded once, kept as WebVTT, served by `/api/legendas/<id>.vtt`. A file
// is kept for every Casa, except OpenSubtitles.com's, which its terms let us
// keep only for the Casa that downloaded it (map #2650): its id names the
// Casa by a random key, so another Casa gets another id and downloads its own
// copy, and the Casa's copies go when it is deleted.
import { outsideFailed } from '../outside-failure'
import {
  openSubtitlesV3,
  resource,
  type Offer,
  type SubtitleQuery,
} from './opensubtitles-v3'
import {
  anonymousSpent,
  forgetOpenSubtitlesCom,
  type LoginReader,
} from './opensubtitles-com'
import { byRelease } from './release-match'
import {
  downloadSource,
  keptPerCasa,
  NEXT_SOURCES,
  type NextSource,
  searches,
  sourceName,
  V3,
} from './sources'
import {
  defaultPath,
  fileId,
  openDatabase,
  subtitleStore,
  type SubtitleStore,
} from './store'
import { toVtt } from './vtt'

export type { SubtitleQuery } from './opensubtitles-v3'
export type { LoginReader } from './opensubtitles-com'
export { translationId } from './store'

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
/** What a file kept per Casa was listed for, by its id: the Casa, whose
 * login pays its download, and what to ask the next source when it has none
 * to give (#2653). A restart forgets it, and the anonymous quota pays. */
type Listing = {
  query: SubtitleQuery
  language: string
  asker: ForHousehold
}
const LISTINGS_LIMIT = 2000
const listings = new Map<string, Listing>()

let shared: SubtitleStore | undefined
const store = () => (shared ??= subtitleStore(defaultPath()))

/** The tables of an alignment store (sync.ts, local.ts), beside the found
 * subtitles: opened after them, which drops what map #2650 no longer lets
 * the server keep. */
export function openBeside(schema: string, path = defaultPath()) {
  store()
  return openDatabase(path, schema)
}

/** Starts from an empty store, or the one at `path`: for tests. */
export function forgetSubtitles(path = ':memory:') {
  shared = subtitleStore(path)
  listings.clear()
  searches.clear()
  forgetOpenSubtitlesCom()
}

/** Drops what is kept only for the Casa, when it is deleted. */
export function forgetHouseholdSubtitles(household: string) {
  store().dropHousehold(household)
  for (const [id, { asker }] of listings)
    if (asker.household === household) listings.delete(id)
}

/** The same for the Casas that went with someone. They are gone already, so
 * one that fails is logged and stops neither the others nor the answer. */
export function forgetGoneHouseholds(households: readonly string[]) {
  for (const household of households)
    try {
      forgetHouseholdSubtitles(household)
    } catch (error) {
      console.error('subtitles: those of a deleted Casa were kept', error)
    }
}

/** A found file's id: the same for every Casa, or, for a file kept per
 * Casa, the Casa's own. */
const foundId = (source: string, household: string) =>
  keptPerCasa(source)
    ? store().householdFileId(household, source)
    : fileId(source)

function keepListing(id: string, listing: Listing) {
  listings.delete(id)
  listings.set(id, listing)
  if (listings.size > LISTINGS_LIMIT)
    listings.delete(listings.keys().next().value!)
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
  // Older servers cached missing credentials as an empty search for a week.
  if (known && known !== '[]') return JSON.parse(known) as Offer[]
  const miss = 'empty ' + key
  if (store().lookup(miss, 5 * 60_000)) return []
  try {
    const groups = Map.groupBy(await ask(AbortSignal.timeout(TIMEOUT)), group)
    searches.set(name, { answered: true, at: Date.now() })
    const offers = Array.from(groups.values()).flatMap((list) =>
      list.slice(0, PER_LANGUAGE),
    )
    store().keepLookup(offers.length ? key : miss, JSON.stringify(offers))
    return offers
  } catch (error) {
    searches.set(name, { answered: false, at: Date.now() })
    outsideFailed(name, 'subtitles', error)
    return null
  }
}

/** v3's subtitles in every language, from one request: cached, so asked
 * once for a title. */
const addonOffers = (query: SubtitleQuery) =>
  offersOf(V3, query, '*', (signal) => openSubtitlesV3(query, signal))

/** The subtitles in `language` for the file, the closest fit first (by its
 * hash, then by its release name, #2640): v3's, else the first of the next
 * sources (#1956) that has one. A source that fails gives none: the film
 * still plays. */
export async function findSubtitles(
  query: SubtitleQuery,
  language: string,
  asker: ForHousehold,
): Promise<Subtitle[]> {
  const addon = await addonOffers(query)
  const offers = addon?.filter((s) => group(s) === language) ?? []
  if (offers.some((offer) => offer.language === language))
    return listed(byRelease(offers, query.release), query, asker)
  const choices = alternatives({ query, language, asker }, NEXT_SOURCES, offers)
  const first = await choices.next()
  return first.done
    ? []
    : listed(byRelease(first.value, query.release), query, asker)
}

/** Stop asking as soon as a provider can serve the requested variant.
 * Resume after a failed stand-in, deferring generic-only answers. */
async function* alternatives(
  { query, language, asker }: Listing,
  sources: readonly NextSource[],
  addon: Offer[] = [],
) {
  const generic: Offer[][] = addon.length ? [addon] : []
  for (const next of sources) {
    const found = await nextOffers(next, query, language, asker)
    if (found.some((offer) => offer.language === language)) yield found
    else if (found.length) generic.push(found)
  }
  yield* generic
}

/** One of the next sources' offers for the Casa. While the app key's
 * anonymous quota is spent, a Casa without its own account gets from
 * OpenSubtitles.com only the files it already has (#2653). */
async function nextOffers(
  next: NextSource,
  query: SubtitleQuery,
  language: string,
  { household, login }: ForHousehold,
) {
  if (!next.configured()) return []
  const offers =
    (await offersOf(next.name, query, language, (signal) =>
      next.find(query, language, signal),
    )) ?? []
  if (!next.perCasa || !anonymousSpent()) return offers
  try {
    if (await login?.()) return offers
  } catch (error) {
    outsideFailed(next.name, 'subtitle account', error)
  }
  return offers.filter(
    ({ source }) => keptSubtitle(foundId(source, household)) !== null,
  )
}

function listed(
  offers: Offer[],
  query: SubtitleQuery,
  asker: ForHousehold,
): Subtitle[] {
  return offers.map(({ source, ...details }) => {
    const id = foundId(source, asker.household)
    store().offer(id, source)
    if (keptPerCasa(source))
      keepListing(id, { query, language: group(details), asker })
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
  return [
    ...others.flat(),
    ...listed(byRelease(rest ?? [], query.release), query, asker),
  ]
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
      listings.get(id)?.asker.login,
    )
    if (text === null) return null
    const vtt = toVtt(text)
    if (vtt) store().keepFile(id, vtt)
    return vtt
  } catch (error) {
    outsideFailed(sourceName(file.source), 'subtitle file', error)
    return null
  }
}

/** A file's WebVTT or, when OpenSubtitles.com does not give it (without a
 * Casa account its quota is a few downloads a day, #2653), the closest one
 * the sources after it have in its language: `standIn` is that one, kept
 * under its own id. Null when no source gives any. */
export async function subtitleOrNext(
  id: string,
): Promise<{ vtt: string; standIn?: Subtitle } | null> {
  const vtt = await subtitleFile(id)
  if (vtt !== null) return { vtt }
  const wanted = listings.get(id)
  if (!wanted) return null
  const remaining = NEXT_SOURCES.filter((next) => !next.perCasa)
  for await (const offers of alternatives(wanted, remaining)) {
    const [standIn] = listed(offers.slice(0, 1), wanted.query, wanted.asker)
    const file = standIn && (await subtitleFile(standIn.id))
    if (file) return { vtt: file, standIn }
  }
  return null
}

/** What an address answers with. Only a `final` answer may be cached for
 * good: another source's stand-in, or a file its reference could not align
 * yet, gives way to the address's own later. */
export type Served = { vtt: string; final: boolean }

/** What `subtitleOrNext` found, to serve under the id it was asked by. */
export const servedAs = (
  found: { vtt: string; standIn?: Subtitle } | null,
): Served | null => found && { vtt: found.vtt, final: !found.standIn }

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

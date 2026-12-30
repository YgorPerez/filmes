// The external subtitles of a file (#1942): found by its hash or its title,
// downloaded once, kept as WebVTT, served by `/api/legendas/<id>.vtt`. A file
// is kept for every Casa, except OpenSubtitles.com's, which its terms let us
// keep only for the Casa that downloaded it (map #2650): its id names the
// Casa by a random key, so another Casa gets another id and downloads its own
// copy, and the Casa's copies go when it is deleted.
import { signs, subtitleRank } from '@filmes/finder/subtitles'
import { AnswerError, outsideFailed } from '../outside-failure'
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
/** A listing remembers which providers remain after a failed download.
 * Only a Casa-specific address may hold its login (#2653). */
type Listing = {
  query: SubtitleQuery
  language: string
  asker: ForHousehold
  remaining: readonly NextSource[]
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
  cancel?: AbortSignal,
): Promise<Offer[] | null> {
  const key = `v5 ${name} ${language} ${resource(query)}`
  const known = store().lookup(key, LOOKUP_AGE)
  // Older servers cached missing credentials as an empty search for a week.
  if (known && known !== '[]') return JSON.parse(known) as Offer[]
  const miss = 'empty ' + key
  if (store().lookup(miss, 5 * 60_000)) return []
  try {
    const timeout = AbortSignal.timeout(TIMEOUT)
    const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout
    signal.throwIfAborted()
    const offers = await ask(signal)
    signal.throwIfAborted()
    searches.set(name, { answered: true, at: Date.now() })
    store().keepLookup(offers.length ? key : miss, JSON.stringify(offers))
    return offers
  } catch (error) {
    if (cancel?.aborted) throw cancel.reason
    searches.set(name, { answered: false, at: Date.now() })
    outsideFailed(name, 'subtitles', error)
    return null
  }
}

/** v3's subtitles in every language, from one request: cached, so asked
 * once for a title. */
const addonOffers = (query: SubtitleQuery, cancel?: AbortSignal) =>
  offersOf(V3, query, '*', (signal) => openSubtitlesV3(query, signal), cancel)

/** Prefer full dialogue in the requested variant, then hash and release
 * fit within that tier. A source that fails gives none: the film still plays. */
export async function findSubtitles(
  query: SubtitleQuery,
  language: string,
  asker: ForHousehold,
): Promise<Subtitle[]> {
  const addon = await addonOffers(query)
  const offers = addon?.filter((s) => group(s) === language) ?? []
  const choices = alternatives(
    { query, language, asker, remaining: NEXT_SOURCES },
    offers,
  )
  const first = await choices.next()
  return first.done ? [] : listed(first.value, query, asker)
}

const rank = (offer: Offer) =>
  subtitleRank({ language: offer.language, label: offer.release }, group(offer))

const preferred = (a: Offer, b: Offer) => rank(a) - rank(b)

// Even two hash hits with the same release label may have different timings.
// Only the provider's file address identifies a duplicate.
function ranked(offers: Offer[], release?: string) {
  const ordered = byRelease(offers, release).toSorted(preferred)
  return Array.from(
    Map.groupBy(ordered, (o) => o.source).values(),
    ([first]) => first!,
  )
}

/** Ask sequentially: a complete exact answer saves the next provider's
 * request. Resume only on failure, keeping lesser answers in reserve. */
async function* alternatives(
  listing: Listing,
  offers: Offer[] = [],
  deferred: Offer[][] = [],
): AsyncGenerator<Offer[]> {
  const { query, language, asker } = listing
  const ordered = ranked(offers, query.release).slice(0, PER_LANGUAGE)
  if (ordered.length) {
    const best = ordered[0]!
    if (best.language === language && !signs({ label: best.release }))
      yield ordered
    else deferred.push(ordered)
  }
  const [next, ...remaining] = listing.remaining
  if (!next) {
    yield* deferred.sort((a, b) => preferred(a[0]!, b[0]!))
    return
  }
  const found = await nextOffers(next, query, language, asker)
  yield* alternatives({ ...listing, remaining }, found ?? [], deferred)
}

/** One of the next sources' offers for the Casa. While the app key's
 * anonymous quota is spent, a Casa without its own account gets from
 * OpenSubtitles.com only the files it already has (#2653). */
async function nextOffers(
  next: NextSource,
  query: SubtitleQuery,
  language: string,
  { household, login }: ForHousehold,
  cancel?: AbortSignal,
  coverage?: { quotaExcluded: number },
) {
  if (!next.configured()) return []
  const offers = await offersOf(
    next.name,
    query,
    language,
    (signal) => next.find(query, language, signal),
    cancel,
  )
  if (!offers || !next.perCasa || !anonymousSpent()) return offers
  try {
    if (await login?.()) return offers
  } catch (error) {
    outsideFailed(next.name, 'subtitle account', error)
  }
  const kept = offers.filter(
    ({ source }) => keptSubtitle(foundId(source, household)) !== null,
  )
  if (coverage) coverage.quotaExcluded += offers.length - kept.length
  return kept
}

function listingAddress(source: string, asker: ForHousehold) {
  const provider = sourceName(source)
  const remaining = NEXT_SOURCES.slice(
    NEXT_SOURCES.findIndex((next) => next.name === provider) + 1,
  ).filter((next) => !next.perCasa || next.configured())
  const id = foundId(source, asker.household)
  store().offer(id, source)
  if (remaining.some((next) => next.perCasa)) {
    // A v3 address that can fall through to a private copy belongs to
    // this Casa. Its pointer keeps v3's own bytes shared across Casas.
    const address = store().householdFileId(asker.household, source)
    store().offer(address, 'v3:' + id)
    return { id: address, remaining, asker }
  }
  // Public addresses never retain credentials or consult a private source.
  return {
    id,
    remaining,
    asker: keptPerCasa(source) ? asker : { household: '' },
  }
}

function listed(
  offers: Offer[],
  query: SubtitleQuery,
  asker: ForHousehold,
): Subtitle[] {
  return offers.map(({ source, ...details }) => {
    const { id, ...context } = listingAddress(source, asker)
    if (context.remaining.length)
      keepListing(id, { query, language: group(details), ...context })
    return { id, url: `/api/legendas/${id}.vtt`, ...details }
  })
}

const SEARCH_LIMIT = 6
const SEARCH_WORKERS = 3
const EXPANSION_MS = 2500

/** The addon covers all languages in one call. Only expand configured
 * languages, with one search per provider and language and no downloads. */
export async function moreLanguages(
  query: SubtitleQuery,
  primary: string,
  fallbacks: string[],
  asker: ForHousehold,
  cancel?: AbortSignal,
  initial = false,
  canTranslate?: () => Promise<boolean>,
) {
  const languages = [primary, ...fallbacks]
  const providers = NEXT_SOURCES.filter((next) => next.configured())
  const addon = await addonOffers(query, cancel)
  const groups = Map.groupBy(addon ?? [], group)
  const coverage = {
    answered: Number(!!addon),
    failed: Number(!addon),
    truncated: 0,
    skipped: 0,
    quotaExcluded: 0,
    unconfigured: NEXT_SOURCES.length - providers.length,
  }
  const deadline = AbortSignal.timeout(EXPANSION_MS)
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline
  let remaining = initial ? 0 : SEARCH_LIMIT
  async function expand(requested: string[]) {
    const tasks = requested.flatMap((language) =>
      providers.map((next) => ({ language, next })),
    )
    // Reserve slots in profile/provider order. Completion order never breaks ties.
    const pending = tasks.slice(0, remaining)
    remaining -= pending.length
    coverage.skipped += tasks.length - pending.length
    const batches: Offer[][] = []
    async function worker() {
      while (pending.length && !signal.aborted) {
        const task = pending.shift()!
        try {
          const offers = await nextOffers(
            task.next,
            query,
            task.language,
            asker,
            signal,
            coverage,
          )
          if (offers) {
            coverage.answered++
            batches[tasks.indexOf(task)] = offers
          } else coverage.failed++
        } catch (error) {
          if (signal.reason !== error || cancel?.aborted) throw error
          outsideFailed(task.next.name, 'subtitles', error)
          coverage.failed++
        }
      }
    }
    await Promise.all(Array.from({ length: SEARCH_WORKERS }, worker))
    cancel?.throwIfAborted()
    coverage.skipped += pending.length
    for (const [lang, offers] of Map.groupBy(batches.flat(), group))
      groups.set(lang, [...(groups.get(lang) ?? []), ...offers])
  }
  await expand(languages)
  // Translation can only spend slots and time left by the profile languages.
  if (
    !initial &&
    !languages.includes('en') &&
    !groups.has(primary) &&
    !groups.has('en') &&
    providers.length &&
    (await canTranslate?.())
  ) {
    await expand(['en'])
  }
  const ordered = new Set([...languages, ...groups.keys()])
  let more = coverage.skipped > 0
  const offers = Array.from(ordered).flatMap((language) => {
    const options = ranked(groups.get(language) ?? [], query.release)
    const limit =
      !initial && languages.includes(language) ? 2 * PER_LANGUAGE : PER_LANGUAGE
    if (languages.includes(language) && options.length > limit) more = true
    coverage.truncated += Math.max(0, options.length - limit)
    return options.slice(0, limit)
  })
  const primaryFound = groups.has(primary)
  return {
    primaryFound,
    subtitles: listed(offers, query, asker),
    coverage,
    more: initial && (more || !primaryFound),
  }
}

/** A file's WebVTT, downloaded the first time its id is asked for; null
 * when the id is unknown or the source gives no subtitle. */
export async function subtitleFile(id: string): Promise<string | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null
  const file = store().file(id)
  if (!file) return null
  if (file.vtt !== null) return file.vtt
  if (file.source.startsWith('v3:')) return subtitleFile(file.source.slice(3))
  try {
    const text = await downloadSource(
      file.source,
      AbortSignal.timeout(TIMEOUT),
      keptPerCasa(file.source) ? listings.get(id)?.asker.login : undefined,
    )
    if (text === null) throw new AnswerError('empty')
    const vtt = toVtt(text)
    if (!vtt) throw new AnswerError('malformed')
    store().keepFile(id, vtt)
    return vtt
  } catch (error) {
    outsideFailed(sourceName(file.source), 'subtitle file', error)
    return null
  }
}

/** A file's WebVTT or the best available substitute from a later source.
 * A substitute is always kept under its own id. */
export async function subtitleOrNext(
  id: string,
): Promise<{ vtt: string; standIn?: Subtitle } | null> {
  const vtt = await subtitleFile(id)
  if (vtt !== null) return { vtt }
  const wanted = listings.get(id)
  if (!wanted) return null
  return tryNext(wanted, alternatives(wanted))
}

/** At most one distinct file per later provider. Only a failed download
 * advances the iterator, so unused searches and downloads cost no quota. */
async function tryNext(
  wanted: Listing,
  choices: AsyncGenerator<Offer[]>,
): Promise<{ vtt: string; standIn: Subtitle } | null> {
  const choice = await choices.next()
  if (choice.done) return null
  const best = choice.value[0]!
  // A successful signs-only response would stop the player's dialogue retry.
  if (signs({ label: best.release })) return tryNext(wanted, choices)
  const standIn = listed([best], wanted.query, wanted.asker)[0]!
  const vtt = await subtitleFile(standIn.id)
  return vtt ? { vtt, standIn } : tryNext(wanted, choices)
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
export function keptSubtitle(id: string): string | null {
  const file = store().file(id)
  if (file?.source.startsWith('v3:'))
    return store().file(file.source.slice(3))?.vtt ?? null
  return file?.vtt ?? null
}

/** Keeps a WebVTT the server made itself (a translation) under `id`, which
 * says whom it is for; `origin` says what it was made from. */
export function keepSubtitle(id: string, origin: string, vtt: string) {
  store().offer(id, origin)
  store().keepFile(id, vtt)
}

/** The id of a file the server makes from `origin`. */
export const madeSubtitleId = fileId

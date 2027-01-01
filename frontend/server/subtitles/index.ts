// The external subtitles of a file (#1942): found by its hash or its title,
// downloaded once, kept as WebVTT, served by `/api/legendas/<id>.vtt`. A file
// is kept for every Casa, except OpenSubtitles.com's, which its terms let us
// keep only for the Casa that downloaded it (map #2650): its id names the
// Casa by a random key, so another Casa gets another id and downloads its own
// copy, and the Casa's copies go when it is deleted.
import { unescape as decodePath } from 'node:querystring'
import { signs, subtitleRank } from '@filmes/finder/subtitles'
import {
  conflictsWithCanonical,
  episodeCode,
  episodeMapping,
  formerMapping,
  matchesEpisode,
  matchesFormerEpisode,
} from '../episode-mapping'
import { AnswerError, outsideFailed } from '../outside-failure'
import {
  openSubtitlesV3,
  resource,
  type Offer as ProviderOffer,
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
import { fetchPublic, headerBytes, linkFailureOf } from '../public-fetch'
import {
  forgetInline,
  inlinePolicy,
  resolveInline,
  type InlineOffers,
  type InlineReader,
} from './inline'
import { inlineVtt, toVtt } from './vtt'

export type { SubtitleQuery } from './opensubtitles-v3'
export type { LoginReader } from './opensubtitles-com'
export { translationId } from './store'

/** The Casa a list is for and, when it linked one, its OpenSubtitles
 * account, which pays the downloads the list leads to. */
export type ForHousehold = { household: string; login?: LoginReader }

type Offer = Omit<ProviderOffer, 'names'> & { release?: string }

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
  forgetInline(household)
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
async function lookup(
  identity: string,
  name: string,
  query: SubtitleQuery,
  language: string,
  ask: () => Promise<Offer[]>,
  signal: AbortSignal,
  cancel?: AbortSignal,
): Promise<Offer[] | null> {
  const target = name === V3 ? query : { ...query, release: undefined }
  // v6 discarded conflicting names before checking episode identity.
  const key = `v7 ${name} ${language} ${identity} ${fileId(resource(target))}`
  const known = store().lookup(key, LOOKUP_AGE)
  // Older servers cached missing credentials as an empty search for a week.
  if (known && known !== '[]') return JSON.parse(known) as Offer[]
  const miss = 'empty ' + key
  if (store().lookup(miss, 5 * 60_000)) return []
  try {
    signal.throwIfAborted()
    const offers = await ask()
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

function forEpisode(target: SubtitleQuery, name: string) {
  if (!target.season) return true
  const code = episodeCode(name)
  return code === undefined || code === target.season + ':' + target.episode
}

function alternateMapping(query: SubtitleQuery) {
  const { imdb: film, season, episode, release, catalogEpisode } = query
  const mapping = episodeMapping({ film, season, episode })
  if (!mapping) return
  if (
    release &&
    (!forEpisode({ ...query, ...mapping.provider }, release) ||
      !matchesEpisode(mapping, release, catalogEpisode))
  )
    return
  return mapping
}

function canonicalNames(query: SubtitleQuery) {
  const { imdb: film, season, episode, catalogEpisode } = query
  const media = { film, season, episode }
  const mapping = episodeMapping(media)
  const former = formerMapping(media)
  // One name must identify the episode on its own. Check all together
  // for contradictions even when another name is just a filename.
  return (names: string[]) => {
    if (former)
      return (
        names.some((release) => matchesFormerEpisode(former, { release })) &&
        matchesFormerEpisode(former, { release: names.join(' ') })
      )
    return (
      !mapping ||
      names.every(
        (name) => !conflictsWithCanonical(mapping, name, catalogEpisode),
      )
    )
  }
}

function alternateNames(
  query: SubtitleQuery,
  mapping: NonNullable<ReturnType<typeof alternateMapping>>,
) {
  return (names: string[]) =>
    names.some((name) => matchesEpisode(mapping, name, query.catalogEpisode)) &&
    matchesEpisode(mapping, names.join(' '), query.catalogEpisode)
}

async function offersOf(
  name: string,
  query: SubtitleQuery,
  language: string,
  ask: (target: SubtitleQuery, signal: AbortSignal) => Promise<ProviderOffer[]>,
  cancel?: AbortSignal,
) {
  const { imdb: film, season, episode, catalogEpisode } = query
  const identity = fileId(
    JSON.stringify([film, season, episode, catalogEpisode]),
  )
  const timeout = AbortSignal.timeout(TIMEOUT)
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout
  const search = async (
    target: SubtitleQuery,
    accepts: (names: string[]) => boolean,
  ) => {
    const run = (request: SubtitleQuery) =>
      lookup(
        identity,
        name,
        request,
        language,
        async () =>
          (await ask(request, signal)).flatMap(({ names, ...offer }) => {
            if (!names.every((name) => forEpisode(target, name))) return []
            return accepts(names) ? [{ ...offer, release: names[0] }] : []
          }),
        signal,
        cancel,
      )
    const offers = await run(target)
    if (name !== V3 || offers?.length || signal.aborted) return offers
    const plain = { imdb: film, season: target.season, episode: target.episode }
    return resource(plain) === resource(target) ? offers : run(plain)
  }
  const canonical = search(query, canonicalNames(query))
  const alternateEpisode = alternateMapping(query)
  if (!alternateEpisode) return canonical
  // A provider number also names an older episode. Verify each answer,
  // even when the playing file itself was positively identified.
  const alternate = search(
    { ...query, ...alternateEpisode.provider },
    alternateNames(query, alternateEpisode),
  )
  const results = await Promise.all([canonical, alternate])
  if (results.every((list) => !list)) return null
  return results.flatMap((list) => list ?? [])
}

/** v3's subtitles in every language, from one request: cached, so asked
 * once for a title. */
const addonOffers = (query: SubtitleQuery, cancel?: AbortSignal) =>
  offersOf(V3, query, '*', openSubtitlesV3, cancel)

/** The dialogue v3 has for the title in every language, under ids every Casa
 * shares (#5461): from the lookup the list already made, with no quota. */
export async function sharedSubtitles(query: SubtitleQuery) {
  const offers = (await addonOffers(query)) ?? []
  return offers
    .filter((offer) => !signs({ label: offer.release }))
    .map(({ source, ...details }): Subtitle => {
      const id = fileId(source)
      store().offer(id, source)
      return { id, url: `/api/legendas/${id}.vtt`, ...details }
    })
}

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
// Inline addresses can resolve differently under each addon's policy.
function ranked<T extends Offer>(
  offers: T[],
  release?: string,
  identity: (offer: T) => string = (offer) => offer.source,
) {
  const ordered = byRelease(offers, release).toSorted(preferred)
  return Array.from(
    Map.groupBy(ordered, identity).values(),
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
  const found = await offersOf(
    next.name,
    query,
    language,
    (target, signal) => next.find(target, language, signal),
    cancel,
  )
  if (!found) return null
  // Keep the episode in the stored private source too: Casa deletion
  // derives the file id from that source, including for translations.
  const offers = next.perCasa ? privateOffers(found, query) : found
  if (!next.perCasa || !anonymousSpent()) return offers
  if (await hasAccount(next.name, login)) return offers
  const kept = offers.filter(
    ({ source }) => keptSubtitle(foundId(source, household)) !== null,
  )
  if (coverage) coverage.quotaExcluded += offers.length - kept.length
  return kept
}

/** Whether the Casa has an account of its own at `source`. */
async function hasAccount(source: string, login: ForHousehold['login']) {
  try {
    return Boolean(await login?.())
  } catch (error) {
    outsideFailed(source, 'subtitle account', error)
    return false
  }
}

function privateOffers(found: Offer[], query: SubtitleQuery) {
  if (!query.season) return found
  return found.map((offer) => ({
    ...offer,
    source: offer.source + '#' + episodeKey(query),
  }))
}

const episodeKey = (query: SubtitleQuery) =>
  [query.imdb, query.season, query.episode].join(':')

function listingAddress(
  source: string,
  asker: ForHousehold,
  query: SubtitleQuery,
) {
  const provider = sourceName(source)
  const remaining = NEXT_SOURCES.slice(
    NEXT_SOURCES.findIndex((next) => next.name === provider) + 1,
  ).filter((next) => !next.perCasa || next.configured())
  const key =
    query.season && !keptPerCasa(source)
      ? episodeKey(query) + ' ' + source
      : source
  const id = foundId(key, asker.household)
  store().offer(id, source)
  if (remaining.some((next) => next.perCasa)) {
    // A v3 address that can fall through to a private copy belongs to
    // this Casa. Its pointer keeps v3's own bytes shared across Casas.
    const address = store().householdFileId(asker.household, key)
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
    const { id, ...context } = listingAddress(source, asker, query)
    if (context.remaining.length)
      keepListing(id, { query, language: group(details), ...context })
    return { id, url: `/api/legendas/${id}.vtt`, ...details }
  })
}

const SEARCH_LIMIT = 6
const SEARCH_WORKERS = 3
const EXPANSION_MS = 2500

function expansion(
  query: SubtitleQuery,
  asker: ForHousehold,
  providers: NextSource[],
  groups: Map<string, Offer[]>,
  coverage: {
    answered: number
    failed: number
    skipped: number
    quotaExcluded: number
  },
  initial: boolean,
  cancel?: AbortSignal,
) {
  const deadline = AbortSignal.timeout(EXPANSION_MS)
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline
  // A mapped provider search asks for both episode numbers.
  const cost = alternateMapping(query) ? 2 : 1
  let remaining = initial ? 0 : SEARCH_LIMIT
  return async function expand(requested: string[]) {
    const tasks = requested.flatMap((language) =>
      providers.map((next) => ({ language, next })),
    )
    // Reserve slots in profile/provider order. Completion order never breaks ties.
    const pending = tasks.slice(0, Math.floor(remaining / cost))
    remaining -= pending.length * cost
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
}

/** What was asked before any language is expanded. */
const firstCoverage = (answered: boolean, providers: number) => ({
  answered: Number(answered),
  failed: Number(!answered),
  truncated: 0,
  skipped: 0,
  quotaExcluded: 0,
  unconfigured: NEXT_SOURCES.length - providers,
})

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
  const requestedLanguages = new Set(languages)
  const providers = NEXT_SOURCES.filter((next) => next.configured())
  const addon = await addonOffers(query, cancel)
  const groups = Map.groupBy(addon ?? [], group)
  const coverage = firstCoverage(!!addon, providers.length)
  const expand = expansion(
    query,
    asker,
    providers,
    groups,
    coverage,
    initial,
    cancel,
  )
  await expand(languages)
  // Translation can only spend slots and time left by the profile languages.
  if (
    !initial &&
    !requestedLanguages.has('en') &&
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
      !initial && requestedLanguages.has(language)
        ? 2 * PER_LANGUAGE
        : PER_LANGUAGE
    if (requestedLanguages.has(language) && options.length > limit) more = true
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

// Provider text is private evidence, even when a filename doubles as a label.
function inlineRelease(names: string[]) {
  if (names.some((label) => signs({ label }))) return 'Forced'
  return names.some((name) => /^full$/i.test(name)) ? 'Full' : undefined
}

/** Inline offers belong to this stream, but a conflicting episode name
 * still vetoes a file before we fetch it. */
export function selectedOffers(
  offers: InlineOffers,
  query: SubtitleQuery,
  language: string,
) {
  if (!offers.length) return []
  const canonical = canonicalNames(query)
  const alternate = alternateMapping(query)
  const accepted = offers.flatMap(({ names: labels, ...offer }) => {
    // Signed paths are evidence only. Never put them in the public release.
    const filename = decodePath(
      new URL(offer.source).pathname.split('/').at(-1)!,
    )
    const names = [...labels, filename]
    const direct =
      names.every((name) => forEpisode(query, name)) && canonical(names)
    if (!direct) {
      if (!alternate || !alternateNames(query, alternate)(names)) return []
      const target = { ...query, ...alternate.provider }
      if (!names.every((name) => forEpisode(target, name))) return []
    }
    return [{ ...offer, release: inlineRelease(names) }]
  })
  return ranked(accepted, query.release, (offer) => offer[inlinePolicy].id)
    .sort(
      (a, b) => Number(group(b) === language) - Number(group(a) === language),
    )
    .slice(0, 8)
}

const MAX_BYTES = 1024 * 1024

type SelectedOffer = ReturnType<typeof selectedOffers>[number]

function privateDialogue(
  text: string,
  sensitive: (text: string) => boolean,
  secrets: Set<string>,
) {
  for (let depth = 0; depth < 4; depth++) {
    if (sensitive(text) || /https?:|\/\//i.test(text)) return true
    for (const key of secrets) if (text.includes(key)) return true
    const plain = decodePath(text)
      .replace(/<[^<>]*>/g, '')
      .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => {
        const point = Number(code.replace(/^x/i, '0x'))
        return point <= 0x10ffff ? String.fromCodePoint(point) : ''
      })
    if (plain === text) return false
    text = plain
  }
  return true
}

async function downloadInline(offer: SelectedOffer, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(3000)])
  try {
    const policy = offer[inlinePolicy]
    const secrets = new Set<string>()
    const { reply } = await fetchPublic(offer.source, {
      allowRequest: (url) => {
        for (const [name, value] of url.searchParams) {
          if (/^(?:season|episode)$/i.test(name) && /^\d{1,4}$/.test(value))
            continue
          if (value || name) secrets.add(value || name)
        }
        return policy.allowRequest(url)
      },
      method: 'GET',
      headers: {},
      signal,
    })
    const bytes = await headerBytes(reply, MAX_BYTES + 1)
    if (!bytes || bytes.length > MAX_BYTES) {
      console.warn('inline subtitles', bytes ? 'oversize' : reply.status)
      return null
    }
    const result = inlineVtt(new TextDecoder().decode(bytes), (text) =>
      privateDialogue(text, policy.sensitiveText, secrets),
    )
    if ('reason' in result) {
      console.warn('inline subtitles', result.reason)
      return null
    }
    return result.vtt
  } catch (error) {
    const { kind, detail } = linkFailureOf(error, signal)
    console.warn('inline subtitles', kind, detail)
    return null
  }
}

export async function inlineSubtitles(
  selected: SelectedOffer[],
  signal: AbortSignal,
  token: unknown,
  reader?: InlineReader,
) {
  signal.throwIfAborted()
  const checked = await Promise.all(
    selected.map(async (offer) => {
      const { language, provider, match, hearingImpaired, release } = offer
      const id = await resolveInline(
        token,
        offer[inlinePolicy].id,
        () => downloadInline(offer, signal),
        reader,
      )
      if (!id) return null
      return {
        language,
        provider,
        match,
        hearingImpaired,
        release,
        id,
        url: '/api/legendas/' + id + '.vtt',
      }
    }),
  )
  signal.throwIfAborted()
  return checked.filter((s) => s !== null)
}

/** Whether reading the file of `id` costs nobody's quota: it is here already, or
 * comes from v3, which has none (#5462). */
export function readsFree(id: string) {
  const source = store().file(id)?.source
  return (
    source !== undefined &&
    (keptSubtitle(id) !== null ||
      source.startsWith('v3:') ||
      sourceName(source) === V3)
  )
}

/** What names a subtitle for every Casa, by the id a player got: the file of
 * its source, also for a copy kept per Casa. Null for an unknown id. */
export function subtitleKey(id: string): string | null {
  const source = store().file(id)?.source
  if (source === undefined) return null
  if (source.startsWith('v3:')) return source.slice(3)
  return keptPerCasa(source) ? fileId(source) : id
}

/** What names the file that plays, for what is kept of it: the OpenSubtitles
 * hash of its first and last 64 KiB, with its size. Null without them: a title,
 * a release name or a place in a torrent may be of another file. */
export const fileKey = ({ hash, size }: Pick<SubtitleQuery, 'hash' | 'size'>) =>
  hash && size ? `${hash}-${size}` : null

/** The id of a file the server makes from `origin`. */
export const madeSubtitleId = fileId

// The torrents and NZBs of a film or an episode, from every addon at once,
// merged by file and ranked for the device and the profile that asked.
import { setImmediate as turn } from 'node:timers/promises'
import { castDelivery, languageBase } from '@filmes/finder/source-details'
import { addons as listed, disabled } from './addons/index'
import { episodeEntry, episodeMapping, matchedFiles } from './episode-mapping'
import { hdrFormats, uhdOriginOf } from './addons/release'
import { asKnown, knownSufficient } from './known-sufficient'
import { isDirect, playbackAccount } from './direct-http'
import {
  groupsOf,
  leadEquivalents,
  likenessOf,
  namedLikeness,
} from './equivalent-files'
import type { Copy, ResumeCount } from './resume-counts'
import { conversionCost, withLinks, type Place } from './direct-rank'
import {
  askedLanguages,
  lacksAudio,
  linkAudio,
  linkTracks,
  speaksAny,
} from './direct-tracks'
import { isUnstated, tracksByFile, withHeardAudio } from './heard-audio'
import { withPublicTrackers } from './live-seeds'
import { asSearch } from './play-first'
import { lacksDecoder, readsLinks, withTrackCodecs } from './self-sufficient'
import {
  observed,
  logListingFailure,
  observeListing,
  timed,
  type Loss,
  type ProviderCounts,
} from './playback-stages'
import { listedFile } from './source-numbers'
import { playbackFile, rememberListing } from './playback-file'
import type {
  PlaybackContext,
  PlaybackRoute,
  Standing,
} from './playback-aggregates'
import {
  AddonFailure,
  AddonTimeout,
  AddonCancelled,
  failedListingRows,
  addonUntil,
  MAX_TRACKERS,
  MOST_STREAMS,
  resource,
  listingRows,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'
import { isUsenet, type SourceKind } from './source-kind'
import { object } from '#/platform/is-object'

const kept = 30 * 60_000
/** How long an addon that asked for a pause gets. */
export const throttled = 60_000
/** How long a listing asked for before a play is kept (#3605), and how long
 * its addon has to answer: one that searches its indexers takes a minute or
 * more on a title it has not seen. */
const WARMED = 2 * 60 * 60_000
const WARMING = 180_000
/** No addon answers a search given less time than this. */
const WORTH_ASKING_MS = 1000
const answers = new Map<string, { expires: number; streams: Stream[] }>()
type Search = { listing: Promise<Stream[]>; began: number }
const pending = new Map<string, Search>()
const resting = new Map<string, number>()
/** How long a title goes on without an addon that took long to fail for it,
 * while another one answered (#4616): asked again at once, it takes as long. */
const FAILED_MS = 2 * 60_000
const failedLate = new Map<string, { until: number; error: unknown }>()

/** Forgets every cached answer and throttle: for tests. */
export function forgetAddonAnswers() {
  answers.clear()
  pending.clear()
  resting.clear()
  failedLate.clear()
}

const listingKey = (addon: Addon, media: Media) =>
  JSON.stringify([addon.name, addon.ownerAccount, resource(media)])

const isKept = (addon: Addon, media: Media) =>
  (answers.get(listingKey(addon, media))?.expires ?? 0) > Date.now()

/** Whether the addon asked for a pause. */
const rests = ({ name }: Addon) => (resting.get(name) ?? 0) > Date.now()

/** An active addon as Operações shows it (#3606). `healthy` says only that
 * it asked for no pause: one that is down is asked again on each play. */
export type AddonStatus = { name: string; state: 'healthy' | 'resting' }

/** The active addons as `addons/index.ts` lists them: names, never addresses. */
export const addonStatuses = (): AddonStatus[] =>
  listed.map((addon) => ({
    name: addon.name,
    state: rests(addon) ? 'resting' : 'healthy',
  }))

async function ask(
  addon: Addon,
  media: Media,
  signal: AbortSignal,
  refresh: boolean,
  /** Another addon's answer is here. */
  others: boolean,
  counts: ProviderCounts,
) {
  const now = Date.now()
  if (rests(addon)) throw new AddonFailure('addon_throttled')
  const ref = listingKey(addon, media)
  const cached = answers.get(ref)
  if (!refresh && cached && cached.expires > now) {
    counts.cached = true
    return cached.streams
  }
  // Only the public listing is shared. Ranking, authorization and the
  // provider URL still belong to each playback request.
  // An answer already here costs nothing, and says nothing of the addon; nor
  // does the rest of a search another request began, which times it (#3239).
  const search = (until: AbortSignal) =>
    timed('addon-' + addon.name, () => listStreams(addon, media, until, ref))
  const running = pending.get(ref)
  if (!running) {
    if (others && !refresh) throwLateFailure(ref)
    return search(signal)
  }
  const ahead = now - running.began
  return running.listing.catch((error: unknown) => {
    if (ahead < WORTH_ASKING_MS || rests(addon)) throw error
    return askedAgain(ref, search, signal, ahead)
  })
}

/** What a request that joined a search already on its way does when it fails:
 * its own would still have the time that one was `ahead`, so a play is no
 * worse off for the list its page asked before the tap (#3241). */
const askedAgain = (
  ref: string,
  search: (until: AbortSignal) => Promise<Stream[]>,
  signal: AbortSignal,
  ahead: number,
) =>
  pending.get(ref)?.listing ??
  search(AbortSignal.any([signal, AbortSignal.timeout(ahead)]))

async function listStreams(
  addon: Addon,
  media: Media,
  signal: AbortSignal,
  ref: string,
) {
  const began = Date.now()
  const listing = addonUntil(addon.streams(media, signal), signal)
  pending.set(ref, { listing, began })
  try {
    const streams = await listing
    keepAnswer(ref, streams, began + kept)
    failedLate.delete(ref)
    return streams
  } catch (error) {
    restIfThrottled(addon, error, began)
    if (error instanceof AddonFailure) keepFailure(ref, error, began)
    throw error
  } finally {
    if (pending.get(ref)?.listing === listing) pending.delete(ref)
  }
}

function throwLateFailure(ref: string) {
  const failed = failedLate.get(ref)
  if (failed && failed.until > Date.now()) throw failed.error
}

function keepFailure(ref: string, error: AddonFailure, began: number) {
  const now = Date.now()
  if (now - began < WORTH_ASKING_MS) return
  for (const [one, { until }] of failedLate)
    if (until <= now) failedLate.delete(one)
  if (failedLate.size < 500)
    failedLate.set(ref, { until: now + FAILED_MS, error })
}

function keepAnswer(ref: string, streams: Stream[], expires: number) {
  if (answers.size >= 500) answers.delete(answers.keys().next().value!)
  answers.set(ref, { expires, streams })
}

function listingFailure(error: unknown) {
  if (error instanceof AddonTimeout) return 'timeout'
  if (!(error instanceof AddonFailure)) return 'unexpected'
  return error.message === 'addon_throttled'
    ? 'addon_throttled'
    : 'addon_unavailable'
}

function restIfThrottled({ name }: Addon, error: unknown, since: number) {
  if (listingFailure(error) === 'addon_throttled')
    resting.set(name, since + throttled)
}

/** Asks the addon for its listing before a play does (#3605), unless one is
 * here or the addon asked for a pause. `signal` ends the request itself. An
 * empty listing is kept no longer than a play's: the addon may still be
 * searching. False when a pause kept it from the listing. */
export async function warmListing(
  addon: Addon,
  media: Media,
  signal: AbortSignal,
) {
  if (addon.ownerAccount) return false
  const ref = listingKey(addon, media)
  const here = (answers.get(ref)?.expires ?? 0) > Date.now()
  if (here) return true
  if (rests(addon)) return false
  if (signal.aborted) return true
  try {
    const streams = await addon.streams(media, signal, WARMING)
    keepAnswer(ref, streams, Date.now() + (streams.length ? WARMED : kept))
    return true
  } catch (error) {
    restIfThrottled(addon, error, Date.now())
    throw error
  }
}

/** Two addons' lists of a torrent's addresses, as one. */
function mergedTrackers(a?: string[], b?: string[]) {
  if (!a || !b) return a ?? b
  return [...new Set([...a, ...b])].slice(0, MAX_TRACKERS)
}

function audioClaims({
  audioClaims,
  addons,
  audio,
  ambiguousAudio,
  assumedEnglish,
}: Stream) {
  return audioClaims ?? [{ addons, audio, ambiguousAudio, assumedEnglish }]
}

const union = <T>(a: T[] = [], b: T[] = []) => [...new Set([...a, ...b])]

/** What only counts when both addons say it. */
const saidByBoth = (known: Stream, stream: Stream) => ({
  ...(known.privateNames &&
    stream.privateNames && {
      privateNames: new Set([...known.privateNames, ...stream.privateNames]),
    }),
  ...(known.inline &&
    stream.inline && { inline: union(known.inline, stream.inline) }),
})

function mergedOrigin({ uhdOrigin: a }: Stream, { uhdOrigin: b }: Stream) {
  return a === 'upscaled' || b === 'upscaled' ? 'upscaled' : (a ?? b)
}

/** `known` with what another addon says of the same torrent: its seeds,
 * audio languages, name and what `known` did not say. */
function merged(known: Stream, stream: Stream): Stream {
  return {
    ...stream,
    ...Object.fromEntries(
      Object.entries(known).filter(([, value]) => value !== undefined),
    ),
    ...saidByBoth(known, stream),
    uhdOrigin: mergedOrigin(known, stream),
    seeds: Math.max(known.seeds ?? 0, stream.seeds ?? 0) || known.seeds,
    audio: union(known.audio, stream.audio).sort(),
    ambiguousAudio: known.ambiguousAudio || stream.ambiguousAudio,
    assumedEnglish: known.assumedEnglish || stream.assumedEnglish,
    audioClaims: [...audioClaims(known), ...audioClaims(stream)],
    addons: union(known.addons, stream.addons),
    hdr: hdrFormats(union(known.hdr, stream.hdr)),
    trackers: mergedTrackers(known.trackers, stream.trackers),
    webTrackers: mergedTrackers(known.webTrackers, stream.webTrackers),
    webSeeds: mergedTrackers(known.webSeeds, stream.webSeeds),
  } as Stream
}

// Keep conflicting claims even when matching rejects one of the names.
function episodeFiles(media: Media) {
  const code = [Number(media.season), Number(media.episode)].join(':')
  const expected = (s: Stream) => s.episodeCode ?? code
  const applies = (s: Stream) =>
    media.episode !== undefined && !isDirect(s) && !isUsenet(s)
  const names = new Map<string, string>()
  const places = new Map<string, number>()
  const disputed = new Set<string>()
  function recordClaim(hash: string, index: number, claim: string) {
    const slot = hash + ':' + index
    const name = hash + ':' + claim
    const previous = places.get(name)
    if (previous !== undefined && previous !== index) {
      disputed.add(hash + ':' + previous)
      disputed.add(slot)
    }
    if (names.has(slot) && names.get(slot) !== claim) disputed.add(slot)
    names.set(slot, claim)
    places.set(name, index)
  }
  function observe(streams: Stream[]) {
    if (media.episode === undefined) return
    for (const { hash, index, filename, release } of streams) {
      const claim = filename ?? release
      if (index === undefined || !claim) continue
      recordClaim(hash, index, claim)
    }
  }
  return {
    observe,
    matches: (s: Stream) =>
      !applies(s) ||
      episodeEntry(s.filename ?? s.release ?? '', expected(s)) !== 'other',
    identify: (s: Stream) =>
      applies(s) ? episodeStream(s, expected(s), disputed) : s,
  }
}

function episodeStream(
  stream: Stream,
  episodeCode: string,
  disputed: Set<string>,
) {
  const { hash, filename, index, addons } = stream
  const name = filename ?? stream.release
  const uncertainFile =
    index === undefined || disputed.has(hash + ':' + index)
      ? JSON.stringify([hash, episodeCode, index, name, addons])
      : undefined
  return { ...stream, episodeCode, uncertainFile }
}

type Replies = (PromiseSettledResult<Stream[]> | undefined)[]

/** The streams of the addons that answered, one per file: the first
 * addon to list a torrent keeps it, and the others add their seeds, audio
 * languages, names and what it lacked to it. Each keeps its trackers beside
 * the public ones, which find it peers sooner (#2814). */
function listing(
  replies: Replies,
  counts: ProviderCounts[],
  files: ReturnType<typeof episodeFiles>,
) {
  const found = new Map<string, Stream>()
  for (const [index, reply] of replies.entries()) {
    if (!reply) continue
    if (reply.status === 'rejected') {
      if (reply.reason instanceof AddonFailure) continue
      throw reply.reason
    }
    // Count only distinct files after episode matching. A later duplicate
    // still contributes evidence even when the provider filled its slots.
    const row = counts[index]!
    const before = found.size
    const admitted = new Set<string>()
    const omitted = new Set<string>()
    for (const entry of reply.value) {
      const stream = files.identify(entry)
      const key = listedFile(stream)
      if (admitted.size >= MOST_STREAMS && !admitted.has(key)) {
        omitted.add(key)
        row.limit = 'truncated'
        continue
      }
      admitted.add(key)
      const known = found.get(key)
      found.set(key, known ? merged(known, stream) : { ...stream })
    }
    row.unique = admitted.size + omitted.size
    row.admitted = admitted.size
    row.merged = row.admitted - (found.size - before)
  }
  return [...found.values()].map((s) =>
    isDirect(s) ? s : withPublicTrackers(s),
  )
}

/** How long a search waits for a file as good as can be. After it, one that
 * plays what she asked for ends the wait for the addons still to answer
 * (#4616): they took over ten seconds of some plays. */
export const PATIENCE_MS = 3000

/** What an addon silent in the catalog's numbering of an episode still gets
 * for the provider's one, from when it is asked (#6003). */
const MOMENT_MS = 1000

/** How much of that time the addon has left. It counts from the search still
 * without its answer, whoever asked: one that is silent does not hold a play
 * back again at each file it goes on to (#6003). `catalog`: the numbering
 * asked before this one. */
function patienceLeft(addon: Addon, media: Media, catalog?: Media) {
  const now = Date.now()
  const sinceAsked = (one: Media) =>
    now - (pending.get(listingKey(addon, one))?.began ?? now)
  const left = PATIENCE_MS - sinceAsked(media)
  if (!catalog || !pending.has(listingKey(addon, catalog)))
    return Math.max(0, left)
  const moment = MOMENT_MS - sinceAsked(media)
  const rest = PATIENCE_MS - sinceAsked(catalog)
  return Math.max(0, Math.min(left, Math.max(moment, rest)))
}

/** The addons' streams once they are `enough`, else once every addon
 * answered (#3239), with how many are still `waiting`. Those go on by
 * themselves, and a later request finds their answers. Only every addon
 * failing fails the list. */
export async function discoverUntil(
  media: Media,
  signal: AbortSignal,
  from: readonly Addon[] = listed,
  refresh = false,
  enough?: (streams: Stream[], late: boolean) => boolean,
  cancelled?: AbortSignal,
  usable: (streams: Stream[]) => boolean = (streams) => streams.length > 0,
  preferWarm = false,
  release?: AbortSignal,
): Promise<Listing> {
  // Only the provider deadline ends a listing shared by other viewers.
  signal.throwIfAborted()
  cancelled?.throwIfAborted()
  // Before even looking in the shared cache, including alternate numbering.
  const eligible = from.some((addon) => addon.ownerAccount)
    ? from.filter(
        (addon) =>
          !addon.ownerAccount || addon.ownerAccount === media[playbackAccount],
      )
    : from
  const slow = Promise.withResolvers<null>()
  const primary = discoverListing(
    media,
    signal,
    eligible,
    refresh,
    cancelled,
    enough,
    undefined,
    () => slow.resolve(null),
    release,
  )
  const mapping = episodeMapping(media)
  if (!mapping) return primary
  const mapped = { ...media, ...mapping.provider }
  const alternate = () => {
    signal.throwIfAborted()
    cancelled?.throwIfAborted()
    return discoverListing(
      mapped,
      signal,
      eligible,
      refresh,
      cancelled,
      enough,
      mapping,
      undefined,
      release,
    )
  }
  // Race only a complete warm listing. A partial hit would start cold requests.
  const warm =
    preferWarm &&
    !refresh &&
    eligible.every((addon) => isKept(addon, mapped)) &&
    eligible.some(
      (addon) => answers.get(listingKey(addon, mapped))?.streams.length,
    )
  if (warm) slow.resolve(null)
  return firstUsable(primary, alternate, usable, slow.promise)
}

type Answer = {
  streams: Stream[]
  waiting: number
  useListing?: ReturnType<typeof observeListing>
  /** `until` ends the wait of who asked, and of nobody else. */
  next?: (until?: AbortSignal) => Promise<Answer>
}
type Listing = Answer & {
  remaining?: () => Promise<Listing>
  /** The other numbering has already started, unlike a cold fallback. */
  racing?: true
}

// Provider failures are already recorded by discoverListing. A failed
// numbering must not end the other search or swallow a viewer cancellation.
async function available(list: Promise<Answer>) {
  try {
    return await list
  } catch (error) {
    if (!(error instanceof AddonFailure) || error instanceof AddonCancelled)
      throw error
    return undefined
  }
}

/** Resolves once `signal` aborts, and never rejects. */
export const aborted = (signal: AbortSignal) =>
  new Promise<'aborted'>((resolve) => {
    const end = () => resolve('aborted')
    if (signal.aborted) end()
    else signal.addEventListener('abort', end, { once: true })
  })

const anyOf = (one?: AbortSignal, other?: AbortSignal) =>
  one && other ? AbortSignal.any([one, other]) : (one ?? other)

/** A failed probe must not release a lower file while another addon or
 * episode numbering can still supply HD. Partial listings keep every reply
 * in their next snapshot. A complete numbering needs its own fallback. After
 * `release` the lower file waits no more. */
export async function atOpeningHeight(
  list: Listing,
  minimum: number,
  usable: (streams: Stream[]) => boolean,
  release: AbortSignal,
): Promise<Listing> {
  const meets = (file: Stream) => (file.resolution ?? 0) >= minimum
  const { streams, remaining } = list
  if (list.next) return list
  if (!remaining || streams.every(meets)) return list
  const lower = streams.filter((file) => !meets(file))
  if (!usable(lower)) return list
  const reserve = {
    ...list,
    streams: lower,
    remaining: undefined,
    racing: undefined,
  }
  const compare = async (): Promise<Listing> => {
    const asked = remaining()
    const other = await Promise.race([available(asked), aborted(release)])
    // The other one goes on, for when none of these opens.
    if (other === 'aborted') return { ...reserve, remaining: () => asked }
    if (!other || !usable(other.streams)) return reserve
    if (usable(other.streams.filter(meets)))
      return { ...other, remaining: async () => reserve }
    return { ...reserve, remaining: async () => other }
  }
  const higher = streams.filter(meets)
  return usable(higher)
    ? { ...list, streams: higher, remaining: compare }
    : compare()
}

/** Give the catalog numbering the same head start as a slow addon.
 * Keep the other answer for a file that fails only when opened. */
async function firstUsable(
  primary: Promise<Answer>,
  alternate: () => Promise<Answer>,
  usable: (streams: Stream[]) => boolean,
  /** The end of that start. */
  slow: Promise<null>,
): Promise<Listing> {
  const catalog = available(primary)
  const first = await Promise.race([catalog, slow])
  if (first !== null) {
    if (first && usable(first.streams))
      return { ...first, remaining: alternate }
    return alternate()
  }
  return raceListings(primary, alternate(), usable)
}

/** Both numberings can still answer after a failed offer. Keep the losing
 * promise itself so another recovery never repeats an addon request. */
export async function raceListings(
  primary: Promise<Answer>,
  provider: Promise<Answer>,
  usable: (streams: Stream[]) => boolean,
): Promise<Listing> {
  const winner = await Promise.race([
    available(primary).then((list) => ({ list, other: provider })),
    available(provider).then((list) => ({ list, other: primary })),
  ])
  if (!winner.list || !usable(winner.list.streams)) return winner.other
  // Once a usable listing exists, an unavailable sibling contributes no
  // more files. Its failure must not cancel the winner's inventory lookup.
  return {
    ...winner.list,
    racing: true,
    remaining: async () =>
      (await available(winner.other)) ?? { streams: [], waiting: 0 },
  }
}

function finishProviders(
  counts: ProviderCounts[],
  aborted: boolean | undefined,
  disabledCount: number,
  mapped: boolean,
) {
  if (aborted)
    for (const row of counts)
      if (row.state === 'pending') row.state = 'cancelled'
  for (let i = 0; i < disabledCount; i++)
    counts.push({
      slot: counts.length + 1,
      variant: mapped ? 'mapped' : 'canonical',
      state: 'disabled',
    })
}

async function discoverListing(
  media: Media,
  signal: AbortSignal,
  from: readonly Addon[],
  refresh: boolean,
  cancelled: AbortSignal | undefined,
  enough?: (streams: Stream[], late: boolean) => boolean,
  mapping?: ReturnType<typeof episodeMapping>,
  /** Called once each addon answered or had its time, with no list yet. */
  spent?: () => void,
  /** Once it aborts, a list that is only usable ends the wait too. */
  release?: AbortSignal,
) {
  const began = performance.now()
  if (mapping) observed('mapped')
  const files = episodeFiles(media)
  const replies: Replies = from.map(() => undefined)
  const counts: ProviderCounts[] = from.map((_, index) => ({
    slot: index + 1,
    variant: mapping ? 'mapped' : 'canonical',
    cached: false,
    limit: 'unknown',
    state: 'pending',
  }))
  // Publish these with the provider rows. Late replies still warm the cache.
  let empty = 0
  let conflicts = 0
  let failed = 0
  const waiting = () => replies.filter((r) => r === undefined).length
  const early = Promise.withResolvers<{ streams: Stream[]; waiting: number }>()
  const stop = () => early.reject(cancelled?.reason)
  cancelled?.addEventListener('abort', stop, { once: true })
  let over = false
  const canonical = mapping && {
    ...media,
    season: mapping.season,
    episode: mapping.episode,
  }
  // The addons that had their time (`PATIENCE_MS`).
  const waited = new Set<Addon>()
  const late = () => from.every((addon, i) => replies[i] || waited.has(addon))
  const look = () => {
    if (!enough || over || cancelled?.aborted || !waiting()) return
    const streams = listing(replies, counts, files)
    if (!enough(streams, late())) return
    over = true
    early.resolve({ streams, waiting: waiting() })
  }
  const move = () => {
    look()
    if (!over && waiting() && late()) spent?.()
  }
  const patience = from.map((addon) =>
    setTimeout(
      () => {
        waited.add(addon)
        try {
          if (late()) move()
        } catch {
          // An addon failed as none should: `every` fails with it.
        }
      },
      // A list that waits for everyone gives each its whole time.
      enough ? patienceLeft(addon, media, canonical) : PATIENCE_MS,
    ),
  )
  release?.addEventListener('abort', look, { once: true })
  const others = from.some((addon) => isKept(addon, media))
  let changed = Promise.withResolvers<void>()
  const answered = Promise.all(
    from.map(async (addon, i) => {
      const work = ask(addon, media, signal, refresh, others, counts[i]!)
      const [reply] = await Promise.allSettled([work])
      if (reply.status === 'fulfilled') {
        const rows = listingRows(reply.value)
        const count = reply.value.length
        if (!count) empty++
        files.observe(reply.value)
        reply.value = matchedFiles(media, reply.value, mapping).filter(
          files.matches,
        )
        counts[i] = {
          ...counts[i],
          ...rows,
          state: count ? 'answered' : 'empty',
          listed: count,
          matched: reply.value.length,
          limit: rows.omittedRows ? 'truncated' : 'unknown',
        }
        conflicts += count - reply.value.length
      } else {
        const reason = listingFailure(reply.reason)
        logListingFailure(reason)
        counts[i] = {
          ...counts[i],
          ...failedListingRows(reply.reason),
          state:
            reason === 'timeout'
              ? 'timeout'
              : reply.reason instanceof AddonCancelled
                ? 'cancelled'
                : 'failed',
        }
        failed++
      }
      replies[i] = reply
      changed.resolve()
      changed = Promise.withResolvers<void>()
      if (!enough) return
      // Answers already here come in together.
      await turn()
      move()
    }),
  ).then(() => {
    const streams = listing(replies, counts, files)
    if (!replies.some((r) => r?.status === 'fulfilled'))
      throw new AddonFailure('addon_unavailable')
    return { streams, waiting: 0 }
  })
  // No title is warmed until the last addon answers (#3605).
  const every = asSearch(() => answered)
  let useListing: ReturnType<typeof observeListing>
  const found = await Promise.race([early.promise, every]).finally(() => {
    over = true
    cancelled?.removeEventListener('abort', stop)
    release?.removeEventListener('abort', look)
    for (const timer of patience) clearTimeout(timer)
    finishProviders(
      counts,
      cancelled?.aborted,
      from === listed ? disabled : 0,
      !!mapping,
    )
    if (empty) observed('empty', empty)
    if (conflicts) observed('conflicts', conflicts)
    if (failed) observed('failed', failed)
    useListing = observeListing(
      from.map((addon) => addon.name),
      counts,
    )
    observed('listMs', performance.now() - began)
  })
  cancelled?.throwIfAborted()
  observed('listed', found.streams.length)
  // A listing is only an offer. If it cannot open, resume on the same
  // replies, including any that arrived during the probe (#6242).
  function snapshot(streams: Stream[], left: number): Answer {
    rememberListing(media.film, streams)
    if (!left || !enough) return { streams, waiting: left, useListing }
    // The release gives what is here once to each who waits. After it, only a
    // new file counts.
    const isReleased = release?.aborted !== false
    const next = async (until?: AbortSignal): Promise<Answer> => {
      let released = isReleased
      const ends = anyOf(cancelled, until)
      const seen = new Set(streams.map(listedFile))
      while (true) {
        ends?.throwIfAborted()
        const count = waiting()
        if (!count) return snapshot((await every).streams, 0)
        if (!released && release?.aborted) {
          released = true
          return snapshot(listing(replies, counts, files), count)
        }
        if (count < left) {
          const all = listing(replies, counts, files)
          const fresh = all.filter((s) => !seen.has(listedFile(s)))
          if (enough(fresh, late())) return snapshot(all, count)
        }
        const reply =
          release && !released
            ? Promise.race([changed.promise, aborted(release)])
            : changed.promise
        await (ends ? addonUntil(reply, ends) : reply)
      }
    }
    return { streams, waiting: left, useListing, next }
  }
  return snapshot(found.streams, found.waiting)
}

type DeliveryHistory = ReturnType<
  typeof import('./delivery-history').deliveryHistory
>

export function canPlayIndependently(
  stream: Stream,
  independent: Ranking['independent'],
) {
  return !stream.uncertainFile && independent?.(stream) === true
}

export type Ranking = {
  /** Local to one ordering. Only the final ordering reaches discovery. */
  rankLosses?: Map<Stream, Loss>
  deliveryPath?: 'proxy'
  throughput?: DeliveryHistory['throughput']
  unreliable?: DeliveryHistory['unreliable']
  /** The profile's audio language (`pt-BR`, `en`...), or the title's original
   * ones when the profile asks for the original (#2702). */
  language: string | readonly string[]
  /** The title's original languages, when they are known: on one that is not
   * in English, a release that names no language is not taken for it
   * (#3778). */
  original?: readonly string[]
  /** "Só estes": a language that is only guessed does not start (#3937). */
  onlyAudio?: boolean
  verifyOriginal?: boolean
  inspectShared?: boolean
  /** The audio she picked for this play: it ranks in place of the profile's
   * language (#2575). */
  requestedAudio?: string
  /** The language she stopped waiting for ("Assistir em outro idioma", #2703):
   * its files rank behind the others, which no language orders. */
  avoidAudio?: string
  /** The device's maximum height; none prefers the highest. */
  cap?: number
  /** Largest useful automatic tier on the active output. */
  outputResolution?: number
  /** What asks, when it says (#2594). */
  device?: PlaybackContext['device']
  /** The play goes back to a file she picked by hand. */
  pickedFile?: boolean
  /** She picked a quality above 1080p in the player for this play: the
   * highest leads, whatever would start sooner (#3240). */
  pickedQuality?: boolean
  /** The one height she picked for this title (#3652): its files lead, then
   * the next heights down, then the ones above it, the nearest first, up to
   * `cap`. */
  exactQuality?: number
  /** She picked `exactQuality` for this very play. */
  anyAudio?: boolean
  /** Without a file of the quality she picked, the nearest one plays and nobody
   * is asked: the page of the Chromecast says so (#5985). */
  nearestQuality?: boolean
  /** The client asks in `audio` for the language of a row marked "só em" (#4669).
   * An older one only picks the height. */
  marksAudio?: boolean
  /** The client says no language, as a Download does: what is ready goes before
   * what has to be downloaded in any of them. */
  anyReadyFirst?: boolean
  /** A browser asks: it opens MP4 and WebM, not MKV or AVI. */
  browser?: boolean
  /** The browser's computer runs the Motor do filmes with ffmpeg, which
   * remuxes any file to HLS for it (#1940): every container plays. */
  remux?: boolean
  /** The browser asks beside the Motor on its computer (#2763), which plays
   * any torrent for it as the file is, and any link through the remux. */
  motor?: boolean
  /** What the debrid the Casa resolves through declares; false without one.
   * `converts`: a browser may play its converted version of a file.
   * `onlyCached`: it opens nothing but what is `cached`. `cachedFirst`: it
   * fetches the rest, once nothing that plays now is left (#3454). */
  debrid:
    | false
    | {
        service?: string
        converts: boolean
        onlyCached?: boolean
        cachedFirst?: boolean
      }
  /** With several keys, each one in the Casa's order: a file ranks by the one
   * it opens through (`debridWays`), whose `debrid` and `cached` stand for
   * the ones here. */
  keys?: readonly RankedKey[]
  /** The device plays a bare torrent itself (the Android app's engine). */
  torrents?: boolean
  /** On a Casa with Real-Debrid, whether the device could play the torrent
   * itself instead (#2578): its own engine, or a browser's WebRTC peers. Such
   * a stream ranks by the better of its two routes. */
  independent?: (stream: Stream) => boolean
  /** Account inventory or a service cache hint. An unanswered hash stays unknown. */
  cached?: { has(hash: string): boolean | undefined }
  /** What the device does itself (#2575): an older browser says nothing, and
   * plays MP4 and WebM as they are; the Android app says the codecs it
   * decodes, and an older one nothing, and plays every file (#2664). */
  capabilities?: Capabilities
  /** Throughput and peers (#2575), or how a direct file opened on this TV lately (#4929,
   * #4961). */
  observed?: ReadonlyMap<string, Observation>
  /** The largest file, in bytes, that the device's network carries for this
   * title (`carriedSize`, #5448); none when its speed or the title's length is
   * not known. */
  carried?: number
  /** Catalog duration in ms for individual delivery measurements (#5602). */
  titleLength?: number
  /** Counts why an automatic resume on a TV changed its first file (#4962). */
  resume?: ResumeCount
  /** How each provider's files played on comparable devices and networks
   * (#2576): the last tie-break before seeds. None, or failing, is neutral. */
  history?: (route: PlaybackRoute) => Standing
  /** The debrid's converter does not work now (`converter-state.ts`, #4917):
   * what the page or the receiver opens without it goes first. */
  converterDown?: boolean
  /** The converter failed this file lately, for anyone (`converter-files.ts`,
   * #4918): it ranks as it would with the converter down. */
  converterFailed?: (stream: Stream) => boolean
}

/** One of the debrid keys a file may open through (#3455). */
export type RankedKey = {
  debrid: Exclude<Ranking['debrid'], false>
  /** The torrents it holds; undefined until its service says. */
  cached?: Ranking['cached']
  /** Whether it opens sources of the kind; only torrents when it does not
   * say. */
  takes?: (kind: SourceKind) => boolean
  /** Whether it refused the file lately: it is not asked again. */
  refuses?: (stream: Stream) => boolean
}

export type Observation = {
  throughput?: number
  peers?: number
  /** How the direct file opened there lately. That says nothing of whether it
   * then played well. */
  opened?: Exclude<Seen, 'unseen'>
}

/** How a direct file opened on a TV, the one to try first ahead. `unseen` is no
 * timing, or neither prompt nor slow; `failed` did not open at all. */
export const PACE = ['prompt', 'unseen', 'slow', 'failed'] as const
export type Seen = (typeof PACE)[number]
const OPENED = [
  ['promptDirect', 'prompt'],
  ['slowDirect', 'slow'],
  ['failedDirect', 'failed'],
] as const
/** One said to have opened in two ways is as good as not seen. */
function openedOf(about: Record<string, unknown>) {
  const [said, another] = OPENED.filter(([flag]) => about[flag] === true)
  return another ? undefined : said?.[1]
}

/** The bytes a second a height needs to play without stalling, a rough
 * bitrate for web releases: a file the device saw receive less is not
 * sustainable there. */
const NEEDED: [height: number, bytes: number][] = [
  [2160, 2_000_000],
  [1080, 625_000],
  [720, 312_500],
  [0, 190_000],
]
/** Whether what the device saw of `stream` sustains it: no peer reached, or
 * less throughput than its height needs, does not. Nothing seen is neutral. */
function sustainable(stream: Stream, seen?: Observation) {
  if (seen?.peers === 0) return false
  if (seen?.throughput === undefined) return true
  const height = stream.resolution ?? 0
  const needed = NEEDED.find(([h]) => height >= h)?.[1] ?? 0
  return seen.throughput >= needed
}

/** Of what a file needs on average, what the network has to bring for it, as the
 * app asks of a better picture (`UPGRADE_SPARE`, #5442). */
const NETWORK_SPARE = 1.25
/** The largest file, in bytes, that a network of `speed` bytes a second
 * carries over `length` ms, with room to spare; undefined when either is not
 * known. */
export function carriedSize(speed: unknown, length: unknown) {
  if (!isPositive(speed) || !isPositive(length)) return undefined
  return (speed * length) / 1000 / NETWORK_SPARE
}
const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

/** A peer sample describes the swarm, never the debrid serving the same file.
 * A slow opening alone says nothing about delivery either. */
function deliveredSize(seen?: Observation, length?: number) {
  return seen?.peers === undefined
    ? carriedSize(seen?.throughput, length)
    : undefined
}

function fileDelivery(s: Ranked, ranking: Ranking, seen?: Observation) {
  if (
    !ranking.throughput ||
    !ranking.debrid ||
    isDirect(s) ||
    hasPicked(ranking)
  )
    return deliveredSize(seen, ranking.titleLength)
  const via = throughKey(s, ranking)
  const path = deliveryPath(s, via)
  // Converted bytes have no known ratio to the original file size.
  if (path === 'conversion') return undefined
  const rate = ranking.throughput(
    s,
    path,
    via.debrid ? via.debrid.service : undefined,
  )
  return (
    carriedSize(rate, ranking.titleLength) ??
    deliveredSize(seen, ranking.titleLength)
  )
}

/** The size of a file that the network or delivery cannot carry, or 0: the
 * lighter goes first (#5448). */
function excessOf(s: Ranked, ranking: Ranking) {
  const { size } = s
  if (!isPositive(size)) return 0
  const seen = ranking.observed?.get(playbackFile(s))
  const delivered = fileDelivery(s, ranking, seen)
  const limit = Math.min(ranking.carried ?? Infinity, delivered ?? Infinity)
  return size > limit ? size : 0
}

// Do not penalize by height when the file's measured bitrate already decides.
function measuredDelivery(
  s: Ranked,
  route: PlaybackRoute,
  ranking: Ranking,
  seen?: Observation,
) {
  return (
    route === 'debrid' &&
    !hasPicked(ranking) &&
    isPositive(s.size) &&
    fileDelivery(s, ranking, seen) !== undefined
  )
}

/** The same of a torrent (#5593): peers send no faster than the network
 * carries. One that the device saw arrive fast enough is not heavy, whatever
 * the debrid's files measured. */
function swarmExcess(s: Ranked, ranking: Ranking) {
  const { size } = s
  if (!isPositive(size) || ranking.carried === undefined) return 0
  const seen = ranking.observed?.get(playbackFile(s))?.throughput
  const arrived = carriedSize(seen, ranking.titleLength) ?? 0
  return size > Math.max(ranking.carried, arrived) ? size : 0
}

/** The same in the order of a play: not for one she picked the quality of. */
function heavinessOf(s: Ranked, ranking: Ranking) {
  if (hasPicked(ranking)) return 0
  const isTorrent = s.route === 'torrent' || (!ranking.debrid && !isDirect(s))
  return isTorrent ? swarmExcess(s, ranking) : excessOf(s, ranking)
}

/** What a browser or the Android app converts or decodes on the device, as
 * it probed it. */
export type Capabilities = {
  /** Automatic requests can skip files the device cannot play by any route.
   * Older players still expect to try them last. */
  skipUnplayable?: true
  /** The receiver uses the conservative Chromecast release checks. */
  cast?: true
  /** Containers it repackages for its player (MKV through MSE, #2570). */
  repackage?: readonly string[]
  /** Audio codecs it converts to one it plays (AC-3 to AAC, #2572). */
  convertAudio?: readonly string[]
  /** Video codecs it converts to one it plays, up to 1080p (HEVC to H.264,
   * #2878), `HDR` when it shows a picture in HDR too (#3138), and `DV` when
   * it shows one that names only Dolby Vision (#3160). */
  convertVideo?: readonly string[]
  /** It plays Real-Debrid's converted version of a link, whatever the file
   * (#2879). */
  convertLinks?: boolean
  /** Audio codecs it decodes besides AAC and Opus (AC-3 on a desktop). */
  audio?: readonly string[]
  /** Video codecs it decodes, and `DV` for Dolby Vision; none said, any. */
  video?: readonly string[]
  /** Those of `video`, and `DV`, that it decodes in more than 8 bits (#5014).
   * An older app and the browsers say nothing, and no file goes behind for it. */
  tenBits?: readonly string[]
  /** Containers it opens by itself from a link the page cannot read, by
   * extension (`mkv`, #3110). Only `self-sufficient.ts` reads this and the
   * next; an older page says neither. */
  nativeContainers?: readonly string[]
  /** The page is beside the Motor and its browser opens an MKV by itself
   * (#6014). Apart from `nativeContainers`, which the order of the files goes
   * by: this one only says how the file that was chosen plays. */
  opensMkv?: true
  /** Whether the page has the Extensão do Finder, which reads any link. */
  extension?: boolean
  /** The app sends a link's own headers with it, and plays a list of pieces
   * (HLS, #3602). An older one says nothing, nor does a Download. */
  linkHeaders?: true
  /** The page reads through this server a link whose host lets no page read it
   * (#3619). An older one says nothing. */
  proxy?: true
}

const words = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length <= 8 &&
  value.every((v) => typeof v === 'string' && v.length <= 16)

/** The capabilities a device sent, or none when anything in them is
 * malformed: it then ranks as an older client. */
export function capabilitiesOf(value: unknown): Capabilities | undefined {
  if (!object(value)) return undefined
  const { repackage, convertAudio, convertVideo, audio, video } = value
  const { nativeContainers, extension, tenBits } = value
  const lists = [
    repackage,
    convertAudio,
    convertVideo,
    audio,
    video,
    tenBits,
    nativeContainers,
  ]
  if (!lists.every((list) => list === undefined || words(list)))
    return undefined
  return {
    repackage: repackage as string[] | undefined,
    convertAudio: convertAudio as string[] | undefined,
    convertVideo: convertVideo as string[] | undefined,
    convertLinks: value.convertLinks === true || undefined,
    audio: audio as string[] | undefined,
    video: video as string[] | undefined,
    tenBits: tenBits as string[] | undefined,
    nativeContainers: nativeContainers as string[] | undefined,
    opensMkv: value.opensMkv === true || undefined,
    extension: typeof extension === 'boolean' ? extension : undefined,
    linkHeaders: value.linkHeaders === true || undefined,
    cast: value.cast === true || undefined,
    skipUnplayable: value.skipUnplayable === true || undefined,
    proxy: value.proxy === true || undefined,
  }
}

// Older browsers omit capabilities. Only ranking may treat malformed input
// as an older client, since that fallback loses the Cast flag.
export function allowsPersonalSources(value: unknown) {
  if (value === undefined) return true
  if (!object(value) || !capabilitiesOf(value) || value.cast === true)
    return false
  return [
    value.cast,
    value.convertLinks,
    value.extension,
    value.linkHeaders,
    value.skipUnplayable,
    value.proxy,
  ].every((flag) => flag === undefined || typeof flag === 'boolean')
}

const amount = (value: unknown) =>
  value === undefined ||
  (typeof value === 'number' && Number.isFinite(value) && value >= 0)

/** What the device saw of each file, by playback file id: at most 50, and
 * any malformed entry is dropped. */
export function observedOf(value: unknown) {
  if (!object(value)) return undefined
  const seen = new Map<string, Observation>()
  for (const [file, about] of Object.entries(value).slice(0, 50)) {
    if (!/^[a-f0-9]{64}$/.test(file) || !object(about)) continue
    const { throughput, peers } = about
    if (amount(throughput) && amount(peers))
      seen.set(file, {
        throughput: throughput as number | undefined,
        peers: peers as number | undefined,
        opened: openedOf(about),
      })
  }
  return seen.size ? seen : undefined
}

/** Audio every browser plays as it is. */
const PLAIN_AUDIO = new Set(['AAC', 'Opus'])

/** Whether a browser opens the file as it is: MP4 and WebM, not MKV or AVI
 * (a release without a file name is given the benefit of the doubt). */
function browserPlays(stream: Pick<Stream, 'filename'>) {
  return !stream.filename || /\.(?:mp4|m4v|webm|mov)$/i.test(stream.filename)
}

type Delivery = Place['delivery']

const containerOf = (stream: Stream) =>
  /\.(\w+)$/.exec(stream.filename ?? '')?.[1].toLowerCase() ?? ''

const onCast = (stream: Stream) =>
  castDelivery(!!stream.castIncompatible, stream)

const decodesVideo = ({ codec }: Stream, { video }: Capabilities) =>
  !codec || !video || video.includes(codec)

/** Dolby Vision and no other HDR in the name: often a picture with no HDR10
 * layer, which an ordinary HEVC decoder shows in green and purple. */
const onlyDolbyVision = ({ hdr }: Stream) =>
  Boolean(hdr?.length) && hdr!.every((format) => format === 'DV')

const decodesDolbyVision = ({ video }: Capabilities) =>
  !video || video.includes('DV')

/** Whether the browser decodes the picture, and in the right colours. */
const showsVideo = (stream: Stream, capabilities: Capabilities) =>
  decodesVideo(stream, capabilities) &&
  (!onlyDolbyVision(stream) || decodesDolbyVision(capabilities))

/** What the page has to say it shows for the stream's picture. `DV` stands
 * for its HEVC too, which a browser with a decoder for it does not repeat. */
function pictureNeeds(stream: Stream) {
  const { codec = 'HEVC', hdr } = stream
  if (onlyDolbyVision(stream)) return codec === 'HEVC' ? ['DV'] : [codec, 'DV']
  return [stream.codec ?? '', ...(hdr?.length ? ['HDR'] : [])]
}

/** Whether the page shows the picture itself (#2878): 2160p is too much work,
 * and HDR needs its colours changed (#3138). A release that names only Dolby
 * Vision counts for a page that says it shows it (#3160). */
function convertsVideo(stream: Stream, { convertVideo }: Capabilities) {
  const shown = new Set(convertVideo)
  return (
    (stream.resolution ?? 0) <= 1080 &&
    pictureNeeds(stream).every((what) => shown.has(what))
  )
}

/** Whether a file the page does not read would play in wrong colours: a
 * browser that decodes HEVC takes a link, or the Motor's remux, as it comes. */
const showsWrong = (stream: Stream, capabilities: Capabilities) =>
  Boolean(capabilities.video?.includes('HEVC')) &&
  !showsVideo(stream, capabilities)

/** Whether the audio is converted on the device: false when it plays as it
 * is, undefined when the device can do neither. */
function audioConversion(stream: Stream, capabilities: Capabilities) {
  const audio = stream.audioCodec
  if (!audio || PLAIN_AUDIO.has(audio) || capabilities.audio?.includes(audio))
    return false
  return capabilities.convertAudio?.includes(audio) ? true : undefined
}

/** How a browser that said what it does plays the stream. */
function probedDelivery(stream: Stream, capabilities: Capabilities): Delivery {
  const repackaged = !browserPlays(stream)
  if (repackaged && !capabilities.repackage?.includes(containerOf(stream)))
    return undefined
  const decoded = showsVideo(stream, capabilities)
  if (!decoded && !convertsVideo(stream, capabilities)) return undefined
  const converted = audioConversion(stream, capabilities)
  if (converted === undefined) return undefined
  if (converted || !decoded) return 'converted'
  return repackaged ? 'remux' : 'direct'
}

/** Whether a browser plays the stream with nothing converted for it: its
 * container, and its audio and picture when it said what it decodes (#2764,
 * #2878). One that names Dolby Vision is read by the page first: only the
 * file says whether its colours are right (#3160). */
export const playsAsItIs = (stream: Stream, capabilities?: Capabilities) =>
  browserPlays(stream) &&
  (!capabilities?.cast || onCast(stream) !== 'convert') &&
  (!capabilities ||
    ((!stream.hdr?.includes('DV') || decodesDolbyVision(capabilities)) &&
      audioConversion(stream, capabilities) === false &&
      (decodesVideo(stream, capabilities) ||
        !convertsVideo(stream, capabilities))))

/** Whether a browser opens the stream, by what it said it does, else by
 * its container alone (#2639). */
export function browserOpens(stream: Stream, capabilities?: Capabilities) {
  return capabilities
    ? probedDelivery(stream, capabilities) !== undefined
    : browserPlays(stream)
}

/** How the Android player plays the stream (#2664): Media3 opens every
 * container and converts no audio, so only the codecs it decodes count. */
const nativeDelivery = (stream: Stream, capabilities?: Capabilities) =>
  !capabilities ||
  (decodesVideo(stream, capabilities) &&
    audioConversion(stream, { ...capabilities, convertAudio: [] }) === false)
    ? 'direct'
    : undefined

/** How a browser plays by itself a link that nothing converts: container and
 * all. What the page repackages or converts does not count (#3453). */
const ownDelivery = (
  stream: Stream,
  capabilities: Capabilities = {},
): Delivery =>
  (browserPlays(stream) ||
    capabilities.nativeContainers?.includes(containerOf(stream))) &&
  showsVideo(stream, capabilities) &&
  audioConversion(stream, capabilities) === false
    ? 'direct'
    : undefined

/** Whether the page reads through this server (#3619). With a Motor that
 * remuxes, the Motor reads the link. */
const readsByServer = ({ remux, capabilities }: Ranking) =>
  capabilities?.proxy === true && !remux

/** How a page plays a link of a debrid that converts nothing, or of an addon:
 * by itself, or reading it, from its host or through this server. */
const pageDelivery = (stream: Stream, ranking: Ranking): Delivery =>
  ownDelivery(stream, ranking.capabilities) ??
  (readsByServer(ranking)
    ? probedDelivery(stream, ranking.capabilities ?? {})
    : undefined)

/** Whether a browser plays the link of an addon by itself, from its host and
 * without the headers it asks for. */
export const opensLink = (stream: Stream, capabilities?: Capabilities) =>
  !stream.direct?.headers &&
  !stream.direct?.notWebReady &&
  ownDelivery(stream, capabilities) !== undefined

const remuxedDelivery = (
  stream: Stream,
  capabilities: Capabilities = {},
): Delivery => {
  if (showsWrong(stream, capabilities)) return undefined
  if (!capabilities.skipUnplayable) return 'direct'
  if (
    !showsVideo(stream, capabilities) ||
    audioConversion(stream, capabilities) !== false
  )
    return 'converted'
  return browserPlays(stream) ? 'direct' : 'remux'
}

/** How a page beside the Motor plays the stream (#2763): the Motor remuxes a
 * link, and never its own torrents. */
const motorDelivery = (
  stream: Stream,
  { remux, capabilities = {} }: Ranking,
  route: PlaybackRoute,
): Delivery =>
  remux && route === 'debrid'
    ? remuxedDelivery(stream, capabilities)
    : probedDelivery(stream, capabilities)

/** How a page plays a link it does not open: as the debrid converts it
 * (#2879), when it does. */
const linkDelivery = (
  stream: Stream,
  { debrid, capabilities = {} }: Ranking,
): Delivery =>
  debrid !== false &&
  debrid.converts &&
  capabilities.convertLinks &&
  !(onlyDolbyVision(stream) && showsWrong(stream, capabilities))
    ? 'converted'
    : undefined

/** Whether the debrid has it to open: before its cache answered, any may be
 * there. */
const mayOpen = (s: Stream, { debrid, cached }: Ranking) =>
  debrid !== false && !(debrid.onlyCached && cached?.has(s.hash) === false)

export const takes = (
  { takes: says }: RankedKey,
  { kind = 'torrent' }: Pick<Stream, 'kind'>,
) => (says ? says(kind) : kind === 'torrent')

/** Whether the Casa has a way to the stream: an NZB needs a key that takes
 * it, and nothing else opens one. */
const reachable = (s: Stream, { keys }: Ranking) =>
  keys?.length ? keys.some((key) => takes(key, s)) : !isUsenet(s)

/** Whether the debrid would have to fetch the file first, and the device's own
 * peers do not play it meanwhile (#3454). */
const mustWait = (s: Stream, ranking: Ranking, route: PlaybackRoute) =>
  route === 'debrid' &&
  ranking.debrid !== false &&
  ((ranking.debrid.cachedFirst === true &&
    ranking.cached?.has(s.hash) === false) ||
    leftToAnother(s, ranking)) &&
  !(
    canPlayIndependently(s, ranking.independent) &&
    delivery(s, ranking, 'torrent')
  )

/** Only as a debrid's link does the browser open a self-sufficient file by
 * itself, and one the Extensão reads has no need to be one. */
const opensAlone = (stream: Ranked, ranking: Ranking, route: PlaybackRoute) =>
  route === 'debrid' &&
  stream.selfSufficient === true &&
  mayOpen(stream, ranking) &&
  !readByPage(ranking)

const readByPage = ({ debrid, capabilities = {} }: Ranking) =>
  debrid !== false && readsLinks(capabilities, debrid)

/** Whether a link of the debrid plays on the asking device through the
 * debrid's converter: on the site, the page of a TV and the Cast receiver, and
 * not beside the Motor nor with the Extensão, which read any link. */
export const usesConverter = (
  { browser, motor, remux, capabilities = {} }: Omit<Ranking, 'debrid'>,
  { converts }: { converts: boolean },
) =>
  browser === true &&
  !motor &&
  !remux &&
  converts &&
  capabilities.convertLinks === true &&
  !readsLinks(capabilities, { converts })

/** Whether the asking device would play the file through a converter that is
 * down, or that failed this one. */
const converterFails = (
  stream: Ranked,
  ranking: Ranking,
  route: PlaybackRoute,
) =>
  route === 'debrid' &&
  ranking.debrid !== false &&
  usesConverter(ranking, ranking.debrid) &&
  (ranking.converterDown === true || ranking.converterFailed?.(stream) === true)

/** How the device plays the file with no converter: `ask` when it may turn out
 * not to. */
function withoutConverter(stream: Stream, capabilities: Capabilities) {
  if (capabilities.cast) return onCast(stream)
  return ownDelivery(stream, capabilities) ? 'plays' : 'convert'
}

/** How much of the play is lost with the converter down, or with a file that
 * it failed: 0 when the device
 * opens the file by itself, 1 when it does and may be heard in another
 * language, or may turn out not to, and 2 when only the converter opens it. */
function converterNeed(stream: Ranked, ranking: Ranking, route: PlaybackRoute) {
  const { capabilities = {} } = ranking
  // Cast prefers a direct file even while the converter works (#5496).
  if (!capabilities.cast) {
    if (!converterFails(stream, ranking, route) || stream.selfSufficient)
      return 0
  }
  const alone = withoutConverter(stream, capabilities)
  if (alone !== 'plays') return alone === 'ask' ? 1 : 2
  return needsTrackSelection(stream)
}

function needsTrackSelection(stream: Ranked) {
  if (stream.selfSufficient) return 0
  // The first track is heard, and only the converter plays another one.
  const languages = new Set((stream.heard ?? stream.audio).map(languageBase))
  return last(languages.size > 1 || stream.ambiguousAudio === true)
}

/** How the device plays the stream: as it is, after converting it on the
 * device (repackaging the container or the audio), or not at all. */
function delivery(
  stream: Stream,
  ranking: Ranking,
  route: PlaybackRoute,
): Delivery {
  if (route === 'debrid' && ranking.debrid) {
    const { debrid, browser, motor, remux } = ranking
    if (!mayOpen(stream, ranking)) return undefined
    if (!debrid.converts && (browser || motor) && !remux)
      return pageDelivery(stream, ranking)
  }
  if (ranking.motor) return motorDelivery(stream, ranking, route)
  const { debrid, browser, torrents, remux, capabilities } = ranking
  // Without Real-Debrid, only a device with its own torrent engine plays.
  if (!debrid && (torrents !== true || browser)) return undefined
  if (!browser) return nativeDelivery(stream, capabilities)
  if (remux === true) return remuxedDelivery(stream, capabilities)
  if (capabilities)
    return (
      probedDelivery(stream, capabilities) ??
      (route === 'debrid' ? linkDelivery(stream, ranking) : undefined)
    )
  return browserPlays(stream) ? 'direct' : undefined
}

const viaKey = (ranking: Ranking, { debrid, cached }: RankedKey) => ({
  ...ranking,
  debrid,
  cached,
})

/** The keys to open the file through, in the order to try them: the ones that
 * hold it, in the Casa's order, else the first that fetches it. One whose link
 * the device plays goes ahead of any whose link it does not: a page plays
 * more of a debrid that converts. None when no key takes the kind. */
export function debridWays<K extends RankedKey>(
  s: Ranked,
  ranking: Ranking,
  keys: readonly K[],
): K[] {
  const taking = keys.filter((key) => takes(key, s))
  const asked = taking.filter((key) => !key.refuses?.(s))
  const holding = new Set(asked.filter(({ cached }) => cached?.has(s.hash)))
  const fetching = asked.filter(({ debrid }) => !debrid.onlyCached)
  const unsaid = asked.filter(
    ({ debrid, cached }) =>
      debrid.onlyCached && cached?.has(s.hash) === undefined,
  )
  const ways = [...new Set([...holding, ...fetching, ...unsaid])]
  const playing = ways.filter((key) => {
    const ranked = viaKey(ranking, key)
    return (
      opensAlone(s, ranked, 'debrid') ||
      delivery(s, ranked, 'debrid') !== undefined
    )
  })
  // With the converter down, one whose link plays without it goes ahead: not one
  // that would download what another has ready (#4669).
  playing.sort(
    (a, b) =>
      last(!holding.has(a)) - last(!holding.has(b)) ||
      converterNeed(s, viaKey(ranking, a), 'debrid') -
        converterNeed(s, viaKey(ranking, b), 'debrid'),
  )
  const [first, ...rest] = playing.length ? playing : ways
  // None opens it: one that refused it says so, else the first.
  if (!first)
    return taking
      .filter((key) => key.refuses?.(s))
      .concat(taking)
      .slice(0, 1)
  return [first, ...rest.filter((key) => holding.has(key))]
}

/** The ranking of the file as the key it opens through has it. */
function throughKey(s: Ranked, ranking: Ranking): Ranking {
  const { keys } = ranking
  if (!keys?.length) return ranking
  const [way] = debridWays(s, ranking, keys)
  return way ? viaKey(ranking, way) : ranking
}

const held = (s: Stream, { debrid, cached }: Ranking) =>
  debrid !== false && Boolean(cached?.has(s.hash))

/** 1 sorts after 0. */
const last = (yes: boolean) => (yes ? 1 : 0)

/** Whether the stream has audio in `language`, or in one of them: by its
 * tracks where they are known, else by its listing. */
function speaks(s: Stream, language: string | readonly string[]) {
  const languages = [language].flat()
  if (s.heard) return speaksAny(s.heard, languages)
  return languages.some(
    (wanted) =>
      s.audio.some((tag) => languageBase(tag) === languageBase(wanted)) ||
      (wanted === 'en' && s.assumedEnglish === true),
  )
}

/** Whether it is in the language to play in: the requested one, or any but
 * the one she stopped waiting for. */
const wanted = (
  s: Stream,
  language: string | readonly string[],
  { avoidAudio }: Pick<Ranking, 'avoidAudio'>,
) => (avoidAudio ? !speaks(s, avoidAudio) : speaks(s, language))

/** More seeds first, after a listing that states the language to play in, with
 * someone sharing it: one that states none only passes for English (#3245). */
function sharedOrder(
  s: Stream,
  language: string | readonly string[],
  ranking: Ranking,
) {
  const { seeds = 0, assumedEnglish } = s
  const assumed =
    !ranking.avoidAudio &&
    assumedEnglish === true &&
    wanted(s, language, ranking)
  return [last(assumed || seeds === 0), -seeds]
}

/** A file Real-Debrid already holds, in the wanted language, leads a torrent of
 * higher quality from 1080p up, unless she picked a quality above it (#3240,
 * #3735). */
const heldInFullHd = (s: Stream, route: PlaybackRoute, ranking: Ranking) =>
  !ranking.pickedQuality &&
  route === 'debrid' &&
  (s.resolution ?? 0) >= 1080 &&
  held(s, ranking)

/** The files of the exact height she picked (#4807): one the debrid holds, in
 * the wanted language, leads the rest at any height. */
const heldAtExact = (s: Stream, route: PlaybackRoute, ranking: Ranking) =>
  route === 'debrid' &&
  held(s, ranking) &&
  wanted(s, ranking.requestedAudio ?? ranking.language, ranking)

/** Known to play by itself, it goes ahead of better pictures (#3315), unless
 * she picked a quality it does not have (#3240). */
const leadsAlone = (
  { resolution = 0 }: Stream,
  { pickedQuality, cap = Infinity }: Ranking,
) => !pickedQuality || resolution >= cap

// Keep larger files as fallbacks and in the manual menu.
function excessHeight(s: Stream, asked: Ranking) {
  if (!asked.outputResolution || hasPicked(asked)) return 0
  return Math.max(0, (s.resolution ?? 0) - asked.outputResolution)
}

/** The highest first (#3735). */
const qualityOrder = ({ resolution = 0 }: Stream) => -resolution

const UPSCALED = 1
const BELOW_FULL_HD = 2

// Other profiles keep the cached HD preference over a torrent or a link.
// A known upscale still yields to ready HD.
const beforeCache = (order: number, asked: Ranking) =>
  asked.verifyOriginal ? order : Math.max(0, order)

// Before the cache tie-break, within the same playable audio and network
// tier. Keep the real height for caps and the viewer's manual selection.
function uhdOrder(s: Stream, asked: Ranking) {
  if (hasPicked(asked)) return 0
  const origin = uhdOriginOf(s)
  if (origin === 'upscaled') return UPSCALED
  if ((s.resolution ?? 0) < 1080) return BELOW_FULL_HD
  if (!origin) return 0
  return origin === 'native' ? -2 : -1
}

/** A browser reaches the BitTorrent peers of few releases (#2638): in the
 * wanted language, a file the device already received leads the rest, unless
 * she picked a quality above it (#3735). A held Real-Debrid file leads only
 * from 1080p up (`heldInFullHd`). */
const readyInBrowser = (ranking: Ranking, seen?: Observation) =>
  ranking.browser === true &&
  !ranking.pickedQuality &&
  (seen?.throughput ?? 0) > 0

/** More throughput, then more peers, the device saw first. */
const seenOrder = (seen?: Observation) => [
  -(seen?.throughput ?? 0),
  -(seen?.peers ?? 0),
]

/** How the providers compare from what played before, or neutral when the
 * aggregates cannot be read. */
function standingOf({ history }: Ranking) {
  return (route: PlaybackRoute, provider: string) => {
    try {
      return history?.(route)(provider) ?? [0, 0]
    } catch {
      return [0, 0]
    }
  }
}

/** The ways the Casa reaches the stream: its debrid, the device's own peers,
 * or both (#2578). */
function routesOf(s: Stream, ranking: Ranking): PlaybackRoute[] {
  if (!ranking.debrid) return ['torrent']
  return canPlayIndependently(s, ranking.independent)
    ? ['debrid', 'torrent']
    : ['debrid']
}

/** Whether the device plays the stream, by any of its routes. A browser on a
 * Casa without Real-Debrid plays only what its own peers reach (#2573). */
export function playsHere(s: Stream, asked: Ranking) {
  const ranking = throughKey(s, asked)
  return ranking.browser && !ranking.debrid
    ? canPlayIndependently(s, ranking.independent) &&
        browserOpens(s, ranking.capabilities)
    : routesOf(s, ranking).some((r) => delivery(s, ranking, r) !== undefined)
}

/** Whether the stream is reason enough not to wait for the other addons
 * (#3239): it plays on the device, in the wanted language, at 1080p or more,
 * or at the quality she picked above it for this play (#3240), or at what she
 * limits the play to when that is less. */
export function goodEnough(s: Ranked, ranking: Ranking, limit = Infinity) {
  const { requestedAudio, language, exactQuality } = ranking
  return (
    !s.camera &&
    (exactQuality === undefined || s.resolution === exactQuality) &&
    (s.resolution ?? 0) >= Math.min(leastHeight(ranking), limit) &&
    (isDirect(s)
      ? linkWanted(s, ranking) && !linkUnproven(s, ranking)
      : wanted(s, requestedAudio ?? language, ranking)) &&
    !(
      !isDirect(s) &&
      s.ambiguousAudio === true &&
      !s.heard &&
      askedLanguages(ranking) !== undefined
    ) &&
    playsWithout(s, ranking) &&
    heavinessOf(s, ranking) === 0 &&
    // Another addon may still list one that opens by itself.
    (hasPicked(ranking) || needOf(s, ranking) === 0)
  )
}

/** Whether she picked the quality by hand. */
const hasPicked = ({ pickedQuality, exactQuality }: Ranking) =>
  pickedQuality === true || exactQuality !== undefined

/** What the converter is to a file by the key it opens through. */
const needOf = (s: Ranked, asked: Ranking) =>
  isDirect(s) || s.route === 'torrent'
    ? 0
    : converterNeed(s, throughKey(s, asked), 'debrid')

/** A compatible link can be probed as soon as it arrives, even in a Casa
 * with debrid. Only the probe can release it to the player (#6242). None goes
 * ahead of a file she picked, which an addon may still list. */
const playsWithout = (s: Ranked, ranking: Ranking) =>
  !lacksDecoder(s, ranking.capabilities) &&
  (isDirect(s)
    ? !(ranking.debrid && ranking.pickedFile) && takesLink(s, ranking)
    : !refusedByAll(s, ranking) &&
      (s.selfSufficient === true || playsHere(s, ranking)))

/** Whether the stream is enough once the addons had their time (`PATIENCE_MS`):
 * keep the quality floor while a better file may still arrive (#6242).
 * An older client can pick an exact quality in any language. */
export function goodEnoughLate(s: Ranked, ranking: Ranking, limit = Infinity) {
  const { exactQuality, anyAudio, marksAudio, pickedFile } = ranking
  if (exactQuality !== undefined && anyAudio && !marksAudio)
    return (
      !s.camera && s.resolution === exactQuality && playsWithout(s, ranking)
    )
  return goodEnough(
    s,
    {
      ...ranking,
      converterDown: false,
      carried: undefined,
      titleLength: undefined,
    },
    // Nothing is held back from a play that goes back to her own file.
    pickedFile && !ranking.pickedQuality ? Math.min(720, limit) : limit,
  )
}

/** The height that is all she asked for. */
export const leastHeight = ({
  pickedQuality,
  exactQuality,
  cap = 2160,
}: Ranking) => {
  if (exactQuality !== undefined) return exactQuality
  return pickedQuality ? cap : Math.min(1080, cap)
}

/** Whether a page plays the link. It sends no headers: this server does, for
 * one that reads through it (#3619). */
function pageTakesLink(stream: Stream, ranking: Ranking) {
  const direct = stream.direct!
  if (direct.hls) return false
  if (opensLink(stream, ranking.capabilities)) return true
  // The Motor has no browser session. A private link needs the page reader.
  const page =
    'serverOnly' in direct && direct.serverOnly
      ? { ...ranking, remux: false }
      : ranking
  return readsByServer(page) && pageDelivery(stream, page) !== undefined
}

/** Whether the device plays the link (#3602). Only an app that says so sends
 * its headers. */
export function takesLink(stream: Stream, ranking: Ranking) {
  const { headers, hls } = stream.direct!
  const { browser, motor, capabilities } = ranking
  if (browser || motor) return pageTakesLink(stream, ranking)
  return (
    ((!headers && !hls) || capabilities?.linkHeaders === true) &&
    nativeDelivery(stream, capabilities) !== undefined
  )
}

/** The keys of the Casa that take the file, and those of them that did not
 * refuse it lately. */
function willingKeys(s: Stream, { keys = [] }: Ranking) {
  const taking = keys.filter((key) => takes(key, s))
  return { taking, willing: taking.filter((key) => !key.refuses?.(s)) }
}

/** Whether every key of the Casa that takes the file already refused it. */
function refusedByAll(s: Stream, ranking: Ranking) {
  const { taking, willing } = willingKeys(s, ranking)
  return taking.length > 0 && !willing.length
}

/** Whether the play would ask the debrid for a file that all of its keys refused
 * (#5011): it goes after all that may open, and is still tried when nothing else
 * is left. The device's own peers bring one all the same. */
export const refusedNow = (s: Ranked, ranking: Ranking) =>
  s.route !== 'torrent' && !isDirect(s) && refusedByAll(s, ranking)

/** Whether a key refused the file, and of the others none says it holds it. One
 * of them may still download it, and nobody refused that: it has the turn of any
 * file to be downloaded (`turnOf`, #4669). */
function leftToAnother(s: Stream, ranking: Ranking) {
  const { taking, willing } = willingKeys(s, ranking)
  return (
    willing.length > 0 &&
    willing.length < taking.length &&
    !willing.some(({ cached }) => cached?.has(s.hash))
  )
}

/** Whether the debrid tells its cache, and the file is not in it. */
function fetchedFirst(s: Ranked, asked: Ranking) {
  const { debrid, cached } = throughKey(s, asked)
  return (
    debrid !== false &&
    debrid.cachedFirst === true &&
    cached?.has(s.hash) === false
  )
}

/** Whether the device never plays the file: known only of one that says what
 * it plays. */
const neverPlays = (s: Ranked, asked: Ranking) =>
  asked.capabilities !== undefined &&
  !s.selfSufficient &&
  arrivalOf(s, asked) === 'never'

/** How many files the debrid refuses before the title itself looks refused. */
const REFUSED_TITLE = 3

/** Whether the debrid refused enough files of the title to expect the same of
 * the rest (#5112): some rights holders have every release taken out, and the
 * site asked for them one at a time, for minutes. */
const refusesTitle = (streams: readonly Stream[], asked: Ranking) =>
  asked.debrid !== false &&
  new Set(streams.filter((s) => refusedNow(s, asked)).map((s) => s.hash))
    .size >= REFUSED_TITLE

/** Whether no key says that it holds the file. */
const isUnheld = (s: Ranked, { keys = [] }: Ranking) =>
  !isDirect(s) && !keys.some((key) => takes(key, s) && key.cached?.has(s.hash))

/** How the best route of a file brings it. A debrid that does not tell its
 * cache may have any file ready, until it refuses it. */
function arrivalOf(s: Ranked, asked: Ranking): Place['arrives'] {
  if (!isDirect(s) && !playsHere(s, asked)) return 'never'
  if (lacksDecoder(s, asked.capabilities)) return 'unshown'
  return isDirect(s) ? 'ready' : fileArrival(s, asked)
}

/** The same for a file that plays here. */
function fileArrival(s: Ranked, asked: Ranking) {
  if (!asked.debrid || !debridPlays(s, asked)) return 'later'
  if (refusedNow(s, asked)) return 'refused'
  if (refusedByAll(s, asked)) return 'later'
  return leftToAnother(s, asked) || fetchedFirst(s, asked) ? 'later' : 'ready'
}

/** Whether the device plays the file through the debrid, even one that its
 * own peers would bring as well (`route`). */
const debridPlays = (s: Ranked, asked: Ranking) =>
  s.route !== 'torrent' ||
  delivery(s, throughKey(s, asked), 'debrid') !== undefined

/** Whether a link is read for any language: it says "Multi", or nothing. */
const mayHaveAny = (s: Stream) => s.ambiguousAudio === true || isUnstated(s)

/** Whether a Direct HTTP link has, or may have, the wanted language: its
 * learned tracks settle it; before they are read, a "Multi" link may have any
 * language (#3660), and so may an unstated one (#3778). */
function linkWanted(s: Stream, asked: Omit<Ranking, 'debrid'>) {
  const target = asked.requestedAudio ?? asked.language
  if (asked.avoidAudio) {
    const heard = linkAudio(s)
    return heard
      ? !speaksAny(heard, [asked.avoidAudio])
      : wanted(s, target, asked)
  }
  const languages = [target].flat()
  const tracks = linkTracks(s.hash)
  if (tracks) {
    if (lacksAudio(tracks, languages, s.saysMulti ?? s.ambiguousAudio))
      return false
    const heard = linkAudio(s)
    if (heard) return speaksAny(heard, languages)
  }
  return wanted(s, target, asked) || mayHaveAny(s)
}

/** Whether a link only may have the wanted language: nobody read it yet. */
const linkUnproven = (s: Stream, asked: Omit<Ranking, 'debrid'>) =>
  !asked.avoidAudio &&
  mayHaveAny(s) &&
  !linkAudio(s) &&
  !wanted(s, asked.requestedAudio ?? asked.language, asked)

/** The greatest height that a file or a link in the wanted language has here,
 * by its listing or its tracks, held or not. */
function heightInLanguage(streams: readonly Stream[], asked: Ranking) {
  const inLanguage = (s: Stream) =>
    isDirect(s)
      ? takesLink(s, asked) && linkWanted(s, asked) && !linkUnproven(s, asked)
      : wanted(s, asked.requestedAudio ?? asked.language, asked)
  return Math.max(
    0,
    ...streams
      .filter(
        (s) =>
          !s.camera &&
          withinCap(s, asked) &&
          arrivalOf(s, asked) === 'ready' &&
          inLanguage(s),
      )
      .map(({ resolution = 0 }) => resolution),
  )
}

// A confirmed dub is worse than a listing still awaiting inspection.
function dialogueOrder(s: Stream, asked: Omit<Ranking, 'debrid'>) {
  if (!asked.verifyOriginal) return 0
  const heard = isDirect(s) ? linkAudio(s) : s.heard
  if (!heard) return 1
  const languages = [asked.requestedAudio ?? asked.language].flat()
  return speaksAny(heard, languages) ? 0 : 2
}

/** How far the audio and the picture are from what was asked: 0 is in the
 * wanted language, and no recording of a screen. */
const missesOf = (s: Stream, asked: Omit<Ranking, 'debrid'>) =>
  4 * dialogueOrder(s, asked) +
  2 *
    last(
      !(isDirect(s)
        ? linkWanted(s, asked)
        : isUnstated(s) ||
          wanted(s, asked.requestedAudio ?? asked.language, asked)),
    ) +
  last(s.camera === true)

/** Whether the link goes ahead of the device's own peers for the file. */
export const beatsPeers = (
  link: Stream,
  file: Stream,
  asked: Omit<Ranking, 'debrid'>,
) =>
  (last(lacksDecoder(link, asked.capabilities)) -
    last(lacksDecoder(file, asked.capabilities)) ||
    before(exactPlace(link, asked), exactPlace(file, asked)) ||
    missesOf(link, asked) - missesOf(file, asked)) <= 0

/** A Cast receiver asks for conversion even when the browser would decode
 * the codecs, e.g. for surround sound. Keep uncertain releases as fallbacks. */
function preferredDelivery(
  s: Ranked,
  asked: Ranking,
  way: Delivery,
  route: PlaybackRoute,
): Delivery {
  const { capabilities } = asked
  if (!way || !asked.browser || !capabilities?.skipUnplayable) return way
  if (capabilities.cast && onCast(s) !== 'plays') return 'converted'
  if (asked.remux || route === 'torrent') return way
  return preferredDebrid(s, asked, capabilities, way)
}

function preferredDebrid(
  s: Ranked,
  asked: Ranking,
  capabilities: Capabilities,
  way: Delivery,
): Delivery {
  if (!isDirect(s) && asked.debrid && usesConverter(asked, asked.debrid)) {
    if (!ownDelivery(s, capabilities)) return 'converted'
    return needsTrackSelection(s) ? 'select' : 'direct'
  }
  // A TV may decode MKV itself. Only break ties between eligible routes.
  return ownDelivery(s, capabilities) ?? way
}

function browserDelivery(s: Ranked, asked: Ranking): Delivery {
  if (!asked.browser || !asked.capabilities?.skipUnplayable) return undefined
  if (isDirect(s)) {
    if (linkUnproven(s, asked)) return undefined
    return preferredDelivery(s, asked, pageDelivery(s, asked), 'debrid')
  }
  if (s.selfSufficient) return 'direct'
  const ranking = throughKey(s, asked)
  const way = delivery(s, ranking, 'debrid')
  return preferredDelivery(s, ranking, way, 'debrid')
}

/** Where a file or a link stands for the links to find their place among
 * `streams`. */
function placeIn(streams: readonly Stream[], asked: Ranking) {
  const least = leastHeight(asked)
  const titleRefused = refusesTitle(streams, asked)
  return (s: Ranked): Place => {
    const arrives = arrivalOf(s, asked)
    const height = Math.min(s.resolution ?? 0, least)
    const misses = missesOf(s, asked)
    const picture = s.resolution ?? 0
    return {
      arrives,
      height,
      excess: excessHeight(s, asked),
      uhdOrder: beforeCache(uhdOrder(s, asked), asked),
      misses,
      picture,
      delivery: browserDelivery(s, asked),
      needsConverter: !hasPicked(asked) && needOf(s, asked) === 2,
      heaviness: heavinessOf(s, asked),
      unstated: isUnstated(s),
      likelyRefused: titleRefused && isUnheld(s, asked),
    }
  }
}

const NEUTRAL = [0, 0] as const

const before = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

/** `atExact`: every file has the exact height she picked. */
type GroupRanking = Ranking & { atExact?: boolean }

type Ranked = Stream & {
  unreliable?: true
  route?: 'torrent'
  /** Known to play by itself for whoever asks (`known-sufficient.ts`). */
  selfSufficient?: true
  /** The debrid has to download it before it plays (`mustWait`). */
  toFetch?: true
  /** Only the converter opens it, and it is down (#4917) or failed the file
   * (#4918). */
  needsConverter?: true
  /** The device's network does not carry it (#5448). */
  tooHeavy?: true
}

/** Which of these comes first (#4669): what is ready in her language, what the
 * debrid has to download in it, what is ready in another one, and the rest. One
 * whose listing names no language is hers only once it was read, and nothing
 * is downloaded to be read. */
function turnOf(
  { hers, unstated, waits }: Record<'hers' | 'unstated' | 'waits', boolean>,
  { anyReadyFirst }: Pick<Ranking, 'anyReadyFirst'>,
) {
  const other = last(!hers && !unstated)
  if (anyReadyFirst) return 2 * last(waits) + other
  if (!waits) return 2 * other
  if (hers) return 1
  return 3 + other
}

function directMp4(s: Ranked, ranking: Ranking) {
  return (
    containerOf(s) === 'mp4' &&
    delivery(s, ranking, 'debrid') === 'direct' &&
    (!ranking.capabilities?.cast || onCast(s) === 'plays')
  )
}

type FileRank = {
  stream: Ranked
  route: PlaybackRoute
  /** Whether the debrid it opens through converts links. */
  converts: boolean
  /** 0, or the size of one that the device's network does not carry. */
  heaviness: number
  key: number[]
  /** The key it would have if its tracks did not prove that it plays by itself
   * (#3315). */
  unproven: () => number[]
}

/** A key without its `sharedOrder`: every rule above the seeds. */
const aboveSeeds = (key: readonly number[]) => key.slice(0, -2)

/** Why the file could not play in place of another, whatever that one is. */
function unfitOf({ stream, route }: FileRank, ranking: Ranking): Copy['unfit'] {
  const ready =
    route === 'debrid' && held(stream, ranking) && !refusedNow(stream, ranking)
  if (!ready) return 'not-ready'
  if (stream.camera) return 'camera'
  if (isUnstated(stream)) return 'unsettled'
  return directMp4(stream, ranking) ? undefined : 'not-direct'
}

/** The group of each file with the ones that may play in its place (#4960): the
 * ready MP4s this device opens as they are, through the same key, that every
 * rule above the seeds puts in the same place, and that a viewer cannot tell
 * apart. None for any other file. */
function equivalents(ranked: readonly FileRank[], asked: Ranking) {
  const tracks = tracksByFile(ranked.map(({ stream }) => stream))
  const groups = groupsOf(
    ranked.map((file) => {
      const { stream, key } = file
      const ranking = throughKey(stream, asked)
      if (unfitOf(file, ranking)) return undefined
      const through = asked.keys?.findIndex(
        ({ cached }) => cached === ranking.cached,
      )
      return likenessOf(stream, tracks.get(stream), [aboveSeeds(key), through])
    }),
  )
  return { tracks, groups }
}

/** The files for the counts of `resume-counts.ts`. */
function copiesOf(ranked: readonly FileRank[], asked: Ranking) {
  const { tracks, groups } = equivalents(ranked, asked)
  return ranked.map((file, i): Copy => {
    const { stream, unproven } = file
    const group = groups[i]
    const settled = group === undefined ? 'unsettled' : undefined
    return {
      file: playbackFile(stream),
      group,
      unfit: unfitOf(file, throughKey(stream, asked)) ?? settled,
      named: namedLikeness(stream),
      size: stream.size,
      languages: (stream.heard ?? stream.audio).map(languageBase),
      place: JSON.stringify(aboveSeeds(unproven())),
      read: tracks.has(stream),
    }
  })
}

/** The automatic resume of a TV goes by how the files opened there lately
 * (#4929, #4961), among equivalents wherever they are (#4960). A slow open says
 * nothing about bandwidth, so the file stays right behind them; one that did not
 * open stays behind the slow ones too. */
function byOpening(ranked: FileRank[], asked: Ranking) {
  const { browser, device, pickedQuality, observed } = asked
  if (!browser || device !== 'tv' || pickedQuality) return ranked
  asked.resume?.ranked(() => copiesOf(ranked, asked))
  const openings = ranked.map(
    ({ stream }) => observed?.get(playbackFile(stream))?.opened,
  )
  if (!openings.some(Boolean)) return ranked
  const { groups } = equivalents(ranked, asked)
  return leadEquivalents(
    ranked.map((file, i) => ({
      file,
      group: groups[i],
      pace: PACE.indexOf(openings[i] ?? 'unseen'),
    })),
  ).map(({ file }) => file)
}

/** The order source choice follows (#2575): plays on this device > not one whose
 * picture it is known to have no decoder for (`lacksDecoder`, #5014) > not one
 * that every key refused lately (`refusedNow`, #5011) > audio in the requested
 * language, else the profile's, and in it what is ready before what the debrid
 * would have to download (`turnOf`, #3454, #4669) > no camera recording
 * (#3598) > with the converter down, what the page opens without it, below a
 * quality she picked (#4917), and a file the converter failed likewise (#4918) > known to play by itself in it, on the website alone (#3315), below a quality she picked only between equal
 * pictures (#3240) > sustainable by what the device
 * saw > what its network carries, and of the rest the lighter (#5448), but for
 * a quality she picked > UHD origin for original dialogue (#5851)
 * > at the exact height she picked, held by the debrid (#4807) > held by
 * Real-Debrid from 1080p up (#3240, #3735); for a browser, also
 * already received (#2638) > highest quality (#3735) > a language it is known
 * to have, over one the server still has to read (#3778) > lower conversion cost > the throughput and peers the device
 * saw > how often and how soon the provider's files played on comparable
 * devices (#2576) > already cached in Real-Debrid, below 1080p a tie-break only (#2567) >
 * a language the listing states, with someone sharing it, over one it leaves
 * out (#3245) > more seeds. No provider ranks ahead by itself. Ties keep the addons' order.
 * A stream the device can also play itself on a Casa with Real-Debrid ranks
 * by the better of the two routes, and says when that is its own peers
 * (`route: 'torrent'`, #2578); a full tie, with nothing Real-Debrid holds to
 * break it, goes by the device's peers, which need nothing fetched first.
 * `onlyOne`: the play has nothing besides this one file. `inLanguage`: the
 * greatest height of the play in the wanted language (`heightInLanguage`). What
 * is ready leads though the server still has to read it, but only above that
 * height (#3778). */
function rankFiles(
  streams: readonly Stream[],
  asked: GroupRanking,
  onlyOne: boolean,
  inLanguage: number,
): Ranked[] {
  const language = asked.requestedAudio ?? asked.language
  const standing = standingOf(asked)
  const known = asked.debrid ? knownSufficient(streams, asked) : undefined
  const key = (
    s: Ranked,
    route: PlaybackRoute,
    ranking: Ranking,
    compared = true,
    { refused = false, heaviness = 0 } = {},
  ) => {
    const alone = opensAlone(s, ranking, route)
    const way = alone ? 'direct' : delivery(s, ranking, route)
    const need = converterNeed(s, ranking, route)
    const seen = ranking.observed?.get(playbackFile(s))
    const measured = measuredDelivery(s, route, ranking, seen)
    const uhd = uhdOrder(s, ranking)
    // The device's own peers bring a file that nobody read.
    const unstated = isUnstated(s) && route === 'debrid'
    const leads =
      wanted(s, language, ranking) ||
      (unstated && (s.resolution ?? 0) > inLanguage)
    const exact = asked.atExact && heldAtExact(s, route, ranking)
    const received = leads && readyInBrowser(ranking, seen)
    return [
      last(way === undefined),
      last(lacksDecoder(s, ranking.capabilities)),
      last(refused),
      dialogueOrder(s, ranking),
      turnOf(
        {
          hers: wanted(s, language, ranking),
          unstated,
          waits: mustWait(s, ranking, route),
        },
        ranking,
      ),
      last(s.camera === true),
      ranking.pickedQuality ? 0 : need,
      // Keep the direct route, but an automatic upscale gets no head start.
      last(!(alone && uhd !== UPSCALED && leadsAlone(s, ranking))),
      last(!measured && !sustainable(s, seen)),
      heaviness,
      excessHeight(s, ranking),
      // A browser may already be receiving a lower resolution (#2638).
      (received || exact) && uhd === BELOW_FULL_HD
        ? 0
        : beforeCache(uhd, ranking),
      last(!exact),
      last(!(received || (leads && heldInFullHd(s, route, ranking)))),
      uhd,
      qualityOrder(s),
      need,
      last(unstated),
      last(!alone),
      conversionCost(preferredDelivery(s, ranking, way, route)),
      ...seenOrder(seen),
      last(unreliable(s, route, ranking)),
      ...(compared ? standing(route, s.addons[0] ?? '') : NEUTRAL),
      // Below 1080p, what Real-Debrid already holds only breaks a tie (#2567).
      last(route !== 'debrid' || !held(s, ranking)),
      ...sharedOrder(s, language, ranking),
    ]
  }
  /** The better route of a stream both reach. History decides between them
   * only when both routes have it: a route nobody played is not worse. */
  const routeOf = (s: Ranked, ranking: Ranking): PlaybackRoute => {
    const routes = routesOf(s, ranking)
    if (routes.length === 1) return routes[0]!
    const provider = s.addons[0] ?? ''
    const compared = routes.every((r) =>
      standing(r, provider).some((v) => v !== 0),
    )
    // A full tie favours neither: the device's own peers need nothing
    // fetched first, and a file Real-Debrid holds broke the tie above.
    return before(
      key(s, 'torrent', ranking, compared),
      key(s, 'debrid', ranking, compared),
    ) <= 0
      ? 'torrent'
      : 'debrid'
  }
  const keyed = streams
    .filter((s) => {
      if (!reachable(s, asked)) {
        asked.rankLosses?.set(s, 'unreachable')
        return false
      }
      return underCap(s, asked)
    })
    .map((listed) => {
      const heard = known?.get(listed)
      const sufficient: Ranked = heard ? asKnown(listed, heard) : listed
      const ranking = throughKey(sufficient, asked)
      const stream: Ranked = readByPage(ranking) ? listed : sufficient
      // The debrid lets the server read an unstated file, which is of use only
      // where there is another one to play instead.
      const compared = onlyOne
        ? { ...stream, unstatedAudio: undefined }
        : stream
      const route = routeOf(compared, ranking)
      const converts = ranking.debrid && ranking.debrid.converts
      // They have no say in the route: the device's peers get no refused file,
      // and would bring a heavy one through the same network.
      const heaviness = heavinessOf(
        route === 'torrent' ? { ...stream, route } : stream,
        asked,
      )
      const against = {
        refused: route === 'debrid' && refusedNow(stream, asked),
        heaviness,
      }
      return {
        stream: withFetch(stream, mustWait(stream, ranking, route)),
        route,
        converts,
        heaviness,
        key: key(stream, route, ranking, true, against),
        unproven: () =>
          key(
            { ...stream, selfSufficient: undefined },
            route,
            ranking,
            true,
            against,
          ),
      }
    })
  keyed.sort((a, b) => before(a.key, b.key))
  return byOpening(keyed, asked).map(
    ({ stream: { assumedEnglish, ...listed }, route, converts, heaviness }) => {
      const stream = {
        ...listed,
        saysMulti: listed.ambiguousAudio,
        ...whyLast(listed, asked),
        ...reliabilityOf(listed, route, asked),
        ...(route === 'debrid' &&
          needOf(listed, asked) === 2 && { needsConverter: true as const }),
        ...(heaviness > 0 && { tooHeavy: true as const }),
        ...(asked.capabilities?.skipUnplayable && {
          converts: route === 'debrid' && converts,
        }),
      }
      const routed =
        asked.debrid && route === 'torrent'
          ? { ...stream, route: 'torrent' as const, unstatedAudio: undefined }
          : stream
      return heardAs(routed, assumedEnglish)
    },
  )
}

const withFetch = (stream: Ranked, toFetch: boolean): Ranked =>
  toFetch ? { ...stream, toFetch } : stream

/** Whether the file is last because the device cannot play it, or has no decoder
 * for its picture: known only of one that says what it plays. */
function whyLast(
  s: Ranked,
  asked: Ranking,
): Pick<Stream, 'unplayable' | 'unshown'> {
  return {
    ...(neverPlays(s, asked) && { unplayable: true }),
    ...(lacksDecoder(s, asked.capabilities) && { unshown: true }),
  }
}

const withinCap = ({ resolution = 0 }: Stream, { cap }: Ranking) =>
  cap === undefined || resolution <= cap

function underCap(stream: Stream, asked: Ranking) {
  if (withinCap(stream, asked)) return true
  asked.rankLosses?.set(stream, 'cap')
  return false
}

const heardAs = (
  { audioClaims: _claims, ...stream }: Ranked,
  assumedEnglish?: boolean,
): Ranked =>
  assumedEnglish && !stream.audio.length
    ? { ...stream, audio: ['en'], ambiguousAudio: true, assumedAudio: true }
    : stream

function deliveryPath(s: Ranked, ranking: Ranking) {
  if (ranking.deliveryPath === 'proxy') return 'proxy'
  return browserDelivery(s, ranking) === 'converted' ? 'conversion' : 'direct'
}

function unreliable(
  s: Stream,
  route: PlaybackRoute | 'link',
  ranking: Ranking,
) {
  if (!ranking.unreliable) return false
  if (route === 'link' && ranking.deliveryPath === 'proxy' && s.direct) {
    // Android relays single files only, without addon-specific headers.
    const playlist = URL.parse(s.direct.url)
      ?.pathname.toLowerCase()
      .endsWith('.m3u8')
    return ranking.unreliable(
      s,
      route,
      s.direct.headers || playlist ? 'direct' : 'proxy',
    )
  }
  if (route !== 'debrid') return ranking.unreliable(s, route)
  const path = deliveryPath(s, ranking)
  return ranking.unreliable(
    s,
    route,
    path,
    ranking.debrid ? ranking.debrid.service : undefined,
  )
}

function reliabilityOf(
  s: Stream,
  route: PlaybackRoute | 'link',
  asked: Ranking,
) {
  return unreliable(s, route, route === 'debrid' ? throughKey(s, asked) : asked)
    ? { unreliable: true as const }
    : {}
}

/** The links the device plays, best first. */
function rankLinks(links: readonly Stream[], asked: Ranking): Ranked[] {
  const placeOf = placeIn(links, asked)
  return links
    .filter((s) => underCap(s, asked))
    .flatMap((listing): Stream[] => {
      const stream = asked.capabilities?.skipUnplayable
        ? withTrackCodecs(listing, linkTracks(listing.hash))
        : listing
      if (takesLink(stream, asked)) return [stream]
      // A previously offered file stays selectable by hand.
      if (stream !== listing && takesLink(listing, asked))
        return [{ ...stream, unplayable: true }]
      asked.rankLosses?.set(listing, 'link')
      return []
    })
    .map((s) => {
      const place = placeOf(s)
      const unshown = place.arrives === 'unshown'
      const reliability = reliabilityOf(s, 'link', asked)
      const link = {
        ...s,
        ...(unshown && { unshown }),
        ...reliability,
      }
      return {
        s: asked.capabilities?.skipUnplayable
          ? { ...link, converts: false }
          : link,
        key: [
          last(unshown),
          place.misses,
          place.heaviness,
          place.excess ?? 0,
          uhdOrder(s, asked),
          qualityOrder(s),
          last(linkUnproven(s, asked)),
          conversionCost(place.delivery),
          last(reliability.unreliable === true),
        ],
      }
    })
    .sort((a, b) => before(a.key, b.key))
    .map(({ s: { assumedEnglish, ...stream } }) =>
      heardAs({ ...stream, saysMulti: stream.ambiguousAudio }, assumedEnglish),
    )
}

/** The place of a height beside the one she picked: that one, then the next
 * ones down; the ones above it are one group. */
export const groupOf = (
  { resolution = 0 }: Pick<Stream, 'resolution'>,
  exact: number,
) => (resolution > exact ? Infinity : exact - resolution)

/** Which group of `rankExact` the file is in: none without a quality. Her
 * language is spent before any other. Above her quality the nearest height goes
 * first (#4669, #5985). */
const exactPlace = (s: Stream, asked: Omit<Ranking, 'debrid'>) => {
  const { exactQuality: exact, requestedAudio, language } = asked
  if (exact === undefined) return [0, 0]
  const other = last(
    !isUnstated(s) && !wanted(s, requestedAudio ?? language, asked),
  )
  const down = groupOf(s, exact)
  return [other, down, down === Infinity ? s.resolution! : 0]
}

/** Whether an older client picked a quality that is only in another language:
 * it cannot say which, and gets that height first, as the row it picked said. */
function onlyInAnother(streams: readonly Stream[], asked: Ranking) {
  const { exactQuality, anyAudio, marksAudio, ...rest } = asked
  return (
    anyAudio === true &&
    !marksAudio &&
    !streams.some(
      (s) =>
        s.resolution === exactQuality &&
        exactPlace(s, asked)[0] === 0 &&
        arrivalOf(s, rest) !== 'never',
    )
  )
}

/** The files at the exact quality she picked, then the next ones down, then
 * the nearest above (#3652), in her language and then in the others, each group in
 * the usual order. As in any play, what the debrid has to download comes after
 * what is ready in its language (`turnOf`), and what does not play here is
 * last. */
function rankExact(streams: readonly Stream[], picked: Ranking): Ranked[] {
  const { exactQuality: exact = 0, ...asked } = picked
  const groups = new Map<string, { place: number[]; streams: Stream[] }>()
  const heightFirst = onlyInAnother(streams, picked)
  for (const s of streams) {
    const place = exactPlace(s, picked)
    if (heightFirst && s.resolution === exact) place[0] = -1
    const key = place.join()
    const group = groups.get(key) ?? { place, streams: [] }
    group.streams.push(s)
    groups.set(key, group)
  }
  const { cap = Infinity } = asked
  const ranked = [...groups.values()]
    .map(({ place, streams }) => {
      const [, down = 0, above = 0] = place
      // All that is asked of a group is its own height.
      const height = down === Infinity ? above : exact - down
      return { place, streams, height }
    })
    .filter(({ height, streams }) => {
      if (height <= cap) return true
      for (const stream of streams) asked.rankLosses?.set(stream, 'cap')
      return false
    })
    .sort((a, b) => before(a.place, b.place))
    .flatMap(({ height, place: [, down], streams: group }) =>
      rankEvery(
        group,
        // The quality is hers, whatever the network carries (#5448).
        {
          ...asked,
          carried: undefined,
          titleLength: undefined,
          cap: height,
          atExact: down === 0,
        },
        streams.length === 1,
      ),
    )
  const { requestedAudio, language } = asked
  const LAST = { refused: 5, unshown: 6, never: 7 }
  const turn = (s: Ranked) => {
    const arrives = arrivalOf(s, asked)
    if (arrives in LAST) return LAST[arrives as keyof typeof LAST]
    const marked = heightFirst && s.resolution === exact
    const waits = !isDirect(s) && mustWait(s, throughKey(s, asked), 'debrid')
    return turnOf(
      {
        hers: marked || wanted(s, requestedAudio ?? language, asked),
        unstated: isUnstated(s),
        waits,
      },
      asked,
    )
  }
  const turns = new Map(ranked.map((s) => [s, turn(s)]))
  return ranked.toSorted((a, b) => turns.get(a)! - turns.get(b)!)
}

export function rank(streams: readonly Stream[], asked: Ranking) {
  const told = withHeardAudio(
    asked.debrid ? streams : streams.filter((s) => !s.uncertainFile),
    asked,
    (s) => arrivalOf(s, asked) === 'ready',
  )
  return asked.exactQuality === undefined
    ? rankEvery(told, asked, told.length === 1)
    : rankExact(told, asked)
}

/** The files and the links of a play, best first (`rankFiles`), with the links
 * of the addons after what a debrid has ready in the wanted language and
 * quality, and before the device's own peers (`direct-rank.ts`, #3602). */
function rankEvery(
  streams: readonly Stream[],
  asked: GroupRanking,
  onlyOne: boolean,
): Ranked[] {
  const links = streams.filter(isDirect)
  const height = streams.some(isUnstated) ? heightInLanguage(streams, asked) : 0
  if (!links.length) return rankFiles(streams, asked, onlyOne, height)
  const files = rankFiles(
    streams.filter((s) => !isDirect(s)),
    asked,
    onlyOne,
    height,
  )
  const placeOf = placeIn(streams, asked)
  const placed = withLinks(files, rankLinks(links, asked), placeOf)
  return triedFirst(placed, placeOf, asked)
}

/** The files ahead of the first link are there for what the debrid may have
 * ready, so it is asked for them, and not the device's own peers: a link goes
 * ahead of those. */
function triedFirst(
  placed: Ranked[],
  placeOf: (s: Ranked) => Place,
  asked: Ranking,
) {
  const at = placed.findIndex(isDirect)
  const link = placed[at]
  if (!link) return placed
  return placed.map((s, i) => {
    if (i >= at || s.route !== 'torrent') return s
    if (placeOf(s).arrives !== 'ready' || !beatsPeers(link, s, asked)) return s
    const { route: _, ...file } = s
    return file
  })
}

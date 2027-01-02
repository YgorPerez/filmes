// What plays from a Casa's debrid keys: the addons' files, ranked once over
// what all of them hold (#3455), and the first that opens. Only the public
// addon sees the catalog id, and only an account's client (`DebridClient`)
// sees its service.
import { languageBase } from '@filmes/finder/source-details'
import { FileTrackChecks, ReconsiderFile } from './debrid-tracks'
import { isDirect, playbackAccount } from './direct-http'
import { firstAnswering, type OpenLink } from './direct-probe'
import { askedLanguages, heardIn, linkAudio, speaksAny } from './direct-tracks'
import {
  audioOf,
  isUnclear,
  isUnstated,
  knownAudio,
  mayHaveOneOf,
  tracksByFile,
} from './heard-audio'
import { withLiveSeeds } from './live-seeds'
import { asPlay, playTurn, type PlayTurn } from './play-first'
import {
  observeCandidate,
  observed,
  observeEvaluation,
  type Loss,
  observeFiles,
  timed,
} from './playback-stages'
import {
  follow,
  isFollowed,
  unfollow,
  waitsFor,
  type Waiter,
} from './preparation'
import { atLastHeight, heldFiles } from './last-height'
import {
  rankedRecovery,
  type OpeningTurn,
  type PreparationSample,
  type PreparationWidth,
} from './ranked-recovery'
import {
  definiteFile,
  preferLastFile,
  playbackFile,
  remainingFiles,
  untried,
} from './playback-file'
import { addons as listed } from './addons/index'
import {
  MOST_STREAMS,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'
import {
  DebridFailure,
  debridKind,
  episodeIdentity,
  noSource,
  Failure,
  fail,
  notReady,
  reason,
  refusedFile,
  rejectedAdd,
  SILENCE_MS,
  type DebridClient,
  type DebridFailureKind,
  type ReadyFile,
} from './debrid-client'
import { episodeMapping, mappedRelease } from './episode-mapping'
import { clientsOf, type DebridAccesses } from './debrid-clients'
import {
  isUnlisted,
  addAndOpen,
  openAhead,
  type Ahead,
  heldForPlay,
  inspectHeld,
  isGoing,
  openReady,
  unlessRefused,
  openToLook,
  torrentsNow,
  withoutDeleted,
  type LookedAt,
} from './debrid-files'
import { asRanked, heldByKeys, type PlayKey } from './held-files'
import {
  KeyFailed,
  throughPool,
  throughWays,
  type Way,
  type Ways,
} from './key-pool'
import {
  atOpeningHeight,
  beatsPeers,
  canPlayIndependently,
  debridWays,
  discoverUntil,
  goodEnough,
  goodEnoughLate,
  leastHeight,
  opensLink,
  playsAsItIs,
  playsHere,
  raceListings,
  rank,
  refusedNow,
  type Ranking,
} from './sources'
import {
  heardFirst,
  lacksDecoder,
  mayLackDecoder,
  playsBesideMotor,
  withTrackCodecs,
} from './self-sufficient'
import type { FileTracks } from './file-tracks'
import { learnTracks } from './learn-tracks'
import {
  CannotLook,
  playerGot,
  searchesFor,
  type SideSearch,
} from './side-search'
import { listedFile, sourceNumbers } from './source-numbers'
import { mayOpen } from './cinema-recording'
import { keyWorks } from './key-rests'
import { listTime, type ListTime } from './list-time'
import { EPISODE_IDLE_MS, SLOW_START_MS } from '@filmes/finder/playback-outcome'
import { playMemory } from './play-counter'
import { lateFiles, type LateFiles } from './late-files'
import { isStalled, stalledWith, unlessStalled } from './stalled-file'
import { converterKnownDown } from './converter-state'
import { unstatedSearch, type UnstatedSearch } from './unstated-search'

/** Why a file gives way to the one that the search beside the play has open. */
const FOUND_BESIDE = 'found beside'

// Older clients cannot consume a continuation and expect a bounded batch.
const LEGACY_BATCH = 2
/** The same through a Chave do Finder: a file it does not have ready is no
 * failure, and takes about a second. */
const CACHED_BATCH = 5
/** How long a request searches. */
const SEARCH_MS = 15_000
// Only an elapsed duration crosses devices. playOf scopes the clock to the
// household, attendees, title and play across stepped responses.
const episodeStarts = playMemory<{ at?: number }>(() => ({}))
/** The time of one request, from now. */
function searchTime(cancelled?: AbortSignal, done?: AbortSignal) {
  const deadline = AbortSignal.timeout(SEARCH_MS)
  const signal = cancelled ? AbortSignal.any([deadline, cancelled]) : deadline
  return {
    deadline,
    signal,
    ends: Date.now() + SEARCH_MS,
    inventory: done ? AbortSignal.any([signal, done]) : signal,
    done,
  }
}

export type SourceOptions = Omit<
  Ranking,
  'debrid' | 'cached' | 'keys' | 'rankLosses'
> & {
  /** Controlled resolver runs. Omit the width for the existing control. */
  preparationWidth?: PreparationWidth
  refusedPreparations?: Map<string, DebridFailure>
  onPreparation?: (sample: PreparationSample) => void
  /** A mapped episode, whose original only the opened file can settle. */
  inspectsEpisode?: boolean
  signal?: AbortSignal
  failures?: Map<string, string>
  refresh?: boolean
  preparingOnly?: boolean
  step?: boolean
  links?: string[]
  blocked?: ReadonlySet<string>
  manual?: boolean
  /** Gets the recordings that the play left out (`mayOpen`). */
  recordings?: Set<string>
  requestedAudio?: string
  expectedFile?: string
  /** She pressed Play, and this is the first request of it, or the id of the file
   * that it led to, which is waited for since. It covers that one file (#4669):
   * the ones the play goes on to by itself are none that she pressed. */
  pressed?: true | string
  /** What the answer says of a file that is waited for. */
  preparation?: Preparation
  /** Who waits for it. */
  waiter?: Waiter
  /** `expectedFile` plays only if nothing has to be downloaded for it. */
  onlyReady?: boolean
  preferredFile?: string
  /** She picked `preferredFile` by hand in an earlier play. */
  pickedFile?: boolean
  failedFiles?: ReadonlySet<string>
  resolution?: unknown
  /** The height that played last, which nobody picked (`atLastHeight`). */
  lastHeight?: number
  /** Another of her languages has its turn after this one (`accepted-audio.ts`). */
  othersLeft?: boolean
  /** The time of this request for the lists of its accounts. */
  lists?: ListTime
  /** Told of a file that has no other turn in this play, for want of that list. */
  passesOver?: (file: string) => void
  /** Files that this request already gave their time. */
  passed?: ReadonlySet<string>
  /** The play this request is part of, from a client that asks for the late
   * files afterwards: it may be answered before every addon (#3239), and its
   * files keep their numbers. Any other client waits for all, as it always
   * did. */
  play?: string
  startupMs?: number
  /** Who plays, and what: a search of the play ends when the same player goes on
   * to another title (#5012). */
  playing?: { player: string; title: string }
  /** It waits for every addon all the same: one still to answer may list a file
   * that plays now, and the debrid is about to fetch another (#3454). */
  everyAddon?: boolean
  /** The device gets this file by its own peers, and asks beside them whether
   * the debrid has it ready (#3245): it opens at once or not at all, and
   * nothing the debrid would have to fetch stays in the account. */
  readyDebrid?: boolean
  /** Nobody asked for the play yet (#4334). */
  ahead?: Ahead
}

/** The file the debrid downloads for the play. `unsure`: this look said nothing of
 * it, which counts in the time of a pick. `unknown`: for a while none did, and she
 * is asked what to do. */
export type Preparation = { fileId?: string; unsure?: true; unknown?: true }

/** Whether the file may have the language she picked in the player: its listing
 * names it, or the server found it in the file. A link that says "Multi" is
 * read before it plays (`direct-probe.ts`), and so is a file whose listing
 * names no language, which the app asks for in every play of its own
 * (#3778). */
const mayHaveAudio = (source: Stream, wanted: string) =>
  source.audio.some((tag) => languageBase(tag) === languageBase(wanted)) ||
  (isDirect(source) ? isUnclear(source) : isUnstated(source)) ||
  speaksAny(linkAudio(source) ?? source.heard ?? [], [wanted])

function chosenTorrent(
  source: Stream & { next: number },
  media: Media,
  { expectedFile, failedFiles, manual }: SourceOptions,
) {
  // A file id survives reranking since the device saw the list (#2696).
  const file = playbackFile(source)
  if (expectedFile) return file === expectedFile && !failedFiles?.has(file)
  if (manual && source.next !== media.from + 1) return false
  return untried(source.next, media.from, failedFiles, file)
}

/** A Multi listing can omit the original. Only a route that can inspect
 * the file may use that hint, and never over tracks already read. */
function canInspectMulti(
  source: Stream,
  { inspectsEpisode, verifyOriginal }: SourceOptions,
) {
  return (
    inspectsEpisode &&
    verifyOriginal &&
    source.saysMulti &&
    !source.heard &&
    !('route' in source && source.route === 'torrent')
  )
}

function compatibleAudio(source: Stream, options: SourceOptions) {
  const { requestedAudio, inspectShared } = options
  if (!requestedAudio || canInspectMulti(source, options)) return true
  return (
    mayHaveAudio(source, requestedAudio) ||
    (inspectShared === true &&
      !isDirect(source) &&
      !source.heard &&
      !source.audio.length)
  )
}

/** The only height that may open. `exactQuality` alone was kept from another
 * play and just ranks (#3652). The site and the app say `resolution` with a
 * quality picked in this one, but apps up to 1.2.0-beta.69 do not: a mapped
 * episode holds theirs too. The page of the Chromecast sends the same fields and
 * says `nearestQuality`, for there the nearest height plays (#5985). A file she
 * pressed for herself plays at its own height. */
function onlyHeight(media: Media, options: SourceOptions) {
  if (options.resolution) return options.resolution
  const byHand = options.manual && options.pressed !== undefined
  const strict = picksQuality(options) && !options.nearestQuality
  return strict && !byHand && episodeMapping(media)
    ? options.exactQuality
    : undefined
}

function compatibleHeight(
  source: Stream,
  media: Media,
  options: SourceOptions,
) {
  const height = onlyHeight(media, options)
  return !height || source.resolution === height
}

export function compatibleTorrent(
  source: Stream & { next: number },
  media: Media,
  options: SourceOptions,
) {
  return incompatibility(source, media, options) === undefined
}

/** Why the play is at another file of the list than `source`. */
function whyNotChosen(
  source: Stream & { next: number },
  media: Media,
  { expectedFile, failedFiles, manual }: SourceOptions,
): Loss {
  if (expectedFile && playbackFile(source) !== expectedFile) return 'expected'
  if (!expectedFile && manual && source.next !== media.from + 1) return 'manual'
  return failedFiles?.size ? 'failedFile' : 'position'
}

/** What was asked for in this play that `source` does not have. */
function lacksAsked(
  source: Stream,
  media: Media,
  options: SourceOptions,
): Loss | undefined {
  if (!compatibleAudio(source, options)) return 'audio'
  if (!compatibleHeight(source, media, options)) return 'resolution'
  if (options.passed?.has(playbackFile(source))) return 'passed'
  if (media.quality && media.quality !== source.resolution) return 'quality'
  return undefined
}

function incompatibility(
  source: Stream & { next: number },
  media: Media,
  options: SourceOptions,
): Loss | undefined {
  const { manual, capabilities } = options
  if (!chosenTorrent(source, media, options))
    return whyNotChosen(source, media, options)
  if (!mayOpen(source, options)) return 'recording'
  if (!manual && capabilities?.skipUnplayable && source.unplayable)
    return 'unplayable'
  return lacksAsked(source, media, options)
}

/** Whether the request begins a play, whose files have no numbers yet. */
const begins = (media: Media, options: SourceOptions) =>
  media.from === 0 &&
  !options.manual &&
  !options.refresh &&
  !options.failedFiles?.size

/** Whether the first good file may end the wait: not for a list, `whole`, nor
 * for a client that would never ask for the rest (#3239). */
const mayStartEarly = (
  { play, refresh, everyAddon }: SourceOptions,
  whole: boolean,
) => play !== undefined && !refresh && !whole && !everyAddon

type Discovery = Awaited<ReturnType<typeof discoverUntil>>
type ReadMore = (purpose?: 'refill') => Promise<Discovery>

function usableListing(
  media: Media,
  options: Omit<Ranking, 'cached'> & SourceOptions,
  numbers: ReturnType<typeof sourceNumbers>,
) {
  const { expectedFile, manual, blocked, exactQuality } = options
  return (streams: Stream[]) => {
    if (expectedFile)
      return streams.some((file) => playbackFile(file) === expectedFile)
    if (manual) return streams.length > 0
    const mapped = episodeMapping(media)
    const asked = options.requestedAudio ? undefined : askedLanguages(options)
    // A mapped episode plays in its original alone (#5568).
    const languages = mapped ? [mapped.original] : asked
    const matchesAudio = (file: Stream) =>
      !languages?.length ||
      mayHaveOneOf(file, languages) ||
      (options.inspectShared && !file.heard && !file.audio.length)
    return numbers
      .number(rank(numbers.files(streams), options))
      .some(
        (file) =>
          !blocked?.has(playbackFile(file)) &&
          compatibleTorrent(file, media, options) &&
          (!exactQuality || file.resolution === exactQuality) &&
          matchesAudio(file),
      )
  }
}

/** The numbered list, `more` of it to come while addons still answer. With
 * `whole`, or for a client that does not go on file by file, every addon is
 * waited for. */
async function numberedList(
  media: Media,
  options: Omit<Ranking, 'cached'> & SourceOptions,
  from: readonly Addon[],
  signal: AbortSignal,
  whole: boolean,
  remaining?: ReadMore,
) {
  // Continuations still carry from: 0 but share the first list’s numbers.
  const numbers = sourceNumbers(
    options.play,
    !remaining && !whole && begins(media, options),
  )
  const { blocked, preferredFile, expectedFile, manual } = options
  // A play that comes back looks for the last height until every addon answered.
  const resolution = options.resolution ?? options.lastHeight
  const limit = Number(resolution ?? media.quality ?? Infinity)
  function enough(streams: Stream[], late: boolean, independentOnly = false) {
    const good = late ? goodEnoughLate : goodEnough
    const files = numbers
      .number(rank(numbers.files(streams), options))
      .filter((c) => !blocked?.has(playbackFile(c)))
    // Her last file is worth the wait: the play goes back to it (#2705).
    if (
      !manual &&
      preferredFile &&
      !files.some((c) => playbackFile(c) === preferredFile)
    )
      return false
    return files.some(
      (c) =>
        (!independentOnly || isDirect(c) || independentPeer(c, options)) &&
        compatibleTorrent(c, media, { ...options, resolution }) &&
        (expectedFile !== undefined ||
          (manual ? numbers.sent(c) : good(c, options, limit))),
    )
  }
  const usable = usableListing(media, options, numbers)
  const early = mayStartEarly(options, whole)
  const minimum =
    early && !manual && !expectedFile
      ? Math.min(leastHeight(options), limit)
      : 0
  const found = await timed('lists', async () => {
    const list = await (remaining?.() ??
      discoverUntil(
        media,
        signal,
        from,
        options.refresh,
        early ? enough : undefined,
        options.signal,
        usable,
        !whole && !manual && !expectedFile,
      ))
    return minimum ? atOpeningHeight(list, minimum, usable) : list
  })
  found.useListing?.()
  const { next, remaining: alternate } = found
  // A probe may use a numbering already in flight. Only recovery from a
  // failed offer starts the cold alternative. Both share the next snapshot.
  let snapshot: Promise<Discovery> | undefined
  let resumed: Promise<Discovery> | undefined
  const continuation = next ?? alternate
  const resume: ReadMore | undefined =
    continuation &&
    ((purpose) => {
      if (!next || !alternate) return (resumed ??= continuation())
      snapshot ??= next()
      if (purpose === 'refill' && !found.racing)
        return snapshot.then((answer) => ({ ...answer, remaining: alternate }))
      return (resumed ??= raceListings(snapshot, alternate(), usable))
    })
  return {
    resume,
    minimum: next ? minimum : 0,
    /** The height a file needs to start while a better one may come. */
    opensAt: Math.min(leastHeight(options), limit),
    streams: numbers.files(found.streams),
    waiting: found.waiting + (early && found.racing ? 1 : 0),
    independent: () =>
      found.streams.length > 0 &&
      (found.streams.every(isDirect) ||
        ((options.preparationWidth ?? 1) > 1 &&
          enough(found.streams, true, true))),
    choices: (ranked: ReturnType<typeof rank>) => numbers.number(ranked),
    /** Keeps the numbers of the files sent, while something may still move
     * them. */
    keep: numbers.keep,
  }
}

/** The files an unfinished list may still bring: the client goes on asking
 * for as long as some remain. */
export const toCome = (waiting: number) => waiting * MOST_STREAMS

/** The torrents of a Casa without a debrid, best first, for a device that
 * plays torrents or to hand off to one. `whole` waits for every addon. */
export async function torrentSources(
  media: Media,
  options: SourceOptions,
  from: readonly Addon[] = listed,
  whole = false,
) {
  const ranking = { ...options, debrid: false as const }
  const signal = AbortSignal.timeout(SEARCH_MS)
  const read = async (remaining?: ReadMore) => {
    try {
      signal.throwIfAborted()
      options.signal?.throwIfAborted()
      const list = await numberedList(
        media,
        ranking,
        from,
        signal,
        whole,
        remaining,
      )
      const streams = await withLiveSeeds(list.streams)
      const choices = list.choices(rank(streams, ranking))
      // What is read of a file may move it in the play's next list (#5014).
      list.keep(
        choices,
        list.waiting > 0 || mayLackDecoder(options.capabilities),
      )
      return {
        choices,
        ...(list.minimum > 0 && { minimum: list.minimum }),
        more: list.waiting > 0 || undefined,
        toCome: toCome(list.waiting) || undefined,
        remaining: list.resume,
      }
    } catch (error) {
      return { error: reason(error) }
    }
  }
  type Result = Whole<Awaited<ReturnType<typeof read>>> & {
    recover?: (purpose?: 'refill') => Promise<Result>
  }
  async function attempt(more?: ReadMore): Promise<Result> {
    const result = await read(more)
    if (result.error !== undefined) return result
    const { remaining } = result
    if (!remaining || whole || options.manual || options.expectedFile)
      return result
    let retry: Promise<Result> | undefined
    return {
      ...result,
      recover: (purpose) =>
        purpose === 'refill'
          ? attempt(() => remaining(purpose))
          : (retry ??= attempt(remaining)),
    }
  }
  return attempt()
}
/** No candidate opened: how many were tried. */
class Tried extends Failure {
  constructor(
    readonly tried: number,
    restricted: boolean,
    /** The time ended before files that were ready had their turn. */
    readonly left?: true,
  ) {
    super(restricted ? 'file_restricted' : 'no_source')
  }
}
/** Whether the service said that it does not give the file. */
const saysNo = (error: unknown): error is DebridFailure =>
  error instanceof DebridFailure &&
  (error.upstreamCode !== undefined || refusedFile(error))

function rejectedFile(error: unknown) {
  if (!saysNo(error)) return false
  console.warn(
    'Finder resolver no_source',
    error.diagnostic,
    error.upstreamStatus,
    error.upstreamCode,
  )
  return true
}

function candidateFailure(
  error: unknown,
  selected: Stream,
  rejected: Set<string>,
  previous: string,
) {
  const why = reason(error)
  if (why === 'preparing') return why
  if (why !== 'no_source') throw error
  if (rejectedFile(error)) {
    const id = playbackFile(selected)
    if (!rejected.has(id)) observed('rejected')
    rejected.add(id)
    if (previous !== 'preparing' && refusedFile(error)) return 'file_restricted'
  }
  return previous
}

type Candidate = ReturnType<typeof rank>[number] & { next: number }

/** How a play opens files: through which keys each one, and until when. */
type Opening = {
  refill?: (signal: AbortSignal) => Promise<RankedCandidates | undefined>
  episodeStart?: number
  clients: readonly DebridClient[]
  waysOf: (file: Candidate) => Ways
  signal: AbortSignal
  /** When the time of the request is over. */
  ends: number
  /** How far the play goes into files whose listing names no language. */
  search: UnstatedSearch
  options: SourceOptions
  /** The keys open only what is cached: they are Chaves do Finder. */
  cachedOnly: boolean
  /** Which accounts a check leaves alone meanwhile. */
  turn: PlayTurn
  /** What the tracks reveal about language and compatibility. */
  languages: FileTrackChecks<Candidate, OpenedThrough>
  /** The files that may play, best first. */
  compatible: readonly Candidate[]
  /** The files that took their share of the time (#4673). */
  stalled: Set<Candidate>
  /** Those of them that still open, beside the next one. */
  late: LateFiles<Candidate, OpenedThrough>
  /** One in another language, held back until those in hers had all their time. */
  spare?: {
    hers: Candidate
    /** Each that was asked for, one after another. */
    tried: Map<Candidate, Promise<OpenedThrough>>
    opens: Promise<OpenedThrough | undefined>
  }
  /** Whether it is the file she pressed Play on. */
  covers: (file: Candidate) => boolean
  lists: ListTime
  /** Looks for her language in the unstated files meanwhile (#5012). */
  beside?: SideSearch
}

/** Which file a press covers: the one it names, or the first that is opened. */
function pressedOn({ pressed }: SourceOptions) {
  let covered = pressed === true ? undefined : pressed
  return (file: Candidate) => {
    if (pressed === true) covered ??= playbackFile(file)
    return covered === playbackFile(file)
  }
}

type OpenedReady = Awaited<ReturnType<typeof openReady>>

/** A file that a debrid opened, and the key it opened through. */
type OpenedThrough = OpenedReady & {
  checkedTracks?: boolean
  selected: Candidate
  client: DebridClient
}

/** How long a look waits for the tracks of the file it opened. */
const LOOK_READ_MS = 2500

/** How long what an account had is known by its list: the time of a search. */
const CONTENTS_MS = 10_000
/** How long after it came the same list still serves the adds that waited for it: one
 * that starts later reads it again, and sees what the Casa added meanwhile. */
const JUST_READ_MS = 250

type Contents = ReturnType<DebridClient['contents']>
type Accounts = {
  /** The keys that failed as a whole: the search asks them nothing more. */
  failed: Set<string>
  contents: Map<string, { at: number; list: Contents; came?: number }>
  /** The lists being read now, each for all the looks that wait for it. */
  lists: Map<string, Contents>
}
const accounts = new WeakMap<SideSearch, Accounts>()

/** What a search knows of the accounts, over the requests of its play. */
function accountsOf(beside: SideSearch) {
  const known = accounts.get(beside) ?? {
    failed: new Set(),
    contents: new Map(),
    lists: new Map(),
  }
  accounts.set(beside, known)
  return known
}

/** What ends a look that failed with `error`: a key that fails as a whole is
 * told of and joins `failed`. */
function whyNotLooked(
  error: unknown,
  signal: AbortSignal,
  failed: Set<string>,
): unknown {
  if (error instanceof CannotLook) return error
  if (!(error instanceof KeyFailed)) {
    if (!signal.aborted)
      console.info('Finder resolver search beside', whyUnopened(error))
    return error
  }
  // The end of the time, and not the key.
  if (signal.aborted) return signal.reason
  failed.add(error.client.account)
  console.warn(
    'Finder resolver search beside left a key',
    error.client.service,
    error.failure instanceof DebridFailure
      ? debridKind(error.failure)
      : reason(error.failure),
  )
  return new CannotLook()
}

/** How the search beside the play opens a file: only when the service has it
 * ready, through the keys it would play through, and one key that fails as a
 * whole is left out. It never waits for a service that asks for fewer requests:
 * that ends the part of the key. */
function lookThrough(
  beside: SideSearch,
  files: ReadonlyMap<string, Candidate>,
  { waysOf, lists }: Pick<Opening, 'waysOf' | 'lists'>,
) {
  const { failed, contents, lists: reading } = accountsOf(beside)
  const kinds = new Set([...files.values()].map((f) => f.kind ?? 'torrent'))
  // The play has all of its own time for the lists, whatever this takes (#4669).
  const time = lists.beside()
  /** One reading at a time of each account, for every look that asks. */
  const shared = async (
    client: DebridClient,
    signal: AbortSignal,
    read: (until: AbortSignal) => Contents,
  ) => {
    const { account } = client
    const list =
      reading.get(account) ??
      time
        .read(account, signal, read)
        .finally(() => reading.get(account) === list && reading.delete(account))
    reading.set(account, list)
    return list
  }
  const contentsOf = (client: DebridClient, signal: AbortSignal) => {
    const { account } = client
    const known = contents.get(account)
    if (known && Date.now() - known.at < CONTENTS_MS) return known.list
    const list = time.read(account, signal, (until) =>
      client.contents(until, kinds),
    )
    const kept = { at: Date.now(), list, came: undefined as number | undefined }
    contents.set(account, kept)
    // One that did not come serves no other look.
    const forget = () => {
      if (contents.get(account) === kept) contents.delete(account)
    }
    list.then((all) => (all ? (kept.came = Date.now()) : forget()), forget)
    return list
  }
  /** Every torrent of the account, read just before an add. */
  const listOf = async (client: DebridClient, signal: AbortSignal) => {
    const known = contents.get(client.account)
    if (known?.came !== undefined && Date.now() - known.came < JUST_READ_MS) {
      const all = await known.list
      return all && withoutDeleted(all)
    }
    return shared(client, signal, (until) => torrentsNow(client, until))
  }
  const usable = ({ client, fetches }: Way) =>
    !fetches && !failed.has(client.account)
  return async (
    id: string,
    signal: AbortSignal,
    onOpen: () => void,
  ): Promise<LookedAt> => {
    const file = files.get(id)!
    const { now, later } = waysOf(file)
    const first = now.filter(usable)
    if (!first.length) throw new CannotLook()
    try {
      const { way, got } = await throughWays(
        { now: first, later: async () => (await later()).filter(usable) },
        signal,
        ({ client, id: entry, inventoryOnly }) =>
          asPlay(client.account, () =>
            unlessRefused(client, file, () => {
              observeCandidate(file, 'attempted')
              return openToLook(
                client,
                file,
                entry,
                {
                  inventoryOnly,
                  contents: contentsOf(client, signal),
                  list: () => listOf(client, signal),
                },
                signal,
              )
            }),
          ),
      )
      const { client } = way
      const { opened, keep, drop } = got
      const { url, download } = opened
      if (!url) {
        drop()
        throw new CannotLook()
      }
      onOpen()
      const fileIds = definiteFile(file, opened)
      const time = AbortSignal.any([AbortSignal.timeout(LOOK_READ_MS), signal])
      const tracks = await learnTracks(
        { fileIds, url, download, requireRead: file.episodeCode !== undefined },
        client,
        time,
      )
      if (tracks === null) {
        drop()
        signal.throwIfAborted()
        throw noSource()
      }
      // The search lets go of what came after it was stopped.
      const late = !tracks && time.aborted
      return { opened, keep, drop, read: { client, tracks, late } }
    } catch (error) {
      throw whyNotLooked(error, signal, failed)
    }
  }
}

/** The files that the search beside the play may look at, by their id. */
function filesToSearch(
  opening: Opening,
  compatible: Candidate[],
  playsNow: (file: Candidate) => boolean,
) {
  const { languages, waysOf } = opening
  return new Map(
    languages
      .searchable(compatible)
      .filter(
        (file) =>
          viaDebrid(file) &&
          playsNow(file) &&
          waysOf(file).now.some(({ fetches }) => !fetches),
      )
      .map((file) => [playbackFile(file), file]),
  )
}

/** Whether the play reads its only file itself: to look first would add it
 * twice. */
const readsAlone = (beside: SideSearch, [only, another]: Candidate[]) =>
  only !== undefined && !another && !beside.knows(playbackFile(only))

/** The search beside this play, told of the files as the request has them; none
 * when the play looks for no language, or takes a file she picked. */
function besidePlay(
  opening: Opening,
  compatible: Candidate[],
  playsNow: (file: Candidate) => boolean,
): SideSearch | undefined {
  const { options, search, languages } = opening
  // One ahead of a receiver changes nothing in an account (#4334).
  if (options.ahead || options.manual) return undefined
  if (options.readyDebrid || options.preparingOnly) return undefined
  const beside = search.beside()
  const { playing } = options
  if (!beside || !search.play || !playing) return undefined
  const files = filesToSearch(opening, compatible, playsNow)
  const { player, title } = playing
  searchesFor(player, { play: search.play, title, side: beside })
  if (readsAlone(beside, compatible)) return undefined
  const all = new Map(compatible.map((file) => [playbackFile(file), file]))
  beside.attend(
    search,
    [...all.keys()],
    [...files.keys()],
    {
      open: lookThrough(beside, files, opening),
      verdictOf(id, read) {
        const file = all.get(id)
        return file ? languages.verdict(file, read) : 'unread'
      },
      goesLate(id, other) {
        const [file, lower] = [all.get(id), all.get(other)]
        return Boolean(file && lower && languages.goesLate(file, lower))
      },
    },
    options.failedFiles,
  )
  return beside
}

/** Why the search beside the play found the file not to open, by the word of the
 * service; undefined for one that it may still get ready, and for one that was
 * only slow or met an outage: nothing refused that one (#4669). */
function failedBeside(beside: SideSearch | undefined, file: Candidate) {
  const outcome = beside?.outcomeOf(playbackFile(file))
  if (outcome?.kind !== 'failed' || notReady(outcome.error)) return undefined
  if (!saysNo(outcome.error)) return undefined
  return refusedFile(outcome.error) ? 'file_restricted' : reason(outcome.error)
}

/** Whether the search beside the play found that the service did not have the file
 * ready, and the play did not ask for it since. */
function notReadyBeside(beside: SideSearch | undefined, file: Candidate) {
  const outcome = beside?.outcomeOf(playbackFile(file))
  return outcome?.kind === 'failed' && notReady(outcome.error)
}

/** The file that the search beside the play has open, for the play. */
function takeFound(
  selected: Candidate,
  beside: SideSearch,
  { clients, languages, options, search }: Opening,
): OpenedThrough | undefined {
  // One whose tracks were late is open too, and has its place in the list first.
  const isFound = beside.foundFor(search)?.id === playbackFile(selected)
  if (!isFound && !languages.settled(selected)) return undefined
  const accounts = clients.map(({ account }) => account)
  const look = beside.take(playbackFile(selected), accounts, search)
  if (!look) return undefined
  // The clients of the request that opened it are not those of this one.
  const client = clients[accounts.indexOf(look.read.client.account)]!
  if (options.capabilities?.skipUnplayable) {
    Object.assign(selected, withTrackCodecs(selected, look.read.tracks))
    selected.converts = client.converted !== undefined
  }
  return { ...look.opened, checkedTracks: true, selected, client }
}

/** Why the play does not open the file by itself, by what the search beside it
 * learned; undefined when it is to. That is so for one that has its place in the
 * list already, by the same: its turn came, and nothing would change (#5009). */
function whyPassed(
  selected: Candidate,
  beside: SideSearch,
  { languages, options }: Opening,
) {
  const outcome = beside.outcomeOf(playbackFile(selected))
  if (outcome?.kind === 'failed') {
    // It waits behind all that may be ready, and the play asks for it by itself then
    // (`leftPreparing`): what the search saw once is no word on a download.
    if (notReadyBeside(beside, selected))
      return new ReconsiderFile<Candidate>('not ready beside')
    // The play looks by itself at one that nothing is known of (#4669).
    if (!failedBeside(beside, selected)) return undefined
    // Passed over with all the others that do not open (`tellFailed`).
    return options.step
      ? new ReconsiderFile<Candidate>('failed beside')
      : outcome.error
  }
  if (!outcome || languages.settled(selected)) return undefined
  // What its tracks say is known when the list is arranged again.
  return outcome.kind === 'read'
    ? new ReconsiderFile<Candidate>('read beside')
    : undefined
}

/** The file as the search beside the play left it: open, or why it is not. One
 * that the play is to open by itself is undefined. Throws `ReconsiderFile` when
 * another one goes first now. */
async function searched(selected: Candidate, opening: Opening) {
  const { beside, languages, lists, search, signal } = opening
  if (!beside?.covers(playbackFile(selected), search)) return undefined
  // All that may be better had its turn: nothing lower is looked at for it (#6081).
  const isLate = languages.playsLate(selected)
  if (!isLate) await lists.waits(beside.over(search, signal))
  const found = takeFound(selected, beside, opening)
  if (found || isLate) return found
  if (languages.yields(selected))
    throw new ReconsiderFile<Candidate>(FOUND_BESIDE)
  const why = whyPassed(selected, beside, opening)
  if (why !== undefined) throw why
  return undefined
}

/** Tells the player of all the files that the search found not to open, for it
 * to ask for none of them: not one the service may still get ready. */
function tellFailed(
  { beside, options }: Opening,
  compatible: readonly Candidate[],
) {
  if (!options.step) return
  for (const file of compatible) {
    const failure = failedBeside(beside, file)
    if (failure) options.failures?.set(playbackFile(file), failure)
  }
}

/** The best file that the search found the service not to have ready, when
 * nothing else is left: the play asks for that one itself now, and only the
 * service's word that it prepares it has the player wait (#4669). */
function leftPreparing(
  { beside, options }: Opening,
  compatible: readonly Candidate[],
) {
  if (options.onlyReady || !beside) return undefined
  const file = compatible.find((one) => notReadyBeside(beside, one))
  if (file) beside.leaves(playbackFile(file))
  return file
}

function advanceFile(
  selected: Candidate,
  reason: string,
  attempted: Set<string>,
  remaining: number,
  slow?: true,
) {
  return {
    advance: {
      fileId: playbackFile(selected),
      next: selected.next,
      reason,
      /** It was only slow: a player that knows it does not count it as one
       * that was refused. */
      slow,
      links: [...attempted],
      remaining,
    },
  }
}

/** Opens a file from the entry the account has, and adds its torrent only
 * without one that opens (#3390): the entry may lack the file, be gone since
 * the list was read, or have links that no longer work. */
async function openFile(
  selected: Candidate,
  { client, id, patient, fetches, inventoryOnly }: Way,
  signal: AbortSignal,
  attempted: Set<string>,
  {
    ahead,
    readyOnly,
    pressed,
    lists,
  }: {
    ahead: Ahead | undefined
    readyOnly?: true
    pressed?: boolean
    lists?: ListTime
  },
) {
  if (ahead) return openAhead(client, selected, id, signal, ahead)
  const held = await inspectHeld(client, selected, id, signal)
    .then((ready) => heldForPlay(ready, id))
    .catch((error: unknown) => {
      // The time is over, and this may be what took it.
      if (signal.aborted || inventoryOnly) throw error
      // A denial is not a missing listing. Adding it again cannot grant access.
      if (
        selected.episodeCode &&
        error instanceof DebridFailure &&
        (error.kind === 'account_refused' ||
          error.kind === 'account_no_premium' ||
          refusedFile(error))
      )
        throw error
      console.warn('Finder resolver entry unavailable', whyUnopened(error))
    })
  if (held)
    try {
      return await openReady(client, signal, held, attempted)
    } catch (error) {
      if (reason(error) !== 'no_source' || refusedFile(error)) throw error
    }
  return addAndOpen(client, selected, signal, attempted, {
    inventoryOnly,
    patient,
    fetches,
    readyOnly,
    pressed,
    lists,
  })
}

/** Why a file did not open before the time to read it was over, for the log. */
function whyUnopened(error: unknown) {
  const failure = error instanceof KeyFailed ? error.failure : error
  if (notReady(failure)) return 'not ready'
  // Any other error is the search's own, cut by the time.
  if (!(failure instanceof Failure)) return 'time over'
  const how =
    failure instanceof DebridFailure ? debridKind(failure) : failure.message
  return how === 'timeout' ? 'time over' : `refused, ${how}`
}

/** `error`, or that the unstated file goes behind for it: the time to read such
 * files was over, or only the device's own peers have it. */
function orLeftUnread(
  error: unknown,
  selected: Candidate,
  opening: Opening,
  limit: AbortSignal | undefined,
) {
  if (error instanceof ReconsiderFile) return error
  opening.languages.unopened(selected)
  if (limit?.aborted && !opening.signal.aborted)
    return opening.languages.leave(selected, whyUnopened(error))
  const peers = forPeers(error, selected, opening.options)
  return (peers && opening.languages.leaveToPeers(selected)) || error
}

/** Whether `other` may play once the file did not open: not in the place of one
 * she picked, in this play or the last, nor of another height, or further from
 * her language, than the quality she picked for this very play. A quality kept
 * from an earlier play (`exactQuality` alone) gives way to a lower one, as when
 * none opens. The others wait for the `next` request, which only a play in steps
 * has. */
function mayFollow(
  selected: Candidate,
  { options, languages }: Pick<Opening, 'options' | 'languages'>,
  next = false,
) {
  const picked =
    options.manual ||
    (options.pickedFile && playbackFile(selected) === options.preferredFile)
  const waits =
    !next &&
    options.step &&
    options.anyAudio &&
    options.exactQuality !== undefined
  return (other: Candidate) =>
    !picked &&
    (!waits ||
      (other.resolution === selected.resolution &&
        languages.mayReplace(selected, other)))
}

/** Whether another file may play in the place of one that is slow: not when it
 * is further from her language, unless another key `answered` that hers does
 * not open, nor when the service would first have to download it. */
function givesWay(
  selected: Candidate,
  rest: readonly Candidate[],
  opening: Opening,
  answered?: boolean,
) {
  const { waysOf } = opening
  return rest
    .filter(mayFollow(selected, opening))
    .some(
      (other) =>
        (answered || opening.languages.mayReplace(selected, other)) &&
        !(viaDebrid(other) && mustFetch(waysOf(other))),
    )
}

/** The time of the play is over, and nobody left it. */
const outOfTime = ({ signal, options }: Opening) =>
  signal.aborted && !options.signal?.aborted

/** She picked the quality for this very play, and did not keep it from another
 * (`exactQuality` alone). */
const picksQuality = ({ anyAudio, exactQuality }: SourceOptions) =>
  anyAudio === true && exactQuality !== undefined

/** Whether another height or language has its turn after the picked one, of
 * which `selected` is the last: then its key is not said to be down. */
const goesDown = (
  selected: Candidate,
  rest: readonly Candidate[],
  opening: Opening,
) =>
  picksQuality(opening.options) &&
  (opening.options.othersLeft === true ||
    rest.some(
      (file) => file !== selected && mayFollow(selected, opening, true)(file),
    ))

// Only an entry lookup can invalidate inventory. A missing entry or
// expired link leaves the key available for the next episode candidate.
function episodeFailure(error: unknown) {
  if (
    error instanceof DebridFailure &&
    error.kind === 'entry_gone' &&
    error.upstreamStatus === 404 &&
    (error.diagnostic === 'info/rejected' ||
      error.diagnostic === 'link/rejected')
  ) {
    console.warn(
      'Finder resolver stale episode',
      error.diagnostic,
      error.upstreamStatus,
    )
    return noSource()
  }
  return error
}

/** What `open` gets of the file through the first of `ways` that has it, each
 * with its share of the time (`stalled-file.ts`). `rest` are the files that
 * are left after it. */
const throughShares = <A>(
  selected: Candidate,
  {
    ways,
    work,
    rest,
    limited = false,
    keeps,
  }: {
    ways: Ways
    work: AbortSignal
    rest: Rest
    /** `work` ends before the request does: nothing is waited for past it. */
    limited?: boolean
    /** Takes what still opens once its share is over. */
    keeps?: (late: { opens: Promise<A>; stop: () => void }, way: Way) => void
  },
  opening: Opening,
  open: (way: Way, signal: AbortSignal) => Promise<A>,
) => {
  const tried = new Set<DebridClient>()
  /** Another key answered about the file, now or lately: it does not open there. */
  let answered = opening.waysOf(selected).refused
  const why = (error: unknown, client: DebridClient) => {
    if (isStalled(error)) return error
    if ((answered || goesDown(selected, rest(), opening)) && outOfTime(opening))
      return stalledWith(client, playbackFile(selected))
    answered = true
    return selected.episodeCode && !work.aborted ? episodeFailure(error) : error
  }
  const through = (some: Ways) =>
    throughWays(some, work, (one) => {
      const { client, fetches } = one
      tried.add(client)
      // One that said what it holds only after the play began counts too.
      const otherKey = () =>
        opening
          .waysOf(selected)
          .now.some((way) => !way.fetches && !tried.has(way.client))
      const opened = opening.turn.through(client.account, () =>
        unlessStalled<A>(
          work,
          {
            ends: opening.ends,
            alternativeMs:
              opening.episodeStart === undefined
                ? undefined
                : Math.max(
                    0,
                    opening.episodeStart + EPISODE_IDLE_MS - Date.now(),
                  ),
            client,
            file: playbackFile(selected),
            // What the service began to fetch is the one file it fetches (#3454). The
            // list of its account has its own time, however long the file took.
            givesWay: () =>
              // Its silence would count against the key, for the play as well.
              (opening.episodeStart === undefined || !opening.late.pending()) &&
              !opening.options.ahead &&
              !opening.lists.reading(client.account) &&
              !fetches &&
              (otherKey() || givesWay(selected, rest(), opening, answered)),
            keeps:
              keeps &&
              ((late) => {
                keeps(late, one)
                holdBack(selected, opening)
              }),
            stays: () => {
              // The list of the account has its own time.
              if (keeps && !opening.lists.reading(client.account))
                holdBack(selected, opening)
            },
          },
          (signal) =>
            throughPreparation(opening, client, selected, () =>
              open(one, signal),
            ),
        ),
      )
      return (limited ? untilOver(work, opened) : opened).catch(
        (error: unknown) => {
          throw afterLook(why(error, client), client, selected, opening)
        },
      )
    })
  return through(ways).catch(async (error: unknown) => {
    const others = isUnlisted(error) ? await ways.instead?.() : undefined
    const now = others?.filter(({ client }) => !tried.has(client)) ?? []
    if (!now.length) throw error
    return through({ now, later: async () => [] }).catch((other: unknown) => {
      // The file is passed over for the play once none of them brings it.
      throw other instanceof KeyFailed || isPreparing(other) ? other : error
    })
  })
}
type Rest = () => readonly Candidate[]

/** A look that got no answer to go by: while a play waits for the file, that is no
 * outage of the account. */
const lookFailed = (error: unknown) =>
  isStalled(error) ||
  (error instanceof DebridFailure &&
    ['account_down', 'account_limited'].includes(error.kind) &&
    error.diagnostic?.startsWith('info/') === true)

const isPreparing = (error: unknown) =>
  notReady(error) && reason(error) === 'preparing'

/** Whether somebody waits for what the key downloads. */
const waitedThrough = (
  client: DebridClient,
  { hash }: Candidate,
  { waiter }: SourceOptions,
) => isFollowed(client, hash) || waitsFor(client, hash, waiter)

/** Whether `error` says something of a download that somebody waits for: that it is
 * under way, or nothing at all of one that was. */
const isOfDownload = (
  error: unknown,
  client: DebridClient,
  file: Candidate,
  options: SourceOptions,
) =>
  (isPreparing(error) ||
    (lookFailed(error) && waitedThrough(client, file, options))) &&
  !options.signal?.aborted &&
  !forPeers(error, file, options)

/** What a look at a file that the service downloads comes to: the wait goes on, the
 * next file has its turn, or she is asked (`preparation.ts`). */
function afterLook(
  error: unknown,
  client: DebridClient,
  file: Candidate,
  { options, spare }: Pick<Opening, 'options' | 'spare'>,
) {
  // Nobody waits for the one that is held back.
  if (spare?.tried.has(file)) return error
  if (!isOfDownload(error, client, file, options)) return error
  const waits = isPreparing(error)
  const reading = waits ? (error as DebridFailure).reading : undefined
  const verdict = follow(client, file.hash, reading, options.waiter)
  if (verdict === 'stopped') {
    console.warn('Finder resolver download stopped', client.service)
    return new DebridFailure('file_stopped')
  }
  const known = verdict === 'waiting' ? undefined : { [verdict]: true }
  if (options.preparation)
    Object.assign(options.preparation, {
      fileId: playbackFile(file),
      unknown: undefined,
      unsure: undefined,
      ...known,
    })
  return waits ? error : new DebridFailure('file_not_ready')
}
const isStopped = (error: unknown) =>
  error instanceof DebridFailure && error.kind === 'file_stopped'

/** How long what heeds the end of its time has to say how it ended. */
const HEEDS_MS = 100

/** What `work` gives, or the end of `signal`. An add that was sent is never
 * cancelled (`addToCheck`), and took up to 20 seconds more than the play had for
 * the file (#4864): it ends, and cleans up, with nobody waiting for it. */
async function untilOver<A>(signal: AbortSignal, work: Promise<A>) {
  const { promise, reject } = Promise.withResolvers<never>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const end = () => {
    timer = setTimeout(() => reject(signal.reason), HEEDS_MS)
  }
  if (signal.aborted) end()
  else signal.addEventListener('abort', end, { once: true })
  try {
    return await Promise.race([work, promise])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', end)
  }
}

/** How many in another language are asked for beside those in hers. */
const MOST_HELD_BACK = 2

/** Those in another language that may be held back once `slow` took its share: none in
 * the place of what she picked or waits for, or before anybody asked. None that the
 * account lacks. */
function mayHoldBack(slow: Candidate, opening: Opening) {
  const { options, waysOf, languages, stalled } = opening
  const picks = options.manual || options.pickedFile || picksQuality(options)
  const waited = waysOf(slow).now.some(({ client }) =>
    waitedThrough(client, slow, options),
  )
  if (opening.spare || picks || waited || options.ahead) return []
  const rest = opening.compatible
    .slice(opening.compatible.indexOf(slow) + 1)
    .filter((file) => !stalled.has(file))
  const hers = new Set([
    slow,
    ...rest.filter((file) => languages.mayReplace(slow, file)),
  ])
  // She waits for that one instead.
  const toFetch = (file: Candidate) =>
    file !== slow && viaDebrid(file) && mustFetch(waysOf(file))
  // The device's own peers still bring it in her language.
  const byPeers = (file: Candidate) => options.independent?.(file) === true
  if ([...hers].some((file) => toFetch(file) || byPeers(file))) return []
  return rest
    .filter(
      (file) =>
        !hers.has(file) &&
        viaDebrid(file) &&
        waysOf(file).now[0]?.id !== undefined,
    )
    .slice(0, MOST_HELD_BACK)
}

/** Opens a file that is ready in another language, once one in hers took its share: it
 * is not begun when the time is over, and plays only then (#4669). When the first is
 * refused, the next one takes its place. */
function holdBack(slow: Candidate, opening: Opening) {
  const files = mayHoldBack(slow, opening)
  if (!files.length) return
  const tried = new Map<Candidate, Promise<OpenedThrough>>()
  const attempted = new Set(opening.options.links)
  const openHeld = (file: Candidate) => {
    const ways = {
      now: opening.waysOf(file).now.filter(({ id }) => id !== undefined),
      later: async () => [],
    }
    const opens = openThrough(
      file,
      { ways, rest: () => [] },
      opening,
      async ({ client, id }, until) => {
        const held = await inspectHeld(client, file, id, until)
        const ready = await heldForPlay(held, id)
        return ready
          ? openReady(client, until, ready, attempted)
          : fail('no_source')
      },
    )
    tried.set(file, opens)
    return opens
  }
  const first = async () => {
    for (const file of files)
      try {
        return await openHeld(file)
      } catch (error) {
        console.warn('Finder resolver held back', whyUnopened(error))
        if (opening.signal.aborted) break
      }
    return undefined
  }
  opening.spare = { hers: slow, tried, opens: first() }
}

/** What was opened of the file, once its tracks are what the play may have. */
async function readied(
  selected: Candidate,
  client: DebridClient,
  got: OpenedReady,
  opening: Opening,
  work: AbortSignal,
): Promise<OpenedThrough> {
  const { languages, options } = opening
  unfollow(client, selected.hash)
  const opened = { ...got, selected, client }
  await languages.check(selected, opened, {
    signal: work,
    request: opening.signal,
  })
  if (languages.gives(selected))
    throw new ReconsiderFile<Candidate>(FOUND_BESIDE)
  if (options.capabilities?.skipUnplayable)
    selected.converts = client.converted !== undefined
  return opened
}

/** What was held back, once it is the turn of `selected`. One that the debrid still
 * downloads is waited for now. */
async function heldAlready(selected: Candidate, opening: Opening) {
  const tried = opening.spare?.tried
  try {
    return await tried?.get(selected)
  } catch (error) {
    // Nor is it left again for what sent it behind: it has its place by now.
    if (!isPreparing(error) && !(error instanceof ReconsiderFile)) throw error
    tried?.delete(selected)
  }
}

type Open = (way: Way, signal: AbortSignal) => ReturnType<typeof openReady>

/** The file, open: as this play or the search beside it has it, else through the
 * first of `ways` that opens it. Throws `ReconsiderFile` when it turns out to
 * lack her language, or to be unstated and not read in time. */
async function openThrough(
  selected: Candidate,
  through: { ways: Ways; rest: Rest },
  opening: Opening,
  open: Open,
): Promise<OpenedThrough> {
  try {
    return (
      opening.languages.opened(selected) ??
      // Check before yielding: holdBack registers this very promise on return.
      (opening.spare?.tried.has(selected)
        ? await heldAlready(selected, opening)
        : undefined) ??
      (await searched(selected, opening).catch((error: unknown) => {
        throw orLeftUnread(error, selected, opening, undefined)
      })) ??
      (await openAnew(selected, through, opening, open))
    )
  } catch (error) {
    if (error instanceof ReconsiderFile) error.file = selected
    throw error
  }
}

/** Opens the file through the first of `ways` that does. */
async function openAnew(
  selected: Candidate,
  { ways, rest }: { ways: Ways; rest: Rest },
  opening: Opening,
  open: Open,
): Promise<OpenedThrough> {
  const { signal, languages } = opening
  const passed = languages.passes(selected)
  if (passed) throw languages.leave(selected, passed)
  const limit = languages.limitOf(selected)
  const work = limit ? AbortSignal.any([signal, limit]) : signal
  try {
    const { way, got } = await throughShares<OpenedReady>(
      selected,
      {
        ways,
        work,
        rest,
        limited: limit !== undefined,
        keeps: ({ opens, stop }, { client }) =>
          opening.late.keep({
            file: selected,
            stop,
            // No check of the account begins meanwhile.
            opens: opening.turn.through(client.account, async () =>
              readied(selected, client, await opens, opening, work),
            ),
          }),
      },
      opening,
      (way, signal) => {
        observeCandidate(selected, 'attempted')
        return open(way, signal)
      },
    )
    return await readied(selected, way.client, got, opening, work)
  } catch (error) {
    throw orLeftUnread(error, selected, opening, limit)
  } finally {
    if (limit) opening.search.ended()
  }
}

type Inspected = { way: Way; got: ReadyFile | undefined }

/** Opens the file that was looked at through `way`; the keys after it look at
 * it themselves. */
async function openInspected(
  selected: Candidate,
  { way, got }: Inspected,
  {
    opening,
    attempted,
    rest,
  }: { opening: Opening; attempted: Set<string>; rest: Rest },
) {
  const known = opening.waysOf(selected)
  const others = known.now.filter(({ client }) => client !== way.client)
  const ways = { ...known, now: [way, ...others] }
  return openThrough(selected, { ways, rest }, opening, async (one, signal) => {
    const { client, id, patient } = one
    const pressed = opening.covers(selected)
    const { lists } = opening
    if (client !== way.client)
      return openFile(selected, one, signal, attempted, {
        ahead: opening.options.ahead,
        pressed,
        lists,
      })
    const held = await heldForPlay(got, id)
    return held
      ? openReady(client, signal, held, attempted)
      : addAndOpen(client, selected, signal, attempted, {
          inventoryOnly: one.inventoryOnly,
          patient,
          pressed,
          lists,
        })
  })
}

/** Whether the service would have to download the file: one whose client tells
 * its cache, and has it fetch the rest (#3454). */
const mustFetch = ({ now }: Ways) => now[0]?.fetches === true

/** The files of one recovery: what was read of each, and which did not open. */
class RecoveredFiles {
  readonly rejected = new Set<string>()
  readonly failures: Map<string, string>
  readonly attempted: Set<string>
  /** What was read of each, which is not asked for twice. */
  readonly #inspected = new Map<Candidate, Inspected>()
  /** The search in files that name no language ended before one of these. */
  passed = false

  constructor(
    private readonly opening: Opening,
    /** All that are left, in their order. */
    private readonly all: Candidate[],
  ) {
    this.failures = opening.options.failures ?? new Map<string, string>()
    this.attempted = new Set(opening.options.links)
  }

  /** None failed or was passed by: each took its time. */
  get tookTheTime() {
    return !this.failures.size && !this.passed
  }

  /** What is left of `files` and may follow the slow ones. */
  left(files: Candidate[], next = false) {
    const { opening } = this
    const slow = [...opening.stalled].map((f) => mayFollow(f, opening, next))
    return files.filter(
      (c) =>
        !this.rejected.has(playbackFile(c)) && slow.every((after) => after(c)),
    )
  }

  /** The best of `files` whose download is still there. None too when the time
   * ended on one that gives its place to another height. */
  async next(files: Candidate[]) {
    try {
      return await this.#best(files)
    } catch (error) {
      const slow = this.left(files)[0]
      const [way] = slow ? this.opening.waysOf(slow).now : []
      const ends = way && slow && outOfTime(this.opening)
      if (!ends || !goesDown(slow, this.all, this.opening)) throw error
      this.fail(stalledWith(way.client, playbackFile(slow)), slow)
      return undefined
    }
  }

  async #best(files: Candidate[]) {
    if (!files.length) return undefined
    const { candidate, result } = await rankedRecovery(
      files,
      this.opening.signal,
      (file, work) => this.inspect(file, work),
      'metadata',
      { width: this.opening.options.preparationWidth ?? 2 },
    )
    // One read beside it may have turned out slow.
    const [file] = candidate ? this.left([candidate]) : []
    return file && result ? { file, result } : undefined
  }

  #after(file: Candidate): Rest {
    return () => this.left(this.all.slice(this.all.indexOf(file) + 1))
  }

  /** The file for the device's own peers, when a Chave do Finder lacks it. */
  forPeers(error: unknown, file: Candidate) {
    const { cachedOnly, options } = this.opening
    if (!cachedOnly || !forPeers(error, file, options)) return undefined
    const { rejected } = this
    return { independent: file, skipped: rejected.size, rejected }
  }

  /** Keeps why the file did not open; an outage goes on as it is. */
  fail(error: unknown, file: Candidate) {
    if (!keepStalled(error, file, this.opening))
      this.failures.set(
        playbackFile(file),
        candidateFailure(error, file, this.rejected, 'no_source'),
      )
    this.rejected.add(playbackFile(file))
  }

  /** The answer when the failure of `file` ends the recovery: the device's own peers
   * play it, or the service began to fetch it. */
  async ends(
    error: unknown,
    file: Candidate,
    waited: boolean,
  ): Promise<OpenedRanked | Advanced | undefined> {
    const peers = this.forPeers(error, file)
    if (peers) return peers
    this.fail(error, file)
    const { attempted, rejected } = this
    const { fetching, other } = await whileFetching(
      error,
      file,
      this.left(this.all),
      this.opening,
      { attempted, waited },
    )
    if (other) return { ...other, skipped: rejected.size, rejected }
    if (!fetching) return undefined
    // It did not fail: a player that leaves out what the answer names would lose it.
    this.failures.delete(playbackFile(file))
    return advanceFile(file, 'preparing', attempted, 0)
  }

  /** What the entry of the file says, without a change to it. */
  async inspect(file: Candidate, work: AbortSignal) {
    const known = this.#inspected.get(file)
    if (known) return known
    const ways = this.opening.waysOf(file)
    const { languages, search } = this.opening
    if (languages.passes(file)) {
      this.passed = true
      return null
    }
    const limit = languages.limitOf(file)
    try {
      const read = await throughShares(
        file,
        {
          ways,
          work: limit ? AbortSignal.any([work, limit]) : work,
          rest: this.#after(file),
          limited: limit !== undefined,
        },
        this.opening,
        ({ client, id }, until) => inspectHeld(client, file, id, until),
      )
      this.#inspected.set(file, read)
      return read
    } catch (error) {
      if (!isStalled(error)) work.throwIfAborted()
      this.#unopened(error, file, limit)
      return null
    } finally {
      if (limit) search.ended()
    }
  }

  /** The file did not open: for itself, or since the search in the ones that
   * name no language ended, at `limit`. */
  #unopened(error: unknown, file: Candidate, limit?: AbortSignal) {
    this.opening.languages.unopened(file)
    if (!limit?.aborted || isStalled(error)) return this.fail(error, file)
    console.info('Finder resolver debrid tracks', whyUnopened(error))
    this.passed = true
  }

  async open(file: Candidate, read: Inspected) {
    const { opening, attempted, rejected } = this
    opening.signal.throwIfAborted()
    const rest = this.#after(file)
    const opened = await openInspected(file, read, { opening, attempted, rest })
    return { ...opened, skipped: rejected.size, rejected }
  }
}

/** Opens the first of `candidates` whose download is still there, after another
 * file failed. The next one takes the place of one that is slow, and `files`,
 * which they are among, are what is left when none of them opens in time. */
async function recoveryOpening(
  media: Media,
  opening: Opening,
  {
    candidates,
    files,
    all,
  }: Record<'candidates' | 'files' | 'all', Candidate[]>,
): Promise<OpenedRanked | Advanced> {
  const held = new RecoveredFiles(opening, all)
  let selected = candidates[0]!
  let left = candidates
  for (;;) {
    const next = await held.next(left)
    if (!next) break
    selected = next.file
    const waited = isWaitedFor(selected, opening.waysOf(selected))
    try {
      return await held.open(selected, next.result)
    } catch (error) {
      const answer = await held.ends(error, selected, waited)
      if (answer) return answer
      // Only a slow one gives its place to the next in this request.
      const goesOn = isStalled(error) && !outOfTime(opening)
      left = goesOn ? held.left(candidates) : []
    }
  }
  const others = afterHeld(held, { candidates, files, all }, opening)
  if (others) return openFiles(media, opening, others, held.left(all))
  const { failures, attempted } = held
  if (held.tookTheTime)
    return timeOver(opening, held.left(all, true), { selected, attempted, all })
  const remaining = filesLeft(all, opening)
  return advanceRecovery(candidates, selected, failures, attempted, remaining)
}

/** The rest of `files` once a slow one was the last that is held; none when
 * nothing is left, or no time. A link comes after them. */
function afterHeld(
  held: RecoveredFiles,
  {
    candidates,
    files,
    all,
  }: Record<'candidates' | 'files' | 'all', Candidate[]>,
  opening: Opening,
) {
  const over = !opening.stalled.size || outOfTime(opening)
  if (over || held.left(candidates).length) return undefined
  const others = held.left(files)
  if (others.length) return others
  if (all.some(isDirect)) throw new Tried(held.rejected.size, false)
  return undefined
}

function advanceRecovery(
  candidates: Candidate[],
  selected: Candidate,
  failures: Map<string, string>,
  attempted: Set<string>,
  remaining: number,
) {
  // Hosts take their terminal diagnosis from advance. Keep the reason
  // attached to the file that received it, regardless of response order.
  const primary =
    candidates.find((c) => failures.get(playbackFile(c)) === 'preparing') ??
    candidates.find(
      (c) => failures.get(playbackFile(c)) === 'file_restricted',
    ) ??
    [selected, ...candidates].find((c) => failures.has(playbackFile(c))) ??
    selected
  const fileId = playbackFile(primary)
  const failure = failures.get(fileId) ?? 'no_source'
  failures.delete(fileId)
  return advanceFile(primary, failure, attempted, remaining - failures.size)
}

/** Whether the device's own peers play the file the debrid does not have
 * ready (#2578); one it refused stays out. */
const forPeers = (
  error: unknown,
  selected: Candidate,
  { independent }: SourceOptions,
) => notReady(error) && independent?.(selected) === true

/** Whether the service began to fetch the file, and the play waits for it: trying
 * the next one would have that fetched as well (#3454). Not one that is only
 * opened to learn its language. */
const isFetching = (error: unknown, selected: Candidate, ways: Ways) =>
  isPreparing(error) && (mustFetch(ways) || !isUnstated(selected))

/** How many more files are asked about once the first has to be downloaded. */
const MORE_CHECKS = 4

/** A file in her language that plays now, in the place of the one the service began
 * to download (#4669): one the account has ready, or, of a service that tells no
 * cache, one of the next few that turns out to be. Only the first look asks for
 * these; while the download is waited for, no other is. Throws `ReconsiderFile`
 * once the search beside the play has one that goes first (#6135). */
async function readyInstead(
  selected: Candidate,
  rest: readonly Candidate[],
  opening: Opening,
  { attempted, first }: { attempted: Set<string>; first: boolean },
) {
  let checks = first ? MORE_CHECKS : 0
  for (const file of rest) {
    if (opening.signal.aborted) break
    const id = heldInstead(selected, file, opening)
    if (id === 'none') continue
    const readyOnly = id === undefined
    if (readyOnly && checks-- <= 0) continue
    try {
      return await openReadyNow(file, opening, attempted, readyOnly)
    } catch (error) {
      if (endsChecks(error)) checks = 0
    }
  }
  return undefined
}

/** Whether no other file is asked about once one did not open in the place of the
 * first: what the check met of the account ends the checks, and not the play.
 * Throws it when the file gave way to the found one: the list is arranged again
 * for that one, and no other opens for nothing. */
function endsChecks(error: unknown) {
  if (error instanceof ReconsiderFile && error.message === FOUND_BESIDE)
    throw error
  console.warn('Finder resolver not ready instead', whyUnopened(error))
  return error instanceof KeyFailed
}

/** The entry an account has of `file`, or `none` when it may not play in the place
 * of `selected` without a download. */
function heldInstead(
  selected: Candidate,
  file: Candidate,
  { waysOf, languages }: Opening,
) {
  const [way] = waysOf(file).now
  if (!way || way.fetches || !viaDebrid(file) || isUnstated(file)) return 'none'
  return languages.mayReplace(selected, file) ? way.id : 'none'
}

/** Opens `file` with no wait for a download. One that says nothing in this time
 * keeps no other from its turn. */
function openReadyNow(
  file: Candidate,
  opening: Opening,
  attempted: Set<string>,
  readyOnly: boolean,
) {
  const signal = AbortSignal.any([
    opening.signal,
    AbortSignal.timeout(SILENCE_MS),
  ])
  return openThrough(
    file,
    { ways: { ...opening.waysOf(file), going: undefined }, rest: () => [] },
    { ...opening, signal, ends: Date.now() + SILENCE_MS },
    (one, until) =>
      openFile(file, one, until, attempted, {
        ahead: opening.options.ahead,
        readyOnly: readyOnly || undefined,
      }),
  )
}

/** Whether the service began to fetch `selected`, which did not open, and the file
 * that plays in its place. `waited`: a play waited for it before this one. */
async function whileFetching(
  error: unknown,
  selected: Candidate,
  rest: readonly Candidate[],
  opening: Opening,
  { attempted, waited }: { attempted: Set<string>; waited: boolean },
) {
  const { options } = opening
  const fetching = isFetching(error, selected, opening.waysOf(selected))
  const looks =
    fetching && !options.manual && !forPeers(error, selected, options)
  const other = looks
    ? await readyInstead(selected, rest, opening, { attempted, first: !waited })
    : undefined
  return { fetching, other }
}

/** The answer after a file the debrid did not open: the device's own peers, or
 * the next file in a stepped play. None goes on to the next candidate. */
function afterFailure(
  error: unknown,
  failure: string,
  selected: Candidate,
  options: SourceOptions,
  {
    skipped,
    rejected,
    attempted,
    remaining,
    stopped,
    fetching,
  }: {
    fetching: boolean
    skipped: number
    rejected: Set<string>
    attempted: Set<string>
    remaining: number
    /** Its download does not move: nothing refused it, and it may open later. */
    stopped: boolean
  },
) {
  if (forPeers(error, selected, options))
    return { independent: selected, skipped, rejected }
  if (options.manual && failure === 'file_restricted')
    options.failures?.set(playbackFile(selected), failure)
  // A stepped answer names it already, and a player takes a file named twice for
  // the last one.
  if (stopped && !options.step)
    options.failures?.set(playbackFile(selected), 'file_stalled')
  if (options.step)
    return advanceFile(
      selected,
      failure,
      attempted,
      remaining,
      stopped || undefined,
    )
  // The service is on it: nothing after it has its turn meanwhile (#4669).
  if (fetching) return noneOpened(failure, skipped + 1)
  return undefined
}

/** Keeps the file among the slow ones when that is why it did not open, and
 * says whether it is. */
function keepStalled(
  error: unknown,
  selected: Candidate,
  { stalled, options }: Opening,
) {
  if (!isStalled(error)) return false
  stalled.add(selected)
  if (isUnlisted(error)) options.passesOver?.(playbackFile(selected))
  return true
}

/** Leaves a slow file for the first of `rest`, which opens in what is left of
 * the time of this request, or in the next one when the time is over. Not for
 * any other failure. */
function passOver(
  error: unknown,
  selected: Candidate,
  rest: readonly Candidate[],
  opening: Opening,
  { attempted, all }: { attempted: Set<string>; all: Candidate[] },
) {
  if (!keepStalled(error, selected, opening)) return undefined
  if (rest.some(mayFollow(selected, opening)) && !outOfTime(opening))
    return 'next' as const
  const left = rest.filter(mayFollow(selected, opening, true))
  return timeOver(opening, left, { selected, attempted, all })
}

/** The answer once slow files took the time: a stepped play goes on to the ones
 * `left`, which it never asked for, and a client that has none gets one of them
 * now (`lastTurn`). With none left, no file opened: another
 * key refused the last one. */
function timeOver(
  opening: Opening,
  left: readonly Candidate[],
  {
    selected,
    attempted,
    all,
  }: { selected: Candidate; attempted: Set<string>; all: Candidate[] },
) {
  if (outOfTime(opening)) observed('exhausted')
  if (!left.length) throw new Tried(opening.stalled.size, false)
  if (!opening.options.step) return lastTurn(opening, left, attempted)
  const remaining = filesLeft(all, opening, selected)
  return advanceFile(selected, 'no_source', attempted, remaining, true)
}

/** What ends after so long, or with the request. */
const untilAfter = ({ options }: Opening, ms: number) => {
  const limit = AbortSignal.timeout(ms)
  return options.signal ? AbortSignal.any([limit, options.signal]) : limit
}

/** Opens `file` in a time of its own; undefined when it does not open. */
async function openAlone(
  opening: Opening,
  file: Candidate,
  attempted: Set<string>,
) {
  const { waysOf, options, stalled } = opening
  const signal = untilAfter(opening, SILENCE_MS)
  try {
    return await openThrough(
      file,
      { ways: waysOf(file), rest: () => [] },
      { ...opening, signal, ends: Date.now() + SILENCE_MS },
      (way, end) =>
        openFile(file, way, end, attempted, {
          ahead: options.ahead,
          pressed: opening.covers(file),
          lists: opening.lists,
        }),
    )
  } catch (error) {
    if (notReady(error)) throw error
    keepStalled(error, file, opening)
    // It said nothing in its time: the client hears of it as of the others.
    if (signal.aborted && !options.signal?.aborted) stalled.add(file)
    console.warn('Finder resolver last turn', whyUnopened(error))
  }
}

/** The first of `files` that opens while the time lasts, or whether it ended
 * with some `left`. */
async function firstReady(
  opening: Opening,
  files: readonly Candidate[],
  attempted: Set<string>,
) {
  const all = untilAfter(opening, SEARCH_MS)
  for (const file of files) {
    if (all.aborted) return { left: true }
    const opened = await openAlone(opening, file, attempted)
    if (opened) return { opened }
  }
  return {}
}

/** What a file that opened is in the answer, after the `slow` ones. */
const playedNow = <A extends object>(
  opened: A,
  slow: ReadonlySet<Candidate>,
) => ({
  ...opened,
  skipped: slow.size,
  rejected: new Set<string>(),
})

/** The one turn more of a client that has no steps, once slow files took the
 * time: each of `files` in its turn, with a time of its own, and the first that the
 * service has to fetch ends it, unless it is on one already. Else, `failure`. */
async function lastTurn(
  opening: Opening,
  files: readonly Candidate[],
  attempted: Set<string>,
  failure = 'no_source',
): Promise<OpenedRanked> {
  const { waysOf, options, stalled } = opening
  const debrid = files.filter(viaDebrid)
  const fetches = (file: Candidate) => mustFetch(waysOf(file))
  // One is on its way already.
  const at = failure === 'preparing' ? -1 : debrid.findIndex(fetches)
  const fetched = debrid[at]
  /** What is ready of `some`, one after another. */
  const turn = async (some: Candidate[]) => {
    const ready = some.filter((file) => !fetches(file))
    const { opened, left } = await firstReady(opening, ready, attempted)
    // In a quality she picked those have their turn first, in the next request.
    if (left && picksQuality(options))
      return noneOpened(failure, stalled.size, true)
    return opened && playedNow(opened, stalled)
  }
  const first = await turn(fetched ? debrid.slice(0, at) : debrid)
  if (first) return first
  // Nothing in another language plays while the service fetches it (#4669).
  const there = fetched && (await openAlone(opening, fetched, attempted))
  if (there) return playedNow(there, stalled)
  const other = fetched && (await turn(debrid.slice(at + 1)))
  if (other) return other
  return noneOpened(failure, stalled.size)
}

/** How many files are left besides the one `answered`: not the others that took
 * their time. */
const filesLeft = (
  all: Candidate[],
  { stalled }: Opening,
  answered?: Candidate,
) =>
  remainingFiles(all.filter((file) => file === answered || !stalled.has(file)))

/** None once the service fetches one (`isFetching`). */
const leftUnlessFetching = (
  fetching: boolean,
  all: Candidate[],
  opening: Opening,
) => (fetching ? 0 : filesLeft(all, opening))

/** Whether a play waited for the file already, before this request. */
const isWaitedFor = ({ hash }: Candidate, { now }: Ways) =>
  now.some(({ client }) => isFollowed(client, hash))

/** A file left for its language says which ones failed before it. */
function leftForLanguage(
  error: unknown,
  failed: readonly Candidate[],
  rejected: ReadonlySet<string>,
) {
  if (!(error instanceof ReconsiderFile)) return
  error.failed = failed
  error.rejected = rejected
}

/** Inventory and cache hits cover a hash, not a specific episode. Give one
 * alternative a turn before sending a stepped player back for another list. */
function hasReadyAlternative(
  opening: Opening,
  selected: Candidate,
  next: Candidate | undefined,
  ways: Ways,
  error: unknown,
) {
  const { options, languages, waysOf } = opening
  return (
    !forPeers(error, selected, options) &&
    ways.now.some(({ id }) => id !== undefined) &&
    next &&
    !mustFetch(waysOf(next)) &&
    mayFollow(selected, opening)(next) &&
    languages.mayReplace(selected, next) &&
    !outOfTime(opening)
  )
}

/** The first of `candidates` whose file the debrid opens (#2092): a dead
 * torrent or one without the file gives way to the next, a file still being
 * prepared too; an outage or a refused key ends the attempt at once. Out of
 * candidates, the failure is the first preparing, else `no_source` with how
 * many were tried. */
async function firstOpening(
  media: Media,
  candidates: Candidate[],
  opening: Opening,
  all: Candidate[],
) {
  const { waysOf, options } = opening
  const attempted = new Set<string>(options.links)
  const rejected = new Set<string>()
  // Only the first miss of an automatic episode play gets another attempt.
  const retryEpisode = (
    skipped: number,
    reason: string,
    selected: Candidate,
    ways: Ways,
    error: unknown,
  ) =>
    skipped === 0 &&
    media.episode !== undefined &&
    reason === 'no_source' &&
    options.step &&
    !options.manual &&
    !options.preparingOnly &&
    hasReadyAlternative(opening, selected, candidates[1], ways, error)

  let failure = 'no_source'
  for (const [skipped, selected] of candidates.entries()) {
    // The device's own peers rank ahead of the debrid for it (#2578).
    if (selected.route === 'torrent')
      return { independent: selected, skipped, rejected }
    const ways = waysOf(selected)
    const waited = isWaitedFor(selected, ways)
    const tried = new Set(candidates.slice(0, skipped + 1))
    const rest = all.filter((file) => !tried.has(file))
    try {
      const opened = await openThrough(
        selected,
        { ways, rest: () => rest },
        opening,
        (way, until) =>
          openFile(selected, way, until, attempted, {
            ahead: options.ahead,
            pressed: opening.covers(selected),
            lists: opening.lists,
          }),
      )
      return { ...opened, skipped, rejected }
    } catch (error) {
      leftForLanguage(error, candidates.slice(0, skipped), rejected)
      const slow = passOver(error, selected, rest, opening, { attempted, all })
      if (slow === 'next') continue
      if (slow) return slow
      failure = candidateFailure(error, selected, rejected, failure)
      const { fetching, other } = await whileFetching(
        error,
        selected,
        rest,
        opening,
        { attempted, waited },
      ).catch((given: unknown) => {
        leftForLanguage(given, candidates.slice(0, skipped), rejected)
        throw given
      })
      if (other) return { ...other, skipped, rejected }
      if (retryEpisode(skipped, failure, selected, ways, error)) {
        const id = playbackFile(selected)
        rejected.add(id)
        options.failures?.set(id, failure)
        console.warn('Finder resolver stale availability', whyUnopened(error))
        continue
      }
      const answer = afterFailure(error, failure, selected, options, {
        skipped,
        rejected,
        attempted,
        fetching,
        remaining: leftUnlessFetching(fetching, [selected, ...rest], opening),
        stopped: isStopped(error),
      })
      if (answer) return answer
    }
  }
  return afterBatch(failure, candidates, opening, { attempted, all })
}

/** The end of a batch none of which opened. A client that has no steps gets its
 * one turn more when slow files filled it: it has only some of them. */
function afterBatch(
  failure: string,
  candidates: readonly Candidate[],
  opening: Opening,
  { attempted, all }: { attempted: Set<string>; all: Candidate[] },
) {
  const { stalled, options } = opening
  if (options.step || !stalled.size)
    return noneOpened(failure, candidates.length)
  const batch = new Set(candidates)
  const left = all.filter(
    (file) =>
      !batch.has(file) &&
      [...stalled].every((slow) => mayFollow(slow, opening, true)(file)),
  )
  return lastTurn(opening, left, attempted, failure)
}
function noneOpened(failure: string, tried: number, left?: true): never {
  if (failure === 'preparing') fail('preparing')
  throw new Tried(tried, failure === 'file_restricted', left)
}
/** A pending addon may still offer a ready file before an automatic download. */
function waitForAddons(
  waiting: number,
  options: SourceOptions,
  lead: Candidate | undefined,
  playsNow: (file: Candidate) => boolean,
) {
  return waiting > 0 && !options.manual && lead && !playsNow(lead)
}

async function rankedCandidates(
  media: Media,
  clients: readonly DebridClient[],
  options: SourceOptions,
  from: readonly Addon[],
  whole = false,
  time = searchTime(options.signal),
  // What a search ahead spends is not taken from the play's own.
  search = unstatedSearch(
    options.ahead ? { ...options, play: undefined } : options,
  ),
  remaining?: ReadMore,
) {
  const { deadline, signal } = time
  const debrid = {
    converts: clients.some((client) => client.converted !== undefined),
  }
  // The public listing can have other waiters. Only cancel this play’s private work.
  const read = (more?: ReadMore) =>
    numberedList(
      media,
      { ...options, debrid, keys: clients.map(asRanked) },
      from,
      deadline,
      whole,
      more,
    )
  const listing = read(remaining)
  let inventory: Promise<void>[] = []
  let others = async () => {}
  let hasFile: (file: Candidate) => boolean = () => true
  function arrange(streams: Stream[], keys: readonly PlayKey[], list: List) {
    const ranking = { ...options, debrid, keys }
    const losses = new Map<Stream, Loss>()
    const files = list.choices(
      rank(streams, { ...ranking, rankLosses: losses }),
    )
    const allowed = files.filter((file) => {
      if (!options.blocked?.has(playbackFile(file))) return true
      losses.set(file, 'blocked')
      return false
    })
    const matching = allowed.filter((file) => {
      const loss =
        incompatibility(file, media, options) ??
        ((file.resolution ?? 0) < list.minimum ? 'quality' : undefined)
      if (loss) losses.set(file, loss)
      return !loss
    })
    const compatible = atLastHeight(
      matching,
      options,
      (file) => keys.some(({ held }) => held?.has(file.hash)) && hasFile(file),
    )
    const known = (file: Candidate, some = keys) =>
      debridWays(file, ranking, some).map(({ client, held, cached }) => ({
        client,
        id: held?.get(file.hash),
        inventoryOnly:
          media.episode !== undefined &&
          client.cachedOnly &&
          !client.checksCache,
        patient: clients.length === 1,
        // Before the service says what it has cached, it is asked for no more
        // than that.
        fetches: client.fetch !== undefined && cached?.has(file.hash) === false,
      }))
    /** Of the Casa's keys, the one that downloads it already. */
    const going = async (file: Candidate) => {
      const own = clients.filter(
        (client) =>
          !client.cachedOnly && client.kinds.includes(file.kind ?? 'torrent'),
      )
      if (known(file)[0]?.id !== undefined || isDirect(file)) return undefined
      const way = (client: DebridClient) => ({
        client,
        patient: clients.length === 1,
        fetches: client.fetch !== undefined,
      })
      const waited = own.find((client) => isFollowed(client, file.hash))
      if (waited) return way(waited)
      // The only key looks in its own account as it adds, if it can.
      const looked = own.length > 1 ? own : own.filter((c) => !c.fetch)
      for (const client of looked)
        if (await isGoing(client, file, signal)) return way(client)
      return undefined
    }
    const waysOf = (file: Candidate): Ways => ({
      now: known(file),
      // It is asked only of a file that no account has ready, and is remembered.
      going: options.ahead ? undefined : () => going(file),
      refused: keys.some((key) => key.refuses?.(file)),
      later: async () => {
        await others()
        // Only one that holds it: none is made to fetch what another refused.
        return known(file).filter(({ id }) => id !== undefined)
      },
      instead: async () => {
        await others()
        return keys.flatMap((key) => known(file, [key]))
      },
    })
    const playsNow = (file: Candidate) =>
      !file.unshown &&
      (isDirect(file) ||
        (!refusedNow(file, ranking) &&
          (!(file.toFetch || mustFetch(waysOf(file))) ||
            options.independent?.(file) === true)))
    if (mayLead(options.preferredFile, compatible, playsNow))
      preferLastFile(compatible, options)
    const { waiting } = list
    return {
      ranking,
      evaluate(asked: boolean | undefined) {
        const kept = new Set(compatible)
        for (const file of matching)
          if (!kept.has(file)) losses.set(file, 'lastHeight')
        observeEvaluation(losses, compatible, asked)
      },
      files,
      allowed,
      compatible,
      keys,
      signal,
      ends: time.ends,
      deadline,
      resume: list.resume,
      consumed: new Set<string>(),
      inventory,
      search,
      waysOf,
      playsNow,
      waiting,
      /** A refused file goes to the end of the play's next list (#5011), and so
       * does one whose tracks, read meanwhile, say that the device cannot show
       * it (#5014): the files keep the numbers they were sent with. */
      keepNumbers: () => {
        if (
          mayLackDecoder(options.capabilities) ||
          files.some((file) => keys.some((key) => key.refuses?.(file)))
        )
          list.keep(files, true)
      },
    }
  }
  // Addon replies are cumulative within a numbering. The other episode
  // numbering can answer with a disjoint list while inventory is pending.
  const parallel = (options.preparationWidth ?? 1) > 1
  const languages = askedLanguages(options) ?? []
  /** What an account said it holds of files in the asked language. A listing
   * that names no language counts: preparation reads the tracks. */
  function confirmedOf(
    files: readonly Candidate[],
    known: readonly PlayKey[],
    { opensAt }: List,
  ) {
    const ready = files.filter(
      (file) =>
        viaDebrid(file) &&
        !file.unshown &&
        mayHaveOneOf(file, languages) &&
        debridWays(file, { ...options, debrid }, known)[0]?.cached?.has(
          file.hash,
        ) === true,
    )
    if (ready.some((file) => (file.resolution ?? 0) >= opensAt)) return 'enough'
    // Above 1080p she picked the quality, and nothing lower stands in for it.
    return ready.length && opensAt <= 1080 ? 'reserve' : undefined
  }
  function advance(list: List) {
    const { waiting, resume } = list
    if (!parallel || !waiting || !resume) return undefined
    return read(() => resume('refill')).then((later) => {
      const known = new Set(later.streams.map(listedFile))
      const previous = list.streams.filter(
        (file) => !known.has(listedFile(file)),
      )
      if (!previous.length) return later
      return {
        ...later,
        streams: [...previous, ...later.streams],
      }
    })
  }
  const holdings = await timed('debrid-list', () =>
    heldByKeys(
      clients,
      {
        signal: time.inventory,
        // An inventory query cancelled with its round says nothing about the key.
        cancelled: options.ahead
          ? AbortSignal.abort()
          : (time.done ?? options.signal),
        listing,
        parallel,
        advance,
        independent: (list) => list.independent(),
      },
      (list, known) => {
        const files = arrange(list.streams, known, list).compatible
        const confirmed = parallel ? confirmedOf(files, known, list) : undefined
        const [first] = files
        if (!first || !viaDebrid(first)) return { confirmed }
        const [way] = debridWays(first, { ...options, debrid }, known)
        return {
          confirmed,
          lead: way?.cached?.has(first.hash)
            ? { file: playbackFile(first), client: way.client }
            : undefined,
        }
      },
    ),
  )
  signal.throwIfAborted()
  const { list, keys } = holdings
  others = holdings.others
  if (list.streams.some((file) => !isDirect(file))) inventory = holdings.pending
  if (options.lastHeight !== undefined)
    hasFile = await heldFiles<Candidate>(
      (holds) => {
        hasFile = holds
        arrange(list.streams, keys, list)
      },
      (file) => entryHasFile(keys, file, signal),
    )
  const holds = ({ hash }: Stream) => keys.some(({ held }) => held?.has(hash))
  // Seeds only matter for what the device plays as a torrent, and never for
  // what the debrid already holds (#2814).
  const counting = withLiveSeeds(
    list.streams,
    (s) => !isDirect(s) && !holds(s) && options.independent?.(s) === true,
  )
  if (mayStartEarly(options, whole)) {
    const now = arrange(list.streams, keys, list)
    // Counts only order the peers: a file that may start does not wait for them.
    if (
      leadsAnyway(now.compatible, holds, options, now.playsNow) ||
      (parallel &&
        (confirmedOf(now.compatible, keys, list) === 'enough' ||
          now.compatible.some(
            (file) =>
              isDirect(file) &&
              mayHaveOneOf(file, languages) &&
              (file.resolution ?? 0) >= list.opensAt,
          )))
    ) {
      list.keep(now.files, true)
      return now
    }
  }
  const counted = arrange(await counting, keys, list)
  const [lead] = counted.compatible
  if (
    list.resume &&
    !inventory.length &&
    waitForAddons(list.waiting, options, lead, counted.playsNow)
  )
    return rankedCandidates(
      media,
      clients,
      options,
      from,
      whole,
      time,
      search,
      list.resume,
    )
  list.keep(counted.files, list.waiting > 0)
  return counted
}
type List = Awaited<ReturnType<typeof numberedList>>

/** Whether an entry of one of the accounts has the file itself. A service that
 * tells its cache has every file of the torrent. */
async function entryHasFile(
  keys: readonly PlayKey[],
  file: Candidate,
  signal: AbortSignal,
) {
  const having = await Promise.all(
    keys.map(async ({ client, held }) => {
      const id = held?.get(file.hash)
      if (id === undefined || client.checksCache) return id !== undefined
      return inspectHeld(client, file, id, signal).then(
        (ready) => ready !== undefined,
        // The play that opens it finds out why.
        (error: unknown) => reason(error) !== 'no_source',
      )
    }),
  )
  return having.includes(true)
}

/** Whether her last file may go ahead of the others: not one the debrid would
 * have to fetch, while another plays now (#3454). */
function mayLead(
  preferredFile: string | undefined,
  files: Candidate[],
  playsNow: (file: Candidate) => boolean,
) {
  const last = files.find((c) => playbackFile(c) === preferredFile)
  return !last || playsNow(last) || !playsNow(files[0]!)
}

/** Whether the first file is the one to open whatever the counts say (#3239):
 * the only one, her last, or one the debrid holds, which ranks ahead of a
 * torrent with as many seeds as it may have. */
function leadsAnyway(
  [first, second]: Candidate[],
  holds: (file: Stream) => boolean,
  options: SourceOptions,
  playsNow: (file: Candidate) => boolean,
) {
  if (!first || !playsNow(first)) return false
  if (
    !isDirect(first) &&
    isUnclear(first) &&
    askedLanguages(options) !== undefined
  )
    return false
  return (
    !second ||
    playbackFile(first) === options.preferredFile ||
    (viaDebrid(first) && holds(first))
  )
}

/** The files a play that opens one at a time would try, in its order, from
 * every addon, and what each of `clients` holds of them: it is no play itself,
 * and takes no part in one's numbers. */
export const playCandidates = (
  media: Media,
  clients: readonly DebridClient[],
  options: SourceOptions,
  from: readonly Addon[] = listed,
) => rankedCandidates(media, clients, { ...options, play: undefined }, from)

export async function refreshAddon(
  media: Media,
  access: DebridAccesses,
  options: SourceOptions,
  from: readonly Addon[] = listed,
) {
  const found = await throughPool(
    clientsOf(access),
    options.signal,
    async (clients) =>
      (await rankedCandidates(media, clients, options, from, true)).allowed,
  )
  return 'answer' in found
    ? { choices: found.answer }
    : { error: reason(found.error), failure: found.failure }
}

/** Whether a debrid opens the file: neither the device's own peers nor a link
 * that needs nobody to. */
const viaDebrid = (file: Candidate) =>
  file.route !== 'torrent' && !isDirect(file)

/** What the debrid did not open, and says nothing of its account. */
const fileFailed = (error: unknown) =>
  ['no_source', 'preparing', 'file_restricted'].includes(reason(error))

type OpenedRanked = {
  rejected: Set<string>
  skipped: number
} & (
  | Awaited<ReturnType<typeof openThrough>>
  | { independent: Candidate }
  | { link: OpenLink; direct: Candidate }
)
type Advanced = ReturnType<typeof advanceFile>

/** The file to pass over when the list was arranged again for nothing: the same
 * reason for the same file, with nothing else found meanwhile, would go round
 * for ever, and the whole server with it. That is a bug, and the log says of
 * which kind. */
function stuckAt(
  error: ReconsiderFile<Candidate>,
  { beside, search }: Opening,
  seen: Set<string>,
) {
  if (!error.file) return undefined
  const id = playbackFile(error.file)
  const why = [error.message, id, beside?.foundFor(search)?.id].join(' ')
  if (!seen.has(why)) {
    seen.add(why)
    return undefined
  }
  console.error('Finder resolver list goes round', error.message)
  return error.file
}

/** The files that the list goes on without, once it is to be arranged again. */
const passedOver = (
  error: ReconsiderFile<Candidate>,
  opening: Opening,
  seen: Set<string>,
) => {
  const stuck = stuckAt(error, opening, seen)
  return {
    files: stuck ? [...error.failed, stuck] : error.failed,
    refused: error.rejected,
  }
}

/** Opens the first of `compatible` that plays (`openRanked`). One that turns
 * out to lack her language goes behind, and the rest go on (#3660). */
async function openInLanguage(
  media: Media,
  opening: Opening,
  compatible: Candidate[],
): Promise<OpenedRanked | Advanced> {
  const failed = new Set<Candidate>()
  const rejected = new Set<string>()
  const progress = new Set<string>()
  for (;;) {
    const files = opening.languages.arrange(
      compatible.filter(
        (c) =>
          !failed.has(c) &&
          !opening.stalled.has(c) &&
          !notReadyBeside(opening.beside, c) &&
          !(opening.options.step && failedBeside(opening.beside, c)),
      ),
    )
    if (!files.length) {
      const preparing = leftPreparing(opening, compatible)
      if (!preparing) {
        const came = compatible.filter((c) => !opening.languages.missed(c))
        throw new Tried(came.length, false)
      }
      failed.delete(preparing)
      continue
    }
    try {
      const opened = await openRanked(media, opening, files)
      if ('advance' in opened) return opened
      return {
        ...opened,
        skipped: opened.skipped + failed.size,
        rejected: new Set([...rejected, ...opened.rejected]),
      }
    } catch (error) {
      if (!(error instanceof ReconsiderFile)) throw error
      const { files: passed, refused } = passedOver(error, opening, progress)
      for (const file of passed) failed.add(file)
      for (const id of refused) rejected.add(id)
    }
  }
}

/** Opens the first of `compatible` that plays: the debrid opens what ranks
 * ahead of the first link (#3602) and of the first file the device's own
 * peers play better (#2578); that file goes to the device. */
async function openRanked(
  media: Media,
  opening: Opening,
  compatible: Candidate[],
): Promise<OpenedRanked | Advanced> {
  const first = compatible[0]!
  if (isDirect(first)) return openAfterLinks(media, opening, compatible)
  if (!viaDebrid(first))
    return { independent: first, skipped: 0, rejected: new Set<string>() }
  const link = compatible.findIndex(isDirect)
  if (link < 0) return openWithDebrid(media, opening, compatible, compatible)
  const files = compatible.slice(0, link)
  try {
    const opened = await openWithDebrid(media, opening, files, compatible)
    return 'independent' in opened && opened.independent
      ? await linkBeforePeers(opened, opening, compatible)
      : opened
  } catch (error) {
    if (!fileFailed(error)) throw error
    return openRanked(media, opening, compatible.slice(link))
  }
}

/** `firstAnswering`, its time kept apart when a link comes first: nothing is
 * waited for otherwise (#5921). */
function linkFirst(
  files: readonly Candidate[],
  asked: Parameters<typeof firstAnswering>[1],
) {
  const search = () => firstAnswering(files, asked)
  return files[0] && isDirect(files[0])
    ? timed('direct-links', search, ({ link }) => link !== undefined)
    : search()
}

/** The debrid does not have the file ready, and the device's own peers do play
 * it: a link that answers goes ahead of them, unless it is further from what
 * was asked. */
async function linkBeforePeers(
  opened: Extract<OpenedRanked, { independent: Candidate }>,
  { options }: Opening,
  compatible: Candidate[],
): Promise<OpenedRanked> {
  const links = compatible.filter(
    (c) => isDirect(c) && beatsPeers(c, opened.independent, options),
  )
  const { file, link, failed } = await linkFirst(
    // A link that turns out not to have her language leaves the peers first.
    [...links, opened.independent],
    options,
  )
  const skipped = opened.skipped + failed.length
  const rejected = new Set([...opened.rejected, ...failed.map(playbackFile)])
  return file && link
    ? { link, direct: file, skipped, rejected }
    : { ...opened, skipped, rejected }
}

/** The first link that answers, or what comes after the ones that do not. */
async function openAfterLinks(
  media: Media,
  opening: Opening,
  compatible: Candidate[],
): Promise<OpenedRanked | Advanced> {
  const { file, link, failed, behind } = await linkFirst(compatible, {
    ...opening.options,
    enough: opening.search.enough,
  })
  if (!file) throw new Tried(failed.length, false)
  const rejected = new Set(failed.map(playbackFile))
  const skipped = failed.length
  if (link) return { link, direct: file, skipped, rejected }
  const rest = [...compatible.slice(compatible.indexOf(file)), ...behind]
  const opened = await openRanked(media, opening, rest)
  if ('advance' in opened) return opened
  return {
    ...opened,
    skipped: opened.skipped + skipped,
    rejected: new Set([...rejected, ...opened.rejected]),
  }
}

/** Opens one of `files`, which no link is among, of `all` that are left. */
const openWithDebrid = (
  media: Media,
  opening: Opening,
  files: Candidate[],
  all: Candidate[],
) =>
  timed(
    'debrid-open',
    () => openFiles(media, opening, files, all),
    (opened) => 'url' in opened,
  )

function openFiles(
  media: Media,
  opening: Opening,
  files: Candidate[],
  all: Candidate[],
): Promise<OpenedRanked | Advanced> {
  const { options, waysOf } = opening
  const lead = files.findIndex((c) => !viaDebrid(c))
  const before = lead < 0 ? files : files.slice(0, lead)
  // What the search beside the play looks at is not looked at twice.
  const own = before.filter((c) => !opening.beside?.covers(playbackFile(c)))
  if (own[0] !== before[0] || !heldRecovery(options, own, waysOf))
    return firstOpening(media, firstBatch(media, opening, files), opening, all)
  // It fetches nothing: that is for when none of these opens, and before any
  // that comes after it, which is in another language (#4669).
  const fetched = own.findIndex((c) => mustFetch(waysOf(c)))
  const candidates = fetched < 0 ? own : own.slice(0, fetched)
  if (!candidates.length)
    return firstOpening(media, firstBatch(media, opening, files), opening, all)
  return recoveryOpening(media, opening, { candidates, files, all })
}

/** The one file the device asked the debrid for beside its own peers
 * (#3245), through the keys any play of it would use. Its time counts apart
 * from the plays that wait for the debrid. */
function openBeside(opening: Opening, selected: Candidate) {
  const { waysOf, options } = opening
  const rejected = new Set<string>()
  const attempted = new Set(options.links)
  return timed('debrid-beside', async () => {
    const opened = await openThrough(
      selected,
      {
        // Nothing is waited for: it opens now or not at all.
        ways: { ...waysOf(selected), going: undefined },
        rest: () => [],
      },
      opening,
      (way, until) =>
        openFile(selected, way, until, attempted, {
          ahead: options.ahead,
          readyOnly: true,
        }),
    ).catch((error: unknown) => {
      keepStalled(error, selected, opening)
      throw error
    })
    return { ...opened, skipped: 0, rejected }
  })
}

/** A stepped play after a failure, with a file the debrid holds among the
 * candidates: their downloads are inspected side by side. */
const heldRecovery = (
  options: SourceOptions,
  candidates: Candidate[],
  waysOf: Opening['waysOf'],
) =>
  Boolean(
    // That one looks at several at once, and opens what it looked at.
    !options.ahead &&
    options.step &&
    !options.preparingOnly &&
    options.failedFiles?.size &&
    candidates.some((c) => waysOf(c).now.some(({ id }) => id)),
  )

/** A stepped play tries every candidate; an older client, a few. */
function firstBatch(
  media: Media,
  { options, cachedOnly, waysOf }: Opening,
  compatible: Candidate[],
) {
  if (options.step) return compatible
  if (cachedOnly) return compatible.slice(0, CACHED_BATCH)
  const most = media.from > 0 ? 1 : LEGACY_BATCH
  const isReady = (file: Candidate) =>
    !viaDebrid(file) || !mustFetch(waysOf(file))
  // The ones to download end the search once one is on its way, and take no
  // time when the service refuses them: they leave the ready ones their turn.
  const last = compatible.filter(isReady).slice(0, most).at(-1)
  const end = last ? compatible.indexOf(last) + 1 : 0
  return compatible.slice(0, Math.min(Math.max(end, most), most + CACHED_BATCH))
}

/** A pending addon is not another file to try. The next preparation check
 * can still pick up a ready file from its reply. */
function advancing<A extends { remaining: number; reason: string }>(
  advance: A,
  waiting: number,
) {
  if (advance.reason === 'preparing' && advance.remaining === 0) return advance
  return { ...advance, remaining: advance.remaining + toCome(waiting) }
}

/** Tells the player which files took their time. It goes on without them, but
 * nothing refused them: she may still ask for one. An older player leaves them
 * out as it does any file that failed. */
function tellStalled(
  { stalled }: Opening,
  { failures }: Pick<SourceOptions, 'failures'>,
  answered?: string,
) {
  for (const file of [...stalled].map(playbackFile))
    if (file !== answered) failures?.set(file, 'file_stalled')
}

/** What the answer says of the files besides the one it opens. */
function whatIsLeft(
  opened: ReadonlySet<string>,
  { options, stalled }: Opening,
  compatible: Candidate[],
  allowed: Candidate[],
  waiting: number,
) {
  const slow = new Set([...stalled].map(playbackFile))
  const rejected = new Set([...opened].filter((id) => !slow.has(id)))
  const left = options.step
    ? compatible
    : allowed.filter((c) => mayOpen(c, options))
  return {
    remaining:
      options.step || waiting > 0
        ? remainingFiles(left, toCome(waiting)) - rejected.size - slow.size
        : undefined,
    choices: rejected.size
      ? allowed.filter((c) => !rejected.has(playbackFile(c)))
      : allowed,
    rejectedFiles: rejected.size ? [...rejected] : undefined,
  }
}

/** Who watches and through which key is checked before a file is opened. */
type Authorize = () => Promise<Response | null>

type KeyOfAny<T> = T extends unknown ? keyof T : never
/** Each of `T`, with what only the others have as undefined. */
type Whole<T, K extends PropertyKey = KeyOfAny<T>> = T extends unknown
  ? T & { [Other in Exclude<K, keyof T>]?: undefined }
  : never
type Played = Whole<
  Exclude<Awaited<ReturnType<typeof resolveThrough>>, Response>
>
/** Why nothing played, with none of what a play answers. */
type Unplayed = {
  error: string
  /** Every key's account failed as a whole: a Chave do Finder may play. */
  failure?: DebridFailureKind
} & ReturnType<typeof resolutionDiagnostic> & {
    [K in KeyOfAny<Played>]?: undefined
  }

const refusals = playMemory(() => new Map<string, DebridFailure>())

/** The account cache also covers aliases. During one attempt a definitive
 * refusal applies across keys of that service, including serial fallback. */
async function throughPreparation<A>(
  opening: Opening,
  client: DebridClient,
  file: Candidate,
  open: () => Promise<A>,
) {
  const refused = opening.options.refusedPreparations
  if (!refused) return unlessRefused(client, file, open)
  const key = client.service + ':' + playbackFile(file)
  const previous = refused.get(key)
  if (previous) throw previous
  try {
    return await unlessRefused(client, file, open)
  } catch (error) {
    if (refusedFile(error) || rejectedAdd(error)) refused.set(key, error)
    throw error
  }
}

function preparationOptions(options: SourceOptions): SourceOptions {
  const configured = Number(process.env.FILMES_PREPARATION_WIDTH)
  const width = options.preparationWidth ?? configured
  if (width !== 1 && width !== 2 && width !== 3) return options
  const { original, requestedAudio } = options
  if (
    options.ahead ||
    options.manual ||
    options.pickedFile ||
    options.expectedFile ||
    options.readyDebrid ||
    options.preparingOnly ||
    options.preferredFile ||
    options.refresh ||
    !original?.length ||
    (requestedAudio && !speaksAny(original, [requestedAudio]))
  )
    return { ...options, preparationWidth: undefined }
  return {
    ...options,
    preparationWidth: width,
    refusedPreparations:
      refusals.of(options.play) ?? new Map<string, DebridFailure>(),
    language: original,
    avoidAudio: undefined,
    verifyOriginal: true,
  }
}

export async function resolveAddon(
  media: Media,
  access: DebridAccesses,
  options: SourceOptions,
  authorize: Authorize,
  from: readonly Addon[] = listed,
): Promise<Response | (Played & { error?: undefined }) | Unplayed> {
  options = preparationOptions(options)
  const { independent } = options
  if (independent)
    options = {
      ...options,
      independent: (s) => canPlayIndependently(s, independent),
    }
  const turn = playTurn()
  const { lists = listTime() } = options
  const played = await throughPool(
    clientsOf(access),
    options.signal,
    (clients) => {
      // What a key that failed said of a file is not said by the others.
      options.failures?.clear()
      // All of them are asked what they hold.
      turn.hold(clients.map(({ account }) => account))
      const done = new AbortController()
      return resolveThrough(
        media,
        clients,
        { options, turn, lists },
        authorize,
        from,
        done.signal,
      ).finally(() => done.abort())
    },
    Boolean(options.ahead),
  ).finally(() => turn.end())
  if ('answer' in played) return played.answer
  const { error, failure } = played
  options.ahead?.giveUp('no key opened the file')
  return {
    error: reason(error),
    failure,
    ...resolutionDiagnostic(error),
  }
}

type Opened = Awaited<ReturnType<typeof openThrough>> & { skipped: number }

/** The languages of the file that opened: the ones its tracks have, which this
 * request may have read, when the listing says which file it is. */
const playedAudio = (selected: Candidate, definite: boolean) =>
  (definite && knownAudio([selected]).get(selected)) || audioOf(selected)

/** What the page hears of a converter known to be down (#4917) or that failed
 * this file (#4918). When the browser opens the file, it does not wait for the
 * converter; when it does not, it asks for it last (#5111). A file she picked
 * is still asked for. */
const skipsConverter = (
  { selected, client }: Opened,
  { manual, converterFailed }: SourceOptions,
) => {
  const converts = client.converted !== undefined
  const down = (converts && converterKnownDown()) || undefined
  const failed =
    (converts && !manual && converterFailed?.(selected)) || undefined
  return selected.needsConverter
    ? {
        converterDown: undefined,
        converterFailedFile: undefined,
        converterLast: down || failed,
      }
    : {
        converterDown: down,
        converterFailedFile: failed,
        converterLast: undefined,
      }
}

function playbackTracks(
  selected: Candidate,
  tracksIds: readonly string[] | undefined,
  options: SourceOptions,
) {
  // What is known is of that file, and not of another one opened for it.
  const verified =
    options.verifyOriginal && tracksIds
      ? tracksByFile([selected]).get(selected)
      : undefined
  return {
    verified,
    nativeAudio:
      !options.verifyOriginal ||
      (verified !== undefined &&
        heardFirst(verified.audio, askedLanguages(options) ?? [])),
  }
}

/** Whether the page beside the Motor opens the file with no conversion, by the
 * tracks known of it (#6014). */
function opensBesideMotor(selected: Candidate, options: SourceOptions) {
  const tracks = tracksByFile([selected]).get(selected)
  return (
    tracks !== undefined &&
    playsBesideMotor(tracks, selected, {
      ...options,
      languages: askedLanguages(options),
    })
  )
}

function playbackMode(
  selected: Candidate,
  tracksIds: readonly string[] | undefined,
  options: SourceOptions,
) {
  const { verified, nativeAudio } = playbackTracks(selected, tracksIds, options)
  const canPlayStandalone =
    nativeAudio &&
    tracksIds !== undefined &&
    (selected.selfSufficient === true || opensBesideMotor(selected, options))
  return {
    selfSufficient: canPlayStandalone || undefined,
    audio: verified
      ? heardIn(verified)
      : playedAudio(selected, tracksIds !== undefined),
    native:
      canPlayStandalone ||
      (nativeAudio && playsAsItIs(selected, options.capabilities)),
  }
}

/** What the answer says of the file that opened, and of the key it opened
 * through. */
function playedFile(played: Opened, options: SourceOptions) {
  const { selected, url, linkId, download, skipped, client, ...opened } = played
  const { step, failedFiles } = options
  keyWorks(client)
  const tracksIds = definiteFile(selected, opened)
  return {
    url,
    /** The key that opened it. */
    client,
    ...playbackMode(selected, tracksIds, options),
    /** The torrent file behind the link, which names it for the
     * Impressão do áudio (#1947): the link itself changes. */
    file: {
      infoHash: selected.hash,
      fileIdx:
        selected.episodeCode ||
        opened.episodeIdentity?.kind === 'identified' ||
        episodeIdentity(selected.filename).kind === 'identified' ||
        selected.exactFilename
          ? opened.position
          : (selected.index ?? 0),
    },
    /** The ids its Faixas do arquivo are kept by (#3314), when it has any. */
    tracksIds,
    checkedTracks: opened.checkedTracks,
    linkId: step ? linkId : undefined,
    /** The app reads both ends of the file at once with it (#3640). */
    size: opened.size,
    download,
    /** A page reads only the links of a debrid that converts. */
    converts: client.converted ? undefined : (false as const),
    ...skipsConverter(played, options),
    fileId: failedFiles && playbackFile(selected),
    next: selected.next,
    /** Sources before it that did not open (#2092). */
    skipped,
    resolution: selected.resolution,
  }
}

/** Whether the browser, which plays the first track, would play another
 * language than the one the file has for her: then the page reads it. */
function startsElsewhere({ tracks }: OpenLink, options: SourceOptions) {
  const languages = askedLanguages(options)
  return (
    tracks !== undefined &&
    languages !== undefined &&
    speaksAny(heardIn(tracks), languages) &&
    !heardFirst(tracks.audio, languages)
  )
}

/** What the answer says of a link that answered (#3602). */
const linkedFile = (
  {
    link,
    direct,
    skipped,
  }: { link: OpenLink; direct: Candidate; skipped: number },
  options: SourceOptions,
) => ({
  link: {
    ...link,
    [playbackAccount]: direct.direct?.[playbackAccount],
  },
  /** A browser opens it as it is; otherwise the page reads it (#3619). */
  native:
    opensLink(direct, options.capabilities) && !startsElsewhere(link, options),
  fileId: options.failedFiles && playbackFile(direct),
  next: direct.next,
  skipped,
  resolution: direct.resolution,
  /** The Faixas do arquivo, when its header or its playlist was read (#3661). */
  tracks: link.tracks?.audio,
  audio: linkAudio(direct) ?? direct.audio,
})

/** The first of `files` a Casa without a debrid plays: a link that answers, or
 * a torrent for the device; and the links before it that do not. */
export async function directOrPeerFile(
  files: readonly Candidate[],
  options: SourceOptions,
  refill?: (signal: AbortSignal) => Promise<Candidate[] | undefined>,
) {
  observeFiles('eligible', files)
  options = preparationOptions(options)
  const prepared = options.preparationWidth
    ? await prepareLinks(files, options, options.preparationWidth, refill)
    : undefined
  const { file, link, failed } = prepared ?? (await linkFirst(files, options))
  if (file) observeFiles('selected', [file])
  const dead = new Set(failed)
  return {
    selected: link ? undefined : file,
    linked:
      file &&
      link &&
      linkedFile({ link, direct: file, skipped: failed.length }, options),
    rejectedFiles: failed.length ? failed.map(playbackFile) : undefined,
    left: (prepared?.considered ?? files).filter((c) => !dead.has(c)),
  }
}

/** What the answer says of what opened, whoever brings it. */
function openedFile(
  opened: OpenedRanked | Awaited<ReturnType<typeof openBeside>>,
  options: SourceOptions,
) {
  if ('link' in opened) return linkedFile(opened, options)
  if ('independent' in opened) {
    const { independent, skipped } = opened
    return { independent, next: independent.next, skipped }
  }
  return playedFile(opened, options)
}

function videoChecks(
  options: SourceOptions,
  ranking: Ranking,
  waysOf: Opening['waysOf'],
) {
  if (
    !options.capabilities?.skipUnplayable ||
    options.manual ||
    options.readyDebrid
  )
    return undefined
  return {
    plays: (file: Candidate) => playsHere(file, ranking),
    shows: (file: Candidate) => !lacksDecoder(file, options.capabilities),
    routes: (file: Candidate) => waysOf(file).now.map(({ client }) => client),
    held: (file: Candidate) =>
      viaDebrid(file) && waysOf(file).now[0]?.id !== undefined,
  }
}

/** Only a file the debrid opens is asked of it beside the device's peers, and only
 * one that is ready where nothing may be waited for. */
const isAskedFor = (
  first: Candidate,
  { readyDebrid, onlyReady }: SourceOptions,
  playsNow: (file: Candidate) => boolean,
) => !(readyDebrid && isDirect(first)) && (!onlyReady || playsNow(first))

/** What `work` opens, or a slow file that opens before it. */
async function openedFirst(
  opening: Opening,
  work: Promise<OpenedRanked | Advanced>,
): Promise<OpenedRanked | Advanced> {
  const { late, stalled } = opening
  const opened = await late
    .beside(work, (slow, it) => goesBefore(slow, it, opening))
    .catch((error: unknown) => inPlace(opening, error))
  if ('advance' in opened && opened.advance.slow)
    return inPlace(opening).catch(() => opened)
  if (!('client' in opened) || 'rejected' in opened) return opened
  // The slow one plays after all.
  stalled.delete(opened.selected)
  return playedNow(opened, stalled)
}

/** The file held back, once the time of hers is over; else what the request ends with. */
async function inPlace(
  opening: Opening,
  error?: unknown,
): Promise<OpenedRanked> {
  const { spare, stalled, options } = opening
  const why = reason(error)
  // The debrid downloads hers: it is waited for.
  const opened = why === 'preparing' ? undefined : await spare?.opens
  if (!spare || !opened) throw error
  if (why === 'file_restricted')
    options.failures?.set(playbackFile(spare.hers), why)
  else stalled.add(spare.hers)
  return playedNow(opened, stalled)
}

/** The file that plays, whoever brings it. */
function fileOf(opened: OpenedRanked) {
  if ('direct' in opened) return opened.direct
  return 'independent' in opened ? opened.independent : opened.selected
}

/** Whether a `slow` file still has its time once `it` is the answer: always when no
 * film is, and before one in a language further from hers, however soon that opened. A
 * stepped play that has another of hers to ask for goes on to it. */
function goesBefore(
  slow: Candidate,
  it: OpenedRanked | Advanced | undefined,
  opening: Opening,
) {
  if (!it) return true
  return 'advance' in it
    ? goesBeforeNext(slow, it.advance, opening)
    : goesBeforeOpened(slow, fileOf(it), opening)
}

function goesBeforeOpened(
  slow: Candidate,
  file: Candidate,
  { languages, episodeStart }: Opening,
) {
  // Nobody knows that a file which names no language is in hers.
  if (!isUnstated(slow) && !languages.mayReplace(slow, file)) return true
  const isSharper = slow.resolution === 2160 && file.resolution !== 2160
  return episodeStart !== undefined && isSharper
    ? episodeStart + SLOW_START_MS
    : false
}

function goesBeforeNext(
  slow: Candidate,
  { fileId, remaining }: Advanced['advance'],
  { languages, stalled, options, compatible }: Opening,
) {
  const left = compatible.filter(
    (file) =>
      playbackFile(file) !== fileId &&
      !stalled.has(file) &&
      !options.failures?.has(playbackFile(file)),
  )
  return (
    remaining === 0 || !left.some((file) => languages.mayReplace(slow, file))
  )
}

type RankedCandidates = Awaited<ReturnType<typeof rankedCandidates>>

/** How a play opens its `candidates`, with the search beside it. */
function openingOf(
  candidates: RankedCandidates,
  {
    clients,
    options,
    turn,
    lists,
  }: Pick<Opening, 'clients' | 'options' | 'turn' | 'lists'>,
): Opening {
  const { ranking, compatible, signal, ends, search } = candidates
  const { waysOf, playsNow } = candidates
  const late = lateFiles<Candidate, OpenedThrough>()
  // Cancel the remaining attempts once a slow file wins.
  const until = (end?: AbortSignal) =>
    end ? AbortSignal.any([end, late.over]) : late.over
  const alone: Opening = {
    late,
    compatible,
    clients,
    waysOf,
    signal: until(signal),
    ends,
    search,
    options: { ...options, signal: until(options.signal) },
    cachedOnly: clients.every((client) => client.cachedOnly),
    turn,
    stalled: new Set<Candidate>(),
    covers: pressedOn(options),
    lists,
    languages: new FileTrackChecks(
      compatible,
      options,
      search,
      videoChecks(options, ranking, waysOf),
    ),
  }
  if (options.preparationWidth) return alone
  return { ...alone, beside: besidePlay(alone, compatible, playsNow) }
}

function observeCandidates({ compatible, keys }: RankedCandidates) {
  observed('uncertain', compatible.filter(isUnclear).length)
  const inventories = keys.flatMap(({ held }) => (held ? [held] : []))
  if (inventories.length === 0) return
  const held = compatible.filter(({ hash }) =>
    inventories.some((inventory) => inventory.has(hash)),
  )
  observed('inventory', held.length)
}

function episodeOptions(
  media: Media,
  options: SourceOptions,
): SourceOptions | undefined {
  if (options.manual) return
  const mapping = episodeMapping(media)
  if (!mapping) return
  return {
    ...options,
    requestedAudio: mapping.original,
    verifyOriginal: true,
    avoidAudio: undefined,
    inspectsEpisode: options.expectedFile === undefined,
  }
}

async function resolveThrough(
  media: Media,
  clients: readonly DebridClient[],
  {
    options: requested,
    turn,
    lists,
  }: Pick<Opening, 'options' | 'turn' | 'lists'>,
  authorize: Authorize,
  from: readonly Addon[],
  done: AbortSignal,
) {
  const mapped = episodeOptions(media, requested)
  let options = mapped ?? requested
  const time = searchTime(options.signal, done)
  const search = unstatedSearch(
    options.ahead ? { ...options, play: undefined } : options,
  )
  let more: ReadMore | undefined
  let deferred: Awaited<ReturnType<typeof resolveCandidates>> | undefined
  let authorization: ReturnType<Authorize> | undefined
  const authorizePlay = () => (authorization ??= authorize())
  // A listing may look eligible until the file's actual tracks are read.
  // Every list spends the same search budget and none outlives this play.
  while (true) {
    const candidates = await rankedCandidates(
      media,
      clients,
      options,
      from,
      false,
      time,
      search,
      more,
    )
    // Pending inventories and addon replies share the same free slots. A
    // completed inventory updates its own keys without restarting discovery.
    let current = candidates
    const pending = new Map<Promise<void>, RankedCandidates>()
    function watch(batch: RankedCandidates) {
      for (const read of batch.inventory) pending.set(read, batch)
    }
    watch(current)
    let incoming: Promise<RankedCandidates> | undefined
    const refill = async (work: AbortSignal) => {
      if (!incoming && current.waiting && current.resume)
        incoming = current.resume('refill').then((list) => {
          work.throwIfAborted()
          return rankedCandidates(
            media,
            clients,
            options,
            from,
            false,
            time,
            search,
            async () => list,
          )
        })
      if (!incoming && !pending.size) return undefined
      const update = await Promise.race([
        ...Array.from(pending, ([read, batch]) =>
          read.then(() => ({ read, batch })),
        ),
        ...(incoming
          ? [incoming.then((batch) => ({ read: undefined, batch }))]
          : []),
      ])
      work.throwIfAborted()
      if (update.read) {
        pending.delete(update.read)
        return {
          ...update.batch,
          waiting: current.waiting,
          resume: current.resume,
        }
      }
      incoming = undefined
      current = update.batch
      watch(current)
      return current
    }
    try {
      const result = await resolveCandidates(
        media,
        clients,
        { options, turn, lists },
        authorizePlay,
        candidates,
        refill,
      )
      // A completed catalog can still have a cold episode numbering. The
      // player stops on an exhausted advance, so finish this authorized
      // search before reporting the refusal.
      if (
        !options.preparationWidth ||
        !current.resume ||
        current.waiting ||
        !('advance' in result) ||
        result.advance.reason === 'preparing'
      )
        return result
      deferred = result
      more = current.resume
      time.signal.throwIfAborted()
    } catch (error) {
      more = candidates.resume
      if (!more && deferred && reason(error) === 'no_source') {
        time.signal.throwIfAborted()
        return deferred
      }
      if (
        !more ||
        options.manual ||
        options.expectedFile ||
        reason(error) !== 'no_source'
      )
        throw error
      time.signal.throwIfAborted()
    }
    // Another numbering can repeat the same file. Only exclude attempts
    // that actually failed, both from opening and the player's count.
    if (candidates.consumed.size)
      options = {
        ...options,
        blocked: new Set([...(options.blocked ?? []), ...candidates.consumed]),
      }
  }
}

/** Whether the time an episode has to start counts for this request: she asked for
 * it to play, and for no file or quality of it. */
const countsStart = ({ episode }: Media, options: SourceOptions) =>
  episode !== undefined &&
  !options.manual &&
  !options.pickedFile &&
  !picksQuality(options) &&
  !options.ahead &&
  !options.readyDebrid &&
  !options.preparingOnly

/** When the play of the episode began, over all its requests. */
function episodeStartOf(
  { play, startupMs = 0 }: SourceOptions,
  { ends }: Opening,
) {
  const start: { at?: number } = episodeStarts.of(play) ?? {}
  start.at ??= ends - SEARCH_MS - Math.min(startupMs, SLOW_START_MS)
  return start.at
}

const INVENTORY_READS = 2

/** Keep at most two inventory reads per service (#2499). Links can share
 * an origin but an independent origin wins a tie at the same height. */
function nextPreparation(
  routes: Map<Candidate, string[]>,
  reserveHD?: () => boolean,
) {
  return (
    waiting: Candidate[],
    active: Candidate[],
    canWaitForRefill: boolean,
  ) => {
    const busy = active.flatMap((file) => routes.get(file)!)
    const room = (file: Candidate) =>
      isDirect(file) ||
      routes
        .get(file)!
        .every(
          (route) =>
            busy.filter((one) => one === route).length < INVENTORY_READS,
        )
    const free = (file: Candidate) =>
      routes.get(file)!.every((route) => !busy.includes(route))
    const height = Math.min(
      1080,
      Math.max(...active.concat(waiting).map((file) => file.resolution ?? 0)),
    )
    const available = waiting.filter(
      (file) => (file.resolution ?? 0) >= height && room(file),
    )
    // A failed HD probe can leave only a lower resolution in this queue
    // while an inventory lookup can still promote an HD file.
    if (height < 1080 && canWaitForRefill && reserveHD?.()) return undefined
    const first = available[0]
    if (!first || !active.length) return first
    return (
      available.find(
        (file) => file.resolution === first.resolution && free(file),
      ) ?? first
    )
  }
}

/** Ranking may assume English for an unnamed release. Only a listing
 * that names the language or the file's tracks can establish original audio. */
const statedOrHeard = (file: Candidate) =>
  file.heard ?? (file.assumedAudio ? [] : file.audio)

async function prepareLink(
  file: Candidate,
  options: SourceOptions,
  signal: AbortSignal,
) {
  const { link } = await linkFirst([file], { ...options, signal })
  signal.throwIfAborted()
  if (!link) return null
  // Each probe sees just one link. Other preparations may still supply a
  // picture the device can decode, even when this isolated probe succeeded.
  if (lacksDecoder(withTrackCodecs(file, link.tracks), options.capabilities)) {
    console.info('Finder resolver preparation no decoder')
    return null
  }
  const audio = link.tracks
    ? heardIn(link.tracks)
    : (linkAudio(file) ?? (isUnclear(file) ? [] : statedOrHeard(file)))
  if (speaksAny(audio, askedLanguages(options) ?? [])) return link
  console.info('Finder resolver preparation unproven dialogue')
  return null
}

function directRoute(file: Candidate) {
  return [new URL(file.direct!.url).origin]
}

// A peer skips the HTTP probe, so the listing or known tracks must
// establish original audio and the device must support the picture.
function readyPeer(file: Candidate, languages: readonly string[]) {
  return !file.unshown && speaksAny(statedOrHeard(file), languages)
}

function independentPeer(file: Candidate, options: SourceOptions) {
  return (
    file.route === 'torrent' && readyPeer(file, askedLanguages(options) ?? [])
  )
}

async function prepareLinks(
  files: readonly Candidate[],
  options: SourceOptions,
  width: PreparationWidth,
  refill?: (signal: AbortSignal) => Promise<Candidate[] | undefined>,
) {
  const routes = new Map<Candidate, string[]>()
  const seen = new Set<string>()
  const languages = askedLanguages(options) ?? []
  function eligible(batch: readonly Candidate[]) {
    return batch.filter((file) => {
      const id = playbackFile(file)
      if (seen.has(id)) return false
      if (!isDirect(file) && !readyPeer(file, languages)) return false
      seen.add(id)
      routes.set(file, isDirect(file) ? directRoute(file) : [])
      return true
    })
  }
  async function additional(work: AbortSignal) {
    const more = await refill?.(work)
    if (!more) return undefined
    return eligible(more)
  }
  const { candidate, result, failed } = await rankedRecovery(
    eligible(files),
    searchTime(options.signal).signal,
    async (file, work) => {
      // The caller already checked device support and playback constraints.
      // A matching peer needs no HTTP probe or provider download.
      if (!isDirect(file)) return { link: undefined }
      const link = await prepareLink(file, options, work)
      return link && { link }
    },
    'ready',
    {
      width,
      next: nextPreparation(routes),
      observe: options.onPreparation,
      refill: refill ? additional : undefined,
    },
  )
  return {
    file: candidate,
    link: result?.link,
    failed,
    considered: [...routes.keys()],
  }
}

/** Only confirmed inventory entries need a provider. A peer route is
 * already authorized by ranking and needs no provider download. */
function preparedRoutes({ compatible, waysOf, options }: Opening) {
  const routes = new Map<Candidate, string[]>()
  for (const file of compatible) {
    if (file.direct) routes.set(file, directRoute(file))
    else if (independentPeer(file, options)) routes.set(file, [])
    else if (viaDebrid(file)) {
      const services = waysOf(file)
        .now.filter((way) => way.id)
        .map(({ client }) => client.service)
      if (services.length) routes.set(file, [...new Set(services)])
    }
  }
  return routes
}

/** Several preparations can fall through to the same late service. Count
 * actual reads, releasing the slot before waiting for the opening turn. */
function inventoryReader() {
  const active = new Map<string, Set<Promise<void>>>()
  return async (
    client: DebridClient,
    file: Candidate,
    id: string | undefined,
    signal: AbortSignal,
  ) => {
    const reads = active.get(client.service) ?? new Set<Promise<void>>()
    active.set(client.service, reads)
    while (reads.size >= INVENTORY_READS) await Promise.race(reads)
    signal.throwIfAborted()
    const done = Promise.withResolvers<void>()
    reads.add(done.promise)
    try {
      observeCandidate(file, 'attempted')
      return await inspectHeld(client, file, id, signal)
    } finally {
      reads.delete(done.promise)
      done.resolve()
    }
  }
}

async function prepareHeld(
  file: Candidate,
  opening: Opening,
  signal: AbortSignal,
  attempted: Set<string>,
  turn: OpeningTurn,
  read: ReturnType<typeof inventoryReader>,
) {
  const { now, later } = opening.waysOf(file)
  const heldOnly = (ways: readonly Way[]) => ways.filter((way) => way.id)
  const { way, got } = await throughWays(
    {
      now: heldOnly(now),
      later: async () => {
        signal.throwIfAborted()
        // Another copy can use the slot while this one waits for an account.
        const more = await turn.leaveSlot(later)
        signal.throwIfAborted()
        return heldOnly(more)
      },
    },
    signal,
    ({ client, id }) =>
      opening.turn.through(client.account, () =>
        throughPreparation(opening, client, file, async () => {
          const ready = await read(client, file, id, signal)
          signal.throwIfAborted()
          if (!ready?.link) throw noSource()
          await turn.acquire()
          signal.throwIfAborted()
          const held = await heldForPlay(ready, id)
          signal.throwIfAborted()
          if (!held) throw noSource()
          return openReady(client, signal, held, attempted)
        }),
      ),
    // Release before waiting for later keys or reading another service.
    // A successful opening keeps its turn through track verification.
    turn.release,
  )
  signal.throwIfAborted()
  return readied(file, way.client, got, { ...opening, signal }, signal)
}

async function prepareFromIntent(
  media: Media,
  opening: Opening,
  width: PreparationWidth,
  candidates: RankedCandidates,
) {
  const { options, signal } = opening
  const routes = preparedRoutes(opening)
  const batches = new Map<Candidate, Opening>()
  const seen = new Set([...routes.keys()].map(playbackFile))
  const listed = new Set(candidates.allowed.map(playbackFile))
  const eligible = new Set(candidates.compatible.map(playbackFile))
  type Offer = { file: Candidate; batch: Opening }
  const unprepared = new Map<string, Offer>()
  let activeFallback: Offer | undefined
  // Keep the first rank of each file across cumulative replies. A later
  // inventory can promote a queued file to a prepared route.
  function enqueue(batch: Opening) {
    for (const file of batch.compatible) {
      const id = playbackFile(file)
      if (!eligible.has(id)) {
        eligible.add(id)
        candidates.compatible.push(file)
      }
      if (!seen.has(id) && !unprepared.has(id))
        unprepared.set(id, { file, batch })
    }
  }
  enqueue(opening)
  const inventories = [...candidates.inventory]
  let silence: Promise<void> | undefined
  /** An account that did not answer yet may have the file ready: none is made to
   * add it before that, for as long as an account may say nothing. */
  async function heardAccounts({ file, batch }: Offer, work: AbortSignal) {
    if (width === 1 || opening.clients.length === 1 || !viaDebrid(file)) return
    const { promise, resolve } = Promise.withResolvers<void>()
    const isHeld = () =>
      batch.waysOf(file).now.some(({ id }) => id !== undefined)
    if (isHeld()) return
    silence ??= new Promise((end) => {
      const timer = setTimeout(end, SILENCE_MS)
      timer.unref?.()
    })
    for (const read of inventories)
      void read.then(() => {
        if (isHeld()) resolve()
      })
    work.addEventListener('abort', () => resolve(), { once: true })
    await Promise.race([promise, silence, Promise.all(inventories)])
    work.throwIfAborted()
  }
  let latestResume = candidates.resume
  async function refill(work: AbortSignal) {
    // A failed inventory refresh cannot invalidate a probe already in flight.
    const more = await opening.refill?.(work).catch((error: unknown) => {
      work.throwIfAborted()
      console.warn('Finder resolver preparation discovery', reason(error))
      return undefined
    })
    if (!more) return undefined
    work.throwIfAborted()
    candidates.waiting = more.waiting
    for (const file of more.allowed) {
      const id = playbackFile(file)
      if (listed.has(id)) continue
      listed.add(id)
      candidates.allowed.push(file)
    }
    inventories.push(...more.inventory)
    const batch = openingOf(more, opening)
    const fresh: Candidate[] = []
    for (const [file, route] of preparedRoutes(batch)) {
      const id = playbackFile(file)
      if (seen.has(id)) continue
      seen.add(id)
      unprepared.delete(id)
      routes.set(file, route)
      batches.set(file, batch)
      fresh.push(file)
    }
    enqueue(batch)
    latestResume = more.resume
    if (activeFallback) candidates.resume = latestResume
    return fresh
  }
  const read = inventoryReader()
  const attempted = new Set(options.links)
  let restricted = false
  const rejected = new Set<string>()
  let fallbackError: unknown
  let deferred: Advanced | undefined
  let downloading: Candidate | undefined
  // Start the sequential fallback only after all prepared routes fail.
  // The fallback occupies a slot but never awaits the inventory turn.
  // A confirmed entry can open beside it without a second add.
  function fallback() {
    // A confirmed download stops further adds. Only direct probes and confirmed
    // inventory entries may still replace it.
    if (downloading) return undefined
    const next = unprepared.values().next().value
    if (!next) return undefined
    // A step can advance after a single refusal. Consume only its file.
    activeFallback = next
    const id = playbackFile(next.file)
    unprepared.delete(id)
    seen.add(id)
    candidates.resume = latestResume
    routes.set(next.file, [])
    return next.file
  }
  async function openRest({ file, batch }: Offer, work: AbortSignal) {
    await heardAccounts({ file, batch }, work)
    const active = {
      ...batch,
      signal: work,
      options: { ...options, signal: work },
    }
    const opened = await openInLanguage(media, active, [file])
    if ('advance' in opened) return opened
    if (
      'independent' in opened &&
      !readyPeer(opened.independent, askedLanguages(options) ?? [])
    )
      throw new Tried(rejected.size + 1, false)
    if (
      'selected' in opened &&
      (!batch.languages.serves(opened.selected) || wrongEpisode(media, opened))
    )
      throw new Tried(rejected.size + 1, false)
    return opened
  }
  async function prepare(
    file: Candidate,
    work: AbortSignal,
    turn: OpeningTurn,
  ): Promise<OpenedRanked | null> {
    if (file === activeFallback?.file) {
      try {
        const opened = await openRest(activeFallback, work)
        if ('advance' in opened) {
          // Even the final listing can still have a probe in flight.
          // Only return the advance after every preparation has failed.
          if (opened.advance.reason === 'preparing') downloading = file
          deferred = opened
          return null
        }
        return opened
      } catch (error) {
        work.throwIfAborted()
        if (!fileFailed(error)) throw error
        if (reason(error) === 'preparing') downloading = file
        fallbackError = error
        return null
      }
    }
    if (isDirect(file)) {
      const link = await prepareLink(file, options, work)
      return link && { direct: file, link, rejected, skipped: 0 }
    }
    if (file.route === 'torrent')
      return { independent: file, rejected, skipped: 0 }
    try {
      const batch = batches.get(file) ?? opening
      const opened = await timed('debrid-open', () =>
        prepareHeld(file, batch, work, attempted, turn, read),
      )
      work.throwIfAborted()
      const result = { ...opened, rejected, skipped: 0 }
      if (
        !opened.url ||
        !batch.languages.serves(file) ||
        wrongEpisode(media, result)
      ) {
        console.info('Finder resolver preparation unverified file')
        return null
      }
      return result
    } catch (error) {
      work.throwIfAborted()
      if (!(error instanceof ReconsiderFile) && !fileFailed(error)) throw error
      const why =
        error instanceof ReconsiderFile
          ? 'no_source'
          : candidateFailure(error, file, rejected, 'no_source')
      if (why === 'file_restricted') restricted = true
      console.info('Finder resolver preparation', why)
      options.failures?.set(playbackFile(file), why)
      return null
    }
  }
  const { result, failed } = await rankedRecovery(
    [...routes.keys()],
    signal,
    prepare,
    'ready',
    {
      width,
      next: nextPreparation(
        routes,
        () =>
          width > 1 &&
          Array.from(unprepared.values()).some(
            ({ file }) => viaDebrid(file) && (file.resolution ?? 0) >= 1080,
          ),
      ),
      preference: {
        preferred: (file) => (file.resolution ?? 0) >= 1080,
        deadline: candidates.deadline,
      },
      observe: options.onPreparation,
      refill,
      fallback,
      awaitMore: () =>
        width > 1 &&
        activeFallback !== undefined &&
        (candidates.waiting > 0 ||
          (downloading !== undefined && unprepared.size > 0)),
      // After the final addon, an outstanding inventory can still promote
      // a queued file. With no such lookup, refill returns immediately.
      idleTimeoutMs: () =>
        candidates.waiting
          ? undefined
          : Math.min(SILENCE_MS, opening.ends - Date.now()),
    },
  )
  if (result && candidates.deadline.aborted) options.signal?.throwIfAborted()
  else signal.throwIfAborted()
  for (const file of failed) {
    if (file === downloading) continue
    const id = playbackFile(file)
    rejected.add(id)
    if (!result) candidates.consumed.add(id)
  }
  if (result) {
    return {
      ...result,
      skipped: result.skipped + rejected.size,
      rejected: new Set([...result.rejected, ...rejected]),
    }
  }
  if (deferred) return deferred
  if (fallbackError) throw fallbackError
  throw new Tried(rejected.size, restricted)
}

/** What the play opens, from the `first` of its candidates on; the search beside it
 * and the player hear how that ended. */
function openCandidates(
  media: Media,
  first: Candidate,
  opening: Opening,
  candidates: RankedCandidates,
  options: SourceOptions,
) {
  const { compatible } = candidates
  const { beside } = opening
  return openedFirst(
    opening,
    options.readyDebrid
      ? openBeside(opening, first)
      : options.preparationWidth
        ? prepareFromIntent(
            media,
            opening,
            options.preparationWidth,
            candidates,
          )
        : openInLanguage(media, opening, compatible),
  )
    .catch((error: unknown) => {
      // Who asked is gone, and nobody waits for the search.
      if (options.signal?.aborted) beside?.doneBy(opening.search)
      else beside?.unanswered()
      if (fileFailed(error)) tellStalled(opening, options)
      throw error
    })
    .finally(() => {
      beside?.leftBy(opening.search)
      candidates.keepNumbers()
      tellFailed(opening, compatible)
    })
}

async function resolveCandidates(
  media: Media,
  clients: readonly DebridClient[],
  { options, turn, lists }: Pick<Opening, 'options' | 'turn' | 'lists'>,
  authorize: Authorize,
  candidates: RankedCandidates,
  refill: Opening['refill'],
) {
  const { compatible, signal, playsNow } = candidates
  observeCandidates(candidates)
  observeFiles('eligible', compatible)
  const [first] = compatible
  const asked = first && isAskedFor(first, options, playsNow)
  candidates.evaluate(asked)
  if (!first || !asked) return fail('no_source')
  signal.throwIfAborted()
  const denied = await authorize()
  if (denied) return denied
  signal.throwIfAborted()
  options.resume?.weigh(new Set(compatible.map(playbackFile)))
  const opening = openingOf(candidates, { clients, options, turn, lists })
  opening.refill = refill
  if (countsStart(media, options))
    opening.episodeStart = episodeStartOf(options, opening)
  const opened = await openCandidates(
    media,
    first,
    opening,
    candidates,
    options,
  )
  return answerWith(media, opened, opening, candidates, options)
}

/** The answer of a play that ended with `opened`: the file, or which one the player
 * asks for next. */
function answerWith(
  media: Media,
  opened: OpenedRanked | Advanced,
  opening: Opening,
  candidates: RankedCandidates,
  options: SourceOptions,
) {
  const { allowed, waiting } = candidates
  const { beside } = opening
  const advanced = 'advance' in opened ? opened.advance.fileId : undefined
  tellStalled(opening, options, advanced)
  if ('advance' in opened) {
    beside?.answered(undefined)
    return { advance: advancing(opened.advance, waiting), choices: allowed }
  }
  if (options.expectedFile && wrongEpisode(media, opened)) {
    beside?.answered(undefined)
    return fail('no_source')
  }
  return resolvedFile(opened, opening, candidates, options)
}

/** A listed position alone can alias the first file of a season pack. */
function wrongEpisode(media: Media, opened: OpenedRanked) {
  if (media.episode === undefined || !('selected' in opened)) return false
  const actual = opened.episodeIdentity
  const alternate = verifiedAlternate(media, opened.selected)
  const { season, episode } = alternate ?? media
  const expected = [season, episode].join(':')
  const listed = episodeIdentity(opened.selected.filename)
  return (
    contradictsEpisode(listed, expected) ||
    !verifiedEpisode(actual, expected, Boolean(alternate))
  )
}

function contradictsEpisode(
  identity: ReturnType<typeof episodeIdentity>,
  expected: string,
) {
  return (
    identity.kind === 'conflicting' ||
    (identity.kind === 'identified' && identity.code !== expected)
  )
}

function verifiedEpisode(
  actual: ReadyFile['episodeIdentity'],
  expected: string,
  alternate: boolean,
) {
  if (!actual) return false
  if (actual.kind === 'absent') return alternate
  return !contradictsEpisode(actual, expected)
}

// Only mapped listings require chooseFile to match the physical file exactly.
function verifiedAlternate(media: Media, selected: Candidate) {
  if (!selected.exactFilename || !selected.filename) return
  const mapping = episodeMapping(media)
  if (mapping && mappedRelease(mapping, selected, media.catalogEpisode))
    return mapping.provider
}

function resolvedFile(
  opened: OpenedRanked,
  opening: Opening,
  { allowed, compatible, search, waiting }: RankedCandidates,
  options: SourceOptions,
) {
  const { beside } = opening
  if ('url' in opened) observed('opened')
  observeFiles('selected', [fileOf(opened)])
  playerGot(options.playing, search.play)
  const left = whatIsLeft(
    opened.rejected,
    opening,
    compatible,
    allowed,
    waiting,
  )
  /** Addons still answer: the list grows (#3239). */
  const about = { ...left, more: waiting > 0 || undefined }
  const file = openedFile(opened, options)
  options.resume?.opened('fileId' in file ? file.fileId : undefined)
  return {
    ...file,
    ...about,
    learned: goesOn(opened, beside, opening),
  }
}

/** What the answer tells the search beside the play: it ends once the file that
 * plays is known to have her language, and begins once that one is found to lack
 * it, or to have a picture the device does not show. Answers what to do with the tracks that are read after the answer. */
function goesOn(
  opened: OpenedRanked | Awaited<ReturnType<typeof openBeside>>,
  beside: SideSearch | undefined,
  { languages, search }: Opening,
) {
  if (!beside) return undefined
  if (!('url' in opened)) {
    const file = 'direct' in opened ? opened.direct : opened.independent
    beside.answered(playbackFile(file))
    return undefined
  }
  const { selected, client } = opened
  beside.answered(playbackFile(selected))
  if (languages.serves(selected)) beside.servedTo(search)
  return (tracks: FileTracks) => {
    const verdict = languages.verdict(selected, { tracks, client })
    if (verdict === 'proven') beside.servedTo(search)
    // The player leaves the file for the same: no language, or no picture.
    else if (verdict === 'lacks' || verdict === 'unshown') beside.start()
  }
}
function resolutionDiagnostic(error: unknown) {
  if (error instanceof Tried) {
    observed('tried', error.tried)
    if (error.left) observed('exhausted')
  }
  const failure = error instanceof DebridFailure ? error : undefined
  return {
    diagnostic: failure?.diagnostic,
    upstreamCode: failure?.upstreamCode,
    upstreamStatus: failure?.upstreamStatus,
    tried: error instanceof Tried ? error.tried : undefined,
    left: error instanceof Tried ? error.left : undefined,
  }
}

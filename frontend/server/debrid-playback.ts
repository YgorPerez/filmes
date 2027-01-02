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
import { heldFiles, lastHeightFirst } from './last-height'
import {
  rankedRecovery,
  type PreparationSample,
  type PreparationWidth,
} from './ranked-recovery'
import { Latecomers, raceOffers, type Offer } from './preparation-race'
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
import {
  GRACE_MS,
  asRanked,
  heldByKeys,
  keysAsTheyAnswer,
  type PlayKey,
} from './held-files'
import {
  KeyFailed,
  throughClient,
  throughPool,
  throughWays,
  type Way,
  type Ways,
} from './key-pool'
import {
  aborted,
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
import { sourceNumbers } from './source-numbers'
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
/** What is left of it when an addon that still says nothing keeps no download from
 * beginning (#3454): the service has to say that it took the file. */
const LAST_CALL_MS = 2000
// Only an elapsed duration crosses devices. playOf scopes the clock to the
// household, attendees, title and play across stepped responses.
const episodeStarts = playMemory<{ at?: number }>(() => ({}))
/** The time of one request, from now. */
const searchLimit = () => ({
  deadline: AbortSignal.timeout(SEARCH_MS),
  ends: Date.now() + SEARCH_MS,
})

/** The time of one search, within what is left of the request's. `release`: when a
 * file below 1080p stops waiting for a better one. The rest is for it to open. */
function searchTime(
  cancelled?: AbortSignal,
  done?: AbortSignal,
  { deadline, ends } = searchLimit(),
) {
  const left = Math.max(0, ends - Date.now())
  const signal = cancelled ? AbortSignal.any([deadline, cancelled]) : deadline
  return {
    deadline,
    signal,
    ends,
    release: AbortSignal.timeout(Math.max(0, left - SILENCE_MS)),
    /** When a file that no account is known to have waits no more for the accounts
     * and the addons: one of them may have what is ready. */
    adds: AbortSignal.timeout(Math.min(left, SILENCE_MS)),
    /** The same for one that the service would have to download, and the addons: they
     * may bring one that it has cached. */
    fetches: AbortSignal.timeout(Math.max(0, left - LAST_CALL_MS)),
    inventory: done ? AbortSignal.any([signal, done]) : signal,
    done,
    /** Ends what only informs the play, once it has its answer. */
    over: new AbortController(),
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
  /** Files below the height a play starts at that this request opened apart. What
   * was read of one takes it ahead of no better file. */
  reserved?: ReadonlySet<string>
  /** The accounts that took no file of this request: the others still may. */
  addless?: ReadonlyMap<DebridClient, unknown>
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
/** `until` ends the wait of who asked, and of nobody else. */
type ReadMore = (purpose?: 'refill', until?: AbortSignal) => Promise<Discovery>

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
  release: AbortSignal = AbortSignal.timeout(SEARCH_MS - SILENCE_MS),
) {
  // Continuations still carry from: 0 but share the first list’s numbers.
  const numbers = sourceNumbers(
    options.play,
    !remaining && !whole && begins(media, options),
  )
  const { blocked, preferredFile, expectedFile, manual } = options
  // Nobody picked the last height: a lower one is enough, and a higher one is not
  // waited for (#6242).
  const limit = Number(
    options.resolution ?? options.lastHeight ?? media.quality ?? Infinity,
  )
  const early = mayStartEarly(options, whole)
  /** Prepares whatever is there, and hears the rest meanwhile. */
  const progressive = early && preparesAll(options)
  /** Keeps a lower file for when no better one may come. A play that goes back to a
   * file she picked waits for it, and holds nothing back. */
  const leaves = early && !manual && !expectedFile && !options.pickedFile
  const reserves = leaves && passesDownloads(options)
  const usable = usableListing(media, options, numbers)
  const opensAt = Math.min(leastHeight(options), limit)
  const opensAlone = ({ resolution = 0 }: Stream) => resolution >= opensAt
  // A play that goes back to a file she picked looks for the last height until
  // every addon answered.
  const asked = options.pickedFile
    ? { ...options, resolution: options.resolution ?? options.lastHeight }
    : options
  function opensNow(streams: Stream[], late: boolean) {
    if (progressive || (release.aborted && leaves)) return usable(streams)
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
    return (
      files.some(
        (c) =>
          compatibleTorrent(c, media, asked) &&
          (expectedFile !== undefined ||
            (manual ? numbers.sent(c) : good(c, options, limit))),
      ) ||
      // A language that the ranking assumed is read in the file itself.
      (late && leaves && usable(streams.filter(opensAlone)))
    )
  }
  // The reserve opens what is lower while the play waits for a better one.
  const enough = (streams: Stream[], late: boolean) =>
    opensNow(streams, late) ||
    (late && reserves && !remaining && usable(streams))
  const minimum = leaves && !progressive ? opensAt : 0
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
        minimum ? release : undefined,
      ))
    return minimum ? atOpeningHeight(list, minimum, usable, release) : list
  })
  found.useListing?.()
  const { remaining: alternate } = found
  const next = options.pickedFile ? undefined : found.next
  // A probe may use a numbering already in flight. Only recovery from a
  // failed offer starts the cold alternative. Both share the next snapshot.
  let snapshot: Promise<Discovery> | undefined
  let resumed: Promise<Discovery> | undefined
  const continuation = next ?? alternate
  const resume: ReadMore | undefined =
    continuation &&
    ((purpose, until) => {
      if (!next || !alternate)
        return until && next ? next(until) : (resumed ??= continuation())
      if (purpose === 'refill' && !found.racing) {
        const answer = until ? next(until) : (snapshot ??= next())
        return answer.then((list) => ({ ...list, remaining: alternate }))
      }
      snapshot ??= next()
      return (resumed ??= raceListings(snapshot, alternate(), usable))
    })
  return {
    resume,
    /** Nothing lower opens while a better one may come. */
    minimum: next && !release.aborted ? minimum : 0,
    /** It came only for the reserve: nothing of it opens before a later one. */
    isReserve:
      reserves && !remaining && !!next && !opensNow(found.streams, true),
    /** The height a file starts at without waiting for a better one. */
    opensAt,
    streams: numbers.files(found.streams),
    waiting: found.waiting + (early && found.racing ? 1 : 0),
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
        ...(preparesAll(options) && { opensAt: list.opensAt }),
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
/** The file is left as it was: its service would download it, and something that is
 * ready may still play (#3454). */
class TooEarly extends Failure {
  constructor() {
    super('no_source')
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
  /** The files that did not open, for the next list to leave out. */
  consumed?: Set<string>
  /** The files that were asked for with no account known to have them: one that says
   * so later has them ready. */
  unheld?: Set<string>
  /** The same for the ones that turned out to lack the language asked for. */
  lacking?: Set<string>
  /** Whether the file waits in reserve while a better one may come. */
  waits?: (file: Candidate) => boolean
  /** Whether it would be added, or downloaded when `fetches`, while somebody may
   * still have what is ready. */
  isEarly?: (file: Candidate, fetches?: boolean) => boolean
  /** Hears of an account that took no file. Whether one that was not `asked` may
   * still take it. */
  takesNone?: (failed: KeyFailed, asked: readonly Way[]) => boolean
  /** Those of `consumed` that a service downloads: none of them was refused. */
  coming?: Set<string>
  /** Told once a service accepted a download. */
  downloads?: () => void
  /** Told of each file that begins to open; what it answers, once it ended. Not for
   * one that the reserve opens. */
  takes?: (file: string) => 'opening' | ((isOpen: boolean) => void)
  /** Gets each answer with a file in another language, and which one it is. */
  others?: WeakMap<object, string>
  episodeStart?: number
  /** The height that a play starts at. */
  opensAt: number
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
  /** Whether something ready, or a list that still comes, has its turn after
   * `selected`. */
  goesOn?: (selected?: Candidate, isComing?: boolean) => boolean
  /** A service already downloads a file for the play: none is added to it, but to
   * see whether it is ready. */
  readyOnly?: boolean
  /** The files that were added to see that. */
  looks?: Looks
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
    isLate,
  }: {
    ahead: Ahead | undefined
    readyOnly?: true
    pressed?: boolean
    lists?: ListTime
    /** Whether others have their turn by now: the service downloads one of those. */
    isLate?: () => boolean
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
  if (isLate?.()) throw noSource()
  return addAndOpen(client, selected, signal, attempted, {
    inventoryOnly,
    patient,
    fetches,
    readyOnly,
    pressed,
    lists,
  }).catch((error: unknown) => {
    if (error instanceof DebridFailure) ofAdds.add(error)
    throw error
  })
}

/** What an account answered to an add: what it has may still be read. */
const ofAdds = new WeakSet<DebridFailure>()
const isOfAdd = ({ failure }: KeyFailed) =>
  failure instanceof DebridFailure && ofAdds.has(failure)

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
  if (error instanceof ReconsiderFile || error instanceof TooEarly) return error
  // One that is in no cache took none of the time to read, where a service says so
  // (#4864): Real-Debrid adds each to the account to know.
  const isUncached =
    notReady(error) &&
    !isPreparing(error) &&
    opening.waysOf(selected).now.every(({ client }) => client.checksCache)
  if (!isUncached) opening.languages.unopened(selected)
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
  {
    options,
    languages,
    waits: isHeld,
  }: Pick<Opening, 'options' | 'languages' | 'waits'>,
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
    !isHeld?.(other) &&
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

/** The share of a file that the account has and that others come after: the silence
 * that says a service is down, or half of what is left when that is less (#6242).
 * One that is added has the half. */
function shareOfHeld({ ends, goesOn }: Opening, { id }: Way) {
  if (!goesOn) return undefined
  if (id === undefined) return Math.max(0, ends - Date.now()) / 2
  return Math.min(SILENCE_MS, Math.max(0, ends - Date.now()) / 2)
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
                ? shareOfHeld(opening, one)
                : Math.max(
                    0,
                    opening.episodeStart + EPISODE_IDLE_MS - Date.now(),
                  ),
            isWaiting: () =>
              opening.goesOn !== undefined &&
              opening.lists.reading(client.account),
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
              (otherKey() ||
                givesWay(selected, rest(), opening, answered) ||
                // Beside a download, the play goes back to it.
                (opening.goesOn !== undefined && opening.readyOnly) ||
                opening.goesOn?.(selected) === true),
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
    .filter((file) => !stalled.has(file) && !languages.leftOut(file))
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
  // It was read already, and opened again beside the others.
  if (languages.leftOut(selected)) throw languages.leavesOut(selected)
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
  // No way to the file plays what this play leaves out, however late it is.
  if (opening.languages.leftOut(selected))
    throw opening.languages.leavesOut(selected)
  const ended = opening.takes?.(playbackFile(selected))
  // The reserve opens it already: what was read goes on there.
  if (ended === 'opening') throw new DebridFailure('file_stalled')
  const isHeld = through.ways.now.some(({ id }) => id !== undefined)
  if (viaDebrid(selected)) {
    opening.unheld?.[isHeld ? 'delete' : 'add'](playbackFile(selected))
    if (opening.readyOnly && !isHeld) opening.looks?.took(selected)
  }
  let isOpen = false
  try {
    const opened =
      opening.languages.opened(selected) ??
      // Check before yielding: holdBack registers this very promise on return.
      (opening.spare?.tried.has(selected)
        ? await heldAlready(selected, opening)
        : undefined) ??
      (await searched(selected, opening).catch((error: unknown) => {
        throw orLeftUnread(error, selected, opening, undefined)
      })) ??
      (await openAnew(selected, through, opening, open))
    isOpen = true
    return opened
  } catch (error) {
    if (opening.languages.leftOut(selected))
      opening.lacking?.add(playbackFile(selected))
    comesLater(error, selected, opening)
    // Another account, not asked yet, may still take the file.
    const isLeft =
      error instanceof KeyFailed &&
      isOfAdd(error) &&
      opening.takesNone?.(error, through.ways.now) === true
    if (error instanceof ReconsiderFile) error.file = selected
    else if (!isLeft && !(error instanceof TooEarly))
      opening.consumed?.add(playbackFile(selected))
    throw error
  } finally {
    ended?.(isOpen)
  }
}

/** The service downloads the file: the play hears of it, however late. One that is
 * only not ready was not refused either. */
function comesLater(error: unknown, selected: Candidate, opening: Opening) {
  if (opening.readyOnly && opening.looks && notReady(error))
    opening.coming?.add(playbackFile(selected))
  if (!isPreparing(error)) return
  opening.coming?.add(playbackFile(selected))
  if (!opening.readyOnly) opening.downloads?.()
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
            opens: opening.turn
              .through(client.account, async () =>
                readied(selected, client, await opens, opening, work),
              )
              .catch((error: unknown) => {
                comesLater(error, selected, opening)
                throw error
              }),
          }),
      },
      opening,
      (way, signal) => {
        // Every download begins here, whatever brought the play to the file: none once
        // another one plays.
        const isNew = way.fetches && !way.going
        if (isNew && opening.isEarly?.(selected, true)) throw new TooEarly()
        if (isNew && opening.isEarly) signal.throwIfAborted()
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

/** The files that a play asks about, over all its lists, once a service downloads one:
 * a service that tells no cache says so only of what it is asked to add (#4669). */
class Looks {
  readonly #asked = new Set<string>()
  #left = MORE_CHECKS
  took(file: Candidate) {
    const id = playbackFile(file)
    if (this.#asked.has(id)) return
    this.#asked.add(id)
    this.#left--
  }
  /** Whether nobody asked about it yet, and one more may be. */
  has(file: Candidate) {
    return this.left > 0 && !this.#asked.has(playbackFile(file))
  }
  /** The play waited for the download before: it looked already. */
  end() {
    this.#left = 0
  }
  get left() {
    return Math.max(0, this.#left)
  }
}

/** Whether only an add tells if the file is ready. */
function isUntold(file: Candidate, { now: [way] }: Pick<Ways, 'now'>) {
  return (
    way !== undefined &&
    way.id === undefined &&
    !way.fetches &&
    !way.inventoryOnly &&
    !way.client.checksCache &&
    viaDebrid(file) &&
    !isUnstated(file)
  )
}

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
  const { looks } = opening
  let checks = first ? (looks?.left ?? MORE_CHECKS) : 0
  for (const file of rest) {
    if (opening.signal.aborted) break
    const id = heldInstead(selected, file, opening)
    if (id === 'none') continue
    const readyOnly = id === undefined
    if (readyOnly && (looks?.has(file) === false || checks-- <= 0)) continue
    if (readyOnly) looks?.took(file)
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
    ? await readyInstead(selected, rest, opening, {
        attempted,
        first: !waited,
      })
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

/** Whether the time of a stepped play ended while its service asked for fewer
 * requests. That says nothing of the files that are left (#6242). */
const cutWhileAsked = (error: unknown, opening: Opening) =>
  opening.options.step === true &&
  error instanceof KeyFailed &&
  error.failure instanceof DebridFailure &&
  error.failure.kind === 'account_limited' &&
  outOfTime(opening)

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
  const left = rest.filter(mayFollow(selected, opening, true))
  const isCut = cutWhileAsked(error, opening) && left.length > 0
  if (isCut) opening.stalled.add(selected)
  if (!isCut && !keepStalled(error, selected, opening)) return undefined
  if (rest.some(mayFollow(selected, opening)) && !outOfTime(opening))
    return 'next' as const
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
  // A play that goes on by itself has what is left open in its turn.
  if (!left.length || opening.goesOn?.())
    throw new Tried(opening.stalled.size, false)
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
  // A play that looks for what is ready asks for no download once its time is over.
  const there =
    fetched && !opening.goesOn && (await openAlone(opening, fetched, attempted))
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

/** A file left for its language says which one it is, and which failed before it. */
function leftForLanguage(
  error: unknown,
  selected: Candidate,
  failed: readonly Candidate[],
  rejected: ReadonlySet<string>,
) {
  if (!(error instanceof ReconsiderFile)) return
  error.file = selected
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
    if (skipped && (opening.isEarly?.(selected) || opening.waits?.(selected)))
      throw new Tried(skipped, false)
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
            ...(opening.readyOnly && { readyOnly: true }),
            ...(opening.goesOn && {
              isLate: () => opening.stalled.has(selected),
            }),
          }),
      )
      return { ...opened, skipped, rejected }
    } catch (error) {
      if (error instanceof TooEarly) throw new Tried(skipped, false)
      leftForLanguage(error, selected, candidates.slice(0, skipped), rejected)
      const slow = passOver(error, selected, rest, opening, { attempted, all })
      if (slow === 'next') continue
      if (slow) return slow
      failure = candidateFailure(error, selected, rejected, failure)
      if (waited && failure === 'preparing') opening.looks?.end()
      // What is ready plays meanwhile, from this list or from the next one.
      if (
        failure === 'preparing' &&
        !forPeers(error, selected, options) &&
        opening.goesOn?.(selected, true)
      )
        return options.step
          ? advanceFile(selected, failure, attempted, 0)
          : noneOpened(failure, skipped + 1)
      const { fetching, other } = await whileFetching(
        error,
        selected,
        rest,
        opening,
        { attempted, waited },
      ).catch((given: unknown) => {
        leftForLanguage(given, selected, candidates.slice(0, skipped), rejected)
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
  if (options.step || !stalled.size || opening.goesOn?.())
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
      { ...options, debrid, keys: clients.map((client) => asRanked(client)) },
      from,
      deadline,
      whole,
      more,
      time.release,
    )
  const listing = read(remaining)
  const waitsForHigh = passesDownloads(options)
  let others = async () => {}
  let nextAccount: () => Promise<unknown> | undefined = () => undefined
  let hasFile: (file: Candidate) => boolean = () => true
  function arrange(streams: Stream[], keys: readonly PlayKey[], list: List) {
    const ranking = { ...options, debrid, keys }
    const losses = new Map<Stream, Loss>()
    const ranked = rank(streams, { ...ranking, rankLosses: losses })
    const files = list.choices(reservedLast(ranked, options, list))
    const allowed = files.filter((file) => {
      if (!options.blocked?.has(playbackFile(file))) return true
      losses.set(file, 'blocked')
      return false
    })
    const matching = allowed.filter((file) => {
      const loss = incompatibility(file, media, options)
      if (loss) losses.set(file, loss)
      return !loss
    })
    const compatible = lastHeightFirst(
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
        going: true as const,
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
    /** Those of `some` that may open now: a lower one waits while a better one may
     * come (#6242). */
    function leadsOf(some: readonly Candidate[]) {
      const waits = list.minimum || (waitsForHigh && nextAccount())
      if (!waits || time.release.aborted) return [...some]
      if (list.isReserve) return []
      const isReady = (file: Candidate) =>
        isDirect(file) ||
        keys.some(({ held, cached }) =>
          [held, cached].some((files) => files?.has(file.hash)),
        )
      // Her own file goes at any height.
      const high = some.filter(
        (file) =>
          (file.resolution ?? 0) >= list.opensAt ||
          playbackFile(file) === options.preferredFile,
      )
      // Only a link ended the wait for the list: one whose language was assumed
      // gives way to it, and to what still comes.
      const isNamed = (file: Candidate) => file.heard || !file.ambiguousAudio
      const links = high.filter(isDirect)
      if (
        links.length &&
        askedLanguages(options) !== undefined &&
        !high.some((file) => !isDirect(file) && isNamed(file))
      )
        return links
      // An account that did not answer may hold what the others would download.
      const ready = high.filter(isReady)
      return keys.every(({ held }) => held) || !ready.length ? high : ready
    }
    const { waiting } = list
    return {
      ranking,
      evaluate(asked: boolean | undefined) {
        observeEvaluation(losses, compatible, asked)
      },
      files,
      allowed,
      compatible,
      leads: leadsOf(compatible),
      leadsOf,
      opensAt: list.opensAt,
      keys,
      signal,
      ends: time.ends,
      deadline,
      resume: list.resume,
      /** The next answer of an account that said nothing yet. */
      account: nextAccount,
      /** What this list tried. It is not asked for again in the next one. */
      consumed: new Set<string>(),
      search,
      waysOf,
      playsNow,
      waiting,
      /** A refused file goes to the end of the play's next list (#5011), and so
       * does one whose tracks, read meanwhile, say that the device cannot show
       * it (#5014): the files keep the numbers they were sent with. */
      keepNumbers: (always = false) => {
        if (
          always ||
          mayLackDecoder(options.capabilities) ||
          files.some((file) => keys.some((key) => key.refuses?.(file)))
        )
          list.keep(files, true)
      },
    }
  }
  const isPeer = (s: Stream) =>
    !isDirect(s) && options.independent?.(s) === true
  // A file is prepared as soon as it is known, and the rest is heard meanwhile.
  if (mayStartEarly(options, whole) && preparesAll(options)) {
    const asked = keysAsTheyAnswer(clients, {
      signal: time.inventory,
      cancelled: time.done ?? options.signal,
      listing,
    })
    const list = await listing
    signal.throwIfAborted()
    let { streams } = list
    let counting = streams.some(isPeer)
    const counted = withLiveSeeds(streams, isPeer).then((live) => {
      streams = live
      counting = false
    })
    const again = () => {
      const now = arrange(streams, asked.keys, list)
      list.keep(now.files, true)
      return now
    }
    return {
      ...again(),
      /** The same list, with what is known now. */
      again,
      accounts: streams.every(isDirect) ? [] : asked.pending,
      counted: counting ? counted : undefined,
      isCounted: () => !counting,
    }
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
        addless: options.addless,
        release: time.release,
        more: (list) => (list.minimum ? list.resume?.() : undefined),
      },
      (list, known) => {
        const { leads, compatible } = arrange(list.streams, known, list)
        const readyAs = (file: Candidate | undefined) => {
          if (!file) return undefined
          if (isDirect(file)) return { file: playbackFile(file) }
          if (!viaDebrid(file)) return undefined
          const [way] = debridWays(file, { ...options, debrid }, known)
          return way?.cached?.has(file.hash)
            ? { file: playbackFile(file), client: way.client }
            : undefined
        }
        const lead = readyAs(leads[0])
        return lead ?? (list.minimum ? readyAs(compatible[0]) : undefined)
      },
    ),
  )
  signal.throwIfAborted()
  const { list, keys } = holdings
  /** One that only the reserve opens was not sent: what comes later still goes
   * before its files. */
  const sends = ({ leads }: { leads: readonly Candidate[] }) =>
    !waitsForHigh || leads.length > 0
  others = holdings.others
  nextAccount = holdings.next
  if (options.lastHeight !== undefined)
    hasFile = await heldFiles<Candidate>(
      (holds) => {
        hasFile = holds
        arrange(list.streams, keys, list)
      },
      (file, until) =>
        entryHasFile(
          keys,
          file,
          AbortSignal.any([signal, time.over.signal, until]),
        ),
    )
  const holds = ({ hash }: Stream) => keys.some(({ held }) => held?.has(hash))
  // Seeds only matter for what the device plays as a torrent, and never for
  // what the debrid already holds (#2814).
  const counting = withLiveSeeds(list.streams, (s) => isPeer(s) && !holds(s))
  if (mayStartEarly(options, whole) && !holdings.isOld) {
    const now = arrange(list.streams, keys, list)
    // Counts only order the peers: a file that may start does not wait for them.
    if (leadsAnyway(now.leads, holds, options, now.playsNow)) {
      list.keep(now.files, true)
      return now
    }
  }
  const counted = arrange(await counting, keys, list)
  const [lead] = counted.leads
  // A play that goes back to a file she picked waits for every addon.
  if (
    options.pickedFile &&
    !options.everyAddon &&
    waitForAddons(list.waiting, options, lead, counted.playsNow)
  )
    return rankedCandidates(
      media,
      clients,
      { ...options, everyAddon: true },
      from,
      whole,
      time,
      search,
    )
  if (
    list.resume &&
    (holdings.isOld ||
      (!waitsForHigh &&
        waitForAddons(list.waiting, options, lead, counted.playsNow)))
  ) {
    const next: Promise<typeof counted> = rankedCandidates(
      media,
      clients,
      options,
      from,
      whole,
      time,
      search,
      list.resume,
    )
    const waited = holdings.isOld ? undefined : time.adds
    return unlessSooner(next, nextAccount, waited, () => {
      const now = arrange(list.streams, keys, list)
      const [first] = now.leads
      const isReady = first && isReadyIn(now, first) && now.playsNow(first)
      if (!isReady && !waited?.aborted) return undefined
      if (sends(now)) list.keep(now.files, true)
      return now
    })
  }
  if (sends(counted)) list.keep(counted.files, list.waiting > 0)
  return counted
}
type List = Awaited<ReturnType<typeof numberedList>>

/** The files that the reserve opened after every one at the height a play starts
 * at, which it may not have read yet. */
function reservedLast<S extends Stream>(
  ranked: S[],
  { reserved }: SourceOptions,
  list: { opensAt: number },
) {
  const isLow = (file: S) =>
    reserved?.has(playbackFile(file)) && !isHighIn(list, file)
  const end = ranked.findLastIndex((file) => isHighIn(list, file)) + 1
  const first = ranked.slice(0, end)
  return first.some(isLow)
    ? [
        ...first.filter((file) => !isLow(file)),
        ...first.filter(isLow),
        ...ranked.slice(end),
      ]
    : ranked
}

/** The `next` list, unless an account that answers meanwhile has a file of this
 * one `ready`, or the time to wait for it is over (#6242). */
async function unlessSooner<A extends object>(
  next: Promise<A>,
  nextAccount: () => Promise<unknown> | undefined,
  waited: AbortSignal | undefined,
  ready: () => A | undefined,
): Promise<A> {
  const ended = next.then(
    () => true,
    () => true,
  )
  const over = waited && aborted(waited).then(() => false)
  for (;;) {
    const more = nextAccount()
    const isEnded = await Promise.race([
      ended,
      ...(more ? [more.then(() => false)] : []),
      ...(over ? [over] : []),
    ])
    const now = isEnded ? undefined : ready()
    if (now) return now
    if (isEnded || waited?.aborted) return next
  }
}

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
 * which kind. Of a file that nobody names, no turn could be told from the next:
 * the search ends. */
function stuckAt(
  error: ReconsiderFile<Candidate>,
  { beside, search }: Opening,
  seen: Set<string>,
) {
  if (!error.file) {
    console.error('Finder resolver list goes round', error.message)
    throw new Tried(seen.size, false)
  }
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
  /** With the ones that wait for a better file, and may still play in the place of
   * one that the service would have to download. */
  all: Candidate[] = compatible,
): Promise<OpenedRanked | Advanced> {
  const leads = new Set(compatible)
  const failed = new Set<Candidate>()
  const rejected = new Set<string>()
  const progress = new Set<string>()
  for (;;) {
    const left = opening.languages.arrange(
      all.filter(
        (c) =>
          !failed.has(c) &&
          !opening.stalled.has(c) &&
          !notReadyBeside(opening.beside, c) &&
          !(opening.options.step && failedBeside(opening.beside, c)),
      ),
    )
    const files = left.filter((file) => leads.has(file))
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
      const opened = await openRanked(media, opening, files, left)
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
  all: Candidate[],
): Promise<OpenedRanked | Advanced> {
  const first = compatible[0]!
  if (isDirect(first)) return openAfterLinks(media, opening, compatible, all)
  if (!viaDebrid(first))
    return { independent: first, skipped: 0, rejected: new Set<string>() }
  const link = compatible.findIndex(isDirect)
  if (link < 0) return openWithDebrid(media, opening, compatible, all)
  const files = compatible.slice(0, link)
  try {
    const opened = await openWithDebrid(media, opening, files, all)
    return 'independent' in opened && opened.independent
      ? await linkBeforePeers(opened, opening, compatible)
      : opened
  } catch (error) {
    if (!fileFailed(error)) throw error
    // What is ready comes next, whatever its place.
    if (reason(error) === 'preparing' && opening.goesOn?.()) throw error
    if (opening.waits?.(compatible[link]!)) throw error
    return openRanked(
      media,
      opening,
      compatible.slice(link),
      all.filter((file) => !files.includes(file)),
    )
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
  all: Candidate[],
): Promise<OpenedRanked | Advanced> {
  const { file, link, failed, behind } = await linkFirst(compatible, {
    ...opening.options,
    enough: opening.search.enough,
  })
  for (const dead of failed) opening.consumed?.add(playbackFile(dead))
  if (!file) throw new Tried(failed.length, false)
  const rejected = new Set(failed.map(playbackFile))
  const skipped = failed.length
  if (link) return { link, direct: file, skipped, rejected }
  if (skipped && opening.isEarly?.(file)) throw new Tried(skipped, false)
  const rest = [...compatible.slice(compatible.indexOf(file)), ...behind]
  const opened = await openRanked(
    media,
    opening,
    rest,
    all.filter((other) => !failed.includes(other)),
  )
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

/** Whether the play prepares its files side by side. One that only takes what is
 * ready opens in the order of the list. */
const preparesAll = (options: SourceOptions) =>
  preparationOptions(options).preparationWidth !== undefined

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
    options.onlyReady ||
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
  // The accounts share the time of the request.
  const limit = searchLimit()
  const played = await throughPool(
    clientsOf(access),
    options.signal,
    (clients, leave) => {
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
        { done: done.signal, limit },
        leave,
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
  more: MoreFiles = { opensAt: 0, more: () => undefined },
) {
  observeFiles('eligible', files)
  options = preparationOptions(options)
  const prepared = options.preparationWidth
    ? await prepareLinks(files, options, options.preparationWidth, more)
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
    .beside(
      work,
      (slow, it) => goesBefore(slow, it, opening),
      // One in another language ends nothing: those in hers go on.
      (it) =>
        (!it ||
          'advance' in it ||
          opening.languages.speaksAnother(fileOf(it))) &&
        opening.goesOn?.() === true,
    )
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
  { languages, episodeStart, opensAt }: Opening,
) {
  // Nobody knows that a file which names no language is in hers.
  if (!isUnstated(slow) && !languages.mayReplace(slow, file)) return true
  if (languages.speaksAnother(slow) && languages.speaksHers(file)) return false
  const isSharper = slow.resolution === 2160 && file.resolution !== 2160
  // One in her language, of the height that a play starts at, waits for no 4K (#6240).
  const isEnough = isHighIn({ opensAt }, file) && languages.speaksHers(file)
  return episodeStart !== undefined && isSharper && !isEnough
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
/** What each list of a play gets from it. */
type ListOpening = Pick<Opening, 'options' | 'turn' | 'lists'> &
  Partial<
    Pick<
      Opening,
      | 'readyOnly'
      | 'looks'
      | 'late'
      | 'stalled'
      | 'goesOn'
      | 'lacking'
      | 'coming'
      | 'downloads'
      | 'unheld'
      | 'takesNone'
      | 'waits'
      | 'isEarly'
      | 'takes'
      | 'others'
    >
  >

/** How a play opens its `candidates`, with the search beside it. */
function openingOf(
  candidates: RankedCandidates,
  {
    clients,
    options,
    turn,
    lists,
    ...play
  }: ListOpening & Pick<Opening, 'clients'>,
): Opening {
  const { ranking, compatible, signal, ends, search } = candidates
  const { waysOf, playsNow } = candidates
  const late = play.late ?? lateFiles<Candidate, OpenedThrough>()
  // Cancel the remaining attempts once a slow file wins.
  const until = (end?: AbortSignal) =>
    end ? AbortSignal.any([end, late.over]) : late.over
  const alone: Opening = {
    late,
    opensAt: candidates.opensAt,
    compatible,
    clients,
    waysOf,
    signal: until(signal),
    ends,
    search,
    options: { ...options, signal: until(options.signal) },
    cachedOnly: clients.every((client) => client.cachedOnly),
    readyOnly: play.readyOnly,
    looks: play.looks,
    goesOn: play.goesOn,
    lacking: play.lacking,
    coming: play.coming,
    downloads: play.downloads,
    unheld: play.unheld,
    takesNone: play.takesNone,
    waits: play.waits,
    isEarly: play.isEarly,
    takes: play.takes,
    others: play.others,
    turn,
    stalled: play.stalled ?? new Set<Candidate>(),
    covers: pressedOn(options),
    lists,
    languages: new FileTrackChecks(
      compatible,
      options,
      search,
      videoChecks(options, ranking, waysOf),
      (file) => viaDebrid(file) && mustFetch(waysOf(file)),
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
  play: Pick<Opening, 'options' | 'turn' | 'lists'>,
  authorize: Authorize,
  from: readonly Addon[],
  { done, limit }: { done: AbortSignal; limit: ReturnType<typeof searchLimit> },
  leave: (failed: KeyFailed) => void,
) {
  let options = episodeOptions(media, play.options) ?? play.options
  const time = searchTime(options.signal, done, limit)
  const search = unstatedSearch(
    options.ahead ? { ...options, play: undefined } : options,
  )
  let more: ReadMore | undefined
  let next: RankedCandidates | undefined
  /** The latest list that had something to open. */
  let opened: RankedCandidates | undefined
  /** The latest list, which may have nothing to open yet. */
  let heard: RankedCandidates | undefined
  /** The lists that only had what waits for the addons. The other numbering of an
   * episode has none of their files. */
  const waiting: RankedCandidates[] = []
  /** Nothing that may come is left: only a download is. */
  let isQuiet = false
  /** What the play answers if no list after this one plays either. */
  let last: Unopened | undefined
  /** The links that go on beside a file that turned out to be ready. */
  let links: Promise<Resolved> | undefined
  const rejected = new Set<string>()
  const serial = passesDownloads(options)
  /** The slow files go on beside every list that comes after theirs. */
  const late = lateFiles<Candidate, OpenedThrough>()
  const stalled = new Set<Candidate>()
  const lacking = new Set<string>()
  const coming = new Set<string>()
  /** A service downloads one of the files: that is never answered as an error. */
  let isDownloading = false
  const looks = new Looks()
  const downloads = () => void (isDownloading = true)
  /** The accounts that took no file: what they have is still read. */
  const addless = new Map<DebridClient, KeyFailed>()
  /** Whether an account that was not `asked` may still take the file. */
  const takesNone = (failed: KeyFailed, asked: readonly Way[]) => {
    addless.set(failed.client, failed)
    return clients.some(
      (client) =>
        !addless.has(client) && !asked.some((way) => way.client === client),
    )
  }
  /** The answers with a file in another language, and which one it is. */
  const others = new WeakMap<object, string>()
  /** The first of them, which the order put first: it plays once nothing in hers may open any more. */
  let other: Resolved | undefined
  /** Whether the answer waits, for its file is in another language (#2703). Whoever
   * opened it asks here before it plays. */
  function setsAside(answer: Resolved) {
    const file = others.get(answer)
    if (file === undefined) return false
    lacking.add(file)
    other ??= answer
    return true
  }
  /** Whether the file may still play before one in another language: not one that the
   * search for her language did not come to before its end (#4864). */
  const mayBeHers = (file: Candidate) =>
    isAsked(file, options) &&
    !(other && new FileTrackChecks([file], options, search).missed(file))
  const languageOf = (file: Candidate) =>
    new FileTrackChecks([file], options, search)
  const isAnother = (file: Candidate) => languageOf(file).speaksAnother(file)
  const isHers = (file: Candidate) => languageOf(file).speaksHers(file)
  /** Whether `slow`, which is higher, has its turn before `file`: one known to be in
   * another language holds none that is known to be in hers (#6242). */
  const holds = (slow: Candidate, file: Candidate) =>
    !isAnother(slow) || !isHers(file)
  /** Whether `file`, which opened and nobody could tell, is no better than hers. */
  const isNoBetter = (file: Candidate, than: Candidate) =>
    !holds(file, than) ||
    (search.unread.has(playbackFile(file)) && !isHers(file) && isHers(than))
  /** The files of a list that need no download and that the play may still open. The
   * turn of a file and the start of a download both ask here (#6242). */
  const readyLeft = (list: RankedCandidates) => {
    const tried = triedOf(list)
    return list.compatible.filter(
      (file) =>
        !tried.has(playbackFile(file)) &&
        isReadyIn(list, file) &&
        mayBeHers(file) &&
        !new FileTrackChecks(
          [file],
          options,
          search,
          undefined,
          () => viaDebrid(file) && mustFetch(list.waysOf(file)),
        ).tooLate(file),
    )
  }
  /** Whether one that is ready is known to be in hers, below the height a play starts
   * at: a reserve that began for less would only take the place of another. */
  const hasHersBelow = (list: RankedCandidates) =>
    readyLeft(list).some((file) => !isHighIn(list, file) && isHers(file))
  /** What is ready was set aside for a file that only waits to be downloaded: it goes
   * alone. Not one that was read and has not her language: it is the last (#2703). */
  let isReadyAlone = false
  const isHeard = (file: Candidate) =>
    !isDirect(file) &&
    (search.unread.has(playbackFile(file)) || tracksByFile([file]).has(file))
  /** A list with what is ready before the files that wait to be downloaded: they hold
   * no turn. */
  const readyFirst = (list: RankedCandidates) => {
    const waits = (file: Candidate) =>
      viaDebrid(file) && mustFetch(list.waysOf(file))
    const [lead] = list.leads
    if (!lead || !(waits(lead) || isReadyAlone)) return list
    const ready = list.leadsOf(readyLeft(list))
    if (!ready.some((file) => isHighIn(list, file) || !reserve?.opened))
      return list
    const rest = isReadyAlone ? [] : list.compatible.filter(waits)
    const compatible = [
      ...list.compatible.filter((file) => !waits(file)),
      ...rest,
    ]
    return { ...list, compatible, leads: list.leadsOf(compatible) }
  }
  /** Nothing is added while a service downloads, nor once no account takes it. */
  const addsNone = () =>
    isDownloading ||
    last?.why === 'preparing' ||
    clients.every((client) => addless.has(client))
  let authorization: ReturnType<Authorize> | undefined
  const authorizePlay = () => (authorization ??= authorize())
  /** The list that is being read, which the play and its reserve both hear. */
  let reading:
    | {
        more: ReadMore
        options: SourceOptions
        list: Promise<RankedCandidates>
      }
    | undefined
  const ranked = (more?: ReadMore) => {
    if (!serial || !more) return rankList(more)
    if (reading?.more !== more || reading.options !== options)
      reading = { more, options, list: rankList(more) }
    return reading.list
  }
  const rankList = async (list?: ReadMore) => {
    const found = await rankedCandidates(
      media,
      clients,
      serial ? { ...options, reserved: reserve?.tried, addless } : options,
      from,
      false,
      time,
      search,
      list,
    )
    if (!serial) return found
    // An account that took no file is asked only for what it has.
    const waysOf = (file: Candidate): Ways => {
      const ways = found.waysOf(file)
      const isMissing = reserve?.missing.has(playbackFile(file))
      const now = ways.now
        .map((way) => (isMissing ? { ...way, id: undefined } : way))
        .filter(({ client, id }) => id !== undefined || !addless.has(client))
        // It opens what it has, and is not asked to add it again.
        .map((way) =>
          addless.has(way.client) && way.id !== ''
            ? { ...way, inventoryOnly: true }
            : way,
        )
      return { ...ways, now }
    }
    return { ...found, waysOf }
  }
  /** Whether the first file would be added to an account while another one, or an
   * addon, may still have what is ready. */
  const isEarly = (
    list: RankedCandidates,
    lead = list.leads[0],
    hasMore = more !== undefined,
    fetches = lead && mustFetch(list.waysOf(lead)),
  ) => {
    // Once a service downloads, one is added only to see whether it is ready.
    if (!lead || !viaDebrid(lead) || addsNone()) return false
    if (!fetches && isReadyIn(list, lead)) return false
    // Nothing is downloaded while what is ready may still play.
    if (fetches) {
      if (reserve?.opened || other) return true
      if (readyLeft(list).length) return true
      const isOpening = reserve?.isOpening || late.pending()
      if (!isQuiet && (hasMore || isOpening)) return !time.fetches.aborted
    }
    return (hasMore || list.account() !== undefined) && !time.adds.aborted
  }
  /** What the play tried of a list, or still tries apart from it. */
  const triedOf = ({ consumed }: RankedCandidates) =>
    new Set([
      ...consumed,
      ...lacking,
      ...[...stalled].map(playbackFile),
      ...(options.blocked ?? []),
      ...(options.passed ?? []),
    ])
  /** What may open now of a list that came. Nothing below the height a play starts
   * at does while a better file still opens: the reserve has those (#6240). */
  function openable(list: RankedCandidates, fetches = !reserve?.isOpening) {
    if (reserve?.isFull) return undefined
    const tried = triedOf(list)
    for (const file of list.compatible)
      if (reserve?.isLate(list, file)) tried.delete(playbackFile(file))
      // One in another language is enough.
      else if (other && !mayBeHers(file)) tried.add(playbackFile(file))
    const left = withoutTried(list, tried)
    const open = left && addsNone() ? readyOf(left, options, looks) : left
    if (!open) return undefined
    const all = readyFirst(open)
    const leads = all.leads.filter(
      (file) => isHighIn(list, file) || !opensBetter(file),
    )
    const [lead] = leads
    if (!lead) return undefined
    // The first file of a list goes when no service said that it must download it.
    const isFresh = !list.compatible.some((file) =>
      tried.has(playbackFile(file)),
    )
    if (isEarly(all, lead) && !(isFresh && list.playsNow(lead)))
      return undefined
    // Nothing is downloaded while the reserve opens what is ready.
    if (!fetches && !list.playsNow(lead)) return undefined
    return { ...all, leads }
  }
  /** A slow one at the height a play starts at, which an account has: one that is
   * being added may not come, and holds nothing that is ready. */
  const isBetter = (slow: Candidate) =>
    isHighIn(heard!, slow) && !reserve?.unheld.has(playbackFile(slow))
  /** Whether one of those, or of the reserve, goes before the lower `file`. */
  const opensBetter = (file: Candidate) =>
    late.has((slow) => isBetter(slow) && holds(slow, file)) ||
    reserve?.opensHigh((slow) => holds(slow, file)) === true
  const opensHigh = (list: RankedCandidates) =>
    openable(list)?.leads.some((file) => isHighIn(list, file))
  /** The rounds that tried a file again. */
  let repeats = 0
  /** The slow file that opened, which is heard once. */
  let isLateHeard = false
  const opensLate = () => (isLateHeard ? undefined : late.first())
  /** The list with only the slow file that opened, once one did. */
  function latest(list: RankedCandidates) {
    const file = opensLate()
    isLateHeard ||= file !== undefined
    return file && { ...list, compatible: [file], leads: [file] }
  }
  /** Whether an account that is silent may still raise what is left of a list. */
  function awaited(list: RankedCandidates) {
    const tried = triedOf(list)
    const isLeft = list.compatible.some(
      (file) => viaDebrid(file) && !tried.has(playbackFile(file)),
    )
    return isLeft ? list.account() : undefined
  }
  /** The one place where a play waits: for a list, a slow file, an account, or a
   * moment after which more may open. Each of them is heard once, and a round of
   * the play either opens something or comes here. None when nothing may come. */
  async function nextTurn(): Promise<
    { list: RankedCandidates } | { plays: Resolved } | undefined
  > {
    const before = heard
    if (!serial || !before) return { list: await ranked(more) }
    const isFetching = addsNone()
    const list =
      more &&
      ranked(more).then(
        (list) => ({ list }),
        (error: unknown) => {
          if (isFetching && !options.signal?.aborted) return 'over' as const
          throw error
        },
      )
    // A slow file may play before it comes.
    if (list) list.catch(() => undefined)
    // What an addon just brought still has a moment to be told ready.
    const released =
      isFetching &&
      aborted(time.release).then(async () => {
        await aborted(AbortSignal.timeout(GRACE_MS))
        isReleased = true
        return 'released' as const
      })
    let isReleased = false
    const linksEnd = () => {
      links = undefined
      return 'more' as const
    }
    reserve?.waits(true)
    for (;;) {
      // It may have opened before anyone waited for it.
      if (opensLate()) return { list: before }
      // The reserve read the next one while the play was busy.
      const newest = reserve?.newest
      if (newest && newest !== before && opensHigh(newest))
        return { list: newest }
      if (openable(before)) return { list: before }
      // What waited in an earlier one may open now, while the next is heard.
      const earlier = waiting.find((one) => openable(one))
      if (earlier) return { list: { ...earlier, resume: before.resume } }
      const account = awaited(before)
      const slow = late.next()
      const isComing = !isReleased && (list || account)
      const isHeld = reserve?.opensHigh() || openable(before, true)
      if (!isComing && !slow && !links && !isHeld) {
        // Nothing else comes: what had to wait for it has its turn.
        isQuiet = true
        const list = [before, ...waiting].find((one) => openable(one, true))
        if (!list || !reserve?.isOpening)
          return list && { list: { ...list, resume: undefined } }
      }
      const more = () => 'more' as const
      const events = [
        list,
        !isReleased && released,
        aborted(time.signal).then(() => 'over' as const),
        reserve?.plays.promise.then((plays) => ({ plays })),
        slow?.then(more),
        reserve?.next.then(more),
        links?.then(
          (answer) => ('advance' in answer ? linksEnd() : { plays: answer }),
          linksEnd,
        ),
        account?.then(more),
        !time.adds.aborted && aborted(time.adds).then(more),
        !time.fetches.aborted && aborted(time.fetches).then(more),
        !time.release.aborted && aborted(time.release).then(more),
      ]
      const came = await Promise.race(events.filter((one) => !!one))
      if (opensLate()) return { list: before }
      if (came === 'over') return undefined
      if (typeof came === 'object') return came
    }
  }
  const branches = new Branches()
  const reserve = serial
    ? new Reserve(
        time,
        mayBeHers,
        ranked,
        openLow,
        // The play reads the whole list of the account before it adds there.
        ({ client }) => !addsNone() && !play.lists.reading(client.account),
        () => late.count(),
        setsAside,
        // What the play passed over stays so: its account said nothing in time.
        (list, file) =>
          addsNone() &&
          looks.has(file) &&
          !triedOf(list).has(playbackFile(file)) &&
          isUntold(file, list.waysOf(file)),
        { isHers, holds, isNoBetter },
      )
    : undefined
  /** Opens one of the lower files of `list`, apart from what goes on. */
  function openLow(list: RankedCandidates, low: Candidate, adds: boolean) {
    const given = {
      ...list,
      compatible: [low],
      leads: [low],
      consumed: new Set<string>(),
      // Else only what an account has: nothing is added for it.
      ...(!adds && {
        waysOf: (file: Candidate): Ways => ({
          now: list
            .waysOf(file)
            .now.filter(
              (way) => way.id !== undefined || isUntold(file, { now: [way] }),
            )
            // One in the cache of the service costs no download.
            .map((way) => ({ ...way, inventoryOnly: !!way.id })),
          later: async () => [],
        }),
      }),
    }
    const unspoken = new Set<string>()
    const { work } = branches.run(
      given,
      { ...options, step: undefined },
      (given, options) =>
        resolveCandidates(
          media,
          clients,
          {
            ...play,
            options,
            ...(adds
              ? {
                  downloads,
                  coming,
                  takesNone,
                  isEarly: (file: Candidate, fetches?: boolean) =>
                    isEarly(list, file, undefined, fetches),
                }
              : { readyOnly: true as const, looks }),
            lacking: unspoken,
            others,
            late: lateFiles(1),
          },
          authorizePlay,
          given,
          hearLater(given, ranked, leave),
        ),
    )
    return { work, failed: given.consumed, unspoken }
  }
  /** What a list ended with. While a service downloads and no ready file is left,
   * the play waits for that one rather than ask for the others. */
  const sayOf = ({ answer, why }: Unopened) => {
    const given = answer()
    const tried = new Set([...(opened?.consumed ?? []), ...lacking])
    const left = opened && withoutTried(opened, tried)
    const isLeft = left && readyOf(left, options, looks).compatible.length > 0
    if (isDownloading && why !== 'preparing' && !isLeft) fail('preparing')
    return given
  }
  /** What the play answers with. A file of the reserve goes by the number that it
   * has in the latest list. */
  function won(answer: Resolved) {
    branches.won(answer)
    const file = reserve?.fileOf(answer) ?? others.get(answer)
    const list = reserve?.newest
    if (!file || !list || !('next' in answer)) return answer
    list.keepNumbers(true)
    const same = list.files.find((one) => playbackFile(one) === file)
    return { ...answer, next: same?.next ?? answer.next }
  }
  /** What plays once nothing better is left: one below the height, else one in
   * another language. */
  const leftOver = async () =>
    (await reserve?.last()) ?? (other && withRejected(other))
  /** The answer, with what did not open in the lists before its own. */
  function withRejected(played: Resolved) {
    if (!rejected.size || !('rejectedFiles' in played)) return played
    const all = new Set([...rejected, ...(played.rejectedFiles ?? [])])
    return { ...played, rejectedFiles: [...all] }
  }
  const answer = async (end: Unopened) =>
    won((!end.goesOn && (await leftOver())) || sayOf(end))
  /** What the play answers once nothing else may open. */
  async function finish() {
    const low = await leftOver()
    if (low) return won(low)
    // The time ended before they answered: nothing says that they do not play.
    const isSilent = stalled.size > 0 && !rejected.size
    const isOpen = more !== undefined || late.pending() || isSilent
    if (!last || (isOpen && !addsNone() && !last.advanced))
      time.signal.throwIfAborted()
    return last ? sayOf(last) : fail('no_source')
  }
  try {
    // A listing may look eligible until the file's actual tracks are read.
    // Every list spends the same search budget and none outlives this play.
    while (true) {
      const fetching = addsNone()
      const turn = next
        ? { list: next }
        : await nextTurn().finally(() => reserve?.waits(false))
      if (!turn) return await finish()
      if ('plays' in turn) return won(turn.plays)
      const found = turn.list
      // One of another numbering has none of what is left of the one before.
      if (heard && heard !== found && !waiting.includes(heard))
        waiting.unshift(heard)
      heard = found
      reserve?.hears(found)
      const later = hearLater(found, ranked, leave)
      more = later.resume
      // What opened apart from the play is what it answers with.
      const candidates = serial
        ? (next ?? latest(found) ?? openable(found))
        : found
      next = undefined
      if (!candidates) continue
      // Nothing better is left to open: no file opens twice.
      const mayBring = more !== undefined && !time.release.aborted
      const higher = candidates.leads.filter(
        (file) => isHighIn(found, file) && (mayBring || found.playsNow(file)),
      )
      const isLow = !higher.length
      /** All that is higher is known to be in another language, which holds none in
       * hers. */
      const isHersLeft = () =>
        higher.every(isAnother) &&
        !late.has((slow) => isBetter(slow) && !isAnother(slow)) &&
        !reserve?.opensHigh((file) => !isAnother(file))
      // An HD that a later list brought still goes first.
      if (reserve?.opened && (isLow || (reserve.opensHers && isHersLeft())))
        return won((await reserve.last()) ?? reserve.opened)
      const [lead] = candidates.leads
      if (lead && !isAsked(lead, options)) reserve?.begins()
      opened = candidates
      const { consumed } = candidates
      const refusing = addless.size
      const tries = () =>
        consumed.size + stalled.size + lacking.size + addless.size
      const before = tries()
      /** Those whose download had to wait: they keep their turn. */
      const early = new Set<string>()
      /** Another file may still play in the place of one that is slow, or that
       * `isComing`: only one that is ready, since a service downloads already. */
      const leavesOthers = (selected: Candidate, isComing = false) => {
        if (later.resume !== undefined) return true
        const tried = triedOf(found).add(playbackFile(selected))
        const left = withoutTried(found, tried)
        // What may be ready is looked at first, in the list that has the download.
        const seen = isComing ? undefined : looks
        const ready = left ? readyOf(left, options, seen).compatible : []
        // One in another language is not added in the place of hers.
        return (
          ready.length > 0 ||
          (!isComing && left?.compatible.some(mayBeHers) === true)
        )
      }
      const open = (
        given: RankedCandidates,
        asked: SourceOptions,
        more?: Partial<ListOpening>,
      ) =>
        resolveCandidates(
          media,
          clients,
          { ...play, ...more, options: asked },
          authorizePlay,
          given,
          later,
        )
      const resolve = (given: RankedCandidates, asked: SourceOptions) =>
        serial
          ? branches.run(given, asked, (given, asked) =>
              open(given, asked, {
                readyOnly: fetching,
                looks,
                late,
                stalled,
                lacking,
                coming,
                downloads,
                unheld: reserve?.unheld,
                takesNone,
                takes:
                  reserve &&
                  ((id) => {
                    const file = found.compatible.find(
                      (one) => playbackFile(one) === id,
                    )
                    // What is ready in hers opens beside one in another language.
                    if (file && isAnother(file) && hasHersBelow(found))
                      reserve.begins()
                    return reserve.takes(id)
                  }),
                others,
                isEarly: (file, fetches) => {
                  const hasMore = later.resume !== undefined
                  const waits = isEarly(found, file, hasMore, fetches)
                  if (waits && fetches) early.add(playbackFile(file))
                  return waits
                },
                // One lower waits while something better may open.
                waits: (file) =>
                  reserve?.isFull === true ||
                  (reserve?.isOpening === true && !found.playsNow(file)) ||
                  (!isHighIn(found, file) &&
                    (opensBetter(file) ||
                      (!time.release.aborted &&
                        !candidates.leads.includes(file)))),
                // What ends here is not the end of the play: the loop says it.
                goesOn: (selected, isComing) =>
                  !time.signal.aborted &&
                  (!selected || leavesOthers(selected, isComing)),
              }),
            ).work
          : open(given, asked, { downloads })
      const turnOver = new AbortController()
      const work = options.preparationWidth
        ? resolve(candidates, options)
        : unlessReady(candidates, options, ranked, resolve)
      const end = await endOf(
        orPlays(serial ? untilOver(time.deadline, work) : work, [
          links,
          reserve?.plays.promise,
          // Nothing higher is left: what opens first plays.
          isLow ? reserve?.low.promise : undefined,
          reserve?.opensHersOnce(isHersLeft, turnOver.signal),
        ]),
        (error) => serial && addless.has(error.client),
      ).finally(() => turnOver.abort())
      if ('result' in end) {
        const { result } = end
        if ('ready' in result) {
          next = result.ready
          links = result.links.then((answer) =>
            setsAside(answer) ? fail('no_source') : answer,
          )
          // Who hears it is the next round.
          links.catch(() => undefined)
          continue
        }
        if (!setsAside(result)) return withRejected(won(result))
      }
      options.signal?.throwIfAborted()
      if (!('result' in end)) {
        const isDownload = end.why === 'preparing'
        // A stepped player asks for the next file itself. What it stops on, a
        // download or an exhausted advance, first finishes this search: another
        // numbering, or a file that is ready. So does one that went alone: the list
        // that it came from has more.
        const goesOn =
          !options.manual &&
          !options.expectedFile &&
          (options.preparationWidth
            ? !isDownload && (!end.advanced || !later.waiting)
            : isDownload || addsNone() || isReadyAlone
              ? serial
              : !end.advanced)
        // One that is slow may still play here. The next request would open again
        // the one that waits for hers.
        const isLeft = serial && (late.pending() || other !== undefined)
        if (!goesOn && !isLeft) return await answer(end)
        if (end.advanced) consumed.add(end.advanced)
        if (!last || weightOf(end) >= weightOf(last)) last = end
      }
      // Another numbering can repeat the same file. Only exclude attempts
      // that actually failed, both from opening and the player's count. One that
      // is slow still opens, and may be what plays.
      const slow = new Set([...stalled].map(playbackFile))
      const failed = [...consumed].filter((id) => !slow.has(id))
      options = {
        ...options,
        ...(failed.length && {
          blocked: new Set([...(options.blocked ?? []), ...failed]),
        }),
        ...(slow.size + lacking.size && {
          passed: new Set([...(options.passed ?? []), ...slow, ...lacking]),
        }),
      }
      for (const id of failed) if (!coming.has(id)) rejected.add(id)
      // The round may have read it further. What an account did not take goes
      // through the others, which order the files anew.
      const isAnew = addless.size > refusing && addless.size < clients.length
      more = isAnew ? undefined : later.resume
      if (isAnew) heard = undefined
      // Every round leaves one file fewer, so that none goes on for ever.
      if (tries() > before) isReadyAlone = false
      else {
        const kept = new Set([...triedOf(candidates), ...early])
        const again = candidates.leads.find(
          (file) => !kept.has(playbackFile(file)),
        )
        const isAside = again && early.size > 0 && !isHeard(again)
        if (isAside && !isReadyAlone) isReadyAlone = true
        else if (again) lacking.add(playbackFile(again))
        else if (++repeats > found.compatible.length) return await finish()
      }
      const isOver = time.signal.aborted
      if (isOver || (!serial && !more)) return await finish()
    }
  } catch (error) {
    options.signal?.throwIfAborted()
    const low = await leftOver()
    if (low) {
      console.warn('Finder resolver reserve plays', reason(error))
      return won(low)
    }
    if (isDownloading && !isPreparing(error)) {
      console.warn('Finder resolver waits for a download', reason(error))
      return fail('preparing')
    }
    // The other accounts of the Casa still have their turn.
    const [refused] = addless.values()
    if (refused && !isPreparing(error) && !time.signal.aborted) throw refused
    throw error
  } finally {
    late.stop()
    reserve?.stop()
    branches.end()
    time.over.abort(gaveWay())
  }
}

/** What a play has under way at once: once it has its answer, all but the one
 * that gave it ends. */
class Branches {
  #answers = new Map<AbortController, unknown>()
  #winner: unknown
  /** Runs `open` until another one wins. */
  run<A>(
    given: RankedCandidates,
    options: SourceOptions,
    open: (given: RankedCandidates, options: SourceOptions) => Promise<A>,
  ) {
    const stop = new AbortController()
    const until = (signal?: AbortSignal) =>
      signal ? AbortSignal.any([signal, stop.signal]) : stop.signal
    this.#answers.set(stop, undefined)
    const work = open(
      { ...given, signal: until(given.signal) },
      { ...options, signal: until(options.signal) },
    ).then((answer) => {
      this.#answers.set(stop, answer)
      return answer
    })
    // Who stops it hears no more of it.
    work.catch(() => undefined)
    return { work }
  }
  won<A>(answer: A) {
    this.#winner = answer
    return answer
  }
  end() {
    for (const [stop, answer] of this.#answers)
      if (answer === undefined || answer !== this.#winner) stop.abort(gaveWay())
  }
}
const gaveWay = () => new DOMException('Gave its place', 'AbortError')

/** How long a file of the reserve has before another opens beside it. */
const RESERVE_SHARE_MS = 2500
/** How many files of the reserve open at once, and how many with the play's own. */
const MOST_IN_RESERVE = 2
const MOST_OPENING = 3

/** Whether the file has the height that a play starts at. */
const isHighIn = (
  { opensAt }: { opensAt: number },
  { resolution = 0 }: Pick<Stream, 'resolution'>,
) => resolution >= opensAt

/** A file whose turn it is, which has to be added when it `adds`. */
type ToOpen = { list: RankedCandidates; file: Candidate; adds?: boolean }

/** One file of the reserve that opens. `failed` has what did not, and `unspoken`
 * what did not for its language. */
type InReserve = {
  work: Promise<Resolved>
  failed: ReadonlySet<string>
  unspoken: ReadonlySet<string>
}

/** The files below the height a play starts at, for when the time of a search is
 * nearly over (#6240). They open beside what goes on once that took a while, and
 * one that opened plays at the end of the search, or as soon as nothing else is
 * left. No play ends with an error, nor waits for a download, before each file
 * that is ready had its turn, whatever its height. */
class Reserve {
  /** What plays once the search is over. */
  readonly plays = Promise.withResolvers<Resolved>()
  /** What plays as soon as nothing higher is left. */
  readonly low = Promise.withResolvers<Resolved>()
  readonly #called = Promise.withResolvers<void>()
  readonly #idle = Promise.withResolvers<void>()
  readonly #ended = Promise.withResolvers<Resolved | undefined>()
  /** The lists of the play, the latest first. */
  readonly #lists: RankedCandidates[] = []
  readonly #tried = new Set<string>()
  /** What opened here, or still does. */
  get tried(): ReadonlySet<string> {
    return this.#tried
  }
  /** What an account lists and does not open: it may still be added. */
  readonly missing = new Set<string>()
  /** What the play asked for before an account said that it has it. */
  readonly unheld = new Set<string>()
  readonly #opening = new Map<
    string,
    { file: Candidate; since: number; isHigh: boolean; adds: boolean }
  >()
  /** What the play itself is opening now. */
  readonly #busy = new Map<string, number>()
  readonly #added = new Set<string>()
  readonly #files = new Map<Resolved, string>()
  #changed = Promise.withResolvers<void>()
  #opened: Resolved | undefined
  #openedFile: Candidate | undefined
  #isHigh = false
  /** Another list may still come. */
  #isComing = false
  #isLast = false
  #isWaiting = false
  #isOver = false
  constructor(
    private readonly time: ReturnType<typeof searchTime>,
    /** Whether it may be in a language that she asked for. */
    private readonly isAsked: (file: Candidate) => boolean,
    private readonly ranked: (list: ReadMore) => Promise<RankedCandidates>,
    private readonly open: (
      list: RankedCandidates,
      file: Candidate,
      adds: boolean,
    ) => InReserve,
    /** Whether a file may still be added to an account. */
    private readonly mayAdd: (way: Way) => boolean,
    /** How many slow files of the play go on beside it. */
    private readonly late: () => number,
    /** Whether what opened waits for one in her language. */
    private readonly setsAside: (answer: Resolved) => boolean,
    /** Whether only an add tells if the file is ready, and one may ask so. */
    private readonly looksAt: (
      list: RankedCandidates,
      file: Candidate,
    ) => boolean,
    /** Whether the file is known to be in her language, and whether a higher one goes
     * before it. */
    private readonly languages: {
      isHers: (file: Candidate) => boolean
      holds: (high: Candidate, file: Candidate) => boolean
      isNoBetter: (high: Candidate, file: Candidate) => boolean
    },
  ) {
    void this.#run()
  }
  /** The file that opened, which waits for the end of the search. */
  get opened() {
    return this.#opened
  }
  /** Whether that one is known to be in her language. */
  get opensHers() {
    return !!this.#openedFile && this.languages.isHers(this.#openedFile)
  }
  /** That one, once `isLeft` and it is in her language: what is above it may turn out
   * to be in another one only when it is read. Never after `over`. */
  async opensHersOnce(isLeft: () => boolean, over: AbortSignal) {
    while (!over.aborted && !this.#isOver) {
      if (this.#opened && this.opensHers && isLeft()) return this.#opened
      await this.#changed.promise
    }
    return new Promise<never>(() => {})
  }
  /** Whether the play asked for `file` before an account said that it has it. */
  isLate(list: RankedCandidates, file: Candidate) {
    const id = playbackFile(file)
    return (
      this.unheld.has(id) &&
      !this.#tried.has(id) &&
      viaDebrid(file) &&
      isReadyIn(list, file)
    )
  }
  /** Whether it opens one with the height that a play starts at, among those that
   * count. */
  opensHigh(counts: (file: Candidate) => boolean = () => true) {
    return [...this.#opening.values()].some(
      ({ isHigh, file }) => isHigh && counts(file),
    )
  }
  get isOpening() {
    return this.#opening.size > 0
  }
  /** The file that gave `answer`, when it opened here. */
  fileOf(answer: Resolved) {
    return this.#files.get(answer)
  }
  /** The latest list, which the play may not have read yet. */
  get newest() {
    return this.#lists[0]
  }
  /** Resolves once something of it changed. */
  get next() {
    return this.#changed.promise
  }
  hears(list: RankedCandidates) {
    if (!this.#lists.includes(list)) this.#lists.unshift(list)
    this.#wake()
  }
  /** The play opens one in another language: what is ready in hers waits no more. */
  begins() {
    this.#idle.resolve()
  }
  /** Whether the play only waits: what is ready opens meanwhile. */
  waits(isWaiting: boolean) {
    this.#isWaiting = isWaiting
    if (!isWaiting) return
    this.#idle.resolve()
    this.#wake()
  }
  stop() {
    this.#isOver = true
    this.#called.resolve()
    this.#wake()
  }
  /** The play opens `file` itself, unless it opens here already: nobody asks for it
   * twice at a time, nor again for what was read of it. */
  takes = (file: string) => {
    if (this.#opening.has(file)) return 'opening' as const
    this.#busy.set(file, Date.now())
    // It hears what the file waits for only once this one was asked.
    queueMicrotask(() => this.#wake())
    return (isOpen: boolean) => {
      this.#busy.delete(file)
      // The play has it: nothing asks for it again.
      if (isOpen) this.#tried.add(file)
      this.#wake()
    }
  }
  /** The file that opened, or that does now that nothing else plays. A list that is
   * nearly there has a moment. */
  last() {
    if (!this.#isLast) {
      this.#isLast = true
      this.#called.resolve()
      this.#wake()
      void aborted(AbortSignal.timeout(GRACE_MS)).then(() => {
        this.#isComing = false
        this.#wake()
      })
    }
    return this.#ended.promise
  }
  /** Nothing more opens until one of those that do has ended. */
  get isFull() {
    return this.#count() >= MOST_OPENING
  }
  /** What opens at once. */
  #count() {
    return this.#opening.size + this.#busy.size + this.late()
  }
  #wake() {
    this.#changed.resolve()
    this.#changed = Promise.withResolvers()
  }
  async #run() {
    const { signal, deadline } = this.time
    const start = aborted(AbortSignal.timeout(SILENCE_MS))
    await Promise.race([start, this.#idle.promise, this.#called.promise])
    void this.#follow()
    while (!this.#isOver && !signal.aborted) {
      const next = this.#next()
      // With nothing else left, one that is ready at the height still goes first.
      const opened = this.#openedFile
      const isNext =
        next && !(opened && this.languages.isNoBetter(next.file, opened))
      const isBetter = !this.#isHigh && (isNext || this.#beganHigh(opened))
      if (this.#opened && this.#isLast && !isBetter) break
      if (next) this.#begin(next)
      else if (this.#isLast && !this.#opening.size && !this.#isPending) break
      else await this.#change()
    }
    const opened = this.#opened
    this.#ended.resolve(opened)
    if (!opened) return
    await aborted(deadline)
    this.plays.resolve(opened)
  }
  /** Reads the lists that come while the play is busy with an earlier one. */
  async #follow() {
    /** What was asked already: the play may bring an earlier list again. */
    const asked = new Set<ReadMore>()
    let latest: RankedCandidates | undefined
    this.#isComing = true
    while (!this.#isOver && !this.time.signal.aborted) {
      const [newest] = this.#lists
      const list = newest?.resume && asked.has(newest.resume) ? latest : newest
      if (!list) await this.#changed.promise
      else if (!list.resume || asked.has(list.resume)) break
      else {
        asked.add(list.resume)
        const next = await this.ranked(list.resume).catch((error: unknown) => {
          // The play hears of it as well.
          console.warn('Finder resolver reserve', reason(error))
          return undefined
        })
        if (!next) break
        latest = next
        this.hears(next)
      }
    }
    this.#isComing = false
    this.#wake()
  }
  /** A list is nearly there, or an account may still have what was not tried. */
  get #isPending() {
    if (this.#isComing) return true
    if (this.time.adds.aborted) return false
    return this.#lists.some(
      (list) =>
        list.account() !== undefined &&
        list.compatible.some((file) => {
          const id = playbackFile(file)
          return (
            viaDebrid(file) && !this.#tried.has(id) && !list.consumed.has(id)
          )
        }),
    )
  }
  /** The play waits for an add, or for a list: nothing ready of its own opens. */
  get #isAdding() {
    return (
      this.late() === 0 &&
      [...this.#busy.keys()].every((id) => this.unheld.has(id))
    )
  }
  /** What the play opens took its share already, or is only being added. */
  get #isSilent() {
    const now = Date.now()
    return [...this.#busy].every(
      ([id, since]) => this.unheld.has(id) || now - since >= SILENCE_MS,
    )
  }
  /** Whether all that the play opens took its share already. */
  get #hadShare() {
    const now = Date.now()
    return [...this.#busy.values()].every((since) => now - since >= SILENCE_MS)
  }
  /** Whether a higher one that just began goes before `file`. */
  #beganHigh(file: Candidate | undefined) {
    return [...this.#opening.values()].some(
      ({ isHigh, since, file: high }) =>
        isHigh &&
        Date.now() - since < RESERVE_SHARE_MS &&
        !(file && !this.languages.holds(high, file)),
    )
  }
  #next(): ToOpen | undefined {
    if (this.#isHigh) return undefined
    if (this.#opened && !this.#isLast && !this.#isAdding) return undefined
    const now = Date.now()
    const opening = [...this.#opening]
    const recent = opening.filter(
      ([, { since }]) => now - since < RESERVE_SHARE_MS,
    )
    // None gives its place: what was read of it would be read again.
    if (opening.length >= MOST_IN_RESERVE || this.isFull) return undefined
    for (const list of this.#lists)
      for (const file of list.compatible)
        // One lower that just began holds back no better one.
        if (
          recent.every(([, one]) =>
            one.isHigh
              ? !this.languages.holds(one.file, file)
              : isHighIn(list, file),
          ) &&
          this.#mayOpen(list, file)
        )
          return { list, file }
    return recent.length ? undefined : this.#toAdd()
  }
  /** Whether the latest list has one ready at the height a play starts at, that
   * nobody opened yet. */
  get hasHigh() {
    const [list] = this.#lists
    return list?.compatible.some((file) => {
      const id = playbackFile(file)
      return (
        isHighIn(list, file) &&
        this.isAsked(file) &&
        !this.#tried.has(id) &&
        !this.#busy.has(id) &&
        !this.#lists.some(({ consumed }) => consumed.has(id)) &&
        isReadyIn(list, file)
      )
    })
  }
  /** One that has to be added, once nothing that is ready is left and the play was
   * silent for a while: it would not fit in what is left of the time later. One
   * at a time, and none once a service downloads. */
  #toAdd(): ToOpen | undefined {
    const isAdding = [...this.#opening.values()].some(({ adds }) => adds)
    if (
      !this.time.adds.aborted ||
      !(this.#isWaiting || this.#isLast) ||
      isAdding
    )
      return undefined
    // The play opens the better one that is ready: its place is not taken.
    if (!this.#isLast && this.hasHigh) return undefined
    for (const list of this.#lists)
      for (const file of list.compatible) {
        const id = playbackFile(file)
        const isLeft =
          !this.#added.has(id) &&
          !this.#busy.has(id) &&
          !this.#lists.some(({ consumed }) => consumed.has(id))
        const [way] = list.waysOf(file).now
        if (
          isLeft &&
          viaDebrid(file) &&
          this.isAsked(file) &&
          !isUnstated(file) &&
          way &&
          way.id === undefined &&
          // The service is asked for a download only for when nothing plays.
          (!way.fetches || (this.time.fetches.aborted && !this.#opened)) &&
          this.mayAdd(way)
        ) {
          if (isHighIn(list, file)) {
            // The play adds the better one: its place is not taken. A service
            // downloads one file, and a play that opens nothing asks for it now.
            const isNext = way.fetches && !this.#busy.size
            if (isNext || this.#count() >= MOST_OPENING - 1) return undefined
            continue
          }
          this.#added.add(id)
          return { list, file, adds: true }
        }
      }
    return undefined
  }
  #mayOpen(list: RankedCandidates, file: Candidate) {
    const id = playbackFile(file)
    const isHigh = isHighIn(list, file)
    return (
      // The search beside the play reads the one that names no language. A play that
      // opens nothing takes a high one itself.
      (isHigh
        ? this.#isLast ||
          (this.#busy.size > 0 && this.#isSilent && !isUnstated(file))
        : !this.#opened) &&
      this.isAsked(file) &&
      !this.#tried.has(id) &&
      (this.unheld.has(id) || !this.#busy.has(id)) &&
      (this.unheld.has(id) ||
        !this.#lists.some(({ consumed }) => consumed.has(id))) &&
      (isReadyIn(list, file) ||
        // The play looks itself, one at a time, while what it opens has its share.
        (this.#hadShare &&
          this.looksAt(list, file) &&
          (isHigh || !this.#hasHighToLook)))
    )
  }
  /** Whether a better one may turn out to be ready: a play looks at a few only, and
   * none of those is spent on a lower one before it. */
  get #hasHighToLook() {
    return this.#lists.some((list) =>
      list.compatible.some(
        (file) =>
          isHighIn(list, file) &&
          this.isAsked(file) &&
          !this.#tried.has(playbackFile(file)) &&
          this.looksAt(list, file),
      ),
    )
  }
  #begin({ list, file, adds = false }: ToOpen) {
    const id = playbackFile(file)
    this.#tried.add(id)
    const { work, failed, unspoken } = this.open(list, file, adds)
    const isHigh = isHighIn(list, file)
    const one = { file, since: Date.now(), isHigh, adds }
    this.#opening.set(id, one)
    void work
      .then(
        (opened) => {
          if (!('url' in opened || 'link' in opened)) return
          if (this.setsAside(opened)) return
          if (this.#opened && !isHigh) return
          this.#opened = opened
          this.#openedFile = file
          this.#files.set(opened, id)
          this.#isHigh = isHigh
          this.low.resolve(opened)
          // No HD waits for another.
          if (isHigh) this.plays.resolve(opened)
        },
        (error: unknown) =>
          console.warn('Finder resolver reserve', reason(error)),
      )
      .then(() => {
        this.#opening.delete(id)
        if (!this.#opened)
          for (const no of failed)
            if (adds) list.consumed.add(no)
            // The play still has the last word on one in another language.
            else if (!unspoken.has(no)) this.missing.add(no)
        this.#wake()
      })
  }
  /** The next thing that changes what may open. */
  async #change() {
    const now = Date.now()
    const ends = [...this.#opening.values()]
      .map(({ since }) => since + RESERVE_SHARE_MS)
      .concat([...this.#busy.values()].map((since) => since + SILENCE_MS))
      .filter((at) => at > now)
    let timer: ReturnType<typeof setTimeout> | undefined
    const account = this.#lists[0]?.account()
    await Promise.race([
      this.#changed.promise,
      aborted(this.time.signal),
      // A download begins only for a play that waits, which says so.
      ...[this.time.adds, ...(this.#isWaiting ? [this.time.fetches] : [])]
        .filter((moment) => !moment.aborted)
        .map(aborted),
      ...(account ? [account] : []),
      ...(ends.length
        ? [
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, Math.min(...ends) - now)
            }),
          ]
        : []),
    ])
    clearTimeout(timer)
  }
}

/** Whether the file needs no download. */
const isReadyIn = (
  { waysOf }: { waysOf: (file: Candidate) => Ways },
  file: Candidate,
): boolean =>
  isDirect(file) ||
  (viaDebrid(file) && waysOf(file).now.some(({ id }) => id !== undefined))

type Resolved = Awaited<ReturnType<typeof resolveCandidates>>
/** A list none of which played: why, and the answer that says so. */
type Unopened = {
  why: string
  /** The file that the player would ask to go on from. */
  advanced?: string
  /** The player asks for what is left. */
  goesOn?: boolean
  answer: () => Exclude<Resolved, { ready: unknown }>
}

/** What a play answers once several lists failed: a download that began says more
 * than a file to go on from, and that more than a refusal. */
const weightOf = ({ why, advanced }: Unopened) => {
  if (why === 'preparing') return 3
  if (advanced !== undefined) return 2
  return why === 'file_restricted' ? 1 : 0
}

/** How one list ended. Any failure that is not of its files goes to who asked. */
async function endOf<A extends object>(
  work: Promise<A | Resolved>,
  /** Whether what the account has may still play. */
  goesOn: (error: KeyFailed) => boolean,
): Promise<{ result: A | Resolved } | Unopened> {
  try {
    const result = await work
    if (!('advance' in result)) return { result }
    const { reason: why, fileId, remaining } = (result as Advanced).advance
    const goesOn = why !== 'preparing' && remaining > 0
    return { why, advanced: fileId, goesOn, answer: () => result as Resolved }
  } catch (error) {
    const isLeft = error instanceof KeyFailed && goesOn(error)
    if (!isLeft && !fileFailed(error)) throw error
    return {
      why: reason(error),
      answer: () => {
        throw error
      },
    }
  }
}

/** Whether a file that is ready plays in the place of one that the service began
 * to download: not in a play that asks for one file, nor for a quality. */
const passesDownloads = (options: SourceOptions) =>
  options.preparationWidth === undefined &&
  mayStartEarly(options, false) &&
  !options.manual &&
  !options.expectedFile &&
  !options.pickedFile &&
  !options.ahead &&
  !options.readyDebrid &&
  !options.preparingOnly &&
  !picksQuality(options)

const isAsked = (file: Candidate, options: SourceOptions) => {
  const languages = askedLanguages(options)
  return !languages || mayHaveOneOf(file, languages)
}

/** The files of the list that need no download, in a language she asked for, and the
 * next few that may not need it either: those only while none at the height a play
 * starts at is known to be ready. */
function readyOf(
  candidates: RankedCandidates,
  options: SourceOptions,
  looks?: Looks,
) {
  const asked = candidates.compatible.filter((file) => isAsked(file, options))
  const isReady = (file: Candidate) => isReadyIn(candidates, file)
  let left = asked.some((file) => isHighIn(candidates, file) && isReady(file))
    ? 0
    : (looks?.left ?? 0)
  const compatible = asked.filter(
    (file) =>
      isReady(file) ||
      (left > 0 &&
        looks?.has(file) === true &&
        isUntold(file, candidates.waysOf(file)) &&
        left-- > 0),
  )
  return { ...candidates, compatible, leads: candidates.leadsOf(compatible) }
}

/** The same list without the files that were `tried`, or none when nothing of it
 * may open now. */
function withoutTried(
  candidates: RankedCandidates,
  tried: ReadonlySet<string>,
) {
  const compatible = candidates.compatible.filter(
    (file) => !tried.has(playbackFile(file)),
  )
  const leads = candidates.leadsOf(compatible)
  return leads.length ? { ...candidates, compatible, leads } : undefined
}

type Later = ReturnType<typeof hearLater>

/** What a play that already prepares its files still hears (#6242): an account, an
 * addon or a count of seeds that comes late moves the files. Nothing asks
 * twice. */
function hearLater(
  first: RankedCandidates,
  ranked: (list: ReadMore) => Promise<RankedCandidates>,
  leave: (failed: KeyFailed) => void,
) {
  const answers = new Latecomers<'accounts' | 'addons' | 'counts'>()
  const batches: RankedCandidates[] = []
  const failed = new Map<DebridClient, KeyFailed>()
  let views: readonly RankedCandidates[] | undefined
  let resume: ReadMore | undefined
  let waiting = 0
  function add(batch: RankedCandidates) {
    batches.unshift(batch)
    views = batches.length === 1 ? batches : undefined
    resume = batch.resume
    waiting = batch.waiting
    if (!('again' in batch)) return
    for (const account of batch.accounts)
      answers.add(
        'accounts',
        account.then((error) => {
          if (error) failed.set(error.client, error)
          views = undefined
        }),
      )
    if (batch.counted)
      answers.add(
        'counts',
        batch.counted.then(() => (views = undefined)),
      )
    if (waiting && resume) ask(resume, 'refill')
  }
  function ask(asked: ReadMore, purpose?: 'refill') {
    resume = undefined
    answers.add(
      'addons',
      asked(purpose)
        .then((list) => ranked(async () => list))
        .then(add, (error: unknown) => {
          // It cannot invalidate what is being prepared already.
          console.warn('Finder resolver preparation discovery', reason(error))
          waiting = 0
        }),
    )
  }
  add(first)
  return {
    answers,
    failed,
    /** The lists so far, the latest first, each with what is known now. */
    views: () =>
      (views ??= batches.map((batch) =>
        'again' in batch ? { ...batch, ...batch.again() } : batch,
      )),
    leave,
    fail(error: KeyFailed) {
      failed.set(error.client, error)
      leave(error)
    },
    /** Asks the other numbering of an episode, which nobody began yet. */
    widen() {
      if (waiting || !resume || !('again' in first)) return false
      ask(resume)
      return true
    },
    get resume() {
      return resume
    },
    get waiting() {
      return waiting
    },
  }
}

/** What `resolve` answers, unless only links are asked meanwhile and a file that
 * an account holds turns up: a link that did not answer yet holds back none that
 * is ready (#6242). */
async function unlessReady<A extends object>(
  candidates: RankedCandidates,
  options: SourceOptions,
  ranked: (list: ReadMore) => Promise<RankedCandidates>,
  resolve: (given: RankedCandidates, options: SourceOptions) => Promise<A>,
): Promise<A | { ready: RankedCandidates; links: Promise<A> }> {
  const { leads, waiting, resume } = candidates
  if (options.manual || !leads.every(isDirect))
    return resolve(candidates, options)
  let isOver = false
  const owner = new AbortController()
  const never = new Promise<never>(() => {})
  /** The files of a list with those that are ready first, once some are. */
  function readyIn(later: RankedCandidates): RankedCandidates | undefined {
    const isReady = (file: Candidate) =>
      viaDebrid(file) &&
      later.playsNow(file) &&
      (file.resolution ?? 0) >= later.opensAt &&
      later.waysOf(file).now[0]?.id !== undefined
    const all = later.leadsOf(later.compatible)
    const held = later.compatible.filter(isReady)
    if (!held.length) return undefined
    const leads = [...held, ...all.filter((file) => !isReady(file))]
    return { ...later, leads, compatible: leadingWith(held, later) }
  }
  /** Asks for each list once. One may still wait for an addon and bring nothing to go
   * on with (`pickedFile`): then nobody asks again. */
  async function byAddons(more?: ReadMore): Promise<RankedCandidates> {
    if (!more) return never
    const list = await more('refill', owner.signal)
    if (isOver) return never
    const later = await ranked(async () => list)
    return readyIn(later) ?? byAddons(later.waiting ? later.resume : undefined)
  }
  async function byAccounts(): Promise<RankedCandidates> {
    const account = candidates.account()
    if (!account) return never
    await account
    return readyIn(candidates) ?? byAccounts()
  }
  const unheard = (error: unknown) => {
    // The links go on without it.
    if (!isOver)
      console.warn('Finder resolver preparation discovery', reason(error))
    return never
  }
  const links = resolve(candidates, options)
  // Once another file took its place, nobody hears how it ended.
  links.catch(() => undefined)
  try {
    return await Promise.race([
      links,
      Promise.race([
        waiting ? byAddons(resume).catch(unheard) : never,
        byAccounts().catch(unheard),
      ]).then((ready) => ({ ready, links })),
    ])
  } finally {
    isOver = true
    owner.abort(gaveWay())
  }
}

/** What `work` answers, unless one of the `others` plays before it. */
function orPlays<A extends object>(
  work: Promise<A>,
  others: readonly (Promise<Resolved> | undefined)[],
): Promise<A | Resolved> {
  const never = new Promise<never>(() => {})
  const plays = others.map((other) =>
    other
      ? other.then(
          (answer) => ('advance' in answer ? never : answer),
          // The list that it is from said so already.
          () => never,
        )
      : never,
  )
  return Promise.race([work, ...plays])
}

const leadingWith = (
  held: readonly Candidate[],
  { compatible }: RankedCandidates,
) => [...held, ...compatible.filter((file) => !held.includes(file))]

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

const directRoute = (file: Candidate) => [new URL(file.direct!.url).origin]

// A peer skips the HTTP probe, so the listing or known tracks must
// establish original audio and the device must support the picture.
function readyPeer(file: Candidate, languages: readonly string[]) {
  return !file.unshown && speaksAny(statedOrHeard(file), languages)
}

/** What a Casa without a debrid still hears while it prepares its links. */
export type MoreFiles = {
  /** The height a file starts at without waiting for a better one. */
  opensAt: number
  /** The next files, or none when nothing is left to ask. `cold` asks the other
   * numbering of an episode, which nobody began yet. */
  more: (cold: boolean) => Promise<Candidate[] | undefined> | undefined
}

async function prepareLinks(
  files: readonly Candidate[],
  options: SourceOptions,
  width: PreparationWidth,
  { opensAt, more }: MoreFiles,
) {
  const languages = askedLanguages(options) ?? []
  const offers = new Map<string, Offer<Candidate>>()
  const failed: Candidate[] = []
  const answers = new Latecomers<'addons'>()
  function add(batch: readonly Candidate[]) {
    for (const file of batch) {
      const id = playbackFile(file)
      if (offers.has(id)) continue
      const link = isDirect(file)
      if (!link && !readyPeer(file, languages)) continue
      offers.set(id, {
        key: id,
        id,
        file,
        // A matching peer needs no HTTP probe or provider download.
        kind: link ? 'link' : 'ready',
        high: (file.resolution ?? 0) >= opensAt,
        routes: link ? directRoute(file) : [],
      })
    }
  }
  let isOver = false
  /** None after one that brought no list. */
  function ask(cold: boolean) {
    const next = isOver ? undefined : more(cold)
    if (!next) return false
    answers.add(
      'addons',
      next.then((batch) => {
        isOver = !batch
        if (!batch) return
        add(batch)
        ask(false)
      }),
    )
    return true
  }
  add(files)
  ask(false)
  const { deadline, signal } = searchTime(options.signal)
  const won = await raceOffers<Candidate, { link?: OpenLink }>({
    width,
    signal,
    deadline,
    offers: () => [...offers.values()],
    async prepare({ file, kind }, work) {
      if (kind === 'ready') return {}
      const link = await prepareLink(file, options, work)
      if (!link) failed.push(file)
      return link && { link }
    },
    pending: () => ({
      high: answers.awaits('addons'),
      accounts: false,
      addons: answers.awaits('addons'),
    }),
    news: () => answers.next(),
    // Only once all that was asked for answered: this asks again on each turn.
    widen: () => !answers.awaits('addons') && ask(true),
    observe: options.onPreparation,
  })
  if (!won) signal.throwIfAborted()
  return {
    file: won?.file,
    link: won?.result.link,
    failed,
    considered: [...offers.values()].map(({ file }) => file),
  }
}

/** Opens what an account holds of the file, through that account alone. */
async function prepareHeld(
  file: Candidate,
  way: Way & { id: string },
  opening: Opening,
  attempted: Set<string>,
  read: () => void,
) {
  const { signal } = opening
  const { client, id } = way
  const got = await throughClient(client, signal, () =>
    opening.turn.through(client.account, () =>
      throughPreparation(opening, client, file, async () => {
        observeCandidate(file, 'attempted')
        // The service has it cached, and the account has no entry of it yet.
        if (!id)
          return addAndOpen(client, file, signal, attempted, {
            patient: way.patient,
            pressed: opening.covers(file),
            lists: opening.lists,
            read,
          })
        const ready = await inspectHeld(client, file, id, signal)
        signal.throwIfAborted()
        if (!ready?.link) throw noSource()
        const held = await heldForPlay(ready, id)
        signal.throwIfAborted()
        if (!held) throw noSource()
        read()
        return openReady(client, signal, held, attempted)
      }),
    ),
  )
  signal.throwIfAborted()
  return readied(file, client, got, opening, signal)
}

/** One file of the play, with the lists that have it. */
type Listed = { file: Candidate; batch: Opening; all: readonly Opening[] }

/** The files of every list so far, in the order of the latest one. */
class PreparationBoard {
  readonly #openings = new Map<RankedCandidates, Opening>()
  #views: readonly RankedCandidates[] = []
  #files: readonly Listed[] = []

  constructor(
    private readonly first: RankedCandidates,
    private readonly opening: Opening,
    private readonly later: Later,
  ) {
    this.#openings.set(first, opening)
  }

  #openingOf(view: RankedCandidates) {
    const known = this.#openings.get(view)
    if (known) return known
    const opening = openingOf(view, this.opening)
    this.#openings.set(view, opening)
    return opening
  }

  files() {
    const views = this.later.views()
    if (views === this.#views) return this.#files
    this.#views = views
    const openings = views.map((view) => this.#openingOf(view))
    const files = new Map<string, Listed>()
    for (const batch of openings)
      for (const file of batch.compatible) {
        const id = playbackFile(file)
        if (!files.has(id)) files.set(id, { file, batch, all: openings })
      }
    // The answer counts and names the files of every list.
    const allowed = new Map<string, Candidate>()
    for (const view of views)
      for (const file of view.allowed) {
        const id = playbackFile(file)
        if (!allowed.has(id)) allowed.set(id, file)
      }
    this.first.allowed = [...allowed.values()]
    this.first.compatible = [...files.values()].map(({ file }) => file)
    this.#files = [...files.values()]
    return this.#files
  }

  /** The accounts known to hold the file, whichever list said so. */
  held({ file, all }: Listed) {
    const ways = new Map<string, Way & { id: string }>()
    for (const { waysOf } of all)
      for (const way of waysOf(file).now) {
        const { client, id } = way
        if (id === undefined || this.later.failed.has(client)) continue
        if (!ways.has(client.account)) ways.set(client.account, { ...way, id })
      }
    return [...ways.values()]
  }

  /** Whether the seeds of the peers are counted, which order them. */
  isCounted() {
    return this.#views.every((view) => !('again' in view) || view.isCounted())
  }
}

async function prepareFromIntent(
  media: Media,
  opening: Opening,
  width: PreparationWidth,
  candidates: RankedCandidates,
  later: Later,
) {
  const { options, signal } = opening
  const { opensAt } = candidates
  const { answers } = later
  const languages = askedLanguages(options) ?? []
  const board = new PreparationBoard(candidates, opening, later)
  const ways = new Map<
    string,
    Listed & { way?: Way & { id: string }; isLook?: true }
  >()
  const attempted = new Set(options.links)
  const rejected = new Set<string>()
  /** Every file that did not open, for whatever reason. */
  const failed = new Set<string>()
  /** Of those, the ones that an account lists and no longer has: it is asked
   * for them as for any file it does not hold. */
  const gone = new Set<string>()
  /** The offers that ended. */
  const tried = new Set<string>()
  let restricted = false
  let addError: unknown
  let deferred: Advanced | undefined
  /** The accounts that took no file: what they have is still read. */
  const addless = new Map<DebridClient, KeyFailed>()
  /** The one the service began to download: it is made to fetch no other. */
  let downloading: string | undefined
  const looks = new Looks()

  function offersOf(listed: Listed): Offer<Candidate>[] {
    const { file, batch } = listed
    const id = playbackFile(file)
    const high = (file.resolution ?? 0) >= opensAt
    const offer = { id, file, high, routes: [] }
    if (isDirect(file))
      return [{ ...offer, key: id, kind: 'link', routes: directRoute(file) }]
    if (file.route === 'torrent')
      return board.isCounted() && readyPeer(file, languages)
        ? [{ ...offer, key: id, kind: 'ready' }]
        : []
    const ids = board.held(listed)
    const isGone = gone.has(id)
    const held = ids.map((way): Offer<Candidate> => {
      const key = [id, way.client.account].join(' ')
      ways.set(key, { ...listed, way })
      const routes = [way.client.service]
      return { ...offer, key, kind: 'ready', routes }
    })
    if (held.some(({ key }) => !tried.has(key)) || (held.length && !isGone))
      return held
    const now = batch.waysOf(file)
    const [way] = now.now
    const isOut = failed.has(id) && !isGone
    const isLeft =
      way && (later.failed.has(way.client) || addless.has(way.client))
    if (isOut || !way || isLeft) return []
    if (downloading) {
      const key = id + ' look'
      const mayAsk = looks.left > 0 && downloading !== id
      if (tried.has(key) || !mayAsk || !isUntold(file, now)) return []
      ways.set(key, { ...listed, isLook: true })
      // As a link, it may turn out to be ready.
      return [{ ...offer, key, kind: 'link', routes: [way.client.service] }]
    }
    const key = id + ' add'
    ways.set(key, listed)
    const downloads = mustFetch(now)
    const fetches = isGone || downloads
    return [{ ...offer, key, kind: 'add', fetches, downloads }]
  }

  async function addFile(
    { file, batch, isLook }: Listed & { isLook?: true },
    work: AbortSignal,
  ) {
    const active = {
      ...batch,
      ...(isLook && { readyOnly: true, looks }),
      signal: work,
      options: { ...options, signal: work },
    }
    try {
      const opened = await openInLanguage(media, active, [file])
      work.throwIfAborted()
      if ('advance' in opened) {
        // Another file may still play: the answer waits for all of them.
        const isGoing = opened.advance.reason === 'preparing'
        if (isGoing) downloading = playbackFile(file)
        if (isGoing || !downloading) deferred = opened
        return null
      }
      const plays =
        'independent' in opened
          ? readyPeer(opened.independent, languages)
          : !('selected' in opened) ||
            (batch.languages.serves(opened.selected) &&
              !wrongEpisode(media, opened))
      return plays ? opened : null
    } catch (error) {
      work.throwIfAborted()
      if (error instanceof KeyFailed) throw error
      if (!fileFailed(error)) throw error
      const isGoing = reason(error) === 'preparing'
      if (isGoing) downloading = playbackFile(file)
      // What a look meets later does not change what the play waits for.
      if (isGoing || !downloading) addError = error
      return null
    }
  }

  async function openHeld(
    { file, batch }: Listed,
    way: Way & { id: string },
    work: AbortSignal,
    read: () => void,
  ) {
    // One that gives its place may open the same link again.
    const links = new Set(attempted)
    try {
      const opened = await timed('debrid-open', () =>
        prepareHeld(file, way, { ...batch, signal: work }, links, read),
      )
      work.throwIfAborted()
      const result = { ...opened, rejected, skipped: 0 }
      if (
        opened.url &&
        batch.languages.serves(file) &&
        !wrongEpisode(media, result)
      )
        return result
      console.info('Finder resolver preparation unverified file')
    } catch (error) {
      work.throwIfAborted()
      if (error instanceof KeyFailed) throw error
      const isOfFile = error instanceof ReconsiderFile || fileFailed(error)
      if (!isOfFile) throw error
      const why =
        error instanceof ReconsiderFile
          ? 'no_source'
          : candidateFailure(error, file, rejected, 'no_source')
      if (why === 'file_restricted') restricted = true
      else if (error instanceof DebridFailure) gone.add(playbackFile(file))
      console.info('Finder resolver preparation', why)
      options.failures?.set(playbackFile(file), why)
    }
    for (const link of links) attempted.add(link)
    return null
  }

  async function prepare(
    { key, file, kind }: Offer<Candidate>,
    work: AbortSignal,
    read: () => void,
  ): Promise<OpenedRanked | null> {
    if (kind === 'link' && isDirect(file)) {
      const link = await prepareLink(file, options, work)
      return link && { direct: file, link, rejected, skipped: 0 }
    }
    if (file.route === 'torrent')
      return { independent: file, rejected, skipped: 0 }
    const listed = ways.get(key)!
    try {
      return await (listed.way
        ? openHeld(listed, listed.way, work, read)
        : addFile(listed, work))
    } catch (error) {
      if (!(error instanceof KeyFailed) || work.aborted) throw error
      // The other accounts and links go on without it.
      if (listed.way) later.fail(error)
      else {
        addless.set(error.client, error)
        later.leave(error)
      }
      return null
    }
  }

  const won = await raceOffers<Candidate, OpenedRanked>({
    width,
    signal,
    deadline: candidates.deadline,
    lastCall: candidates.ends - LAST_CALL_MS,
    offers: () => board.files().flatMap(offersOf),
    async prepare(offer, work, read) {
      const opened = await prepare(offer, work, read)
      work.throwIfAborted()
      tried.add(offer.key)
      if (!opened && offer.id !== downloading) failed.add(offer.id)
      return opened
    },
    pending: () => ({
      // An account can only raise a file that one of the lists has.
      high:
        answers.awaits('addons', 'counts') ||
        (answers.awaits('accounts') &&
          board
            .files()
            .some(
              (listed) =>
                viaDebrid(listed.file) &&
                (listed.file.resolution ?? 0) >= opensAt &&
                !board.held(listed).length,
            )),
      accounts: answers.awaits('accounts', 'counts'),
      addons: answers.awaits('addons'),
    }),
    news: () => answers.next(),
    widen: () => later.widen(),
    observe: options.onPreparation,
  })
  board.files()
  candidates.waiting = later.waiting
  options.signal?.throwIfAborted()
  if (won) {
    const { file, result } = won
    failed.delete(playbackFile(file))
    return {
      ...result,
      skipped: result.skipped + failed.size,
      rejected: new Set([...result.rejected, ...failed]),
    }
  }
  for (const id of failed) candidates.consumed.add(id)
  if (deferred) return deferred
  if (reason(addError) === 'preparing') throw addError
  signal.throwIfAborted()
  const [failure] = [...later.failed.values(), ...addless.values()]
  if (failure) throw failure
  if (addError) throw addError
  throw new Tried(failed.size, restricted)
}

/** What the play opens, from the `first` of its candidates on; the search beside it
 * and the player hear how that ended. */
function openCandidates(
  media: Media,
  first: Candidate,
  opening: Opening,
  candidates: RankedCandidates,
  options: SourceOptions,
  later: Later,
) {
  const { compatible, leads } = candidates
  const { beside } = opening
  function work(): Promise<OpenedRanked | Advanced> {
    // A slow file of an earlier list opened: nothing else is asked for.
    if (opening.late.isHere()) return new Promise(() => {})
    if (options.readyDebrid) return openBeside(opening, first)
    const width = options.preparationWidth
    return width
      ? prepareFromIntent(media, opening, width, candidates, later)
      : openInLanguage(media, opening, leads, compatible)
  }
  return openedFirst(opening, work())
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
  play: ListOpening,
  authorize: Authorize,
  candidates: RankedCandidates,
  later: Later,
) {
  const { options } = play
  const { compatible, leads, signal, playsNow } = candidates
  observeCandidates(candidates)
  observeFiles('eligible', compatible)
  const [first] = leads
  const asked = first && isAskedFor(first, options, playsNow)
  candidates.evaluate(asked)
  if (!first || !asked) return fail('no_source')
  signal.throwIfAborted()
  const denied = await authorize()
  if (denied) return denied
  signal.throwIfAborted()
  options.resume?.weigh(new Set(compatible.map(playbackFile)))
  const opening = openingOf(candidates, { ...play, clients })
  opening.consumed = candidates.consumed
  if (countsStart(media, options))
    opening.episodeStart = episodeStartOf(options, opening)
  const opened = await openCandidates(
    media,
    first,
    opening,
    candidates,
    options,
    later,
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
    // Another list still comes, though every addon answered.
    const isComing = passesDownloads(options) && candidates.resume !== undefined
    const lists = waiting || (isComing ? 1 : 0)
    return { advance: advancing(opened.advance, lists), choices: allowed }
  }
  if (options.expectedFile && wrongEpisode(media, opened)) {
    beside?.answered(undefined)
    return fail('no_source')
  }
  const answer = resolvedFile(opened, opening, candidates, options)
  const file = fileOf(opened)
  if (opening.languages.speaksAnother(file))
    opening.others?.set(answer, playbackFile(file))
  return answer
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

// What plays from a Casa's debrid keys: the addons' files, ranked once over
// what all of them hold (#3455), and the first that opens. Only the public
// addon sees the catalog id, and only an account's client (`DebridClient`)
// sees its service.
import { languageBase } from '@filmes/finder/source-details'
import { FileTrackChecks, ReconsiderFile } from './debrid-tracks'
import { isDirect } from './direct-http'
import { firstAnswering, type OpenLink } from './direct-probe'
import { askedLanguages, heardIn, linkAudio, speaksAny } from './direct-tracks'
import { audioOf, isUnclear, isUnstated, knownAudio } from './heard-audio'
import { withLiveSeeds } from './live-seeds'
import { asPlay, playTurn, type PlayTurn } from './play-first'
import { timed } from './playback-stages'
import { rankedRecovery } from './ranked-recovery'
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
  Failure,
  fail,
  notReady,
  reason,
  refusedFile,
  type DebridClient,
  type DebridFailureKind,
  type ReadyFile,
} from './debrid-client'
import { ofCheck } from './check-entries'
import { clientsOf, type DebridAccesses } from './debrid-clients'
import {
  addAndOpen,
  heldForPlay,
  inspectHeld,
  openReady,
  unlessRefused,
  openToLook,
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
  beatsPeers,
  debridWays,
  discoverUntil,
  goodEnough,
  goodEnoughLate,
  opensLink,
  playsAsItIs,
  playsHere,
  rank,
  refusedNow,
  type Ranking,
} from './sources'
import {
  heardFirst,
  lacksDecoder,
  mayLackDecoder,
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
import { converterKnownDown } from './converter-state'
import { unstatedSearch, type UnstatedSearch } from './unstated-search'
// Older clients cannot consume a continuation and expect a bounded batch.
const LEGACY_BATCH = 2
/** The same through a Chave do Finder: a file it does not have ready is no
 * failure, and takes about a second. */
const CACHED_BATCH = 5
/** How long a request searches. */
const SEARCH_MS = 15_000

export type SourceOptions = Omit<Ranking, 'debrid' | 'cached' | 'keys'> & {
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
  preferredFile?: string
  failedFiles?: ReadonlySet<string>
  resolution?: unknown
  /** The play this request is part of, from a client that asks for the late
   * files afterwards: it may be answered before every addon (#3239), and its
   * files keep their numbers. Any other client waits for all, as it always
   * did. */
  play?: string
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
  /** Nobody asked for the play yet (#4334): it opens only what the account
   * has, and changes nothing there. Where it would, it gives up, and the play
   * itself does it. */
  ahead?: { giveUp: () => void }
}

/** Whether the file may have the language she picked in the player: its listing
 * names it, or the server found it in the file. A link that says "Multi" is
 * read before it plays (`direct-probe.ts`), and so is a file whose listing
 * names no language, which the app asks for in every play of its own
 * (#3778). */
const mayHaveAudio = (source: Stream, wanted: string) =>
  source.audio.some((tag) => languageBase(tag) === languageBase(wanted)) ||
  (isDirect(source) ? isUnclear(source) : isUnstated(source)) ||
  speaksAny(linkAudio(source) ?? source.heard ?? [], [wanted])

export function compatibleTorrent(
  source: Stream & { next: number },
  media: Media,
  options: SourceOptions,
) {
  const {
    resolution,
    failedFiles,
    manual,
    capabilities,
    requestedAudio,
    expectedFile,
  } = options
  // A file named by its id is that file wherever this request ranks it: what
  // the device saw since the list it chose from moves the positions (#2696).
  const chosen = expectedFile
    ? playbackFile(source) === expectedFile &&
      !failedFiles?.has(playbackFile(source))
    : (!manual || source.next === media.from + 1) &&
      untried(source.next, media.from, failedFiles, playbackFile(source))
  return (
    chosen &&
    mayOpen(source, options) &&
    (manual || !capabilities?.skipUnplayable || !source.unplayable) &&
    (!requestedAudio || mayHaveAudio(source, requestedAudio)) &&
    (!resolution || source.resolution === resolution) &&
    (!media.quality || media.quality === source.resolution)
  )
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

/** The numbered list, `more` of it to come while addons still answer. With
 * `whole`, or for a client that does not go on file by file, every addon is
 * waited for. */
async function numberedList(
  media: Media,
  options: Omit<Ranking, 'cached'> & SourceOptions,
  from: readonly Addon[],
  signal: AbortSignal,
  whole: boolean,
) {
  const numbers = sourceNumbers(options.play, !whole && begins(media, options))
  const { blocked, preferredFile, expectedFile, manual } = options
  const limit = Number(options.resolution ?? media.quality ?? Infinity)
  function enough(streams: Stream[], late: boolean) {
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
        compatibleTorrent(c, media, options) &&
        (expectedFile !== undefined ||
          (manual ? numbers.sent(c.hash) : good(c, options, limit))),
    )
  }
  const found = await discoverUntil(
    media,
    signal,
    from,
    options.refresh,
    mayStartEarly(options, whole) ? enough : undefined,
  )
  return {
    streams: numbers.files(found.streams),
    waiting: found.waiting,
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
  try {
    const ranking = { ...options, debrid: false as const }
    const signal = AbortSignal.timeout(SEARCH_MS)
    const list = await numberedList(media, ranking, from, signal, whole)
    const streams = await withLiveSeeds(list.streams)
    const choices = list.choices(rank(streams, ranking))
    // What is read of a file may move it in the play's next list (#5014).
    list.keep(choices, list.waiting > 0 || mayLackDecoder(options.capabilities))
    return {
      choices,
      more: list.waiting > 0 || undefined,
      toCome: toCome(list.waiting) || undefined,
    }
  } catch (error) {
    return { error: reason(error) }
  }
}
/** No candidate opened: how many were tried. */
class Tried extends Failure {
  constructor(
    readonly tried: number,
    restricted: boolean,
  ) {
    super(restricted ? 'file_restricted' : 'no_source')
  }
}
function rejectedFile(error: unknown) {
  if (
    !(error instanceof DebridFailure) ||
    (error.upstreamCode === undefined && !refusedFile(error))
  )
    return false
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
    rejected.add(playbackFile(selected))
    if (previous !== 'preparing' && refusedFile(error)) return 'file_restricted'
  }
  return previous
}

type Candidate = ReturnType<typeof rank>[number] & { next: number }

/** How a play opens files: through which keys each one, and until when. */
type Opening = {
  clients: readonly DebridClient[]
  waysOf: (file: Candidate) => Ways
  signal: AbortSignal
  /** How far the play goes into files whose listing names no language. */
  search: UnstatedSearch
  options: SourceOptions
  /** The keys open only what is cached: they are Chaves do Finder. */
  cachedOnly: boolean
  /** Which accounts a check leaves alone meanwhile. */
  turn: PlayTurn
  /** What the tracks reveal about language and compatibility. */
  languages: FileTrackChecks<Candidate, OpenedThrough>
  /** Looks for her language in the unstated files meanwhile (#5012). */
  beside?: SideSearch
}

/** A file that a debrid opened, and the key it opened through. */
type OpenedThrough = Awaited<ReturnType<typeof openReady>> & {
  checkedTracks?: boolean
  selected: Candidate
  client: DebridClient
}

/** How long a look waits for the tracks of the file it opened. */
const LOOK_READ_MS = 2500

/** How long what an account had is known by its list: the time of a search. */
const CONTENTS_MS = 10_000

type Accounts = {
  /** The keys that failed as a whole: the search asks them nothing more. */
  failed: Set<string>
  contents: Map<
    string,
    { at: number; list: ReturnType<DebridClient['contents']> }
  >
}
const accounts = new WeakMap<SideSearch, Accounts>()

/** What a search knows of the accounts, over the requests of its play. */
function accountsOf(beside: SideSearch) {
  const known = accounts.get(beside) ?? {
    failed: new Set(),
    contents: new Map(),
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
  waysOf: Opening['waysOf'],
) {
  const { failed, contents } = accountsOf(beside)
  const kinds = new Set([...files.values()].map((f) => f.kind ?? 'torrent'))
  // Its own time: the first look to end would end it for the others.
  const contentsOf = (client: DebridClient) => {
    const known = contents.get(client.account)
    if (known && Date.now() - known.at < CONTENTS_MS) return known.list
    const list = client.contents(AbortSignal.timeout(SEARCH_MS), kinds)
    contents.set(client.account, { at: Date.now(), list })
    return list
  }
  const usable = ({ client, fetches }: Way) =>
    !fetches && !failed.has(client.account)
  return async (id: string, signal: AbortSignal): Promise<LookedAt> => {
    const file = files.get(id)!
    const { now, later } = waysOf(file)
    const first = now.filter(usable)
    if (!first.length) throw new CannotLook()
    try {
      const { way, got } = await throughWays(
        { now: first, later: async () => (await later()).filter(usable) },
        signal,
        ({ client, id: entry }) =>
          asPlay(client.account, () =>
            unlessRefused(client, file, () =>
              openToLook(client, file, entry, contentsOf(client), signal),
            ),
          ),
      )
      const { client } = way
      const { opened, keep, drop } = got
      const { url, download } = opened
      if (!url) {
        drop()
        throw new CannotLook()
      }
      const fileIds = definiteFile(file, opened)
      const time = AbortSignal.any([AbortSignal.timeout(LOOK_READ_MS), signal])
      const tracks = await learnTracks({ fileIds, url, download }, client, time)
      if (signal.aborted) drop()
      signal.throwIfAborted()
      return { opened, keep, drop, read: { client, tracks } }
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
  const { options, search, languages, waysOf } = opening
  if (options.manual || options.readyDebrid || options.preparingOnly)
    return undefined
  const beside = search.beside()
  const { playing } = options
  if (!beside || !search.play || !playing) return undefined
  const files = filesToSearch(opening, compatible, playsNow)
  const { player, title } = playing
  searchesFor(player, { play: search.play, title, side: beside })
  if (readsAlone(beside, compatible)) return undefined
  const all = new Map(compatible.map((file) => [playbackFile(file), file]))
  beside.attend(
    [...all.keys()],
    [...files.keys()],
    {
      open: lookThrough(beside, files, waysOf),
      verdictOf(id, read) {
        const file = all.get(id)
        return file ? languages.verdict(file, read) : 'unread'
      },
    },
    options.failedFiles,
  )
  return beside
}

/** Why the search beside the play found the file not to open; undefined for one
 * that the service may still get ready. */
function failedBeside(beside: SideSearch | undefined, file: Candidate) {
  const outcome = beside?.outcomeOf(playbackFile(file))
  if (outcome?.kind !== 'failed' || notReady(outcome.error)) return undefined
  return refusedFile(outcome.error) ? 'file_restricted' : reason(outcome.error)
}

/** The file that the search beside the play has open, for the play. */
function takeFound(
  selected: Candidate,
  beside: SideSearch,
  { clients, options }: Opening,
): OpenedThrough | undefined {
  const accounts = clients.map(({ account }) => account)
  const look = beside.take(playbackFile(selected), accounts)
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
  if (outcome?.kind === 'failed')
    // Passed over with all the others that do not open (`tellFailed`).
    return options.step && failedBeside(beside, selected)
      ? new ReconsiderFile<Candidate>('failed beside')
      : outcome.error
  if (!outcome || languages.settled(selected)) return undefined
  if (outcome.kind === 'late') return languages.leave(selected, 'time over')
  // What its tracks say is known when the list is arranged again.
  return outcome.kind === 'read'
    ? new ReconsiderFile<Candidate>('read beside')
    : undefined
}

/** The file as the search beside the play left it: open, or why it is not. One
 * that the play is to open by itself is undefined. Throws `ReconsiderFile` when
 * another one goes first now. */
async function searched(selected: Candidate, opening: Opening) {
  const { beside, languages, signal } = opening
  if (!beside?.covers(playbackFile(selected))) return undefined
  await beside.over(signal)
  const found = takeFound(selected, beside, opening)
  if (found) return found
  if (languages.yields(selected))
    throw new ReconsiderFile<Candidate>('found beside')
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
 * nothing else is left: the player may wait for that one, as for any it asked
 * for itself. */
function leftPreparing(
  { beside, options }: Opening,
  compatible: readonly Candidate[],
) {
  if (!options.step || !beside) return undefined
  const isPreparing = (id: string) => {
    const outcome = beside.outcomeOf(id)
    return outcome?.kind === 'failed' && notReady(outcome.error)
  }
  if ([...(options.failedFiles ?? [])].some(isPreparing)) return undefined
  return compatible.find((file) => isPreparing(playbackFile(file)))
}

function advanceFile(
  selected: Candidate,
  reason: string,
  attempted: Set<string>,
  remaining: number,
) {
  return {
    advance: {
      fileId: playbackFile(selected),
      next: selected.next,
      reason,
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
  { client, id, patient, fetches }: Way,
  signal: AbortSignal,
  attempted: Set<string>,
  {
    ahead,
    readyOnly,
  }: { ahead?: SourceOptions['ahead']; readyOnly?: true } = {},
) {
  const givesUp = () => {
    ahead?.giveUp()
    return fail('preparing')
  }
  // A play that uses what a check added keeps it in the account.
  if (ahead && id !== undefined && ofCheck(client.account, id)) givesUp()
  const held = await inspectHeld(client, selected, id, signal)
    .then((ready) => heldForPlay(ready, id))
    .catch((error: unknown) => {
      // The time is over, and this may be what took it.
      if (signal.aborted) throw error
    })
  if (held)
    try {
      return await openReady(client, signal, held, attempted)
    } catch (error) {
      if (reason(error) !== 'no_source' || refusedFile(error)) throw error
    }
  if (ahead) givesUp()
  return addAndOpen(client, selected, signal, attempted, {
    patient,
    fetches,
    readyOnly,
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

type Open = (way: Way, signal: AbortSignal) => ReturnType<typeof openReady>

/** The file, open: as this play or the search beside it has it, else through the
 * first of `ways` that opens it. Throws `ReconsiderFile` when it turns out to
 * lack her language, or to be unstated and not read in time. */
async function openThrough(
  selected: Candidate,
  ways: Ways,
  opening: Opening,
  open: Open,
): Promise<OpenedThrough> {
  try {
    return (
      opening.languages.opened(selected) ??
      (await searched(selected, opening).catch((error: unknown) => {
        throw orLeftUnread(error, selected, opening, undefined)
      })) ??
      (await openAnew(selected, ways, opening, open))
    )
  } catch (error) {
    if (error instanceof ReconsiderFile) error.file = selected
    throw error
  }
}

/** Opens the file through the first of `ways` that does. */
async function openAnew(
  selected: Candidate,
  ways: Ways,
  opening: Opening,
  open: Open,
): Promise<OpenedThrough> {
  const { signal, turn, languages } = opening
  const passed = languages.passes(selected)
  if (passed) throw languages.leave(selected, passed)
  const limit = languages.limitOf(selected)
  const work = limit ? AbortSignal.any([signal, limit]) : signal
  try {
    const { way, got } = await throughWays(ways, work, (one) => {
      const opened = turn.through(one.client.account, () =>
        unlessRefused(one.client, selected, () => open(one, work)),
      )
      return limit ? untilOver(work, opened) : opened
    })
    const opened = { ...got, selected, client: way.client }
    await languages.check(selected, opened, work)
    if (languages.gives(selected))
      throw new ReconsiderFile<Candidate>('found beside')
    if (opening.options.capabilities?.skipUnplayable)
      selected.converts = way.client.converted !== undefined
    return opened
  } catch (error) {
    throw orLeftUnread(error, selected, opening, limit)
  } finally {
    if (limit) opening.search.ended()
  }
}

/** Opens the file that was looked at through `way`; the keys after it look at
 * it themselves. */
async function openInspected(
  selected: Candidate,
  { way, got }: { way: Way; got: ReadyFile | undefined },
  opening: Opening,
  attempted: Set<string>,
) {
  const { now, later } = opening.waysOf(selected)
  const others = now.filter(({ client }) => client !== way.client)
  const ways = { now: [way, ...others], later }
  return openThrough(selected, ways, opening, async (one, signal) => {
    const { client, id, patient } = one
    if (client !== way.client) return openFile(selected, one, signal, attempted)
    const held = await heldForPlay(got, id)
    return held
      ? openReady(client, signal, held, attempted)
      : addAndOpen(client, selected, signal, attempted, { patient })
  })
}

/** Whether the service would have to download the file: one whose client tells
 * its cache, and has it fetch the rest (#3454). */
const mustFetch = ({ now }: Ways) => now[0]?.fetches === true

/** What the account says of the file it holds, before `limit`. */
async function inspectThrough(
  source: Candidate,
  { waysOf, turn, search }: Opening,
  signal: AbortSignal,
  limit?: AbortSignal,
) {
  const work = limit ? AbortSignal.any([signal, limit]) : signal
  try {
    return await throughWays(waysOf(source), work, ({ client, id }) => {
      const held = turn.through(client.account, () =>
        inspectHeld(client, source, id, work),
      )
      return limit ? untilOver(work, held) : held
    })
  } finally {
    if (limit) search.ended()
  }
}

async function recoveryOpening(
  candidates: Candidate[],
  opening: Opening,
  all: Candidate[],
) {
  const { signal, options, cachedOnly } = opening
  const rejected = new Set<string>()
  const attempted = new Set(options.links)
  const failures = options.failures ?? new Map<string, string>()
  const { candidate, result } = await rankedRecovery(
    candidates,
    signal,
    async (source, work) => {
      if (opening.languages.passes(source)) return null
      const limit = opening.languages.limitOf(source)
      try {
        return await inspectThrough(source, opening, work, limit)
      } catch (error) {
        work.throwIfAborted()
        opening.languages.unopened(source)
        if (limit?.aborted) {
          console.info('Finder resolver debrid tracks', whyUnopened(error))
          return null
        }
        const reason = candidateFailure(error, source, rejected, 'no_source')
        failures.set(playbackFile(source), reason)
        rejected.add(playbackFile(source))
        return null
      }
    },
    'metadata',
  )
  const selected = candidate ?? candidates[0]!
  if (result) {
    try {
      signal.throwIfAborted()
      const opened = await openInspected(selected, result, opening, attempted)
      return { ...opened, skipped: rejected.size, rejected }
    } catch (error) {
      if (cachedOnly && forPeers(error, selected, options))
        return {
          independent: selected,
          skipped: rejected.size,
          rejected,
        }
      const reason = candidateFailure(error, selected, rejected, 'no_source')
      failures.set(playbackFile(selected), reason)
      rejected.add(playbackFile(selected))
    }
  }
  return advanceRecovery(candidates, selected, failures, attempted, all)
}

function advanceRecovery(
  candidates: Candidate[],
  selected: Candidate,
  failures: Map<string, string>,
  attempted: Set<string>,
  all: Candidate[],
) {
  // Hosts take their terminal diagnosis from advance. Keep the reason
  // attached to the file that received it, regardless of response order.
  const primary =
    candidates.find((c) => failures.get(playbackFile(c)) === 'preparing') ??
    candidates.find(
      (c) => failures.get(playbackFile(c)) === 'file_restricted',
    ) ??
    selected
  const fileId = playbackFile(primary)
  const failure = failures.get(fileId) ?? 'no_source'
  failures.delete(fileId)
  return advanceFile(
    primary,
    failure,
    attempted,
    remainingFiles(all) - failures.size,
  )
}

/** Whether the device's own peers play the file the debrid does not have
 * ready (#2578); one it refused stays out. */
const forPeers = (
  error: unknown,
  selected: Candidate,
  { independent }: SourceOptions,
) => notReady(error) && independent?.(selected) === true

/** Whether the service began to fetch the file. Nothing after it plays now, and
 * trying the next one would have that fetched as well (#3454). */
const isFetching = (error: unknown, ways: Ways) =>
  notReady(error) && mustFetch(ways)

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
  }: {
    skipped: number
    rejected: Set<string>
    attempted: Set<string>
    remaining: number
  },
) {
  if (forPeers(error, selected, options))
    return { independent: selected, skipped, rejected }
  if (options.manual && failure === 'file_restricted')
    options.failures?.set(playbackFile(selected), failure)
  return options.step
    ? advanceFile(selected, failure, attempted, remaining)
    : undefined
}

/** The first of `candidates` whose file the debrid opens (#2092): a dead
 * torrent or one without the file gives way to the next, a file still being
 * prepared too; an outage or a refused key ends the attempt at once. Out of
 * candidates, the failure is the first preparing, else `no_source` with how
 * many were tried. */
async function firstOpening(
  candidates: Candidate[],
  opening: Opening,
  all: Candidate[],
) {
  const { waysOf, options } = opening
  const attempted = new Set<string>(options.links)
  const rejected = new Set<string>()
  let failure = 'no_source'
  for (const [skipped, selected] of candidates.entries()) {
    // The device's own peers rank ahead of the debrid for it (#2578).
    if (selected.route === 'torrent')
      return { independent: selected, skipped, rejected }
    const ways = waysOf(selected)
    try {
      const opened = await openThrough(selected, ways, opening, (way, until) =>
        openFile(selected, way, until, attempted, { ahead: options.ahead }),
      )
      return { ...opened, skipped, rejected }
    } catch (error) {
      if (error instanceof ReconsiderFile) {
        error.failed = candidates.slice(0, skipped)
        error.rejected = rejected
      }
      failure = candidateFailure(error, selected, rejected, failure)
      const fetching = isFetching(error, ways)
      const answer = afterFailure(error, failure, selected, options, {
        skipped,
        rejected,
        attempted,
        remaining: remainingFiles(fetching ? [] : all),
      })
      if (answer) return answer
      if (fetching) break
    }
  }
  if (failure === 'preparing') fail('preparing')
  throw new Tried(candidates.length, failure === 'file_restricted')
}
async function rankedCandidates(
  media: Media,
  clients: readonly DebridClient[],
  options: SourceOptions,
  from: readonly Addon[],
  whole = false,
  deadline = AbortSignal.timeout(SEARCH_MS),
  // What a search ahead spends is not taken from the play's own.
  search = unstatedSearch(
    options.ahead ? { ...options, play: undefined } : options,
  ),
) {
  const signal = options.signal
    ? AbortSignal.any([deadline, options.signal])
    : deadline
  const debrid = {
    converts: clients.some((client) => client.converted !== undefined),
  }
  // The public listing can have other waiters. Only cancel this play’s private work.
  const listing = numberedList(
    media,
    { ...options, debrid, keys: clients.map(asRanked) },
    from,
    deadline,
    whole,
  )
  let others = async () => {}
  function arrange(streams: Stream[], keys: readonly PlayKey[], list: List) {
    const ranking = { ...options, debrid, keys }
    const files = list.choices(rank(streams, ranking))
    const allowed = files.filter((c) => !options.blocked?.has(playbackFile(c)))
    const compatible = allowed.filter((s) =>
      compatibleTorrent(s, media, options),
    )
    const known = (file: Candidate) =>
      debridWays(file, ranking, keys).map(({ client, held }) => ({
        client,
        id: held?.get(file.hash),
        patient: clients.length === 1,
        // Before the service says what it has cached, it is asked for no more
        // than that.
        fetches: client.fetch !== undefined && held?.has(file.hash) === false,
      }))
    const waysOf = (file: Candidate): Ways => ({
      now: known(file),
      later: async () => {
        await others()
        // Only one that holds it: none is made to fetch what another refused.
        return known(file).filter(({ id }) => id !== undefined)
      },
    })
    const playsNow = (file: Candidate) =>
      !file.unshown &&
      (isDirect(file) ||
        (!refusedNow(file, ranking) &&
          (!mustFetch(waysOf(file)) || options.independent?.(file) === true)))
    if (mayLead(options.preferredFile, compatible, playsNow))
      preferLastFile(compatible, options)
    const { waiting } = list
    return {
      ranking,
      files,
      allowed,
      compatible,
      keys,
      signal,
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
          files.some((file) => refusedNow(file, ranking))
        )
          list.keep(files, true)
      },
    }
  }
  const holdings = await timed('debrid-list', () =>
    heldByKeys(
      clients,
      { signal, cancelled: options.signal, listing },
      (list, known) => {
        const [first] = arrange(list.streams, known, list).compatible
        if (!first || !viaDebrid(first)) return undefined
        const [way] = debridWays(first, { ...options, debrid }, known)
        return way?.cached?.has(first.hash)
          ? { file: playbackFile(first), client: way.client }
          : undefined
      },
    ),
  )
  const { list, keys } = holdings
  others = holdings.others
  const holds = ({ hash }: Stream) => keys.some(({ held }) => held?.has(hash))
  // Seeds only matter for what the device plays as a torrent, and never for
  // what the debrid already holds (#2814).
  const counting = withLiveSeeds(
    list.streams,
    (s) => !isDirect(s) && !holds(s) && options.independent?.(s) === true,
  )
  if (mayStartEarly(options, whole)) {
    const now = arrange(list.streams, keys, list)
    if (leadsAnyway(now.compatible, holds, options, now.playsNow)) {
      list.keep(now.files, true)
      return now
    }
  }
  const counted = arrange(await counting, keys, list)
  const [lead] = counted.compatible
  if (list.waiting > 0 && !options.manual && lead && !counted.playsNow(lead))
    return rankedCandidates(
      media,
      clients,
      { ...options, everyAddon: true },
      from,
      whole,
      deadline,
      search,
    )
  list.keep(counted.files, list.waiting > 0)
  return counted
}
type List = Awaited<ReturnType<typeof numberedList>>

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
  { beside }: Opening,
  seen: Set<string>,
) {
  if (!error.file) return undefined
  const id = playbackFile(error.file)
  const why = [error.message, id, beside?.found?.id].join(' ')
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

/** What the play answers when no file is left to open. */
function withNothingLeft(opening: Opening, compatible: readonly Candidate[]) {
  const preparing = leftPreparing(opening, compatible)
  if (preparing)
    return advanceFile(
      preparing,
      'preparing',
      new Set(opening.options.links),
      0,
    )
  const came = compatible.filter((c) => !opening.languages.missed(c))
  throw new Tried(came.length, false)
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
          !(opening.options.step && failedBeside(opening.beside, c)),
      ),
    )
    if (!files.length) return withNothingLeft(opening, compatible)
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
  const { file, link, failed } = await firstAnswering(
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
  const { file, link, failed, behind } = await firstAnswering(compatible, {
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
function openWithDebrid(
  media: Media,
  opening: Opening,
  files: Candidate[],
  all: Candidate[],
) {
  const { options, waysOf } = opening
  const lead = files.findIndex((c) => !viaDebrid(c))
  const before = lead < 0 ? files : files.slice(0, lead)
  // What the search beside the play looks at is not looked at twice.
  const own = before.filter((c) => !opening.beside?.covers(playbackFile(c)))
  const recovery = own[0] === before[0] && heldRecovery(options, own, waysOf)
  return timed<
    Awaited<ReturnType<typeof recoveryOpening | typeof firstOpening>>
  >(
    'debrid-open',
    () =>
      recovery
        ? // It fetches nothing: that is for when none of these opens.
          recoveryOpening(
            own.filter((c) => !mustFetch(waysOf(c))),
            opening,
            all,
          )
        : firstOpening(firstBatch(media, opening, files), opening, all),
    (opened) => 'url' in opened,
  )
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
      waysOf(selected),
      opening,
      (way, until) =>
        openFile(selected, way, until, attempted, { readyOnly: true }),
    )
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
    options.step &&
    !options.preparingOnly &&
    options.failedFiles?.size &&
    candidates.some((c) => waysOf(c).now.some(({ id }) => id)),
  )

/** A stepped play tries every candidate; an older client, a few. */
function firstBatch(
  media: Media,
  { options, cachedOnly }: Opening,
  compatible: Candidate[],
) {
  if (options.step) return compatible
  if (cachedOnly) return compatible.slice(0, CACHED_BATCH)
  return compatible.slice(0, media.from > 0 ? 1 : LEGACY_BATCH)
}

const advancing = <A extends { remaining: number }>(
  advance: A,
  waiting: number,
) => ({ ...advance, remaining: advance.remaining + toCome(waiting) })

/** What the answer says of the files besides the one it opens. */
function whatIsLeft(
  rejected: Set<string>,
  options: SourceOptions,
  compatible: Candidate[],
  allowed: Candidate[],
  waiting: number,
) {
  const left = options.step
    ? compatible
    : allowed.filter((c) => mayOpen(c, options))
  return {
    remaining:
      options.step || waiting > 0
        ? remainingFiles(left, toCome(waiting)) - rejected.size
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

export async function resolveAddon(
  media: Media,
  access: DebridAccesses,
  options: SourceOptions,
  authorize: Authorize,
  from: readonly Addon[] = listed,
): Promise<Response | (Played & { error?: undefined }) | Unplayed> {
  const turn = playTurn()
  const played = await throughPool(
    clientsOf(access),
    options.signal,
    (clients) => {
      // What a key that failed said of a file is not said by the others.
      options.failures?.clear()
      // All of them are asked what they hold.
      turn.hold(clients.map(({ account }) => account))
      return resolveThrough(media, clients, { options, turn }, authorize, from)
    },
  ).finally(() => turn.end())
  if ('answer' in played) return played.answer
  const { error, failure } = played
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

/** Whether the browser opens the file, and the converter is known to be down
 * (#4917) or failed this file (#4918): the page does not wait for it. A file
 * she picked is still asked for. */
const skipsConverter = (
  { selected, client }: Opened,
  { manual, converterFailed }: SourceOptions,
) =>
  client.converted !== undefined &&
  !selected.needsConverter &&
  (converterKnownDown() || (!manual && converterFailed?.(selected) === true))

/** What the answer says of the file that opened, and of the key it opened
 * through. */
function playedFile(played: Opened, options: SourceOptions) {
  const { selected, url, linkId, download, skipped, client, ...opened } = played
  const { step, failedFiles, capabilities } = options
  keyWorks(client)
  const tracksIds = definiteFile(selected, opened)
  // What is known is of that file, and not of another one opened for it.
  const alone = tracksIds !== undefined && selected.selfSufficient === true
  return {
    url,
    /** The key that opened it. */
    client,
    /** It plays by itself for whoever asks: no converter, no Motor (#3315). */
    selfSufficient: alone || undefined,
    /** The torrent file behind the link, which names it for the
     * Impressão do áudio (#1947): the link itself changes. */
    file: { infoHash: selected.hash, fileIdx: selected.index ?? 0 },
    /** The ids its Faixas do arquivo are kept by (#3314), when it has any. */
    tracksIds,
    checkedTracks: opened.checkedTracks,
    linkId: step ? linkId : undefined,
    /** The app reads both ends of the file at once with it (#3640). */
    size: opened.size,
    download,
    /** A page reads only the links of a debrid that converts. */
    converts: client.converted ? undefined : (false as const),
    converterDown: skipsConverter(played, options) || undefined,
    fileId: failedFiles && playbackFile(selected),
    next: selected.next,
    /** Sources before it that did not open (#2092). */
    skipped,
    resolution: selected.resolution,
    audio: playedAudio(selected, tracksIds !== undefined),
    /** A browser opens it as it is; otherwise it goes through the remux. */
    native: alone || playsAsItIs(selected, capabilities),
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
  link,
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
) {
  const { file, link, failed } = await firstAnswering(files, options)
  const dead = new Set(failed)
  return {
    selected: link ? undefined : file,
    linked:
      file &&
      link &&
      linkedFile({ link, direct: file, skipped: failed.length }, options),
    rejectedFiles: failed.length ? failed.map(playbackFile) : undefined,
    left: files.filter((c) => !dead.has(c)),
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

/** How a play opens its `candidates`, with the search beside it. */
function openingOf(
  candidates: Awaited<ReturnType<typeof rankedCandidates>>,
  { clients, options, turn }: Pick<Opening, 'clients' | 'options' | 'turn'>,
): Opening {
  const { ranking, compatible, signal, search, waysOf, playsNow } = candidates
  const alone: Opening = {
    clients,
    waysOf,
    signal,
    search,
    options,
    cachedOnly: clients.every((client) => client.cachedOnly),
    turn,
    languages: new FileTrackChecks(
      compatible,
      options,
      search,
      videoChecks(options, ranking, waysOf),
    ),
  }
  return { ...alone, beside: besidePlay(alone, compatible, playsNow) }
}

async function resolveThrough(
  media: Media,
  clients: readonly DebridClient[],
  { options, turn }: Pick<Opening, 'options' | 'turn'>,
  authorize: Authorize,
  from: readonly Addon[],
) {
  const candidates = await rankedCandidates(media, clients, options, from)
  const { allowed, compatible, signal, search, waiting } = candidates
  const [first] = compatible
  // Only a file the debrid opens is asked of it beside the device's peers.
  if (!first || (options.readyDebrid && isDirect(first)))
    return fail('no_source')
  const denied = await authorize()
  if (denied) return denied
  signal.throwIfAborted()
  options.resume?.weigh(new Set(compatible.map(playbackFile)))
  const opening = openingOf(candidates, { clients, options, turn })
  const { beside } = opening
  const opened = await (
    options.readyDebrid
      ? openBeside(opening, first)
      : openInLanguage(media, opening, compatible)
  )
    .catch((error: unknown) => {
      // Who asked is gone, and nobody waits for the search.
      if (options.signal?.aborted) beside?.stop()
      else beside?.unanswered()
      throw error
    })
    .finally(() => {
      candidates.keepNumbers()
      tellFailed(opening, compatible)
    })
  if ('advance' in opened) {
    beside?.answered(undefined)
    return { advance: advancing(opened.advance, waiting), choices: allowed }
  }
  playerGot(options.playing, search.play)
  const left = whatIsLeft(
    opened.rejected,
    options,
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
    learned: goesOn(opened, beside, opening.languages),
  }
}

/** What the answer tells the search beside the play: it ends once the file that
 * plays is known to have her language, and begins once that one is found to lack
 * it, or to have a picture the device does not show. Answers what to do with the tracks that are read after the answer. */
function goesOn(
  opened: OpenedRanked | Awaited<ReturnType<typeof openBeside>>,
  beside: SideSearch | undefined,
  languages: FileTrackChecks<Candidate, OpenedThrough>,
) {
  if (!beside) return undefined
  if (!('url' in opened)) {
    const file = 'direct' in opened ? opened.direct : opened.independent
    beside.answered(playbackFile(file))
    return undefined
  }
  const { selected, client } = opened
  beside.answered(playbackFile(selected))
  if (languages.serves(selected)) beside.stop()
  return (tracks: FileTracks) => {
    const verdict = languages.verdict(selected, { tracks, client })
    if (verdict === 'proven') beside.stop()
    // The player leaves the file for the same: no language, or no picture.
    else if (verdict === 'lacks' || verdict === 'unshown') beside.start()
  }
}
function resolutionDiagnostic(error: unknown) {
  const failure = error instanceof DebridFailure ? error : undefined
  return {
    diagnostic: failure?.diagnostic,
    upstreamCode: failure?.upstreamCode,
    upstreamStatus: failure?.upstreamStatus,
    tried: error instanceof Tried ? error.tried : undefined,
  }
}

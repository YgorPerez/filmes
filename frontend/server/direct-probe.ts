// Asks a Direct HTTP link for its file before a player gets it (#3602), so a
// dead one is skipped here. A link comes from outside: every address on the
// way to the file has to be a public one (`public-fetch.ts`). The log says how
// a link failed, and never which one.
import { manifestTracks } from './hls-relay'
import type { Stream } from './addons/stremio'
import {
  isDirect,
  isHls,
  playbackAccount,
  unsupportedLink,
  type DirectHttp,
} from './direct-http'
import {
  askedLanguages,
  forgetLinkTracks,
  heardIn,
  isPlaylist,
  lacksAudio,
  learnLinkTracks,
  linkAudio,
  linkTracks,
  speaksAny,
  unproven,
  type LinkTracks,
} from './direct-tracks'
import {
  audioOf,
  isUnstated,
  knownAlternative,
  mayHaveOneOf,
  yieldsUnread,
} from './heard-audio'
import type { Ahead } from './debrid-files'
import { observeCandidate } from './playback-stages'
import { playCounter, playMemory } from './play-counter'
import { fetchPublic, LinkFailure, linkFailureOf } from './public-fetch'
import { lacksDecoder, withTrackCodecs } from './self-sufficient'
import { takesLink, type Ranking } from './sources'
import { isLower, needsProof } from './unstated-search'

const WAIT_MS = 2500
/** How long the best link is waited for alone. From then on, one more of the links
 * after it is asked for each time this passes: a few silent ones in a row took over
 * ten seconds of a play, 2.5 s each. The order in which they play stays. */
const ALONE_MS = 500
/** How long a better link that is still awaited has, once one of the same height
 * proved the language: as in the search of the debrid's files (#5012). */
const GRACE_MS = 750
/** The links asked for at once (#5009). */
const MOST_AT_ONCE = 4
/** How much longer than without them the links set aside may keep a play waiting,
 * all of them together (#6078). They began beside the ones before them. */
const EXTRA_MS = 1000
/** How long the links of one request may take, however many there are: what
 * twelve silent ones took before #6078, and `EXTRA_MS`. */
const TOTAL_MS = 9500
/** How long the answer of a link serves the other requests of its play. */
const ANSWER_MS = 5 * 60_000
const DEAD_MS = 15 * 60_000
const MOST_DEAD = 5000
/** The links one play asks for, over all its requests. */
const MOST_PROBES = 5
/** Of them, how many may name no language, while something after them may have
 * the one asked for (#3778). */
const MOST_UNSTATED = 3
/** The ones set aside at that limit that get their turn all the same, before a
 * worse file plays (#6078): over all the requests of a play, and apart from its
 * five. */
const MOST_ASIDE = 4

/** When each link that failed is asked for again, by its hash. */
const dead = new Map<string, number>()
/** How many links each play asked for. */
const plays = playCounter()
/** The same for the ones that were set aside first. */
const asides = playCounter()
type PlayLinks = {
  /** The links that answered, and when. */
  open: Map<string, { link: OpenLink; at: number }>
  /** The ones that did not answer yet. They go on after the request that asked
   * for them, so nobody asks again for an answer on its way. */
  running: Map<string, Early>
  /** The ones that did not answer before their turn: from then on, they are only
   * asked for at it. */
  silent: Set<string>
  /** The ones whose turn came: each counts once. */
  counted: Set<string>
}
/** What each play knows of its links: the player asks again after a failure. */
const noLinks = (): PlayLinks => ({
  open: new Map(),
  running: new Map(),
  silent: new Set(),
  counted: new Set(),
})
const playLinks = playMemory(noLinks)

/** Forgets every link and play: for tests. */
export function forgetDirectLinks() {
  dead.clear()
  plays.clear()
  asides.clear()
  playLinks.clear()
  forgetLinkTracks()
}

/** The link is not asked for again for a while. */
function rest({ hash }: Stream) {
  dead.delete(hash)
  dead.set(hash, Date.now() + DEAD_MS)
  const oldest = dead.keys().next().value
  if (dead.size > MOST_DEAD && oldest !== undefined) dead.delete(oldest)
}

export type OpenLink = {
  /** Where the file is, after the redirects: what was checked is what
   * plays. */
  url: string
  serverOnly?: boolean
  hls?: boolean
  allowRequest?: DirectHttp['allowRequest']
  headers?: Record<string, string>
  /** What its header or its playlist says it has, for a play that asks for a language. */
  tracks?: LinkTracks
  /** It opened, and the time was over before its tracks were read. */
  late?: boolean
}

/** A whole video file below this, in bytes, is no title: an addon lists a clip
 * of some 150 KB that says why it has no file (#6083). Over the shortest title
 * (`SHORTEST_TITLE`) it leaves less than 100 kbit/s for picture and sound. */
const SMALLEST_TITLE = 1_000_000

/** Whether what answered is a whole video too small for any title. One that
 * states no size, or zero, may be anything; a playlist goes by its seconds. */
function isNoticeSize(reply: Response, type: string) {
  if (!type.startsWith('video/')) return false
  const range = reply.headers.get('content-range')
  const size = Number(
    range ? range.split('/').at(-1) : reply.headers.get('content-length'),
  )
  return size > 0 && size < SMALLEST_TITLE
}

/** Asks for the head of the file, or for its first byte where the host gives
 * no head. */
async function reach(direct: DirectHttp, signal: AbortSignal) {
  const { url, headers = {}, allowRequest } = direct
  const found = await fetchPublic(url, {
    method: 'HEAD',
    headers,
    signal,
    allowRequest,
  })
  if (found.reply.status !== 405 && found.reply.status !== 501) return found
  signal.throwIfAborted()
  return fetchPublic(url, {
    method: 'GET',
    allowRequest,
    headers: { ...headers, Range: 'bytes=0-0' },
    signal,
  })
}

type Reached = { reply: Response; url: URL; type: string }

/** Throws for what answered in the place of a title: a page, a format that no
 * player here opens, or an addon's notice. */
function refuseOthers(
  { reply, url, type }: Reached,
  { isNotice }: Pick<DirectHttp, 'isNotice'>,
) {
  if (/^(?:text\/html|application\/(?:xhtml\+xml|json))/.test(type))
    throw new LinkFailure('page')
  if (unsupportedLink(url) || type.startsWith('application/dash+xml'))
    throw new LinkFailure('unplayable')
  const isClip = !isPlaylist({ url, type }) && isNoticeSize(reply, type)
  if (isClip || isNotice?.(url)) throw new LinkFailure('notice')
}

/** Whether only the server may use the address. A shared addon can list a signed
 * CDN playlist without its configuration in the URL. Decide before inspecting
 * tracks so its children are validated. */
const isServerOnly = (
  direct: DirectHttp,
  { url, type }: Pick<Reached, 'url' | 'type'>,
) =>
  (direct.relay && !direct[playbackAccount]) ||
  direct.showsAddon(url) ||
  (isPlaylist({ url, type }) && direct.showsAddon(new URL(direct.url))) ||
  undefined

async function probe(direct: DirectHttp, signal: AbortSignal) {
  const { reply, url } = await reach(direct, signal)
  // Only what it says of the file counts; an error here loses nothing.
  reply.body?.cancel().catch(() => {})
  if (!reply.ok) throw new LinkFailure('status', reply.status)
  const type = reply.headers.get('content-type')?.toLowerCase() ?? ''
  refuseOthers({ reply, url, type }, direct)
  return { url, type, serverOnly: isServerOnly(direct, { url, type }) }
}

async function privatePlaylist(
  direct: DirectHttp,
  url: URL,
  signal: AbortSignal,
) {
  const found = await fetchPublic(url.href, {
    method: 'GET',
    headers: { ...direct.headers, 'Accept-Encoding': 'identity' },
    signal,
    allowRequest: direct.allowRequest,
  })
  const tracks = await manifestTracks(
    found.reply,
    found.url,
    direct.allowRequest,
  )
  return tracks && { ...tracks, playlist: true as const }
}

type Device = Pick<Ranking, 'browser' | 'motor' | 'capabilities'>

const browserTakesType = (type: string, { motor, capabilities }: Device) =>
  /^video\/(?:mp4|webm)\b/.test(type) ||
  (/^video\/(?:x-)?matroska\b/.test(type) &&
    capabilities?.repackage?.includes('mkv') === true &&
    (capabilities?.proxy === true || motor === true))

/** Whether the device plays what the link turned out to be, where its name
 * did not say. */
function deviceTakes(
  { filename }: Stream,
  { url, type }: { url: URL; type: string },
  device: Device,
) {
  const { browser, motor, capabilities } = device
  // The app knows a list of pieces by the end of its address.
  if (isPlaylist({ url, type }))
    return capabilities?.linkHeaders === true && !browser && isHls(url)
  if (!browser && !motor) return true
  return filename !== undefined || browserTakesType(type, device)
}

type Asked = Omit<Ranking, 'debrid'> & {
  /** The play the request is part of, when the client names it. */
  play?: string
  /** She picked the file by hand: that one is always asked for. */
  manual?: boolean
  /** The last file she watched of the title. */
  preferredFile?: string
  signal?: AbortSignal
  /** Nobody asked for the play yet: nothing here counts for it (#4334). */
  ahead?: Pick<Ahead, 'giveUp'>
  /** The time for the ones that name no language is over (#3778). */
  enough?: AbortSignal
}

/** How many links the play asked for, with those of this request. */
const askedSoFar = (
  { play, manual, ahead }: Asked,
  inThis: number,
  counted = plays,
) => (play === undefined || manual || ahead ? inThis : counted.of(play))

const isDead = ({ hash }: Stream) => (dead.get(hash) ?? 0) > Date.now()

function tracksForLink(
  file: Stream,
  found: { url: URL; type: string },
  asked: Asked,
  signal: AbortSignal,
) {
  const codecs = checksCodecs(asked)
  const video = codecs && !file.codec
  // Only its list tells an addon's notice from the title (#5130).
  if (askedLanguages(asked) || video || isPlaylist(found))
    return learnLinkTracks(file, found, signal)
  return codecs ? linkTracks(file.hash) : undefined
}

type Heard = {
  /** It is open, before its tracks are read. */
  onOpen?: (link: OpenLink) => void
  /** It did not answer in time: true when that says nothing against it. */
  onTimeout?: () => boolean
}

/** What was listed, without its headers once the link led to another host: the
 * redirect policy stays for subsequent inspections and seeks. */
const afterRedirects = (listed: DirectHttp, { origin }: URL) =>
  listed.headers && new URL(listed.url).origin !== origin
    ? { ...listed, headers: undefined }
    : listed

/** Says why the link of `file` does not play, and lets a dead one rest. */
function tellFailure(
  file: Stream,
  { kind, detail }: ReturnType<typeof linkFailureOf>,
  { ahead }: Asked,
  onTimeout: Heard['onTimeout'],
) {
  if (kind !== 'unplayable') {
    // The play asks for it again, and may well get it.
    if (ahead) ahead.giveUp(`link ${kind}`)
    else if (kind !== 'timeout' || !onTimeout?.()) rest(file)
  }
  console.warn(
    'Finder resolver direct',
    kind,
    ...(detail === undefined ? [] : [detail]),
  )
}

/** The link of `file`, once it answered; undefined for one that does not play,
 * which is not asked for again for a while when it is dead. */
async function openLink(
  file: Stream,
  asked: Asked,
  { onOpen, onTimeout }: Heard = {},
) {
  const deadline = AbortSignal.timeout(WAIT_MS)
  const signal = asked.signal
    ? AbortSignal.any([deadline, asked.signal])
    : deadline
  try {
    observeCandidate(file, 'attempted')
    const listed = file.direct!
    const found = await probe(listed, signal)
    const hls = found.serverOnly && isPlaylist(found)
    const direct = afterRedirects(listed, found.url)
    if (!deviceTakes(file, found, asked)) throw new LinkFailure('unplayable')
    const open: OpenLink = {
      url: found.url.href,
      serverOnly: found.serverOnly,
      hls,
      headers: direct.headers,
      allowRequest: direct.allowRequest,
    }
    // A private playlist is checked by reading it, and does not play before.
    if (!hls) onOpen?.({ ...open, late: true })
    const tracks = hls
      ? await privatePlaylist(direct, found.url, signal)
      : await tracksForLink({ ...file, direct }, found, asked, signal)
    asked.signal?.throwIfAborted()
    return { ...open, tracks, late: !tracks && deadline.aborted }
  } catch (error) {
    // Whoever asked is gone: it says nothing of the link.
    asked.signal?.throwIfAborted()
    tellFailure(file, linkFailureOf(error, signal), asked, onTimeout)
  }
}

const checksCodecs = (asked: Asked) =>
  !asked.manual && asked.capabilities?.skipUnplayable

/** A link in another language than the one asked for, or one nobody could tell
 * it of (`unstated`), open once it was. */
type Behind<F> = { file: F; link?: OpenLink; unstated?: boolean }

/** A link that was asked for, maybe before its turn. */
type Early = {
  link: Promise<OpenLink | undefined>
  stop: AbortController
  /** Its turn came. */
  turned?: boolean
  /** It is open, and its tracks may still be read. */
  opened?: OpenLink
  /** It has one of the four places. Until then it waits for one. */
  begun?: true
  /** The requests of the play that wait for it: none stops it for another. */
  heldBy: Set<object>
}

/** Whether the listing of `file` names one of the `languages`. */
const names = (file: Stream, languages: readonly string[]) =>
  !isUnstated(file) && speaksAny(audioOf(file), languages)

/** The links of one request: which it asks for, and which do not answer. */
class Links<F extends Stream> {
  readonly failed: F[] = []
  /** The links that do not have her language, best first. */
  private readonly behind: Behind<F>[] = []
  /** The open ones that the device has no decoder for (#5014), after those. */
  private readonly dark: { file: F; link: OpenLink }[] = []
  private readonly early = new Map<F, Early>()
  private count = 0
  /** The ones that were not asked for: `MOST_UNSTATED` others were. */
  private aside: F[] = []
  /** Those of them whose turn came after all, or that were asked for early. */
  private readonly second = new Set<F>()
  private readonly wasAside = new Set<F>()
  private secondCount = 0
  /** The open ones whose language nobody could tell, best first. */
  private readonly unread: { file: F; link: OpenLink }[] = []
  /** Every other file had its turn. */
  private ending = false
  /** What the links set aside may still keep the play waiting. */
  private extra = EXTRA_MS
  private readonly until = performance.now() + TOTAL_MS
  /** What the play knows, or this request alone. */
  private readonly known: PlayLinks
  /** Hears that a link asked for early proved the language. */
  private onProven = () => {}
  /** The next one waits for one of the four places. */
  private held = false
  /** Hears that a link no longer takes one of the four places. */
  private onRoom = () => {}
  /** When the tracks of each link asked for proved the language. */
  private readonly provenAt = new Map<F, number>()
  /** The ones whose time was over in this request. */
  private readonly wasLeft = new Set<F>()
  /** Ends the wait of this request alone. */
  private readonly gone = Promise.withResolvers<never>()

  constructor(
    private readonly files: readonly F[],
    private readonly asked: Asked,
  ) {
    const { play, manual, ahead } = asked
    const kept = manual || ahead ? undefined : playLinks.of(play)
    this.known = kept ?? noLinks()
    this.goesOn = kept !== undefined
    this.gone.promise.catch(() => {})
    asked.signal?.addEventListener('abort', this.leave)
  }

  private readonly goesOn: boolean
  /** Whoever asked is gone: what no other request waits for is stopped. */
  private readonly leave = () => {
    const reason: unknown = this.asked.signal?.reason
    this.gone.reject(reason)
    this.letGo(true, reason)
  }

  /** Waits for no link any more, and `stops` those that nobody waits for. */
  private letGo(stops: boolean, reason?: unknown) {
    for (const [hash, early] of this.known.running) {
      early.heldBy.delete(this)
      if (early.heldBy.size || !stops) continue
      this.known.running.delete(hash)
      early.stop.abort(reason)
    }
  }

  /** Asks for the best of the links in `after` not asked for yet, within what the play
   * may ask for. It counts for the play only at its turn. */
  private askNext(after: readonly F[], waited: F) {
    if (this.asked.signal?.aborted) return
    // One place is for the file that comes after the ones set aside.
    const most = this.second.has(waited) ? MOST_AT_ONCE - 1 : MOST_AT_ONCE
    if (this.known.running.size >= most) this.dropStale()
    this.held = this.known.running.size >= most
    if (this.held) return
    const next = this.nextOf(after)
    if (!next) return
    if (!this.hasRoom(next) && !this.hasSecondRoom(next, after)) return
    this.early.set(next, this.hearOf(next))
  }

  /** The best link before any other kind of file that nobody asked for, and that
   * may still play. */
  private nextOf(after: readonly F[]) {
    const end = after.findIndex((file) => !isDirect(file))
    return (end < 0 ? after : after.slice(0, end)).find(
      (file) =>
        !this.early.has(file) &&
        !this.known.silent.has(file.hash) &&
        !isDead(file) &&
        !lacksAudio(
          linkTracks(file.hash),
          askedLanguages(this.asked),
          file.saysMulti,
        ),
    )
  }

  /** Asks for `file`, and says when its tracks prove the language. */
  private hearOf(file: F) {
    const early = this.ask(file)
    early.heldBy.add(this)
    // Its turn may never come, and then nobody hears that it was stopped.
    early.link.then(
      (link) => {
        if (!link || !this.proves(file, link)) return
        this.provenAt.set(file, performance.now())
        this.onProven()
      },
      () => {},
    )
    return early
  }

  /** The best link that proved the language after its time was over: it has its
   * turn again before any other. */
  readyAgain() {
    return [...this.early.keys()].find(
      (file) => this.wasLeft.has(file) && this.provenAt.has(file),
    )
  }

  /** Asks for `file`, unless the play did and hears of it yet. */
  private ask(file: F): Early {
    const { open, running } = this.known
    const { hash } = file
    const found = running.get(hash)
    // One left silent by an earlier request has all its time from its turn on.
    if (found?.turned || found?.opened || found?.heldBy.size) return found
    if (found) this.drop(hash, found)
    const stop = new AbortController()
    const known = this.answered(file)
    if (known) return { link: Promise.resolve(known), stop, heldBy: new Set() }
    if (running.size >= MOST_AT_ONCE) this.dropLast()
    const early: Early = {
      link: Promise.resolve(undefined),
      stop,
      heldBy: new Set(),
    }
    running.set(hash, early)
    const settle = (link?: OpenLink) => {
      if (running.get(hash) === early) running.delete(hash)
      if (link) open.set(hash, { link, at: performance.now() })
      this.onRoom()
    }
    early.link = this.begin(file, early)
    early.link.then(settle, () => settle())
    return early
  }

  /** Opens `file` once it has one of the four places. */
  private async begin(file: F, early: Early) {
    const { signal } = early.stop
    for (;;) {
      const others = [...this.known.running.values()].filter((o) => o.begun)
      if (others.length < MOST_AT_ONCE) break
      await Promise.race(others.map(({ link }) => link.catch(() => {})))
      signal.throwIfAborted()
    }
    early.begun = true
    return openLink(
      file,
      { ...this.asked, signal },
      {
        onOpen: (link) => {
          early.opened = link
        },
        onTimeout: () => {
          if (!early.turned) this.known.silent.add(file.hash)
          return !early.turned
        },
      },
    )
  }

  private drop(hash: string, early: Early) {
    this.known.running.delete(hash)
    this.known.silent.add(hash)
    early.stop.abort()
  }

  /** Stops the last link that no other request waits for: the one whose turn it
   * is goes first. */
  private dropLast() {
    const last = [...this.known.running].findLast(([, { heldBy }]) =>
      [...heldBy].every((request) => request === this),
    )
    if (!last) return
    const [hash, early] = last
    for (const [file, one] of this.early)
      if (one === early) this.early.delete(file)
    this.drop(hash, early)
  }

  /** Stops what an earlier request left silent, when that has the places. */
  private dropStale() {
    for (const [hash, one] of this.known.running)
      if (!one.heldBy.size && !one.turned && !one.opened) this.drop(hash, one)
  }

  /** What `file` answered to this play a while ago. */
  private answered({ hash }: F) {
    const found = this.known.open.get(hash)
    return found && performance.now() - found.at < ANSWER_MS
      ? found.link
      : undefined
  }

  /** Whether the tracks of an open link have the language, in a file that the
   * device plays. */
  private proves(file: F, { tracks }: OpenLink) {
    const languages = askedLanguages(this.asked)
    if (!tracks || !languages || !speaksAny(heardIn(tracks), languages))
      return false
    if (!checksCodecs(this.asked)) return true
    const read = { ...file, ...withTrackCodecs(file, tracks) }
    return this.shows(read) && takesLink(read, { ...this.asked, debrid: false })
  }

  /** Whether an unstated `file` past the first three is asked for already, as one
   * that would be set aside: not while one that names the language goes first. */
  private hasSecondRoom(file: F, after: readonly F[]) {
    const languages = askedLanguages(this.asked)
    if (!languages || !yieldsUnread(file, this.asked)) return false
    if (this.asked.enough?.aborted) return false
    const goesFirst = (one: F) =>
      !this.early.has(one) &&
      names(one, languages) &&
      !isLower(one, file, this.asked)
    if (after.some(goesFirst)) return false
    if (!this.hasRoom(file, true)) return false
    this.second.add(file)
    return true
  }

  /** Whether the play may ask for `file` beside the ones it waits for. */
  private hasRoom(file: F, second = this.second.has(file)) {
    if (this.ending) return this.isOfFive(file)
    const beside = [...this.early.keys()].filter(
      (one) => this.second.has(one) === second,
    ).length
    if (second) return this.secondSoFar() + beside < MOST_ASIDE
    const asks = askedSoFar(this.asked, this.count)
    const most = yieldsUnread(file, this.asked) ? MOST_UNSTATED : MOST_PROBES
    return asks + beside < most
  }

  /** At the end, whether `file` is still one of the five that a play waits for in
   * full, with the ones set aside before it. */
  private isOfFive(file: F) {
    const before = this.files.filter(
      (one) =>
        this.rankOf(one) < this.rankOf(file) &&
        (this.early.has(one) ||
          (this.second.has(one) && this.known.counted.has(one.hash))),
    )
    return askedSoFar(this.asked, this.count) + before.length < MOST_PROBES
  }

  private secondSoFar() {
    return askedSoFar(this.asked, this.secondCount, asides)
  }

  /** Whether the play had all it may ask for, and `file` would be one more. */
  private isPastLimit(file: F) {
    if (this.second.has(file) || this.answered(file)) return false
    const asks = askedSoFar(this.asked, this.count)
    return asks >= MOST_PROBES || (this.ending && !this.hasRoom(file))
  }

  /** Counts `file` for the play; false once the play had all it may ask for. */
  private takes(file: F) {
    if (this.known.counted.has(file.hash)) return true
    if (this.isPastLimit(file)) {
      console.info('Finder resolver direct set aside unasked', 'play limit')
      return false
    }
    const second = this.second.has(file)
    this.known.counted.add(file.hash)
    if (second) this.secondCount++
    else this.count++
    const { play, manual, ahead } = this.asked
    if (!manual && !ahead) (second ? asides : plays).add(play)
    return true
  }

  /** How long `file` may still keep the play waiting. With nothing as good open,
   * one set aside also has what the dead ones left of the time of a first link. */
  private timeFor(file: F) {
    const left = this.until - performance.now()
    if (!this.second.has(file) || (this.ending && this.isOfFive(file)))
      return Math.max(0, left)
    const isAsGood = (one: { file: F }) => !isLower(one.file, file, this.asked)
    const waits = !this.asked.enough?.aborted && !this.unread.some(isAsGood)
    const spare = waits ? left - TOTAL_MS + WAIT_MS : 0
    return Math.max(0, Math.min(left, Math.max(this.extra, spare)))
  }

  /** Asks for the ones `after` `file` while it is waited for. Returns what stops
   * that. */
  private askMeanwhile(file: F, after: readonly F[]) {
    const timer = setInterval(() => this.askNext(after, file), ALONE_MS)
    // The ones set aside share their time: they are asked for together.
    if (this.second.has(file)) for (const _ of after) this.askNext(after, file)
    this.onRoom = () => {
      if (this.held) this.askNext(after, file)
    }
    return () => {
      this.onRoom = () => {}
      clearInterval(timer)
    }
  }

  /** Calls `pass` once a link as good as `file` proved the language and `file` had
   * its `GRACE_MS`. Returns what stops that. */
  private passOnceProven(file: F, pass: () => void) {
    let grace: ReturnType<typeof setTimeout> | undefined
    this.onProven = () => {
      const since = this.provenSince(file)
      if (grace !== undefined || since === undefined) return
      const left = Math.max(0, since + GRACE_MS - performance.now())
      grace = setTimeout(pass, left)
    }
    this.onProven()
    return () => {
      this.onProven = () => {}
      clearTimeout(grace)
    }
  }

  /** Goes on without the tracks of `file`: its link when it is open already. */
  private goOnWithout(file: F, early: Early, why: 'passed' | 'left') {
    if (why === 'left') {
      this.early.set(file, early)
      this.wasLeft.add(file)
    } else if (!this.goesOn) early.stop.abort()
    return early.opened ?? why
  }

  /** The link of `file`, asking for the ones `after` it while it is silent.
   * 'passed' when one of them proved the language and this one took too long;
   * 'left' when its time was over, and it may still answer. */
  private async answerOf(file: F, after: readonly F[]) {
    const early = this.early.get(file) ?? this.hearOf(file)
    this.early.delete(file)
    early.turned = true
    if (this.asked.ahead || this.asked.manual) return early.link
    const began = performance.now()
    const stopAsking = this.askMeanwhile(file, after)
    const cut = Promise.withResolvers<'passed' | 'left'>()
    const limit = setTimeout(() => cut.resolve('left'), this.timeFor(file))
    const stopPassing = yieldsUnread(file, this.asked)
      ? this.passOnceProven(file, () => cut.resolve('passed'))
      : undefined
    try {
      const answer = await Promise.race([
        early.link,
        cut.promise,
        this.gone.promise,
      ])
      return answer === 'passed' || answer === 'left'
        ? this.goOnWithout(file, early, answer)
        : answer
    } finally {
      stopPassing?.()
      stopAsking()
      clearTimeout(limit)
      if (this.second.has(file)) this.extra -= performance.now() - began
    }
  }

  /** Since when a link as good as `file` is known to have the language. */
  private provenSince(file: F) {
    const since = [...this.early.keys()].flatMap((one) =>
      isLower(one, file, this.asked) ? [] : (this.provenAt.get(one) ?? []),
    )
    return since.length ? Math.min(...since) : undefined
  }

  /** Stops the links whose turn did not come. */
  [Symbol.dispose]() {
    this.asked.signal?.removeEventListener('abort', this.leave)
    // The ones of a play go on, for its next request.
    this.letGo(!this.goesOn)
    this.early.clear()
    for (const file of this.aside) observeCandidate(file, 'missedInspection')
  }

  /** Whether the link failed before, and is not asked for. One that failed in this
   * request, before its turn, still counts at it. */
  fails(file: F) {
    if (!isDead(file) || this.early.has(file)) return false
    this.failed.push(file)
    return true
  }

  /** Whether the time of the ones set aside is over before `file` was asked for. */
  private comesLate(file: F) {
    return this.second.has(file) && this.extra <= 0 && !this.early.has(file)
  }

  /** Leaves `file`, whose tracks nobody read in time, for the end. */
  private missed(file: F) {
    observeCandidate(file, 'missedInspection')
    this.putBehind({ file, unstated: true })
  }

  /** Whether the tracks of its link show that the device does not play `file`,
   * where that is checked. */
  private isUnplayable(file: F, { tracks }: OpenLink) {
    if (!tracks || !checksCodecs(this.asked)) return false
    // The ranked candidate belongs to this request. The raw tracks are
    // shared, the device's decision is not.
    Object.assign(file, withTrackCodecs(file, tracks))
    if (takesLink(file, { ...this.asked, debrid: false })) return false
    console.info('Finder resolver direct tracks unsupported')
    file.unplayable = true
    return true
  }

  async open(file: F, after: readonly F[] = []) {
    // Whoever asked may be gone since the last one, and a search ahead gives up.
    this.asked.signal?.throwIfAborted()
    if (this.comesLate(file)) {
      this.missed(file)
      return
    }
    if (this.fails(file) || !this.takes(file)) return
    const link = await this.answerOf(file, after)
    if (!link) {
      this.failed.push(file)
      return
    }
    if (link === 'passed' || link === 'left') {
      console.info(
        'Finder resolver direct tracks',
        link === 'passed' ? 'slower than a proven one' : 'out of time',
      )
      this.missed(file)
      return
    }
    return this.isUnplayable(file, link) ? undefined : link
  }

  private rankOf(file: F) {
    return this.files.indexOf(file)
  }

  /** Leaves the link for when nothing speaks her language; for good when she
   * asked for that one in this play. */
  putBehind(one: Behind<F>) {
    const { file, link, unstated } = one
    if (unstated && !link?.tracks) this.asked.ahead?.giveUp('unread')
    if (unstated && link) this.unread.push({ file, link })
    this.unread.sort((a, b) => this.rankOf(a.file) - this.rankOf(b.file))
    if (this.asked.requestedAudio !== undefined) return
    this.behind.push(one)
    // One that may still have it goes before those that do not, and an open one
    // before those that did not answer.
    const last = ({ unstated, link }: Behind<F>) =>
      unstated ? (link ? 0 : 1) : 2
    this.behind.sort(
      (a, b) => last(a) - last(b) || this.rankOf(a.file) - this.rankOf(b.file),
    )
  }

  /** Leaves an open link that the device turns out not to show for when nothing
   * else plays; false when it is to play now. */
  leavesDark(file: F, link: OpenLink, after: readonly F[]) {
    if (!checksCodecs(this.asked) || this.shows(file)) return false
    const others = [...this.behind.map((one) => one.file), ...after]
    if (!others.some(this.shows)) return false
    console.info('Finder resolver direct tracks no decoder')
    file.unshown = true
    this.dark.push({ file, link })
    return true
  }

  /** Why the unstated `file` is not asked for now; undefined when it is. */
  waits(file: F) {
    if (this.second.has(file) || this.answered(file)) return undefined
    if (this.asked.enough?.aborted) return 'time over'
    return askedSoFar(this.asked, this.count) >= MOST_UNSTATED
      ? 'enough tried'
      : undefined
  }

  /** The last that may have the language has all its time, unless it was set
   * aside before. */
  isLast(file: F) {
    if (!this.wasAside.has(file)) this.second.delete(file)
  }

  /** Leaves a link unasked until something worse is about to play. */
  setAside(file: F, why: string) {
    console.info('Finder resolver direct set aside unasked', why)
    this.asked.ahead?.giveUp('unread')
    this.aside.push(file)
    this.wasAside.add(file)
  }

  /** The ones set aside that have their turn now, best first: all of them, or
   * those ahead of `file` in quality. None once the time for the ones that name no
   * language is over and one of `left` names it. Past what a play may ask for
   * they go behind, unasked. */
  secondTurn(left: readonly F[], file?: F) {
    if (this.asked.enough?.aborted && this.someNames(left)) return []
    const due = new Set(
      this.aside.filter((one) => !file || isLower(file, one, this.asked)),
    )
    this.aside = this.aside.filter((one) => !due.has(one))
    let room = MOST_ASIDE - this.secondSoFar()
    // One that was asked for already costs no request.
    const turn: F[] = []
    for (const one of due)
      if (this.early.has(one) || room-- > 0) {
        this.second.add(one)
        turn.push(one)
      } else this.missed(one)
    return turn
  }

  /** Whether one of `files` may play, and its listing names the language. */
  private someNames(files: readonly F[]) {
    const languages = askedLanguages(this.asked) ?? []
    return files.some(
      (file) => names(file, languages) && !(isDirect(file) && isDead(file)),
    )
  }

  /** The best open link that nobody could tell the language of and that plays
   * before `file`, a lower picture. One whose tracks were late goes before any;
   * one that cannot be read waits for all of `left` that name the language
   * (#3778). Where only proof will do, none does: "Só estes", the original that
   * is checked, and a voice she picked in the player. */
  unreadBefore(file: F, left: readonly F[]) {
    if (needsProof(this.asked)) return undefined
    const waits = this.someNames([file, ...left])
    return this.unread.find(
      ({ file: better, link }) =>
        (link.late || !waits) &&
        this.shows(better) &&
        isLower(file, better, this.asked),
    )
  }

  /** At the end of the list: the ones set aside may still prove the language
   * where another plays unread, or none may play without. Else they have what
   * is left of the play's five (`last`). */
  endTurn() {
    if (this.hasUnread() || this.asked.requestedAudio !== undefined)
      return this.secondTurn([])
    for (const file of this.aside.splice(0))
      this.putBehind({ file, unstated: true })
    return []
  }

  /** Whether one that nobody could read is open, for when nothing proves it. */
  hasUnread() {
    return this.unread.length > 0
  }

  /** Not known to have a picture that the device cannot decode. */
  readonly shows = (file: F) => !lacksDecoder(file, this.asked.capabilities)

  /** The best link in another language that answers, and that the device shows. */
  another() {
    return this.firstOpen(this.behind.filter(({ file }) => this.shows(file)))
  }

  private async firstOpen(links: readonly Behind<F>[]) {
    const unasked = links.flatMap(({ file, link }) => (link ? [] : [file]))
    for (const { file, link } of links) {
      const after = unasked.slice(unasked.indexOf(file) + 1)
      const open = link ?? (await this.open(file, after))
      if (open) return { file, link: open }
    }
  }

  /** What is left once every file had its turn. */
  async last() {
    this.ending = true
    return (
      (await this.another()) ??
      this.dark[0] ??
      (await this.firstOpen(
        this.behind.filter(({ file }) => !this.shows(file)),
      ))
    )
  }

  left() {
    const failed = new Set(this.failed)
    const end = this.behind.findIndex(({ unstated }) => !unstated)
    const at = end < 0 ? this.behind.length : end
    const kept = this.asked.requestedAudio === undefined ? this.aside : []
    return [
      ...this.behind.slice(0, at).map(({ file }) => file),
      ...kept,
      ...[...this.behind.slice(at), ...this.dark].map(({ file }) => file),
    ].filter((file) => !failed.has(file))
  }
}

function observeLanguageLoss(file: Stream, tracks?: LinkTracks) {
  observeCandidate(
    file,
    tracks && heardIn(tracks).length ? 'wrongLanguage' : 'missedInspection',
  )
}

/** What the tracks of an open link say of the language asked for. */
function verdictOf(
  file: Stream,
  { tracks }: OpenLink,
  { languages, picked, yields }: Wanted,
) {
  if (lacksAudio(tracks, languages, file.saysMulti)) return 'other language'
  if (unproven(file, tracks, picked)) return 'unproven'
  const proven =
    languages &&
    speaksAny(tracks ? heardIn(tracks) : (linkAudio(file) ?? []), languages)
  return proven || !yields ? undefined : 'unproven'
}

type Wanted = {
  languages?: readonly string[]
  /** The language she picked in the player. */
  picked?: string
  /** Whether it gives way unread, and a file after it may have the language. */
  yields: boolean
}

/** Whether the link after one with an unknown picture is tried in its place. */
const triesNext = (
  file: Stream,
  link: OpenLink,
  next: Stream,
  asked: Asked,
  languages: readonly string[] | undefined,
) =>
  checksCodecs(asked) &&
  !link.tracks?.video?.codec &&
  isDirect(next) &&
  !lacksDecoder(next, asked.capabilities) &&
  !asked.preferredFile &&
  knownAlternative(file, next, languages)

/** The links of one request, and what is asked of the files still in `queue`. */
type Round<F extends Stream> = Pick<Wanted, 'languages' | 'picked'> & {
  links: Links<F>
  asked: Asked
  queue: F[]
  /** Whether a file may have the language asked for. */
  mayHave: (file: F) => boolean
}

/** Whether `file` is known not to do, before anything is asked of it. */
function isOut<F extends Stream>(file: F, { links, languages }: Round<F>) {
  const cached = isDirect(file) ? linkTracks(file.hash) : undefined
  if (lacksAudio(cached, languages, file.saysMulti)) {
    observeLanguageLoss(file, cached)
    links.putBehind({ file })
    return true
  }
  return isDirect(file) && links.fails(file)
}

/** What goes before `file`: 'queued' when better ones that were set aside have
 * their turn first, or an open link that plays unread. */
function goesFirst<F extends Stream>(
  file: F,
  unstated: boolean,
  { links, languages, queue, mayHave }: Round<F>,
) {
  if (!languages) return undefined
  // The last that may have the language does not play before the better ones
  // that nobody asked for (#6078).
  const isLast = !mayHave(file) || (unstated && !queue.some(mayHave))
  const sooner = links.secondTurn([file, ...queue], isLast ? undefined : file)
  if (sooner.length) {
    queue.unshift(...sooner, file)
    return 'queued'
  }
  const unread = links.unreadBefore(file, queue)
  if (unread)
    console.info('Finder resolver direct tracks', 'unread before a lower')
  return unread
}

/** What plays once the turn is of `file`, which is no link: an open link in another
 * language goes before one that has not hers either. */
async function besideLinks<F extends Stream>(
  file: F,
  { links, languages, mayHave }: Round<F>,
): Promise<{ file: F; link?: OpenLink }> {
  if (!languages || (links.shows(file) && mayHave(file))) return { file }
  return (await links.another()) ?? { file }
}

/** Whether the open `link` of `file` may play now. Else it goes behind the
 * others. */
function mayPlay<F extends Stream>(
  file: F,
  link: OpenLink,
  yields: boolean,
  { links, asked, languages, picked, queue }: Round<F>,
) {
  const against = verdictOf(file, link, {
    languages,
    picked,
    yields: yields || asked.verifyOriginal === true,
  })
  if (!against) return !links.leavesDark(file, link, queue)
  observeLanguageLoss(
    file,
    against === 'other language' ? link.tracks : undefined,
  )
  console.info('Finder resolver direct tracks', against)
  links.putBehind({ file, link, unstated: against === 'unproven' })
  return false
}

/** Whether `file` is left unasked for now. It says so at once: another request of
 * the play may stop, in the meantime, a link that this one is about to wait for. */
function isSetAside<F extends Stream>(
  file: F,
  mayGive: boolean,
  { links }: Round<F>,
) {
  if (!mayGive) links.isLast(file)
  const waits = mayGive && links.waits(file)
  if (waits) links.setAside(file, waits)
  return Boolean(waits)
}

/** The link of `file` when it may play now. Else it failed, or went behind the
 * others. */
async function linkToPlay<F extends Stream>(
  file: F,
  yields: boolean,
  round: Round<F>,
) {
  const link = await round.links.open(file, round.queue)
  return link && mayPlay(file, link, yields, round) ? link : undefined
}

/** The first of `files` that is no link, or whose link answers, and the links
 * before it that do not. One left unasked, with the play's share spent, is
 * passed over too. A link whose own tracks lack the language asked for goes
 * after every link and every file that may have it (#3661): `behind` has the
 * ones passed over that way. So does one whose listing and tracks say nothing, while
 * something after it may have the language (#3778); but it plays before a lower
 * picture, and the ones never asked for have their turn before that (#6078). One
 * that only says "Multi", or nothing, has to prove the language she picked in the
 * player. What she picked by hand plays as it is. */
export async function firstAnswering<F extends Stream>(
  files: readonly F[],
  asked: Asked,
): Promise<{ file?: F; link?: OpenLink; failed: F[]; behind: F[] }> {
  using links = new Links<F>(files, asked)
  const { failed } = links
  let fallback: { file: F; link: OpenLink } | undefined
  let alternative: F | undefined
  const languages = asked.manual ? undefined : askedLanguages(asked)
  const queue = [...files]
  const round: Round<F> = {
    links,
    asked,
    queue,
    languages,
    picked: asked.manual ? undefined : asked.requestedAudio,
    mayHave: (file) => languages !== undefined && mayHaveOneOf(file, languages),
  }
  for (;;) {
    const file = links.readyAgain() ?? queue.shift()
    if (!file) {
      queue.push(...links.endTurn())
      if (queue.length) continue
      break
    }
    if (fallback && file !== alternative)
      return { ...fallback, failed, behind: [] }
    if (isOut(file, round)) continue
    const unstated = languages !== undefined && yieldsUnread(file, asked)
    const first = goesFirst(file, unstated, round)
    if (first === 'queued') continue
    if (first) return { ...first, failed, behind: [] }
    if (!isDirect(file)) {
      const plays = await besideLinks(file, round)
      return { ...plays, failed, behind: links.left() }
    }
    const mayGive = unstated && queue.some(round.mayHave)
    if (isSetAside(file, mayGive, round)) continue
    // With a better one open and unread, the last has to prove more than it.
    const yields = mayGive || (unstated && links.hasUnread())
    const link = await linkToPlay(file, yields, round)
    if (!link) continue
    const next = queue[0]
    if (!next || !triesNext(file, link, next, asked, languages))
      return { file, link, failed, behind: [] }
    fallback = { file, link }
    alternative = next
  }
  return { ...(fallback ?? (await links.last())), failed, behind: [] }
}

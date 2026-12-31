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
  isUnclear,
  knownAlternative,
  mayHaveOneOf,
  yieldsUnread,
} from './heard-audio'
import type { Ahead } from './debrid-files'
import { observeCandidate } from './playback-stages'
import { playCounter } from './play-counter'
import { fetchPublic, LinkFailure, linkFailureOf } from './public-fetch'
import { lacksDecoder, withTrackCodecs } from './self-sufficient'
import { takesLink, type Ranking } from './sources'

const WAIT_MS = 2500
/** How long the best link is waited for alone. From then on, one more of the links
 * after it is asked for each time this passes: a few silent ones in a row took over
 * ten seconds of a play, 2.5 s each. The order in which they play stays. */
const ALONE_MS = 500
/** How long a better link that is still awaited has, once one of the same height
 * proved the language: as in the search of the debrid's files (#5012). */
const GRACE_MS = 750
/** The links asked for at once, where none names the language (#5009). */
const MOST_AT_ONCE = 4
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

/** Forgets every link and play: for tests. */
export function forgetDirectLinks() {
  dead.clear()
  plays.clear()
  asides.clear()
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

async function probe(direct: DirectHttp, signal: AbortSignal) {
  const { url, headers = {}, showsAddon, allowRequest, isNotice } = direct
  let found = await fetchPublic(url, {
    method: 'HEAD',
    headers,
    signal,
    allowRequest,
  })
  if (found.reply.status === 405 || found.reply.status === 501) {
    signal.throwIfAborted()
    found = await fetchPublic(url, {
      method: 'GET',
      allowRequest,
      headers: { ...headers, Range: 'bytes=0-0' },
      signal,
    })
  }
  const { reply } = found
  // Only what it says of the file counts; an error here loses nothing.
  reply.body?.cancel().catch(() => {})
  if (!reply.ok) throw new LinkFailure('status', reply.status)
  const type = reply.headers.get('content-type')?.toLowerCase() ?? ''
  if (/^(?:text\/html|application\/(?:xhtml\+xml|json))/.test(type))
    throw new LinkFailure('page')
  if (unsupportedLink(found.url) || type.startsWith('application/dash+xml'))
    throw new LinkFailure('unplayable')
  const isClip =
    !isPlaylist({ url: found.url, type }) && isNoticeSize(reply, type)
  if (isClip || isNotice?.(found.url)) throw new LinkFailure('notice')
  // A shared addon can list a signed CDN playlist without its configuration
  // in the URL. Decide before inspecting tracks so its children are validated.
  const serverOnly =
    (direct.relay && !direct[playbackAccount]) ||
    showsAddon(found.url) ||
    (isPlaylist({ url: found.url, type }) && showsAddon(new URL(url))) ||
    undefined
  return { url: found.url, type, serverOnly }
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

/** The link of `file`, once it answered; undefined for one that does not play,
 * which is not asked for again for a while when it is dead. */
async function openLink(file: Stream, asked: Asked) {
  const deadline = AbortSignal.timeout(WAIT_MS)
  const signal = asked.signal
    ? AbortSignal.any([deadline, asked.signal])
    : deadline
  try {
    observeCandidate(file, 'attempted')
    const listed = file.direct!
    const found = await probe(listed, signal)
    const hls = found.serverOnly && isPlaylist(found)
    // Keep the redirect policy for subsequent inspections and seeks.
    const direct =
      listed.headers && new URL(listed.url).origin !== found.url.origin
        ? { ...listed, headers: undefined }
        : listed
    if (!deviceTakes(file, found, asked)) throw new LinkFailure('unplayable')
    const tracks = hls
      ? await privatePlaylist(direct, found.url, signal)
      : await tracksForLink({ ...file, direct }, found, asked, signal)
    asked.signal?.throwIfAborted()
    return {
      url: found.url.href,
      serverOnly: found.serverOnly,
      hls,
      headers: direct.headers,
      allowRequest: direct.allowRequest,
      tracks,
      late: !tracks && deadline.aborted,
    }
  } catch (error) {
    // Whoever asked is gone: it says nothing of the link.
    asked.signal?.throwIfAborted()
    const { kind, detail } = linkFailureOf(error, signal)
    if (kind !== 'unplayable') {
      // The play asks for it again, and may well get it.
      if (asked.ahead) asked.ahead.giveUp(`link ${kind}`)
      else rest(file)
    }
    console.warn(
      'Finder resolver direct',
      kind,
      ...(detail === undefined ? [] : [detail]),
    )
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
  /** When its tracks proved the language. */
  provenAt?: number
}

/** Whether `file` is a lower picture than `better`. A quality that was asked for
 * is the best one there is. */
function isLower(file: Stream, better: Stream, { exactQuality }: Asked) {
  const place = ({ resolution = 0 }: Stream) =>
    resolution === exactQuality ? Infinity : resolution
  return place(file) < place(better)
}

/** Whether the listing of `file` names one of the `languages`. */
const names = (file: Stream, languages: readonly string[]) =>
  !isUnclear(file) && speaksAny(audioOf(file), languages)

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
  /** Those of them whose turn came after all. */
  private readonly second = new Set<F>()
  private secondCount = 0
  /** Hears that a link asked for early proved the language. */
  private onProven = () => {}

  constructor(private readonly asked: Asked) {}

  /** Asks for the best of the links in `after` not asked for yet, within what the play
   * may ask for. It counts for the play only at its turn. */
  private askNext(after: readonly F[]) {
    const end = after.findIndex((file) => !isDirect(file))
    const next = (end < 0 ? after : after.slice(0, end)).find(
      (file) =>
        !this.early.has(file) &&
        !isDead(file) &&
        !lacksAudio(
          linkTracks(file.hash),
          askedLanguages(this.asked),
          file.saysMulti,
        ),
    )
    if (!next) return
    if (!this.hasRoom(next) && !this.hasSecondRoom(next, after)) return
    const early = this.ask(next)
    // Its turn may never come, and then nobody hears that it was stopped.
    early.link.then(
      (link) => {
        if (!link || !this.proves(next, link)) return
        early.provenAt = performance.now()
        this.onProven()
      },
      () => {},
    )
    this.early.set(next, early)
  }

  private ask(file: F): Early {
    const stop = new AbortController()
    const signal = this.asked.signal
      ? AbortSignal.any([this.asked.signal, stop.signal])
      : stop.signal
    return { link: openLink(file, { ...this.asked, signal }), stop }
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
    if (this.early.size + 1 >= MOST_AT_ONCE) return false
    const goesFirst = (one: F) =>
      names(one, languages) && !isLower(one, file, this.asked)
    if (after.some(goesFirst)) return false
    this.second.add(file)
    if (this.hasRoom(file)) return true
    this.second.delete(file)
    return false
  }

  /** Whether the play may ask for `file` beside the ones it waits for. */
  private hasRoom(file: F) {
    const second = this.second.has(file)
    const beside = [...this.early.keys()].filter(
      (one) => this.second.has(one) === second,
    ).length
    if (second) return this.secondSoFar() + beside < MOST_ASIDE
    const most = yieldsUnread(file, this.asked) ? MOST_UNSTATED : MOST_PROBES
    return askedSoFar(this.asked, this.count) + beside < most
  }

  private secondSoFar() {
    return askedSoFar(this.asked, this.secondCount, asides)
  }

  /** Counts `file` for the play; false once the play had all it may ask for. */
  private takes(file: F) {
    const second = this.second.has(file)
    const full = second
      ? this.secondSoFar() >= MOST_ASIDE
      : askedSoFar(this.asked, this.count) >= MOST_PROBES
    if (full) {
      console.info('Finder resolver direct set aside unasked', 'play limit')
      return false
    }
    if (second) this.secondCount++
    else this.count++
    const { play, manual, ahead } = this.asked
    if (!manual && !ahead) (second ? asides : plays).add(play)
    return true
  }

  /** The link of `file`, asking for the ones `after` it while it is silent;
   * 'passed' when one of them proved the language and this one took too long. */
  private async answerOf(file: F, after: readonly F[]) {
    const { link, stop } = this.early.get(file) ?? this.ask(file)
    this.early.delete(file)
    // Nobody waits for a search made ahead, and what she picked by hand is the one.
    if (this.asked.ahead || this.asked.manual) return link
    const timer = setInterval(() => this.askNext(after), ALONE_MS)
    const passed = Promise.withResolvers<'passed'>()
    let grace: ReturnType<typeof setTimeout> | undefined
    if (yieldsUnread(file, this.asked)) {
      this.onProven = () => {
        const since = this.provenSince(file)
        if (grace !== undefined || since === undefined) return
        const left = Math.max(0, since + GRACE_MS - performance.now())
        grace = setTimeout(() => passed.resolve('passed'), left)
      }
      this.onProven()
    }
    try {
      const answer = await Promise.race([link, passed.promise])
      if (answer === 'passed') {
        // It was stopped here: that says nothing of it.
        link.catch(() => {})
        stop.abort()
      }
      return answer
    } finally {
      this.onProven = () => {}
      clearInterval(timer)
      clearTimeout(grace)
    }
  }

  /** Since when a link as good as `file` is known to have the language. */
  private provenSince(file: F) {
    const since = [...this.early].flatMap(([one, { provenAt }]) =>
      provenAt === undefined || isLower(one, file, this.asked) ? [] : provenAt,
    )
    return since.length ? Math.min(...since) : undefined
  }

  /** Stops the links whose turn did not come. */
  [Symbol.dispose]() {
    for (const { stop } of this.early.values()) stop.abort()
    this.early.clear()
    for (const file of this.aside) observeCandidate(file, 'missedInspection')
  }

  async open(file: F, after: readonly F[] = []) {
    // One that failed before its turn is dead by now, and counts all the same.
    if (isDead(file) && !this.early.has(file)) this.failed.push(file)
    else if (this.takes(file)) {
      const link = await this.answerOf(file, after)
      if (link === 'passed') {
        console.info(
          'Finder resolver direct tracks',
          'slower than a proven one',
        )
        observeCandidate(file, 'missedInspection')
        this.putBehind({ file, unstated: true })
        return
      }
      if (!link) this.failed.push(file)
      if (link?.tracks && checksCodecs(this.asked)) {
        // The ranked candidate belongs to this request. The raw tracks are
        // shared, the device's decision is not.
        Object.assign(file, withTrackCodecs(file, link.tracks))
        if (!takesLink(file, { ...this.asked, debrid: false })) {
          console.info('Finder resolver direct tracks unsupported')
          file.unplayable = true
          return
        }
      }
      return link
    }
  }

  /** Leaves the link for when nothing speaks her language; for good when she
   * asked for that one in this play. */
  putBehind(one: Behind<F>) {
    if (one.unstated && !one.link?.tracks) this.asked.ahead?.giveUp('unread')
    if (this.asked.requestedAudio !== undefined) return
    // One that may still have it goes before those that do not.
    const at = one.unstated
      ? this.behind.findIndex(({ unstated }) => !unstated)
      : -1
    this.behind.splice(at < 0 ? this.behind.length : at, 0, one)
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
    if (this.second.has(file)) return undefined
    if (this.asked.enough?.aborted) return 'time over'
    return askedSoFar(this.asked, this.count) >= MOST_UNSTATED
      ? 'enough tried'
      : undefined
  }

  /** Leaves a link unasked until something worse is about to play. */
  setAside(file: F, why: string) {
    console.info('Finder resolver direct set aside unasked', why)
    this.asked.ahead?.giveUp('unread')
    this.aside.push(file)
  }

  /** The ones set aside that have their turn now, best first: all of them, or
   * those ahead of `file` in quality. Past what a play may ask for they go
   * behind, unasked. */
  secondTurn(file?: F) {
    const due = this.aside.filter(
      (one) => !file || isLower(file, one, this.asked),
    )
    this.aside = this.aside.filter((one) => !due.includes(one))
    const left = Math.max(0, MOST_ASIDE - this.secondSoFar())
    for (const one of due.slice(left)) {
      observeCandidate(one, 'missedInspection')
      this.putBehind({ file: one, unstated: true })
    }
    const turn = due.slice(0, left)
    for (const one of turn) this.second.add(one)
    return turn
  }

  /** The best open link that nobody could tell the language of and that plays
   * before `file`, a lower picture. One whose tracks were late goes before any;
   * one that cannot be read, only before those that name none of the
   * `languages` (#3778). Where only proof will do, none does. */
  unreadBefore(file: F, languages: readonly string[]) {
    const { onlyAudio, verifyOriginal } = this.asked
    if (onlyAudio || verifyOriginal) return undefined
    const named = names(file, languages)
    for (const { file: better, link, unstated } of this.behind)
      if (
        link &&
        unstated &&
        (link.late || !named) &&
        this.shows(better) &&
        isLower(file, better, this.asked)
      )
        return { file: better, link }
  }

  /** Not known to have a picture that the device cannot decode. */
  readonly shows = (file: F) => !lacksDecoder(file, this.asked.capabilities)

  /** The best link in another language that answers, and that the device shows. */
  another() {
    return this.firstOpen(this.behind.filter(({ file }) => this.shows(file)))
  }

  private async firstOpen(links: readonly Behind<F>[]) {
    for (const { file, link } of links) {
      const open = link ?? (await this.open(file))
      if (open) return { file, link: open }
    }
  }

  /** What is left once every file had its turn. */
  async last() {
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

/** The first of `files` that is no link, or whose link answers, and the links
 * before it that do not. One left unasked, with the play's share spent, is
 * passed over too. A link whose own tracks lack the language asked for goes
 * after every link and every file that may have it (#3661): `behind` has the
 * ones passed over that way. So does one whose listing and tracks say nothing, while
 * something after it may have the language (#3778); but it plays before a lower
 * picture, and the ones never asked for have their turn before that (#6078). One
 * that only says "Multi",
 * or nothing, has to prove the language she picked in the player. What she
 * picked by hand plays as it is. */
export async function firstAnswering<F extends Stream>(
  files: readonly F[],
  asked: Asked,
): Promise<{ file?: F; link?: OpenLink; failed: F[]; behind: F[] }> {
  using links = new Links<F>(asked)
  const { failed } = links
  let fallback: { file: F; link: OpenLink } | undefined
  let alternative: F | undefined
  const languages = asked.manual ? undefined : askedLanguages(asked)
  const picked = asked.manual ? undefined : asked.requestedAudio
  const mayHave = (file: F) =>
    languages !== undefined && mayHaveOneOf(file, languages)
  const queue = [...files]
  for (;;) {
    const file = queue.shift()
    if (!file) {
      queue.push(...links.secondTurn())
      if (queue.length) continue
      break
    }
    if (fallback && file !== alternative)
      return { ...fallback, failed, behind: [] }
    const cached = isDirect(file) ? linkTracks(file.hash) : undefined
    if (lacksAudio(cached, languages, file.saysMulti)) {
      observeLanguageLoss(file, cached)
      links.putBehind({ file })
      continue
    }
    const unstated = languages !== undefined && yieldsUnread(file, asked)
    if (languages && file !== alternative) {
      // The last that may have the language does not play before the better ones
      // that nobody asked for (#6078).
      const isLast = !mayHave(file) || (unstated && !queue.some(mayHave))
      const sooner = links.secondTurn(isLast ? undefined : file)
      if (sooner.length) {
        queue.unshift(...sooner, file)
        continue
      }
      const unread = links.unreadBefore(file, languages)
      if (unread) {
        console.info('Finder resolver direct tracks', 'unread before a lower')
        return { ...unread, failed, behind: [] }
      }
    }
    if (!isDirect(file)) {
      const sooner =
        languages && !(links.shows(file) && mayHave(file))
          ? await links.another()
          : undefined
      return { ...(sooner ?? { file }), failed, behind: links.left() }
    }
    const yields = unstated && queue.some(mayHave)
    const waits = yields && links.waits(file)
    if (waits) {
      links.setAside(file, waits)
      continue
    }
    const link = await links.open(file, queue)
    if (!link) continue
    const against = verdictOf(file, link, {
      languages,
      picked,
      yields: yields || asked.verifyOriginal === true,
    })
    if (!against && links.leavesDark(file, link, queue)) continue
    if (!against) {
      const next = queue[0]
      if (next && triesNext(file, link, next, asked, languages)) {
        fallback = { file, link }
        alternative = next
        continue
      }
      return { file, link, failed, behind: [] }
    }
    observeLanguageLoss(
      file,
      against === 'other language' ? link.tracks : undefined,
    )
    console.info('Finder resolver direct tracks', against)
    links.putBehind({ file, link, unstated: against === 'unproven' })
  }
  return { ...(fallback ?? (await links.last())), failed, behind: [] }
}

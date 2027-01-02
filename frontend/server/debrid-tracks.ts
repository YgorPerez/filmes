// The language a debrid's file really has (#3660): an addon calls a torrent
// "Dual" without saying which two. A play that asks for a language learns the
// tracks of one as it opens (`learn-tracks.ts`), and leaves the file behind
// when they prove that it lacks the language, as `direct-probe.ts` does with a
// link. A failure proves nothing against the file: one whose listing names a
// language plays all the same, and one that names none (#3778) waits behind the
// files that may have hers.
import { noSource, type DebridClient } from './debrid-client'
import type { Read } from './debrid-files'
import { isDirect, type DirectHttp } from './direct-http'
import {
  askedLanguages,
  heardIn,
  lacksAudio,
  linkAudio,
  speaksAny,
  type AskedAudio,
} from './direct-tracks'
import type { FileTracks } from './file-tracks'
import {
  knownAlternative,
  isUnstated,
  mayHaveOneOf,
  tracksByFile,
  yieldsUnread,
} from './heard-audio'
import { learnTracks } from './learn-tracks'
import { observeCandidate } from './playback-stages'
import { definiteFile, playbackFile } from './playback-file'
import { withTrackCodecs, type StatedRelease } from './self-sufficient'
import type { LookVerdict } from './side-search'
import type { SourceKind } from './source-kind'
import { isLower, needsProof, type UnstatedSearch } from './unstated-search'

/** How long a play waits for the tracks of one file. */
const WAIT_MS = 2500
/** The files whose tracks one request waits for, with the unstated ones that did
 * not open to be read. */
const MOST_READ = 6
/** Its tracks were read, and name none. */
const NO_LANGUAGE = 'no language'

/** What is read here of a file of a play, link or not. */
type Listed = StatedRelease & {
  kind?: SourceKind
  episodeCode?: string
  hash: string
  unplayable?: true
  unshown?: true
  index?: number
  place?: number
  direct?: DirectHttp
  /** The languages its listing names. */
  audio: string[]
  /** The ones its tracks were found to have. */
  heard?: string[]
  /** `audio` is only a guess. */
  assumedAudio?: true
  /** Its listing says "Multi" or "Dual". */
  saysMulti?: boolean
  /** Its listing names no language, and it is no English for that. */
  unstatedAudio?: true
}

type Asked = AskedAudio & {
  /** "Só estes". */
  onlyAudio?: boolean
  exactQuality?: number
  verifyOriginal?: boolean
  preparationWidth?: number
  /** She picked the file by hand. */
  manual?: boolean
  preferredFile?: string
  /** She picked `preferredFile` by hand in an earlier play. */
  pickedFile?: boolean
  /** Nobody asked for the play yet: what was not read in time, or at all, may be
   * read by the play itself, and is no reason for another file (#4334). */
  ahead?: { giveUp: (why: string) => void }
}

type Opened = {
  url: string | null
  position: number
  onlyVideo?: boolean
  download?: string
  checkedTracks?: boolean
  client: DebridClient
}

/** The tracks changed which file should play. Reconsider the list without
 * treating the file as a failed request. */
export class ReconsiderFile<F> extends Error {
  /** The files tried before it that did not open. */
  failed: readonly F[] = []
  /** The one that was to be opened. */
  file?: F
  rejected: ReadonlySet<string> = new Set()
}

/** `files` with those of the first `end` that `sinks` picks after them. */
function sink<F>(
  files: readonly F[],
  end: number,
  sinks: (file: F) => boolean,
) {
  const ahead = files.slice(0, end)
  return [
    ...ahead.filter((file) => !sinks(file)),
    ...ahead.filter(sinks),
    ...files.slice(end),
  ]
}

/** Track evidence and deferred choices for one request. */
export class FileTrackChecks<F extends Listed, O extends Opened> {
  /** Unsupported here only. No debrid account refused these files. */
  readonly #unsupported = new Set<F>()
  /** An open file with inconclusive video, kept while a ready peer is tried. */
  readonly #deferred = new Map<F, { next: F; opened: O }>()
  /** What opened of the files that turned out to have a picture this device has
   * no decoder for (#5014). */
  readonly #dark = new Map<F, O>()
  /** The files without her language, with what opened of each. */
  readonly #behind = new Map<F, O | undefined>()
  /** The unstated files that nobody could read. */
  readonly #unread = new Map<F, O | undefined>()
  /** Those of them that only the device's own peers bring now. */
  readonly #forPeers = new Set<F>()
  /** The files whose tracks have her language. */
  readonly #proven = new Set<F>()
  readonly #languages: readonly string[] | undefined
  #files: readonly F[]
  #reads = 0
  /** Those of them that opened, and whose tracks did not come in time. */
  readonly #lateTracks = new Set<F>()
  /** The search was over when the list was last arranged. */
  #arrangedOver = false

  /** `search`: how far the play looks for her language in unstated files. */
  constructor(
    private readonly ranked: readonly F[],
    private readonly asked: Asked,
    private readonly search: UnstatedSearch,
    private readonly video?: {
      plays: (file: F) => boolean
      /** Not known to have a picture that the device cannot decode. */
      shows: (file: F) => boolean
      routes: (file: F) => readonly DebridClient[]
      held: (file: F) => boolean
    },
    /** One that the service has to download is not read in this request: no time
     * of the search is over for it. */
    private readonly fetches: (file: F) => boolean = () => false,
  ) {
    this.#files = ranked
    this.#languages = asked.manual ? undefined : askedLanguages(asked)
    this.#recallUnread()
    this.#recallTracks()
  }

  /** The files that this play opened before, and nobody could tell. */
  #recallUnread() {
    for (const file of this.#files)
      if (this.search.unread.has(playbackFile(file)) && this.#toRead(file)) {
        this.#unread.set(file, undefined)
        this.#recallLate(file)
      }
  }

  /** The play knows that the tracks of the file did not come in time. */
  #recallLate(file: F) {
    if (this.search.late.has(playbackFile(file))) this.#lateTracks.add(file)
  }

  /** What the tracks that were read, by any play, say of the files. */
  #recallTracks() {
    const unsure = this.#files.filter((f) => this.#doubts(f) || this.#claims(f))
    for (const [file, tracks] of tracksByFile(unsure)) {
      if (lacksAudio(tracks, this.#languages)) this.#behind.set(file, undefined)
      else if (this.#proves(tracks)) {
        // A known language does not establish that this episode link still opens.
        if (!file.episodeCode || !this.asked.verifyOriginal)
          this.#proven.add(file)
      } else if (yieldsUnread(file, this.asked))
        this.#unread.set(file, undefined)
    }
  }

  /** Whether the tracks of the file may send it behind the others: not those
   * of a link, nor of the last file she picked by hand. */
  #yields(file: F) {
    const { pickedFile, preferredFile } = this.asked
    return (
      this.#languages !== undefined &&
      !isDirect(file) &&
      (this.asked.verifyOriginal ||
        !(pickedFile && playbackFile(file) === preferredFile))
    )
  }

  /** Whether only the tracks of the file say if it has her language. */
  #doubts(file: F) {
    return (
      this.#yields(file) &&
      (this.asked.verifyOriginal === true ||
        file.saysMulti === true ||
        file.unstatedAudio === true) &&
      !this.#proven.has(file)
    )
  }

  /** Whether its listing names her language: it is not read before it plays,
   * but an earlier play may have proved the listing wrong (#5010). */
  #claims(file: F) {
    return this.#yields(file) && speaksAny(file.audio, this.#languages ?? [])
  }

  #proves(tracks: FileTracks | undefined) {
    return (
      tracks !== undefined && speaksAny(heardIn(tracks), this.#languages ?? [])
    )
  }

  /** Whether the file is unstated and was not read yet. */
  #toRead(file: F) {
    return (
      (this.asked.verifyOriginal || yieldsUnread(file, this.asked)) &&
      this.#doubts(file) &&
      !this.#unread.has(file)
    )
  }

  /** Whether nobody is to read the unstated file any more. One that is prepared
   * plays only by what its tracks say, so the time of the play is its one limit
   * (#6242). */
  #late(file: F): boolean {
    return (
      this.asked.preparationWidth === undefined &&
      this.#toRead(file) &&
      !this.fetches(file) &&
      (this.#reads >= MOST_READ ||
        this.search.enough.aborted ||
        this.search.over())
    )
  }

  /** Whether the search ended (#4864) with the unstated file not opened, or not
   * known to: a link's own tracks may have said its language. */
  missed(file: F) {
    return (
      this.#languages !== undefined &&
      yieldsUnread(file, this.asked) &&
      !linkAudio(file) &&
      !this.#behind.has(file) &&
      !this.#proven.has(file) &&
      !this.search.unread.has(playbackFile(file)) &&
      !this.fetches(file) &&
      this.search.over()
    )
  }

  /** Whether the play leaves the file out because the search ended before it: it
   * plays only what is known to have the language. */
  tooLate(file: F) {
    return (
      this.asked.requestedAudio !== undefined &&
      (this.missed(file) ||
        (this.asked.verifyOriginal === true && this.#late(file)))
    )
  }

  /** Whether its tracks say that the play leaves it out: no other language was asked
   * for. Where only proof will do, so does one that opened and nobody could tell, here
   * or in the reserve. The order of the files and who opens them both ask this: one
   * that stayed in the list and is refused each time would have no end. */
  leftOut(file: F) {
    return (
      this.asked.requestedAudio !== undefined &&
      (this.#behind.has(file) ||
        (this.asked.verifyOriginal === true &&
          this.#doubts(file) &&
          this.search.unread.has(playbackFile(file))))
    )
  }

  /** Leaves out again one that an earlier list, or play, read. */
  leavesOut(file: F) {
    observeCandidate(file, 'wrongLanguage')
    return new ReconsiderFile<F>('other language')
  }

  /** Whether the file is known to be in none of her languages: its tracks were read,
   * or its listing names another one. One that says nothing is not. */
  speaksAnother(file: F) {
    if (!this.#languages || this.#proven.has(file)) return false
    // A slow one comes from an earlier list, and was read since.
    const tracks = this.#yields(file) && tracksByFile([file]).get(file)
    if (this.#behind.has(file) || (tracks && this.#heard(tracks) === 'lacks'))
      return true
    const said = this.#said(file)
    return said.length > 0 && !speaksAny(said, this.#languages)
  }

  /** What is known of the file by its listing, which is no guess. */
  #said(file: F) {
    const isGuess = file.assumedAudio || file.saysMulti || isUnstated(file)
    return linkAudio(file) ?? file.heard ?? (isGuess ? [] : file.audio)
  }

  /** Whether the file is known to have her language, by its tracks or by its
   * listing. */
  speaksHers(file: F) {
    if (!this.#languages || this.#proven.has(file)) return true
    return (
      !this.speaksAnother(file) && speaksAny(this.#said(file), this.#languages)
    )
  }

  /** Whether the search ended during this list, before it came to the file: the
   * list is to be arranged again first. */
  #skips(file: F) {
    return !this.#arrangedOver && this.missed(file)
  }

  /** Counts a file that is read, or that took as long and did not open. */
  #tried(file: F) {
    this.#reads++
    if (isUnstated(file) || this.asked.verifyOriginal)
      this.search.tried(playbackFile(file))
  }

  /** An unstated file did not open to be read. */
  unopened(file: F) {
    if (this.#toRead(file)) this.#tried(file)
  }

  #shows(file: F) {
    return this.video?.shows(file) !== false
  }

  /** Keeps what the tracks say of the picture; false for one that the device
   * turns out not to show. */
  #learnPicture(file: F, tracks: FileTracks | undefined) {
    if (!this.video || !tracks) return true
    const read = withTrackCodecs(file, tracks)
    if (!this.#shows(file) || this.video.shows(read)) return true
    Object.assign(file, read, { unshown: true })
    return false
  }

  /** Whether the file may still have her language, for all that is known, and
   * the device shows it. */
  #mayHave(file: F) {
    if (!this.#shows(file)) return false
    if (!this.#languages || this.#behind.has(file) || this.#unread.has(file))
      return false
    return !this.#late(file) && mayHaveOneOf(file, this.#languages)
  }

  /** Whether `other` may play in the place of a file that is slow to open: not
   * when it is further from her language (#4673). */
  mayReplace(file: F, other: F) {
    if (!this.#languages || !mayHaveOneOf(file, this.#languages)) return true
    return this.#mayHave(other) && (isUnstated(file) || !isUnstated(other))
  }

  /** Whether another file after this one may have it. */
  #othersMay(file: F) {
    return this.#files
      .slice(this.#files.indexOf(file) + 1)
      .some((other) => this.#mayHave(other))
  }

  /** Whether an unstated file that nobody can tell gives way: another one may have
   * her language, or gave way for the same before it. */
  #givesWay(file: F) {
    return (
      yieldsUnread(file, this.asked) &&
      (this.#unread.size > 0 || this.#othersMay(file))
    )
  }

  /** `files` with the ones that lack her language, and the unstated ones that
   * nobody read, after all that may have it, the unstated first, and the ones
   * the device cannot show after everything; without the
   * ones that lack it when the play asks for that language alone. Once the
   * search is over, so are the unstated files it did not come to: they go after
   * all the others, and are none of that language. */
  arrange(listed: readonly F[]) {
    this.#files = listed
    this.#recallSearch()
    const files = listed.filter((file) => !this.#unsupported.has(file))
    for (const [file, { next }] of this.#deferred) {
      const at = files.indexOf(file)
      if (at >= 0 && files[at + 1] === next) files.splice(at, 2, next, file)
    }
    this.#files = files
    this.#arrangedOver = this.search.over()
    const lacks = (file: F) => this.#behind.has(file)
    const kept =
      this.asked.requestedAudio === undefined
        ? files
        : files.filter((file) => {
            if (lacks(file)) {
              observeCandidate(file, 'wrongLanguage')
              return false
            }
            if (
              (this.asked.verifyOriginal && this.#unread.has(file)) ||
              this.leftOut(file) ||
              this.tooLate(file)
            ) {
              observeCandidate(file, 'missedInspection')
              return false
            }
            return !this.#forPeers.has(file)
          })
    const sunk = sink(
      kept,
      kept.findLastIndex((file) => this.#mayHave(file)) + 1,
      (file) => lacks(file) || this.#unread.has(file) || this.#late(file),
    )
    const end = sunk.findLastIndex((file) => this.#unread.has(file)) + 1
    const ordered = sink(sunk, end, lacks)
    const late = sink(ordered, ordered.length, (file) => this.missed(file))
    this.#files = this.#lateBeforeLower(
      this.#foundFirst(sink(late, late.length, (file) => !this.#shows(file))),
    )
    return [...this.#files]
  }

  /** `files` with each that opened and whose tracks were late before the first one
   * of a lower picture, though that one proves her language (#6081): as a link
   * (`unreadBefore` in `direct-probe.ts`). One that was read and names none, or
   * that nobody can read, stays behind. */
  #lateBeforeLower(files: readonly F[]) {
    const ordered = [...files]
    for (const file of files.filter((one) => this.playsLate(one))) {
      const at = ordered.findIndex((one) => this.goesLate(file, one))
      const from = ordered.indexOf(file)
      if (at < 0 || at > from) continue
      ordered.splice(from, 1)
      ordered.splice(at, 0, file)
    }
    return ordered
  }

  /** Whether the file may play with nobody knowing its language, for it opened and
   * its tracks were only late. */
  playsLate(file: F) {
    return this.#lateTracks.has(file)
  }

  /** Whether the file would play before `other` if its tracks were late: a lower
   * one that the play has after it, for one that is ready may rank before a better
   * one that is not. None does where only proof will do. */
  goesLate(file: F, other: F) {
    return (
      !needsProof(this.asked) &&
      isLower(other, file, this.asked) &&
      this.ranked.indexOf(file) < this.ranked.indexOf(other)
    )
  }

  /** The file that the search beside the play found, before the first one that
   * is not known to have her language (#5012), or that the play has after it: not
   * before her last file. */
  #foundFirst(files: readonly F[]) {
    const found = this.#foundIn(files)
    if (!found) return files
    const rest = files.filter((file) => file !== found)
    const isAfter = (file: F) =>
      this.ranked.indexOf(file) > this.ranked.indexOf(found)
    const at = rest.findIndex((file) => !this.#leads(file) || isAfter(file))
    return at < 0
      ? [...rest, found]
      : [...rest.slice(0, at), found, ...rest.slice(at)]
  }

  /** The file among `files` that the search has open, when it serves this
   * request: another one may have asked for another language. */
  #foundIn(files: readonly F[]) {
    const found = this.search.beside()?.foundFor(this.search)
    const file = found && files.find((one) => playbackFile(one) === found.id)
    return file && this.verdict(file, found.read) === 'proven'
      ? file
      : undefined
  }

  /** Whether no file that the search finds goes before this one. */
  #leads(file: F) {
    return (
      this.#shows(file) &&
      (this.#proven.has(file) ||
        speaksAny(linkAudio(file) ?? [], this.#languages ?? []) ||
        playbackFile(file) === this.asked.preferredFile)
    )
  }

  /** What the search beside the play learned of the files. */
  #recallSearch() {
    const beside = this.search.beside()
    if (!beside || !this.#languages) return
    for (const file of this.#files) {
      const id = playbackFile(file)
      const outcome = beside.outcomeOf(id)
      if (outcome?.kind !== 'read') continue
      const { tracks } = outcome.read
      this.#learnPicture(file, tracks)
      const verdict = this.verdict(file, outcome.read)
      if (verdict !== 'unshown') this.#recall(file, verdict)
      else {
        // It goes last for its picture, and still counts as opened: only one
        // that lacks her language is left out (#5014).
        const heard = this.#heard(tracks)
        if (heard === 'unread') this.search.unread.add(id)
        this.#recall(file, heard)
      }
    }
    const found = this.#foundIn(this.#files)
    if (found) this.#proven.add(found)
  }

  /** What is known of the file already stays: its tracks may have proved more
   * than the key it was read through delivers. */
  #recall(file: F, verdict: Exclude<LookVerdict, 'unshown'>) {
    if (verdict === 'unsupported') this.#unsupported.add(file)
    else if (this.settled(file)) return
    else if (verdict === 'proven') this.#proven.add(file)
    else if (verdict === 'lacks') this.#behind.set(file, undefined)
    else {
      this.#unread.set(file, undefined)
      this.#recallLate(file)
    }
  }

  /** Whether the file has its place in the list by what is known of its
   * language: hearing it again changes nothing. */
  settled(file: F) {
    return (
      this.#proven.has(file) || this.#behind.has(file) || this.#unread.has(file)
    )
  }

  /** Whether the file is known to have her language, and the device shows it. */
  serves(file: F) {
    return this.#proven.has(file) && this.#shows(file)
  }

  /** The unstated files that the search beside the play may look at. */
  searchable(files: readonly F[]) {
    return files.filter((file) => this.#toRead(file) && !isDirect(file))
  }

  /** What `tracks` say of the file for this play, through `client`. */
  verdict(file: F, { tracks, client }: Read): LookVerdict {
    if (tracks && this.video) {
      const read = withTrackCodecs(file, tracks)
      if (!this.video.plays(read)) return 'unsupported'
      // Another key may still open it, when its turn comes.
      if (
        !this.video
          .routes(read)
          .some(({ account }) => account === client.account)
      )
        return 'unread'
    }
    const heard = this.#heard(tracks)
    if (heard === 'lacks') return heard
    if (this.video?.shows(withTrackCodecs(file, tracks)) === false)
      return 'unshown'
    return heard
  }

  /** What `tracks` say of her language alone. */
  #heard(tracks: FileTracks | undefined) {
    if (lacksAudio(tracks, this.#languages)) return 'lacks'
    return this.#proves(tracks) ? 'proven' : 'unread'
  }

  /** The other file that the search found, when it goes before this one. */
  #foundBefore(file: F) {
    const found = this.#foundIn(this.#files)
    return found === file || this.#leads(file) ? undefined : found
  }

  /** Whether the search found a file to open before this one. */
  yields(file: F) {
    return this.#foundBefore(file) !== undefined
  }

  /** The same for one that opened and nobody read: not for a lower picture. */
  gives(file: F) {
    const found = this.#foundBefore(file)
    return (
      found !== undefined && (found.resolution ?? 0) >= (file.resolution ?? 0)
    )
  }

  /** What opened of a file that was then left behind. */
  opened(file: F) {
    return (
      this.#behind.get(file) ??
      this.#unread.get(file) ??
      this.#dark.get(file) ??
      this.#deferred.get(file)?.opened
    )
  }

  /** When an unstated file that is opened to be read is given up: undefined once
   * the search is over, for what is left then is all there is. */
  limitOf(file: F) {
    if (this.asked.preparationWidth !== undefined) return undefined
    if (!this.#toRead(file) || this.search.over()) return undefined
    const limit = this.search.limit()
    if (!this.#othersMay(file)) return limit
    const { enough } = this.search
    return limit ? AbortSignal.any([enough, limit]) : enough
  }

  /** Why that one is not even opened, when nobody would read it. */
  passes(file: F) {
    if (!this.#skips(file) && !(this.#late(file) && this.#othersMay(file)))
      return undefined
    return this.search.enoughTried() || !this.search.enough.aborted
      ? 'enough tried'
      : 'time over'
  }

  /** Leaves an unstated file behind; the log says why, and of no file. */
  leave(file: F, why: string, opened?: O, late?: boolean) {
    observeCandidate(file, 'missedInspection')
    console.info('Finder resolver debrid tracks', why)
    this.#unread.set(file, opened)
    if (why !== NO_LANGUAGE) this.asked.ahead?.giveUp(`tracks ${why}`)
    if (opened) this.search.unread.add(playbackFile(file))
    if (late) {
      this.search.late.add(playbackFile(file))
      this.#lateTracks.add(file)
    }
    return new ReconsiderFile<F>('unproven')
  }

  /** The same for one that the debrid does not have ready and the device's own
   * peers bring, where nobody reads it; undefined when they are to play it, for
   * nothing else may have her language. They play none for a language she
   * asked for. */
  leaveToPeers(file: F) {
    if (!this.#toRead(file)) return undefined
    if (this.asked.requestedAudio === undefined && !this.#givesWay(file))
      return undefined
    this.#forPeers.add(file)
    return this.leave(file, 'not ready')
  }

  /** Whether to wait for the tracks: not when nothing after the file could
   * have her language, and it would play all the same. */
  #reading(file: F) {
    if (!this.#doubts(file) || this.#behind.has(file)) return false
    if (this.#unread.has(file)) return false
    if (this.asked.preparationWidth !== undefined) return true
    if (this.#late(file) || this.#reads >= MOST_READ) return false
    return (
      this.asked.requestedAudio !== undefined ||
      this.#othersMay(file) ||
      this.#givesWay(file)
    )
  }

  #readingVideo(file: F, definite: boolean) {
    return (
      this.video &&
      definite &&
      !file.codec &&
      (this.#files.length > 1 || this.video.routes(file).length > 1) &&
      this.#reads < MOST_READ &&
      !this.search.enough.aborted
    )
  }

  #checkCodecs(file: F, tracks: FileTracks | undefined, client: DebridClient) {
    if (!this.video || !tracks) return
    Object.assign(file, withTrackCodecs(file, tracks))
    if (this.video.plays(file)) {
      const routes = this.video.routes(file)
      if (routes.includes(client)) return
      // Reopen through the remaining keys in Casa order. The first account
      // did not refuse the file and the header is already cached.
      throw new ReconsiderFile<F>('incompatible key')
    }
    console.info('Finder resolver debrid tracks unsupported')
    file.unplayable = true
    this.#unsupported.add(file)
    throw new ReconsiderFile<F>('unsupported')
  }

  #deferForKnownVideo(file: F, opened: O, read: boolean) {
    if (this.asked.preferredFile) return
    const next = this.#files[this.#files.indexOf(file) + 1]
    if (
      next &&
      this.video?.held(next) &&
      (!this.#languages || this.#mayHave(next)) &&
      knownAlternative(file, next, this.#languages)
    ) {
      this.#deferred.set(file, { next, opened })
      if (!read) this.asked.ahead?.giveUp('tracks unread')
      throw new ReconsiderFile<F>('unknown video')
    }
  }

  async #readTracks(
    file: F,
    fileIds: readonly string[] | undefined,
    url: string,
    { download, client }: O,
    { signal, request }: { signal: AbortSignal; request: AbortSignal },
  ) {
    const limit = AbortSignal.timeout(WAIT_MS)
    const tracks = await learnTracks(
      { fileIds, url, download, requireRead: file.episodeCode !== undefined },
      client,
      AbortSignal.any([limit, signal]),
    )
    request.throwIfAborted()
    if (!tracks && limit.aborted)
      console.warn('Finder resolver debrid tracks timeout')
    if (tracks === null) throw noSource()
    return { tracks, late: !tracks && (limit.aborted || signal.aborted) }
  }

  /** Use one bounded read for both language and delivery. A file alone on one key
   * keeps the existing asynchronous browser check. */
  async check(
    file: F,
    opened: O,
    signals: { signal: AbortSignal; request: AbortSignal },
  ) {
    const fileIds = definiteFile(file, opened)
    const language = this.#reading(file)
    const checkVideo = this.#readingVideo(file, fileIds !== undefined)
    if (!opened.url || !(language || checkVideo)) return
    opened.checkedTracks = true
    this.#tried(file)
    const { tracks, late } = await this.#readTracks(
      file,
      fileIds,
      opened.url,
      opened,
      signals,
    )
    const shown = this.#learnPicture(file, tracks)
    if (fileIds) this.#checkCodecs(file, tracks, opened.client)
    if (language) this.#checkLanguage(file, opened, tracks, late)
    if (!shown) this.#leaveDark(file, opened)
    if (!language && checkVideo)
      this.#deferForKnownVideo(file, opened, tracks !== undefined)
  }

  /** Leaves an open file that the device turns out not to show for last. */
  #leaveDark(file: F, opened: O) {
    console.info('Finder resolver debrid tracks no decoder')
    this.#dark.set(file, opened)
    throw new ReconsiderFile<F>('no decoder')
  }

  #checkLanguage(
    file: F,
    opened: O,
    tracks: FileTracks | undefined,
    late: boolean,
  ) {
    if (lacksAudio(tracks, this.#languages)) {
      observeCandidate(file, 'wrongLanguage')
      console.info('Finder resolver debrid tracks other language')
      this.#behind.set(file, opened)
      throw new ReconsiderFile<F>('other language')
    }
    if (this.#proves(tracks)) this.#proven.add(file)
    else if (this.asked.verifyOriginal || this.#givesWay(file))
      throw this.leave(file, tracks ? NO_LANGUAGE : 'unread', opened, late)
  }
}

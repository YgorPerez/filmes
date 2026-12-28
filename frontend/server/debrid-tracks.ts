// The language a debrid's file really has (#3660): an addon calls a torrent
// "Dual" without saying which two. A play that asks for a language learns the
// tracks of one as it opens (`learn-tracks.ts`), and leaves the file behind
// when they prove that it lacks the language, as `direct-probe.ts` does with a
// link. A failure proves nothing against the file: one whose listing names a
// language plays all the same, and one that names none (#3778) waits behind the
// files that may have hers.
import type { DebridClient } from './debrid-client'
import { isDirect, type DirectHttp } from './direct-http'
import {
  askedLanguages,
  heardIn,
  lacksAudio,
  speaksAny,
  type AskedAudio,
} from './direct-tracks'
import { knownTracks, type FileTracks } from './file-tracks'
import { isUnstated, mayHaveOneOf, yieldsUnread } from './heard-audio'
import { learnTracks } from './learn-tracks'
import { definiteFile, mayBeDefinite, playbackFile } from './playback-file'
import { playCounter } from './play-counter'
import type { SourceKind } from './source-kind'

/** How long a play waits for the tracks of one file. */
const WAIT_MS = 2500
/** The files whose tracks one request waits for, with the unstated ones that did
 * not open to be read. */
const MOST_READ = 6
/** The unstated files that each play tried, over all its requests: while one that
 * names her language is left, no more than `MOST_READ` go ahead of it. */
const unstatedTries = playCounter()

/** What is read here of a file of a play, link or not. */
type Listed = {
  kind?: SourceKind
  hash: string
  index?: number
  direct?: DirectHttp
  /** The languages its listing names. */
  audio: string[]
  /** The ones its tracks were found to have. */
  heard?: string[]
  /** Its listing says "Multi" or "Dual". */
  saysMulti?: boolean
  /** Its listing names no language, and it is no English for that. */
  unstatedAudio?: true
}

type Asked = AskedAudio & {
  /** She picked the file by hand. */
  manual?: boolean
  /** The play the request is part of, when the client names it. */
  play?: string
  preferredFile?: string
  /** She picked `preferredFile` by hand in an earlier play. */
  pickedFile?: boolean
}

type Opened = {
  url: string | null
  position: number
  onlyVideo?: boolean
  download?: string
  client: DebridClient
}

/** The file goes behind others that may have the language: its tracks prove
 * that it lacks it, or nobody could tell. */
export class OtherLanguage<F> extends Error {
  /** The files tried before it that did not open. */
  failed: readonly F[] = []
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

/** What one request knows of the languages of its files. */
export class FileLanguages<F extends Listed, O extends Opened> {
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

  /** `enough`: the time to look for her language in unstated files is over, and
   * what is left of the request is for the ones that name it. */
  constructor(
    files: readonly F[],
    private readonly asked: Asked,
    private readonly enough: AbortSignal,
  ) {
    this.#files = files
    this.#languages = asked.manual ? undefined : askedLanguages(asked)
    const doubted = files.filter((f) => this.#doubts(f) && mayBeDefinite(f))
    if (!doubted.length) return
    const known = knownTracks(doubted.map(playbackFile))
    for (const file of doubted) {
      const tracks = known.get(playbackFile(file))
      if (!tracks) continue
      if (lacksAudio(tracks, this.#languages)) this.#behind.set(file, undefined)
      else if (this.#proves(tracks)) this.#proven.add(file)
      else if (yieldsUnread(file, asked)) this.#unread.set(file, undefined)
    }
  }

  /** Whether only the tracks of the file say if it has her language. */
  #doubts(file: F) {
    const { pickedFile, preferredFile } = this.asked
    return (
      this.#languages !== undefined &&
      !isDirect(file) &&
      (file.saysMulti === true || file.unstatedAudio === true) &&
      !this.#proven.has(file) &&
      !(pickedFile && playbackFile(file) === preferredFile)
    )
  }

  #proves(tracks: FileTracks | undefined) {
    return (
      tracks !== undefined && speaksAny(heardIn(tracks), this.#languages ?? [])
    )
  }

  /** Whether the file is unstated and was not read yet. */
  #toRead(file: F) {
    return (
      yieldsUnread(file, this.asked) &&
      this.#doubts(file) &&
      !this.#unread.has(file)
    )
  }

  /** Whether nobody is to read the unstated file any more. */
  #late(file: F): boolean {
    return (
      this.#toRead(file) &&
      (this.#reads >= MOST_READ || this.enough.aborted || this.#triedEnough())
    )
  }

  /** Whether the play tried all the unstated files that may go ahead of one that
   * names her language, which is still there. */
  #triedEnough() {
    return (
      unstatedTries.of(this.asked.play) >= MOST_READ &&
      this.#files.some((file) => !isUnstated(file) && this.#mayHave(file))
    )
  }

  /** Counts a file that is read, or that took as long and did not open. */
  #tried(file: F) {
    this.#reads++
    if (isUnstated(file)) unstatedTries.add(this.asked.play)
  }

  /** An unstated file did not open to be read. */
  unopened(file: F) {
    if (this.#toRead(file)) this.#tried(file)
  }

  /** Whether the file may still have her language, for all that is known. */
  #mayHave(file: F) {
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
   * nobody read, after all that may have it, the unstated first; without the
   * ones that lack it when she picked that language in the player. */
  arrange(files: readonly F[]) {
    this.#files = files
    const lacks = (file: F) => this.#behind.has(file)
    const kept =
      this.asked.requestedAudio === undefined
        ? files
        : files.filter((file) => !lacks(file) && !this.#forPeers.has(file))
    const sunk = sink(
      kept,
      kept.findLastIndex((file) => this.#mayHave(file)) + 1,
      (file) => lacks(file) || this.#unread.has(file) || this.#late(file),
    )
    const end = sunk.findLastIndex((file) => this.#unread.has(file)) + 1
    this.#files = sink(sunk, end, lacks)
    return [...this.#files]
  }

  /** What opened of a file that was then left behind. */
  opened(file: F) {
    return this.#behind.get(file) ?? this.#unread.get(file)
  }

  /** Whether an unstated file is opened to be read, while another one may have
   * her language: only until `enough`. */
  hurries(file: F) {
    return this.#toRead(file) && this.#othersMay(file)
  }

  /** Why that one is not even opened, when nobody would read it. */
  passes(file: F) {
    if (!this.#late(file) || !this.#othersMay(file)) return undefined
    return this.enough.aborted ? 'time over' : 'enough tried'
  }

  /** Leaves an unstated file behind; the log says why, and of no file. */
  leave(file: F, why: string, opened?: O) {
    console.info('Finder resolver debrid tracks', why)
    this.#unread.set(file, opened)
    return new OtherLanguage<F>('unproven')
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
    if (this.#unread.has(file) || this.#late(file)) return false
    if (this.#reads >= MOST_READ) return false
    return (
      this.asked.requestedAudio !== undefined ||
      this.#othersMay(file) ||
      this.#givesWay(file)
    )
  }

  /** Throws `OtherLanguage` for an opened file that is proven to lack her
   * language, or for an unstated one not proven to have it while another may. */
  async check(file: F, opened: O, signal: AbortSignal) {
    const fileId = definiteFile(file, opened)
    const { url, download, client } = opened
    if (!url || !this.#reading(file)) return
    this.#tried(file)
    const limit = AbortSignal.timeout(WAIT_MS)
    const tracks = await learnTracks(
      { fileId, url, download },
      client,
      AbortSignal.any([limit, signal]),
    )
    if (!tracks && limit.aborted)
      console.warn('Finder resolver debrid tracks timeout')
    if (lacksAudio(tracks, this.#languages)) {
      console.info('Finder resolver debrid tracks other language')
      this.#behind.set(file, opened)
      throw new OtherLanguage<F>('other language')
    }
    if (this.#proves(tracks)) this.#proven.add(file)
    else if (this.#givesWay(file))
      throw this.leave(file, tracks ? 'no language' : 'unread', opened)
  }
}

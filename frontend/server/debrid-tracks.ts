// The language a debrid's file really has (#3660): an addon calls a torrent
// "Dual" without saying which two. A play that asks for a language learns the
// tracks of one as it opens (`learn-tracks.ts`), and leaves the file behind
// when they prove that it lacks the language, as `direct-probe.ts` does with a
// link. A failure proves nothing against the file.
import type { DebridClient } from './debrid-client'
import { isDirect, type DirectHttp } from './direct-http'
import {
  askedLanguages,
  lacksAudio,
  linkAudio,
  speaksAny,
  type AskedAudio,
} from './direct-tracks'
import { knownTracks } from './file-tracks'
import { learnTracks } from './learn-tracks'
import { definiteFile, mayBeDefinite, playbackFile } from './playback-file'
import type { SourceKind } from './source-kind'

/** How long a play waits for the tracks of one file. */
const WAIT_MS = 2500
/** The files whose tracks one request waits for. */
const MOST_READ = 3

/** What is read here of a file of a play, link or not. */
type Listed = {
  kind?: SourceKind
  hash: string
  index?: number
  direct?: DirectHttp
  /** The languages its listing names. */
  audio: readonly string[]
  /** Its listing says "Multi" or "Dual". */
  saysMulti?: boolean
}

type Asked = AskedAudio & {
  /** She picked the file by hand. */
  manual?: boolean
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

/** The file opened, and its tracks prove that it lacks the language. */
export class OtherLanguage<F> extends Error {
  /** The files tried before it that did not open. */
  failed: readonly F[] = []
  rejected: ReadonlySet<string> = new Set()
}

/** What one request knows of the languages of its files. */
export class FileLanguages<F extends Listed, O extends Opened> {
  /** The files without her language, with what opened of each. */
  readonly #behind = new Map<F, O | undefined>()
  readonly #languages: readonly string[] | undefined
  #files: readonly F[]
  #reads = 0

  constructor(
    files: readonly F[],
    private readonly asked: Asked,
  ) {
    this.#files = files
    this.#languages = asked.manual ? undefined : askedLanguages(asked)
    const doubted = files.filter((f) => this.#doubts(f) && mayBeDefinite(f))
    if (!doubted.length) return
    const known = knownTracks(doubted.map(playbackFile))
    for (const file of doubted)
      if (lacksAudio(known.get(playbackFile(file)), this.#languages))
        this.#behind.set(file, undefined)
  }

  /** Whether only the tracks of the file say if it has her language. */
  #doubts(file: F) {
    const { pickedFile, preferredFile } = this.asked
    return (
      this.#languages !== undefined &&
      !isDirect(file) &&
      file.saysMulti === true &&
      !(pickedFile && playbackFile(file) === preferredFile)
    )
  }

  /** Whether the file may still have her language, for all that is known. */
  #mayHave(file: F) {
    if (!this.#languages || this.#behind.has(file)) return false
    const heard = linkAudio(file)
    if (heard) return speaksAny(heard, this.#languages)
    return (
      speaksAny(file.audio, this.#languages) ||
      (isDirect(file) && file.saysMulti === true)
    )
  }

  /** `files` with the ones that lack her language after all that may have it;
   * without them when she picked that language in the player. */
  arrange(files: readonly F[]) {
    const lacks = (file: F) => this.#behind.has(file)
    const may = (file: F) => !lacks(file)
    if (this.asked.requestedAudio !== undefined) this.#files = files.filter(may)
    else {
      const end = files.findLastIndex((file) => this.#mayHave(file)) + 1
      const ahead = files.slice(0, end)
      this.#files = [
        ...ahead.filter(may),
        ...ahead.filter(lacks),
        ...files.slice(end),
      ]
    }
    return [...this.#files]
  }

  /** What opened of a file that was then left behind. */
  opened(file: F) {
    return this.#behind.get(file)
  }

  /** Whether to wait for the tracks: not when nothing after the file could
   * have her language, and it would play all the same. */
  #reading(file: F) {
    if (!this.#doubts(file) || this.#behind.has(file)) return false
    if (this.#reads >= MOST_READ) return false
    return (
      this.asked.requestedAudio !== undefined ||
      this.#files
        .slice(this.#files.indexOf(file) + 1)
        .some((other) => this.#mayHave(other))
    )
  }

  /** Throws `OtherLanguage` for an opened file that is proven to lack her
   * language. */
  async check(file: F, opened: O, signal: AbortSignal) {
    const fileId = definiteFile(file, opened)
    const { url, download, client } = opened
    if (!fileId || !url || !this.#reading(file)) return
    this.#reads++
    const limit = AbortSignal.timeout(WAIT_MS)
    const tracks = await learnTracks(
      { fileId, url, download },
      client,
      AbortSignal.any([limit, signal]),
    )
    if (!tracks && limit.aborted)
      console.warn('Finder resolver debrid tracks timeout')
    if (!lacksAudio(tracks, this.#languages)) return
    console.info('Finder resolver debrid tracks other language')
    this.#behind.set(file, opened)
    throw new OtherLanguage<F>('other language')
  }
}

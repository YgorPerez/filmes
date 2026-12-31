// How far a play looks for her language in files whose listing names none
// (#3778): nine seconds and six files over all its requests (#4864). A player
// asks again after each file that fails, so the count is kept here, where every
// client is served, installed ones too. Nothing here leaves the process.
import { languageBase } from '@filmes/finder/source-details'
import type { AskedAudio } from './direct-tracks'
import { playMemory } from './play-counter'
import { SideSearch } from './side-search'

const SEARCH_MS = 9000
export const MOST_UNSTATED_FILES = 6

/** Whether `file` is a lower picture than `better`. A quality that was asked for
 * is the best one there is. */
export function isLower(
  file: { resolution?: number },
  better: { resolution?: number },
  { exactQuality }: { exactQuality?: number },
) {
  const place = ({ resolution = 0 }) =>
    resolution === exactQuality ? Infinity : resolution
  return place(file) < place(better)
}

type Spent = {
  ms: number
  /** The files that were opened to be read, or did not open for it. */
  tried: Set<string>
  /** Those of them that opened, and whose language nobody could tell. */
  unread: Set<string>
  /** Those of them whose tracks did not come in time (#6081). */
  late: Set<string>
  /** Looks at such files while the play tries others (#5012). */
  side?: SideSearch
}
const none = (): Spent => ({
  ms: 0,
  tried: new Set(),
  unread: new Set(),
  late: new Set(),
})
const searches = playMemory(none)

type Asked = AskedAudio & {
  play?: string
  onlyAudio?: boolean
  exactQuality?: number
  anyAudio?: boolean
  verifyOriginal?: boolean
}

/** She picked a quality for this very play: every file that may have her
 * language has its turn before another language does ("Sempre priorize o áudio",
 * #4669), so only what one request spends has an end. */
const picksQuality = ({ exactQuality, anyAudio }: Asked) =>
  exactQuality !== undefined && anyAudio === true

/** Whether the request asks for a language picked in the player. The app sends its
 * profile's as `requestedAudio` too, and "Só estes" each of hers. */
const picksVoice = ({ onlyAudio, requestedAudio, language = [] }: Asked) =>
  requestedAudio !== undefined &&
  !onlyAudio &&
  ![language]
    .flat()
    .some((l) => languageBase(l) === languageBase(requestedAudio))

/** Whether only a file whose tracks prove the language will do, however good the
 * picture of one that nobody read: "Só estes", the original that is checked, and
 * a voice she picked in the player. */
export const needsProof = (asked: Asked) =>
  asked.onlyAudio === true || asked.verifyOriginal === true || picksVoice(asked)

/** The search a request is part of. A language she picks in the player starts
 * one of its own; the profile's, and all of hers with "Só estes", share the
 * play's. */
function searchOf(asked: Asked) {
  const { play, requestedAudio } = asked
  if (play === undefined) return undefined
  return requestedAudio !== undefined && picksVoice(asked)
    ? play + ' ' + languageBase(requestedAudio)
    : play
}

/** The search beside the play, with what the play may still spend. */
const sideOf = (spent: Spent) =>
  (spent.side ??= new SideSearch({
    files: () => MOST_UNSTATED_FILES - spent.tried.size,
    ms: () => SEARCH_MS - spent.ms,
    spent: () => spent.ms,
    spend: (from, ms) => {
      spent.ms = Math.max(spent.ms, Math.min(from + ms, SEARCH_MS))
    },
    tried: (id) => spent.tried.add(id),
    unread: (id) => spent.unread.add(id),
    late: (id) => spent.late.add(id),
  }))

/** The part of one request in it. */
export function unstatedSearch(asked: Asked) {
  const endless = picksQuality(asked)
  const ofPlay = searches.of(searchOf(asked)) ?? none()
  const spent = endless ? none() : ofPlay
  const before = spent.ms
  const left = () => AbortSignal.timeout(Math.max(0, SEARCH_MS - before))
  const enough = left()
  // Until a first file is tried, the time that the lists take is not its own.
  let began = spent.tried.size ? Date.now() : undefined
  let limit = began === undefined ? undefined : enough
  const play = searchOf(asked)
  return {
    /** The play it is part of, with the language picked in it; undefined for a
     * client that names no play. */
    play,
    /** The one that goes on between the requests of that play, with the limits of a
     * play for a picked quality too: the play goes on by itself after it. */
    beside: () => (play === undefined ? undefined : sideOf(ofPlay)),
    /** Of this request, no more time goes to such files: the rest is for the
     * ones that name her language. */
    enough,
    /** Ends the files being tried once the play had its time for them. */
    limit() {
      if (endless) return undefined
      began ??= Date.now()
      return (limit ??= left())
    },
    /** `file` was read, or did not open for it. */
    tried(file: string) {
      spent.tried.add(file)
    },
    /** The time of a file that was tried counts. */
    ended() {
      if (began === undefined) return
      const ms = limit?.aborted ? SEARCH_MS : before + Date.now() - began
      spent.ms = Math.max(spent.ms, ms)
    },
    unread: spent.unread,
    late: spent.late,
    /** The play tried all it may. */
    enoughTried: () => spent.tried.size >= MOST_UNSTATED_FILES,
    /** It did, or its time is over. */
    over: () =>
      !endless &&
      (spent.tried.size >= MOST_UNSTATED_FILES ||
        spent.ms >= SEARCH_MS ||
        limit?.aborted === true),
  }
}
export type UnstatedSearch = ReturnType<typeof unstatedSearch>

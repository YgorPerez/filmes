// What the Conferência do arquivo looks for when a title's page opens in the
// app (#5015, spec #5009): not a file that plays by itself in a browser, but the
// first one, in the order of the play that would follow, whose tracks have her
// language and that one of her keys opens.
import { isDirect } from './direct-http'
import { askedLanguages, heardIn, lacksAudio, speaksAny } from './direct-tracks'
import type { playCandidates } from './debrid-playback'
import { knownTracks } from './file-tracks'
import { mayHaveOneOf } from './heard-audio'
import { mayBeDefinite, playbackFile } from './playback-file'
import {
  lacksDecoder,
  withTrackCodecs,
  type StatedRelease,
} from './self-sufficient'
import { refusedNow } from './sources'

/** The requests that the looks of one account may take in a minute, over every
 * title and Casa: someone going from title to title starts one after the other,
 * and Real-Debrid, which takes 250, answers her plays from the same limit. */
const MOST_REQUESTS = 100
const MINUTE_MS = 60_000
/** Both lists of the account, read before anything is added to it. */
const LISTS = 2
/** A file that is added, chosen, opened and taken out again: at most, for one that
 * opens at once. One refused on the add takes two. */
const A_FILE = 10
const REFUSED = 2

/** How long an account is taken to still open what it opened in a look. */
const OPENED_MS = 60 * 60_000
const MOST_OPENED = 5000

/** What a look needs of a key: whose account it is. */
type Key = { account: string }
type Spent = { at: number; requests: number }
/** What the looks asked of each account in the last minute. */
const spent = new Map<string, Spent[]>()
/** The files each account opened in a look, the latest last. */
const opened = new Map<string, number>()

/** What the whole list of each account took, read again before each add. */
const listCost = new Map<string, number>()

/** The account's list, read before an add, took `requests`. */
export function listTook(client: Key, requests = 1) {
  listCost.set(client.account, requests)
  // One of them is in what a file takes.
  if (requests > 1)
    spent.get(client.account)?.push({ at: Date.now(), requests: requests - 1 })
}

/** What the account has was read for a look, in `requests`. */
export function contentsTook(client: Key, requests = LISTS) {
  if (requests > LISTS)
    spent
      .get(client.account)
      ?.push({ at: Date.now(), requests: requests - LISTS })
}

/** Forgets every look: for tests. */
export function forgetLooks() {
  listCost.clear()
  spent.clear()
  opened.clear()
}

/** Takes `requests` from what is left of the account's minute, if they fit. */
function spend({ account }: Key, requests: number) {
  const now = Date.now()
  const lately = (spent.get(account) ?? []).filter(
    ({ at }) => now - at < MINUTE_MS,
  )
  const total = lately.reduce((sum, one) => sum + one.requests, 0)
  if (total + requests > MOST_REQUESTS) return undefined
  const entry = { at: now, requests }
  spent.set(account, [...lately, entry])
  return entry
}

/** Whether a look may read the account's lists, with room for one file. */
export function mayList(client: Key) {
  const entry = spend(client, LISTS + A_FILE)
  if (entry) entry.requests = LISTS
  return entry !== undefined
}

/** Whether a look may take one more file through the account; what it answers
 * gives back what a file that was not even added did not use. */
export function mayTakeFile(client: Key) {
  const more = (listCost.get(client.account) ?? 1) - 1
  const entry = spend(client, A_FILE + more)
  // The list says itself what it took (`listTook`).
  if (entry) entry.requests = A_FILE
  return (
    entry &&
    (() => {
      entry.requests = REFUSED
    })
  )
}

const openedRef = ({ account }: Key, fileId: string) => `${account}:${fileId}`

/** The account opened the file in a look. */
export function keepOpened(client: Key, fileId: string) {
  const ref = openedRef(client, fileId)
  opened.delete(ref)
  opened.set(ref, Date.now())
  const oldest = opened.keys().next().value
  if (opened.size > MOST_OPENED && oldest !== undefined) opened.delete(oldest)
}

type Candidates = Awaited<ReturnType<typeof playCandidates>>
type Asked = Parameters<typeof askedLanguages>[0] &
  Pick<Candidates['ranking'], 'capabilities'>
type File = { source: StatedRelease; fileId: string }

/** Whether the file is known to have her language, not to be one the device
 * cannot show, and to open through one of `clients`: a play that starts by it
 * needs no other. */
export function serves(
  { source, fileId }: File,
  clients: readonly Key[],
  asked: Asked,
) {
  const opens = clients.some((client) => {
    const at = opened.get(openedRef(client, fileId))
    return at !== undefined && Date.now() - at < OPENED_MS
  })
  if (!opens) return false
  const languages = askedLanguages(asked)
  const tracks = knownTracks([fileId]).get(fileId)
  if (lacksDecoder(withTrackCodecs(source, tracks), asked.capabilities))
    return false
  return (
    !languages ||
    (tracks !== undefined && speaksAny(heardIn(tracks), languages))
  )
}

/** The files a look goes through, in the order of the play, up to the first
 * link or file of the device's own peers: a play does not need the debrid from
 * there on. Without the ones that nothing is left to learn of: refused lately,
 * that the device cannot show, read and without her language, or read and not saying which it is. */
export function filesAhead(
  { compatible, ranking }: Pick<Candidates, 'compatible' | 'ranking'>,
  asked: Asked & { pickedFile?: boolean; preferredFile?: string },
) {
  const languages = askedLanguages(asked)
  const others = compatible.findIndex(
    (file) => file.route === 'torrent' || isDirect(file),
  )
  const files = (others < 0 ? compatible : compatible.slice(0, others))
    .filter(mayBeDefinite)
    .map((source) => ({ source, fileId: playbackFile(source) }))
  // One she picked by hand opens whatever its tracks say.
  if (asked.pickedFile && files[0]?.fileId === asked.preferredFile) return []
  const known = knownTracks(files.map(({ fileId }) => fileId))
  return files.filter(({ source, fileId }) => {
    if (refusedNow(source, ranking) || source.unshown) return false
    if (!languages) return true
    const tracks = known.get(fileId)
    return tracks
      ? !lacksAudio(tracks, languages) && speaksAny(heardIn(tracks), languages)
      : mayHaveOneOf(source, languages)
  })
}

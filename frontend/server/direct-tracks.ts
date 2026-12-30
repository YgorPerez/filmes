// The audio a Direct HTTP link really has: an addon calls a file "Multi"
// without looking inside it. The start of an MKV (#3661), or the text of an HLS
// playlist (#3662), is read once, through `public-fetch.ts`, and its tracks are
// kept in memory by the hash of the link. A failure is logged by its kind
// alone, and says nothing against the link: it may play all the same.
import { inspected, observed } from './playback-stages'
import { isHls, type DirectHttp } from './direct-http'
import { playlistTracks } from './direct-playlist'
import type { FileTracks } from './file-tracks'
import { matroskaTracks } from './matroska-tracks'
import {
  fetchPublic,
  HEADER_REQUEST,
  headerBytes,
  LinkFailure,
  linkFailureOf,
} from './public-fetch'
import { sameLanguage } from './self-sufficient'

export type LinkTracks = Omit<FileTracks, 'source'> & {
  /** What an HLS playlist declares, maybe nothing. */
  playlist?: true
}

const KEPT_MS = 2 * 60 * 60_000
const MOST_KEPT = 5000

/** The tracks of each link, null when its start names none. */
const kept = new Map<string, { until: number; tracks: LinkTracks | null }>()

/** Forgets every link: for tests. */
export const forgetLinkTracks = () => kept.clear()

function stillKept(hash: string) {
  const found = kept.get(hash)
  return found && found.until > Date.now() ? found : undefined
}

/** What was learned of the link, without asking it. */
export const linkTracks = (hash: string) => stillKept(hash)?.tracks ?? undefined

function keep(hash: string, tracks: LinkTracks | null) {
  kept.delete(hash)
  kept.set(hash, { until: Date.now() + KEPT_MS, tracks })
  const oldest = kept.keys().next().value
  if (kept.size > MOST_KEPT && oldest !== undefined) kept.delete(oldest)
}

type Found = { url: URL; type: string }

/** Whether it may be Matroska, by what the host says or by the name. Many say
 * only that it is bytes: then it is, unless a name says another format, and
 * `matroskaTracks` finds out. */
function maybeMatroska({ url, type }: Found, filename = '') {
  const named = (format: RegExp) =>
    [filename, url.pathname].some((name) => format.test(name))
  return (
    /^(?:video|audio)\/(?:x-)?(?:matroska|webm)\b/.test(type) ||
    named(/\.(?:mkv|webm)$/i) ||
    (/^application\/octet-stream\b/.test(type) &&
      !named(/\.(?:mp4|m4v|mov|avi|ts|m3u8?)$/i))
  )
}

export const isPlaylist = ({ url, type }: Found) =>
  /mpegurl/.test(type) || isHls(url)

async function readPlaylist(reply: Response): Promise<LinkTracks | null> {
  if (!reply.ok) {
    // Only the status counts; an error here loses nothing.
    reply.body?.cancel().catch(() => {})
    throw new LinkFailure('status', reply.status)
  }
  const tracks = await playlistTracks(reply)
  return tracks ? { playlist: true, ...tracks } : null
}

async function readTracks(
  found: Found,
  direct: DirectHttp | undefined,
  signal: AbortSignal,
) {
  const playlist = isPlaylist(found)
  const asks = playlist ? { 'Accept-Encoding': 'identity' } : HEADER_REQUEST
  const { reply } = await fetchPublic(found.url.href, {
    method: 'GET',
    headers: { ...direct?.headers, ...asks },
    allowRequest: direct?.allowRequest,
    signal,
  })
  if (playlist) return readPlaylist(reply)
  const start = await headerBytes(reply)
  if (!start) throw new LinkFailure('status', reply.status)
  return matroskaTracks(start) ?? null
}

/** Learns the tracks of the link that answered at `found`, unless they are
 * known; undefined when nobody can say. Its time is what is left of
 * `signal`. A notice or a credential leak rules the link out. */
export async function learnLinkTracks(
  link: {
    hash: string
    filename?: string
    direct?: DirectHttp
  },
  found: Found,
  signal: AbortSignal,
) {
  observed('inspections')
  const known = stillKept(link.hash)
  if (known) return inspected(known.tracks) ?? undefined
  if (!isPlaylist(found) && !maybeMatroska(found, link.filename))
    return undefined
  try {
    const tracks = await readTracks(found, link.direct, signal)
    keep(link.hash, tracks)
    if (!tracks) console.warn('Finder resolver direct tracks unreadable')
    return inspected(tracks) ?? undefined
  } catch (error) {
    const failure = linkFailureOf(error, signal)
    const { kind, detail } = failure
    if (kind === 'notice' || kind === 'addon') throw failure
    // The link answered already: only its languages stay unknown.
    console.warn(
      'Finder resolver direct tracks',
      kind,
      ...(detail === undefined ? [] : [detail]),
    )
    return undefined
  }
}

export type AskedAudio = {
  language?: string | readonly string[]
  requestedAudio?: string
  /** She stopped waiting for this one: any other will do. */
  avoidAudio?: string
}

/** The languages the play asks for; undefined when any will do, or when nobody
 * knows which one the original is. */
export function askedLanguages({
  language = [],
  requestedAudio,
  avoidAudio,
}: AskedAudio) {
  const asked = [requestedAudio ?? language]
    .flat()
    .filter((tag) => tag !== 'original')
  return avoidAudio || !asked.length ? undefined : asked
}

/** Whether one of the `audio` is one of the `languages`, by the rule that says
 * what a browser hears first (`sameLanguage`). */
export const speaksAny = (
  audio: readonly string[],
  languages: readonly string[],
) => audio.some((tag) => languages.some((wanted) => sameLanguage(tag, wanted)))

/** A track whose role nobody says (Real-Debrid's list) may be dialogue. */
const dialogue = ({ audio }: LinkTracks) =>
  audio.filter(({ role }) => role === 'main' || role === null)

/** The languages of the dialogue, as far as the file states them. */
export const heardIn = (tracks: LinkTracks) => [
  ...new Set(dialogue(tracks).flatMap(({ language }) => language ?? [])),
]

/** The languages a link was found to have, when its header or its playlist was
 * read and states any. */
export function linkAudio({ hash }: { hash?: string }) {
  const tracks = hash === undefined ? undefined : linkTracks(hash)
  const heard = tracks ? heardIn(tracks) : []
  return heard.length ? heard : undefined
}

/** Whether a playlist leaves `languages` unconfirmed: the ones it declares are
 * others, or it declares none and its addon only says "Multi". */
function undeclared(
  tracks: LinkTracks,
  languages: readonly string[],
  saysMulti = false,
) {
  const heard = heardIn(tracks)
  return heard.length ? !speaksAny(heard, languages) : saysMulti
}

/** Whether the tracks of a link count against it for `languages`. Of a file,
 * they have to prove that no dialogue is in them: one whose language it does
 * not state may be in any. */
export function lacksAudio(
  tracks: LinkTracks | undefined,
  languages: readonly string[] | undefined,
  saysMulti?: boolean,
) {
  if (!tracks || !languages) return false
  if (tracks.playlist) return undeclared(tracks, languages, saysMulti)
  const spoken = dialogue(tracks)
  return (
    spoken.length > 0 &&
    spoken.every(({ language }) => language !== null) &&
    !speaksAny(heardIn(tracks), languages)
  )
}

/** Whether a link is in the play only for its "Multi", or for naming no
 * language (#3778), and its tracks do not prove that it has the language she
 * picked in the player (#3660). */
export function unproven(
  {
    audio,
    saysMulti,
    unstatedAudio,
  }: { audio: readonly string[]; saysMulti?: boolean; unstatedAudio?: true },
  tracks: LinkTracks | undefined,
  requestedAudio: string | undefined,
) {
  if ((!saysMulti && !unstatedAudio) || requestedAudio === undefined)
    return false
  const heard = tracks ? heardIn(tracks) : []
  return !speaksAny([...audio, ...heard], [requestedAudio])
}

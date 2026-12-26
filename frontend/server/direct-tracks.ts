// The audio a Matroska Direct HTTP link really has (#3661): an addon calls a
// file "Multi" without looking inside it. The start of the file is read once,
// through `public-fetch.ts`, and its tracks are kept in memory by the hash of
// the link. A failure is logged by its kind alone, and says nothing against
// the link: it may play all the same.
import { languageBase } from '@filmes/finder/source-details'
import type { FileTracks } from './file-tracks'
import { HEADER_REQUEST, headerBytes, matroskaTracks } from './matroska-tracks'
import { fetchPublic, LinkFailure, linkFailureOf } from './public-fetch'

export type LinkTracks = Omit<FileTracks, 'source'>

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

/** By what the host says or by the name: many say only that it is bytes. */
const isMatroska = ({ url, type }: Found, filename = '') =>
  /^(?:video|audio)\/(?:x-)?(?:matroska|webm)\b/.test(type) ||
  [filename, url.pathname].some((name) => /\.(?:mkv|webm)$/i.test(name))

async function readTracks(
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
) {
  const { reply } = await fetchPublic(url.href, {
    method: 'GET',
    headers: { ...headers, ...HEADER_REQUEST },
    signal,
  })
  const start = await headerBytes(reply)
  if (!start) throw new LinkFailure('status', reply.status)
  return matroskaTracks(start) ?? null
}

/** Learns the tracks of the link that answered at `found`, unless they are
 * known; undefined when nobody can say. Its time is what is left of
 * `signal`. */
export async function learnLinkTracks(
  link: {
    hash: string
    filename?: string
    direct?: { headers?: Record<string, string> }
  },
  found: Found,
  signal: AbortSignal,
) {
  const known = stillKept(link.hash)
  if (known) return known.tracks ?? undefined
  if (!isMatroska(found, link.filename)) return undefined
  try {
    const tracks = await readTracks(
      found.url,
      link.direct?.headers ?? {},
      signal,
    )
    keep(link.hash, tracks)
    if (!tracks) console.warn('Finder resolver direct tracks unreadable')
    return tracks ?? undefined
  } catch (error) {
    // The link answered already: only its languages stay unknown.
    const { kind, detail } = linkFailureOf(error, signal)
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

export const speaksAny = (
  audio: readonly string[],
  languages: readonly string[],
) =>
  audio.some((tag) =>
    languages.some((wanted) => languageBase(tag) === languageBase(wanted)),
  )

const dialogue = ({ audio }: LinkTracks) =>
  audio.filter(({ role }) => role === 'main')

/** The languages of the dialogue, as far as the file states them. */
export const heardIn = (tracks: LinkTracks) => [
  ...new Set(dialogue(tracks).flatMap(({ language }) => language ?? [])),
]

/** The languages a link was found to have, when its header was read and
 * states any. */
export function linkAudio({ hash }: { hash?: string }) {
  const tracks = hash === undefined ? undefined : linkTracks(hash)
  const heard = tracks ? heardIn(tracks) : []
  return heard.length ? heard : undefined
}

/** Whether the tracks prove that no dialogue is in `languages`: one whose
 * language the file does not state may be in any. */
export function lacksAudio(
  tracks: LinkTracks | undefined,
  languages: readonly string[] | undefined,
) {
  if (!tracks || !languages) return false
  const spoken = dialogue(tracks)
  return (
    spoken.length > 0 &&
    spoken.every(({ language }) => language !== null) &&
    !speaksAny(heardIn(tracks), languages)
  )
}

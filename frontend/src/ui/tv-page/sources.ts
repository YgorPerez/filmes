import { httpFailure } from '@filmes/finder/playback-recovery'
import type { SourceDetail } from '@filmes/finder/source-details'
import type { Film } from './player'
import type { Answer, Asking } from './site'

// The files a title plays from, one after another (#4025). The player asks
// for the next when one does not open, and knows nothing of where they come
// from: the debrid's converted version comes after them (#4026,
// `converted-sources.ts`).

export type Episode = {
  episode: string
  season?: number | null
  number?: number | null
  code?: string
  title?: string
  /** One between the two has no file. */
  missing?: object
}
/** The languages a film has, for whoever wants another one. */
export type Voices = {
  names: string[]
  /** The one on now, from 0; `hear` changes it. */
  on: () => number
  language: () => string
  hear: (at: number) => void
}
/** What the debrid's converter goes by (#4026). */
export type Convertible = {
  /** The debrid's name for the download; none where it converts nothing. */
  download?: string
  debridRef?: string
  /** It is from a debrid that converts nothing. */
  never: boolean
  /** The server knows that a browser does not open its container. */
  packed: boolean
  resolution?: number
  /** What the title was made in. */
  original: string[]
}
export type Found = {
  url: string
  /** Played in place of `url`. */
  film?: Film & { voices: Voices }
  converts: Convertible
  /** What its name says of it. */
  detail: Partial<SourceDetail>
  /** The language it is heard in, when only one is possible. */
  audio?: string
  /** Its release name, which tells the subtitles made for it. */
  release?: string
  /** Who lists it, for the anonymous counts. */
  provider: string
  nextEpisode?: Episode
}
/** Why there is no other: the resolver's word, and how many were tried. */
export type NoSource = { error: string; tried: number }
export type Sources = { next: () => Promise<Found | NoSource> }

/** So that a TV that opens nothing says so, and spends no more of the
 * debrid's account. */
const MOST = 8

type Resolved = {
  url: string
  next: number
  audio?: string[]
  selfSufficient?: boolean
  download?: string
  debridRef?: string
  converts?: false
  remux?: boolean
  originalAudio?: string[]
  sourceDetails?: SourceDetail[]
  nextEpisode?: Episode
}
type Refused = { error?: string; debrid?: string }

/** What the TV hears first in the file: the one language it has, or the one
 * asked for, when the server knows that it comes first. */
function heard(found: Resolved, detail: Partial<SourceDetail>, wanted: string) {
  if (found.selfSufficient)
    return wanted === 'original' ? found.originalAudio?.[0] : wanted
  if (detail.ambiguousAudio) return undefined
  const codes = new Set((found.audio ?? []).concat(detail.audio ?? []))
  return codes.size === 1 ? [...codes][0] : undefined
}
function fileOf(said: Resolved, wanted: string): Found {
  const { url, next, nextEpisode, sourceDetails = [] } = said
  const detail: Partial<SourceDetail> =
    sourceDetails.find((each) => each.next === next) ?? {}
  return {
    url,
    converts: {
      download: said.download,
      debridRef: said.debridRef,
      never: said.converts === false,
      packed: said.remux === true,
      resolution: detail.resolution,
      original: said.originalAudio ?? [],
    },
    detail,
    audio: heard(said, detail, wanted),
    release: detail.release,
    provider: detail.addons?.[0] ?? 'unknown',
    nextEpisode,
  }
}
function refusalOf(answer: Answer) {
  if (!answer) return 'network_error'
  const { debrid, error } = (answer.body ?? {}) as Refused
  // With `debrid`, the Casa has one, and it refused the account.
  return debrid ?? error ?? httpFailure(answer.status)
}

/** `body`: the title, who watches and what this TV plays. */
export function fileSources(
  ask: Asking,
  { audio, ...body }: { audio: string } & Record<string, unknown>,
): Sources {
  let from = 0
  let tried = 0
  return {
    async next() {
      if (tried >= MOST) return { error: 'no_source', tried }
      const answer = await ask('resolver', { ...body, audio, from })
      if (answer?.status !== 200) return { error: refusalOf(answer), tried }
      const said = answer.body as Resolved
      from = said.next
      tried += 1
      return fileOf(said, audio)
    },
  }
}

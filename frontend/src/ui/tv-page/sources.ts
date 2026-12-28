import { matchesPick } from '@filmes/finder/player-pick'
import { LANGUAGES } from '@filmes/finder/settings'
import { languageBase, languageName } from '@filmes/finder/subtitles'
import { httpFailure } from '@filmes/finder/playback-recovery'
import type { AskedLanguage } from '@filmes/finder/ask-language'
import type { NotAired } from '@filmes/finder/not-aired'
import type { SourceDetail } from '@filmes/finder/source-details'
import { requestFailure, type Troubles, troubles } from './trouble'
import type { AirDate, AtTheEnd } from '@filmes/finder/dates'
import type { Film } from './player'
import type { Answer, Asking } from './site'

// The files a title plays from, one after another (#4025). The player asks
// for the next when one does not open, and knows nothing of where they come
// from: the debrid's converted version comes after them (#4026,
// `converted-sources.ts`).

export type Episode = AirDate & {
  episode: string
  season?: number | null
  number?: number | null
  code?: string
  title?: string
  /** One between the two has no file. */
  missing?: object
}
export const voiceName = (code: string) => {
  const known = LANGUAGES.find(([tag]) => languageBase(tag) === code)
  if (known) return known[1].replace(/ \(.*/, '')
  return /^[a-z]{2,3}$/.test(code) ? languageName(code) : 'Idioma não informado'
}

/** The languages a film has, for whoever wants another one. */
export type Voices = {
  names: string[]
  languages?: string[]
  /** The one on now, from 0; `hear` changes it. */
  on: () => number
  language: () => string
  hear: (at: number, applied?: (ok: boolean) => void) => void
}
/** What the debrid's converter goes by (#4026). */
export type Convertible = {
  /** The debrid's name for the download; none where it converts nothing. */
  download?: string
  debridRef?: string
  /** It is from a debrid that converts nothing. */
  never: boolean
  /** The server knows that the converter is down. */
  down?: boolean
  /** The server knows that a browser does not open its container. */
  packed: boolean
  resolution?: number
  /** What the title was made in. */
  original: string[]
}
export type Found = {
  brazilianRating?: import('@filmes/finder/details-panel').AgeRating
  listed?: SourceDetail[]
  url: string
  /** Played in place of `url`. */
  film?: Film & { voices: Voices }
  converts: Convertible
  /** What its name says of it. */
  detail: Partial<SourceDetail>
  /** The language it is heard in, when only one is possible. */
  audio?: string
  /** With "Só estes": it has several, and the TV opens it in the first,
   * whichever that is. */
  unsure?: boolean
  /** Its release name, which tells the subtitles made for it. */
  release?: string
  /** Who lists it, for the anonymous counts. */
  provider: string
  nextEpisode?: Episode
  stillToAir?: string
}
/** Why there is no other: the resolver's word, and how many were tried. */
export type NoSource = {
  error: string
  tried: number
  /** With "Só estes": whether another language may play (#3940). */
  asks?: AskedLanguage
  /** The Episódio has not aired (#4920). */
  notAired?: NotAired
  /** With nothing else left, the gravações de cinema she may pick (#4331). */
  recordings?: SourceDetail[]
}
export type PickResult = Found | NoSource['error'] | undefined
export type Sources = {
  trouble: Troubles
  /** What the site knows by now of the Episódio that follows; none with no
   * answer, or a later one than `limit`, in ms. */
  atTheEnd: (limit?: number) => Promise<AtTheEnd<Episode> | undefined>
  beside?: (
    first: Found,
    cancel: AbortController,
  ) => Promise<Found | null | undefined>
  take?: (file: Found) => void
  next: (
    cancel?: AbortController,
    speculative?: boolean,
  ) => Promise<Found | NoSource>
  pick: (
    detail: SourceDetail,
    language: string | undefined,
    cancel: AbortController,
  ) => Promise<PickResult>
}
/** `end`: no other of them is wanted, and why there is none. */
export type Files = Sources & {
  end: (cancel?: AbortController) => Promise<NoSource>
}

/** So that a TV that opens nothing says so, and spends no more of the
 * debrid's account. */
const MOST = 8

type Resolved = {
  details?: { brazilianRating?: Found['brazilianRating'] | null }
  url: string
  fileId?: string
  next: number
  audio?: string[]
  selfSufficient?: boolean
  download?: string
  debridRef?: string
  converts?: false
  converterDown?: boolean
  remux?: boolean
  originalAudio?: string[]
  sourceDetails?: SourceDetail[]
  nextEpisode?: Episode
  /** The Episódio that follows, when it has not aired yet. */
  stillToAir?: string
}
type Refused = Partial<Omit<NoSource, 'tried' | 'recordings'>> & {
  debrid?: string
  cameraOnly?: boolean
  sourceDetails?: SourceDetail[]
}

/** What the TV hears first in the file: the one language it has, or the one
 * asked for, when the server knows that it comes first. */
function heard(
  found: Resolved,
  detail: Partial<SourceDetail>,
  wanted: string,
  only: boolean,
) {
  if (found.selfSufficient)
    return {
      audio: wanted === 'original' ? found.originalAudio?.[0] : wanted,
    }
  const codes = new Set((found.audio ?? []).concat(detail.audio ?? []))
  return detail.ambiguousAudio || codes.size > 1
    ? { unsure: only }
    : { audio: [...codes][0] }
}
function fileOf(said: Resolved, wanted: string, only: boolean): Found {
  const { url, next, nextEpisode, stillToAir, sourceDetails = [] } = said
  const detail: Partial<SourceDetail> =
    sourceDetails.find((each) => each.next === next) ?? {}
  return {
    url,
    brazilianRating: said.details?.brazilianRating ?? undefined,
    converts: {
      download: said.download,
      debridRef: said.debridRef,
      never: said.converts === false,
      down: said.converterDown,
      packed: said.remux === true,
      resolution: detail.resolution,
      original: said.originalAudio ?? [],
    },
    detail: { ...detail, next, fileId: said.fileId || detail.fileId },
    listed: sourceDetails,
    ...heard(said, detail, wanted, only),
    release: detail.release,
    provider: detail.addons?.[0] ?? 'unknown',
    nextEpisode,
    stillToAir,
  }
}
function refusalOf(answer: Answer): Omit<NoSource, 'tried'> {
  if (!answer) return { error: 'network_error' }
  const said = (answer.body ?? {}) as Refused
  const { debrid, error, asks, notAired, sourceDetails = [] } = said
  // With `debrid`, the Casa has one, and it refused the account.
  return {
    error: debrid ?? error ?? httpFailure(answer.status),
    asks,
    notAired,
    ...(said.cameraOnly && {
      recordings: sourceDetails.filter(({ camera }) => camera),
    }),
  }
}

function picked(
  trouble: Troubles,
  answer: Answer,
  next: number,
  fileId?: string,
) {
  if (!answer || answer.status !== 200) {
    trouble('source', requestFailure(answer))
    return refusalOf(answer).error
  }
  const said = answer.body as Resolved
  if (
    !said ||
    !said.url ||
    said.next !== next ||
    !matchesPick({ next, fileId }, said)
  ) {
    trouble('source', { reason: 'source_changed' })
    return
  }
  return said
}

function manualPick(next: number, expectedFile?: string) {
  return { manual: true, from: next - 1, expectedFile, failedFiles: [] }
}

/** `body`: the title, who watches and what this TV plays. */
export function fileSources(
  ask: Asking,
  { audio, ...body }: { audio: string } & Record<string, unknown>,
  restricted?: ReadonlySet<string>,
): Files {
  const trouble = troubles(ask)
  const only = Boolean(body.acceptedAudio)
  const opened = new Set<string>()
  let from = 0
  let tried = 0
  const resolve = (more?: object, cancel?: AbortController) =>
    ask(
      'resolver',
      {
        ...body,
        audio,
        from,
        // Ask for the stable file ID. Only a language search restarts
        // from the first file, excluding those already opened.
        failedFiles: only ? [...opened] : [],
        blocked: restricted?.size ? [...restricted] : undefined,
        ...more,
      },
      cancel,
    )
  /** Her languages may have more files, and the others still have a turn if
   * she says so (#3940). */
  async function end(cancel?: AbortController): Promise<NoSource> {
    const { asks } = only
      ? refusalOf(await resolve({ askOnly: true }, cancel))
      : {}
    return { error: 'no_source', tried, asks }
  }
  return {
    end,
    trouble,
    async atTheEnd(limit) {
      const late = new AbortController()
      const timer = limit && setTimeout(() => late.abort(), limit)
      const answer = await resolve({ navigationOnly: true }, late)
      clearTimeout(timer)
      if (answer?.status === 200) return answer.body as AtTheEnd<Episode>
      trouble('source', requestFailure(answer))
    },
    async pick({ next, fileId }, _, cancel) {
      // A manual choice may go back to a file we opened. An empty list
      // asks the resolver for the file ID without excluding earlier picks.
      const answer = await resolve(manualPick(next, fileId), cancel)
      if (cancel.signal.aborted) return
      const said = picked(trouble, answer, next, fileId)
      if (typeof said !== 'object') return said
      return fileOf(said, audio, only)
    },
    async next(cancel, speculative) {
      // One row per file in the automatic queue. A row keeps its own
      // direct and converted routes, including a borrowed probe's retry.
      while (tried < MOST) {
        const answer = await resolve(undefined, cancel)
        if (cancel?.signal.aborted) return { error: 'cancelled', tried }
        if (answer?.status !== 200) {
          if (speculative) trouble('source', requestFailure(answer))
          return { ...refusalOf(answer), tried }
        }
        const said = answer.body as Resolved
        const file = fileOf(said, audio, only)
        from = said.next
        tried += 1
        const { fileId } = file.detail
        if (fileId && opened.has(fileId)) continue
        if (fileId) opened.add(fileId)
        return file
      }
      return end(cancel)
    },
  }
}

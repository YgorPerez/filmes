import { keepsLanguage } from '@filmes/finder/playback-recovery'
import { languageBase } from '@filmes/finder/language-lists'
import type { SourceDetail } from '@filmes/finder/source-details'
import type { ConvertedFile } from '@filmes/finder/converted-file'
import { errorCode } from '@filmes/finder/failure-report'
import type { Asking } from './site'
import {
  type Files,
  fileSources,
  type Found,
  type NoSource,
  type Sources,
} from './sources'
import type { Troubles } from './trouble'

// The debrid's converted version of what this TV did not open (#4026), after
// the files it might open as they are. What joins the converter's pieces is
// `converted-film.ts`, loaded only when a file gets here.

type Body = {
  /** What to hear, and what else will do. */
  audio: string
  fallback: string
  /** Her languages, when no other may play. */
  acceptedAudio?: readonly string[]
  capabilities: { nativeContainers?: string[] }
} & Record<string, unknown>
export type Listing = (ask: Asking, body: Body) => Sources

/** Files in a row the converter gives nothing of before it is left alone: it
 * refuses some, and in an outage every one. */
const MOST = 3
/** What it has for its first film after one it gave nothing of: it takes some
 * 20 seconds to refuse each one (#4173). */
const DOUBTED_MS = 8000

type ToFilm = typeof import('./converted-film').convertedFilm
/** Whether the file plays here as it is, before it is tried: `ask` goes to the
 * converted version where there is one, and opens as it is if nothing
 * converted does. */
export type Judge = (
  found: Found,
  detail: Found['detail'],
) => 'plays' | 'ask' | 'convert'

/** Asks for the converted version of a file, `MOST` times at most. */
function converter(
  ask: Asking,
  { fallback, acceptedAudio, ...body }: Body,
  film: () => Promise<ToFilm>,
  trouble: Troubles,
) {
  let asked = 0
  /** Whether it was given a file and brought no film of it. */
  let doubted = false
  return {
    asked: () => asked,
    isOut: () => asked >= MOST,
    async of(file: Found, language?: string): Promise<Found | undefined> {
      asked += 1
      const { download, debridRef, resolution, original } = file.converts
      const answer = await ask('conversao', { ...body, download, debridRef })
      if (answer?.status !== 200) {
        trouble(
          'conversion',
          answer ? { status: answer.status } : { reason: 'no_answer' },
        )
        return undefined
      }
      const wanted = acceptedAudio ?? [body.audio, fallback]
      const patience = doubted ? DOUBTED_MS : undefined
      doubted = true
      try {
        const play = (await film())(answer.body as ConvertedFile, {
          languages: (language ? [language] : []).concat(
            ...wanted.map((code) => (code === 'original' ? original : code)),
          ),
          resolution,
          trouble,
          patience: () => (doubted ? patience : undefined),
          works: () => {
            doubted = false
          },
        })
        return play && { ...file, film: play }
      } catch (error) {
        // The part did not load: the file does not open, as any other.
        trouble('converted_part', { reason: errorCode((error as Error).name) })
        return undefined
      }
    },
  }
}

/** Why nothing is left, once the files say that they are over. */
function whyNone(why: NoSource, asked: number, never: boolean): NoSource {
  if (why.error !== 'no_source' || why.tried === 0) return why
  const error = never ? 'no_conversion' : why.error
  return { ...why, error: asked > 0 ? 'conversion' : error }
}

class TitleSources implements Sources {
  private readonly _files: Files
  readonly trouble: Troubles
  private readonly _opensMkv: boolean
  private readonly _converted: ReturnType<typeof converter>
  private readonly _judge: Judge
  /** The best first, as they came. */
  private readonly _kept: Found[] = []
  /** Those that `ask`, none of them opened as it is. */
  private readonly _unsaid: Found[] = []
  private _converting = false
  private _ahead?: Found | NoSource
  private _never = false
  private _end: NoSource | undefined

  constructor(
    ask: Asking,
    asked: Body,
    film: () => Promise<ToFilm>,
    judge: Judge,
  ) {
    const { fallback: _, ...body } = asked
    const opens = body.capabilities.nativeContainers ?? []
    this._files = fileSources(ask, body)
    this.trouble = this._files.trouble
    this._opensMkv = opens.includes('mkv')
    this._converted = converter(ask, asked, film, this.trouble)
    this._judge = judge
  }

  private _verdict(file: Found, language?: string) {
    // Only the converted version lets this page choose what is heard.
    if (file.unsure) return 'convert'
    const said = this._judge(file, file.detail)
    // Browsers play the first track on a direct link. Try the converter
    // first if a manual pick asks for a different one.
    if (
      said === 'plays' &&
      language &&
      languageBase(file.audio ?? '') !== languageBase(language)
    )
      return 'ask'
    return said
  }

  /** An explicit pick never consumes the automatic fallback queue. */
  async pick(detail: SourceDetail, language?: string) {
    const file = await this._files.pick(detail)
    if (typeof file !== 'object') return file
    if (!file.detail.unplayable) {
      const said = this._verdict(file, language)
      if (said === 'plays') return file
      if (file.converts.download && !file.converts.never) {
        const converted = await this._converted.of(file, language)
        if (converted) return converted
      }
      if (said !== 'convert') return file
    }
    this.trouble('source', { reason: 'source_unsupported' })
    return undefined
  }

  /** Borrow just the next automatic resolution. Anything that needs a
   * converter or changes the voice keeps its ordinary place in the queue. */
  async beside(first: Found, cancel: AbortSignal) {
    const file = await this._files.next(cancel)
    if (cancel.aborted) return
    if (!('error' in file) && this._direct(file, first)) return file
    this._ahead = file
    return
  }

  private _direct(file: Found, first: Found) {
    const {
      fileId,
      camera,
      unplayable,
      resolution,
      assumedAudio,
      ambiguousAudio,
      audio,
    } = file.detail
    if (fileId && fileId === first.detail.fileId) return false
    if (
      camera ||
      unplayable ||
      assumedAudio ||
      resolution !== 1080 ||
      this._verdict(file) !== 'plays'
    )
      return false
    if (!file.audio && (ambiguousAudio || audio?.length)) return false
    // As on the web, two unlabelled releases stay in automatic order.
    // A named voice must match the actual track, even on a multi-track conversion.
    const voice = first.film!.voices.language()
    return keepsLanguage(
      file.audio ? [file.audio] : undefined,
      first.audio || first.detail.audio?.length ? [voice] : undefined,
      voice,
    )
  }

  async next() {
    // The debrid was preparing what was left: the list is asked again.
    if (this._end?.error === 'preparing') {
      this._end = undefined
      this._converting = false
    }
    for (;;) {
      const found = await this._fromKept()
      if (found) return found
      const ended = await this._over()
      if (ended) return this._unsaid.shift() ?? ended
      const opens = await this._listed()
      if (opens) return opens
    }
  }

  /** The converted version of the best ones, once their turn came. */
  private async _fromKept() {
    while (
      this._converting &&
      this._kept.length > 0 &&
      !this._converted.isOut()
    ) {
      const found = await this._converted.of(this._kept.shift()!)
      if (found) return found
    }
    return undefined
  }
  /** Why the list or the converter has no more to give, once it is so. */
  private async _over() {
    if (this._converting && this._converted.isOut())
      this._end ??= await this._files.end()
    return this._end && whyNone(this._end, this._converted.asked(), this._never)
  }
  /** The next file of the list, when it is one to open now. */
  private async _listed() {
    const file = this._ahead ?? (await this._files.next())
    this._ahead = undefined
    if ('error' in file) {
      this._end = file
      this._converting = true
      return undefined
    }
    this._never ||= file.converts.never
    return this._chosen(file)
  }
  /** What of a file just listed to open now; none when it waits or is out. */
  private async _chosen(file: Found): Promise<Found | undefined> {
    const said = this._verdict(file)
    if (said === 'plays') return this._asItIs(file)
    if (!file.converts.download) return said === 'ask' ? file : undefined
    if (said === 'ask') this._unsaid.push(file)
    return this._converted.isOut() ? undefined : this._converted.of(file)
  }
  /** A file that plays as it is, unless this browser does not open its kind:
   * the server puts those after all the rest. */
  private _asItIs(file: Found) {
    const { download, packed } = file.converts
    if (download) this._kept.push(file)
    const isOut = packed && !this._opensMkv
    this._converting ||= isOut
    return isOut ? undefined : file
  }
}

/** `film`: what plays a converted file here; a test brings its own. `judge`:
 * for a device whose limits are known (#4029); a browser tries each file. */
export const titleSources = (
  ask: Asking,
  asked: Body,
  film: () => Promise<ToFilm> = async () =>
    (await import('./converted-film')).convertedFilm,
  judge: Judge = () => 'plays',
): Sources => new TitleSources(ask, asked, film, judge)

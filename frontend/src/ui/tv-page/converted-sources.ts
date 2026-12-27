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
import { troubles } from './trouble'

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
) {
  const trouble = troubles(ask)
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
  readonly #files: Files
  readonly #trouble: ReturnType<typeof troubles>
  readonly #opensMkv: boolean
  readonly #converted: ReturnType<typeof converter>
  readonly #judge: Judge
  /** The best first, as they came. */
  readonly #kept: Found[] = []
  /** Those that `ask`, none of them opened as it is. */
  readonly #unsaid: Found[] = []
  #converting = false
  #never = false
  #end: NoSource | undefined

  constructor(
    ask: Asking,
    asked: Body,
    film: () => Promise<ToFilm>,
    judge: Judge,
  ) {
    const { fallback: _, ...body } = asked
    const opens = body.capabilities.nativeContainers ?? []
    this.#trouble = troubles(ask)
    this.#files = fileSources(ask, body)
    this.#opensMkv = opens.includes('mkv')
    this.#converted = converter(ask, asked, film)
    this.#judge = judge
  }

  /** An explicit pick never consumes the automatic fallback queue. */
  async pick(detail: SourceDetail, language?: string) {
    const file = await this.#files.pick(detail)
    if (!file) return undefined
    if (!file.detail.unplayable) {
      const said = file.unsure ? 'convert' : this.#judge(file, file.detail)
      // The browser always starts the first track, even on a playable MP4.
      const choose =
        language && languageBase(file.audio ?? '') !== languageBase(language)
      if (said === 'plays' && !choose) return file
      if (file.converts.download && !file.converts.never) {
        const converted = await this.#converted.of(file, language)
        if (converted) return converted
      }
      if (said !== 'convert') return file
    }
    this.#trouble('source', { reason: 'source_unsupported' })
    return undefined
  }

  async next() {
    // The debrid was preparing what was left: the list is asked again.
    if (this.#end?.error === 'preparing') {
      this.#end = undefined
      this.#converting = false
    }
    for (;;) {
      const found = await this.#fromKept()
      if (found) return found
      const ended = await this.#over()
      if (ended) return this.#unsaid.shift() ?? ended
      const opens = await this.#listed()
      if (opens) return opens
    }
  }

  /** The converted version of the best ones, once their turn came. */
  async #fromKept() {
    while (
      this.#converting &&
      this.#kept.length > 0 &&
      !this.#converted.isOut()
    ) {
      const found = await this.#converted.of(this.#kept.shift()!)
      if (found) return found
    }
    return undefined
  }
  /** Why the list or the converter has no more to give, once it is so. */
  async #over() {
    if (this.#converting && this.#converted.isOut())
      this.#end ??= await this.#files.end()
    return this.#end && whyNone(this.#end, this.#converted.asked(), this.#never)
  }
  /** The next file of the list, when it is one to open now. */
  async #listed() {
    const file = await this.#files.next()
    if ('error' in file) {
      this.#end = file
      this.#converting = true
      return undefined
    }
    this.#never ||= file.converts.never
    return this.#chosen(file)
  }
  /** What of a file just listed to open now; none when it waits or is out. */
  async #chosen(file: Found): Promise<Found | undefined> {
    // Only the converted version lets this page choose what is heard.
    const said = file.unsure ? 'convert' : this.#judge(file, file.detail)
    if (said === 'plays') return this.#asItIs(file)
    if (!file.converts.download) return said === 'ask' ? file : undefined
    if (said === 'ask') this.#unsaid.push(file)
    return this.#converted.isOut() ? undefined : this.#converted.of(file)
  }
  /** A file that plays as it is, unless this browser does not open its kind:
   * the server puts those after all the rest. */
  #asItIs(file: Found) {
    const { download, packed } = file.converts
    if (download) this.#kept.push(file)
    const isOut = packed && !this.#opensMkv
    this.#converting ||= isOut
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

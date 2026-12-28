import { sameFile } from './cast-files'
import {
  eligibleChallenger,
  keepsLanguage,
  speaks,
} from '@filmes/finder/playback-lifecycle'
import type { SourceDetail } from '@filmes/finder/source-details'
import {
  conversionAttempt,
  type ConversionFailures,
  type ConvertedFile,
} from '@filmes/finder/converted-file'
import { errorCode } from '@filmes/finder/failure-report'
import type { Answer, Asking } from './site'
import { fileSources, type Found, type NoSource, type Sources } from './sources'
import { requestFailure, type Troubles } from './trouble'

// The debrid's converted version of what this TV did not open (#4026), after
// the files it might open as they are. What joins the converter's pieces is
// `converted-film.ts`, loaded only when a file gets here.

type Body = {
  /** What to hear, and what else will do. */
  audio: string
  fallback: string
  /** Her languages, when no other may play. */
  acceptedAudio?: readonly string[]
  maxResolution?: number
  restricted?: ReadonlySet<string>
  capabilities: {
    nativeContainers?: string[]
    skipUnplayable?: boolean
    convertLinks?: boolean
  }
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

function languages(
  wanted: readonly string[],
  original: string[],
  language?: string,
) {
  return (language ? [language] : []).concat(
    ...wanted.map((code) => (code === 'original' ? original : code)),
  )
}

function available(
  answer: Answer,
  failures: ConversionFailures,
  download: string,
  trouble: Troubles,
): answer is NonNullable<Answer> {
  if (answer?.status === 200) return true
  failures.missing(download, answer?.status)
  trouble('metadata', requestFailure(answer))
  return false
}

// A piece can be refused after metadata succeeds. Consult the original
// reader even if another link for this file has no download of its own.
function fileRestrictions(attempt: ReturnType<typeof conversionAttempt>) {
  const readers = new Map<string, () => boolean>()
  const denied = (fileId?: string) => !!fileId && !!readers.get(fileId)?.()
  return {
    remember: (
      fileId: string | undefined,
      failures: ConversionFailures,
      download: string,
    ) => {
      if (fileId)
        readers.set(fileId, () => Boolean(failures.restricted(download)))
    },
    denied,
    restricted: ({ detail, converts: { download, debridRef } }: Found) =>
      denied(detail.fileId) ||
      Boolean(download && attempt(debridRef).restricted(download)),
  }
}

/** Asks for the converted version of a file, `MOST` times at most. */
function converter(
  ask: Asking,
  { fallback, acceptedAudio, ...body }: Body,
  film: () => Promise<ToFilm>,
  trouble: Troubles,
) {
  const attempt = conversionAttempt()
  const { remember, denied, restricted } = fileRestrictions(attempt)
  let asked = 0
  /** Whether it was given a file and brought no film of it. */
  let doubted = false
  /** The copy that gave its turn (#4758), once in a title. */
  let gave: { file?: Found } | undefined
  const wanted = acceptedAudio ?? [body.audio, fallback]
  return {
    denied,
    restricted,
    asked: () => asked,
    isOut: () => asked >= MOST,
    mayYield: () => !gave,
    /** The copy that gave its turn, for its one other try. It did not fail, so
     * it has the full wait and is not one more of the `MOST`. */
    again() {
      const file = gave?.file
      if (gave) gave.file = undefined
      return file
    },
    async of(
      file: Found,
      language?: string,
      cancel?: AbortController,
    ): Promise<Found | undefined> {
      const { download, debridRef, resolution, original } = file.converts
      const failures = attempt(debridRef)
      if (!download || !failures.mayAsk(download)) return
      remember(file.detail.fileId, failures, download)
      asked += 1
      const answer = await ask(
        'conversao',
        { ...body, download, debridRef },
        cancel,
      )
      if (cancel?.signal.aborted) return
      if (!available(answer, failures, download, trouble)) return
      const patience = doubted ? DOUBTED_MS : undefined
      doubted = true
      try {
        const play = (await film())(
          { ...(answer.body as ConvertedFile), download },
          {
            failures,
            languages: languages(wanted, original, language),
            resolution,
            trouble,
            patience: () => (doubted ? patience : undefined),
            works: () => {
              doubted = false
            },
            yielded: () => {
              doubted = false
              gave = { file: opens }
            },
          },
        )
        const opens = { ...file, film: play }
        return play && opens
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

/** `film`: what plays a converted file here; a test brings its own. `judge`:
 * for a device whose limits are known (#4029); a browser tries each file. */
export function titleSources(
  ask: Asking,
  asked: Body,
  film: () => Promise<ToFilm> = async () =>
    (await import('./converted-film')).convertedFilm,
  judge: Judge = () => 'plays',
): Sources {
  const { restricted, ...request } = asked
  const { fallback: _, ...body } = request
  const files = fileSources(ask, body, restricted)
  const refused = (file: Found) =>
    conversions.restricted(file) ||
    (file.detail.fileId && restricted?.has(file.detail.fileId))
  const { trouble } = files
  const opensMkv = body.capabilities.nativeContainers?.includes('mkv')
  const conversions = converter(ask, request, film, trouble)
  /** The best first, as they came. */
  const kept: Found[] = []
  /** Those that `ask`, none of them opened as it is. */
  const unsaid: Found[] = []
  let converting = false
  const ahead: (Found | NoSource)[] = []
  let never = false
  let end: NoSource | undefined

  function verdict(file: Found, language?: string) {
    // Only the converted version lets this page choose what is heard.
    if (file.unsure) return 'convert'
    const said = judge(file, file.detail)
    // Browsers play the first track on a direct link. Try the converter
    // first if a manual pick asks for a different one.
    if (said === 'plays' && language && !speaks([file.audio ?? ''], language))
      return 'ask'
    return said
  }

  /** An explicit pick never consumes the automatic fallback queue. */
  async function pick(
    detail: SourceDetail,
    language: string | undefined,
    cancel: AbortController,
  ) {
    if (conversions.denied(detail.fileId)) return 'file_restricted'
    const file = await files.pick(detail, language, cancel)
    if (typeof file !== 'object') return file
    if (refused(file)) return 'file_restricted'
    if (file.detail.unplayable) return unsupported()
    return openPicked(file, language, cancel)
  }

  async function openPicked(
    file: Found,
    language: string | undefined,
    cancel: AbortController,
  ) {
    const said = verdict(file, language)
    if (said === 'plays') return file
    if (file.converts.download && !file.converts.never) {
      const converted = await conversions.of(file, language, cancel)
      if (cancel.signal.aborted) return
      if (converted) return converted
    }
    if (refused(file)) return 'file_restricted'
    if (said === 'ask') return file
    return unsupported()
  }

  function unsupported() {
    trouble('source', { reason: 'source_unsupported' })
    return undefined
  }

  /** Keep borrowed resolutions in order, even after a slow probe. Only
   * the winner leaves this queue before a full foreground attempt. */
  async function beside(first: Found, cancel: AbortController) {
    if (end || ahead.some((file) => 'error' in file)) return
    const file = await files.next(cancel, true)
    if (cancel.signal.aborted) return
    ahead.push(file)
    if ('error' in file) return
    return direct(file, first) ? file : null
  }

  /** The first file waits no more than `DOUBTED_MS` for its first film when
   * the next one could also be converted. */
  function idle(first: Found) {
    const file = ahead.find(
      (each): each is Found =>
        !('error' in each) &&
        eligibleChallenger(each.detail, body.maxResolution) &&
        !refused(each),
    )
    if (file && conversions.mayYield() && convertsInstead(file, first))
      first.film?.standby?.(file, body.maxResolution, DOUBTED_MS)
  }

  /** Whether the converter may still be asked for `file`, as a different one
   * from `first`. */
  function convertsInstead(file: Found, first: Found) {
    return (
      !conversions.isOut() &&
      !sameFile(first, file.detail) &&
      file.converts.download !== first.converts.download
    )
  }

  function take(file: Found) {
    const index = ahead.indexOf(file)
    if (index >= 0) ahead.splice(index, 1)
  }

  function direct(file: Found, first: Found) {
    const detail = file.detail
    if (
      refused(file) ||
      sameFile(first, detail) ||
      !eligibleChallenger(detail, body.maxResolution) ||
      detail.assumedAudio ||
      file.converts.packed ||
      verdict(file) !== 'plays'
    )
      return false
    return sameVoice(file, first)
  }

  function sameVoice(file: Found, first: Found) {
    const detail = file.detail
    // Cast opens the first direct track. Match the selected conversion track,
    // or keep automatic order when neither release names any language.
    return file.audio
      ? keepsLanguage([file.audio], [first.film!.voices.language() ?? ''])
      : !(
          detail.ambiguousAudio ||
          detail.audio?.length ||
          first.audio ||
          first.detail.audio?.length
        )
  }

  async function next(cancel?: AbortController, speculative = false) {
    restart()
    for (;;) {
      if (cancel?.signal.aborted) return { error: 'cancelled', tried: 0 }
      const opens = converting
        ? await fallback(speculative, cancel)
        : await listed(cancel)
      if (opens) return opens
    }
  }

  async function fallback(speculative: boolean, cancel?: AbortController) {
    if (conversions.isOut()) end ??= await files.end(cancel)
    else if (kept.length) {
      const file = kept.shift()!
      if (!refused(file)) return conversions.of(file, undefined, cancel)
      return
    }
    return end ? last(end, speculative) : listed(cancel)
  }

  /** The copy that gave its turn never proved to play, so it does not replace
   * one that does. */
  function last(why: NoSource, speculative: boolean) {
    const file =
      (speculative ? undefined : conversions.again()) ?? unsaid.shift()
    if (file && refused(file)) return
    return file ?? whyNone(why, conversions.asked(), never)
  }

  function restart() {
    // The debrid was preparing what was left: the list is asked again.
    if (end && end.error === 'preparing') {
      end = undefined
      converting = false
    }
  }
  /** The next file of the list, when it is one to open now. */
  async function listed(cancel?: AbortController) {
    const file = ahead.shift() ?? (await files.next(cancel))
    if ('error' in file) {
      end = file
      converting = true
      return undefined
    }
    if (!eligibleChallenger(file.detail, body.maxResolution) || refused(file))
      return
    never ||= file.converts.never
    const said = verdict(file)
    if (said === 'plays') return asItIs(file)
    return convert(file, said, cancel)
  }

  function convert(
    file: Found,
    said: 'ask' | 'convert',
    cancel?: AbortController,
  ) {
    if (!file.converts.download) return said === 'ask' ? file : undefined
    if (said === 'ask') unsaid.push(file)
    return conversions.isOut()
      ? undefined
      : conversions.of(file, undefined, cancel)
  }
  /** A file that plays as it is, unless this browser does not open its kind:
   * the server puts those after all the rest. */
  function asItIs(file: Found) {
    const { download, packed } = file.converts
    if (download) kept.push(file)
    const isOut = packed && !opensMkv
    converting ||= isOut
    return isOut ? undefined : file
  }
  return { trouble, atTheEnd: files.atTheEnd, next, pick, beside, take, idle }
}

import { namesLanguage, onlyOriginal } from '@filmes/finder/language-lists'
import type { MotorProbe } from './cast-motor'
import { CONVERSION_MESSAGES } from '@filmes/finder/playback-recovery'
import { sameFile } from './cast-files'
import {
  eligibleChallenger,
  keepsLanguage,
  opensBeside,
  speaks,
  guessedFirst,
  unnamedTrack,
} from '@filmes/finder/playback-lifecycle'
import { castDelivery, type SourceDetail } from '@filmes/finder/source-details'
import {
  conversionAttempt,
  conversionResponse,
  type ConversionFailures,
  type ConvertedFile,
} from '@filmes/finder/converted-file'
import type { TvConversion } from '#/content/tv-conversion'
import { errorCode } from '@filmes/finder/failure-report'
import { conversionCount } from './conversion-count'
import { FIRST_MS } from './player'
import { type Answer, type Asking, isRead } from './site'
import {
  fileSources,
  isPassing,
  type Found,
  type HeldQuality,
  type NoSource,
  type Sources,
  type Voices,
} from './sources'
import { requestFailure, type Troubles } from './trouble'

// The debrid's converted version of what this TV did not open (#4026), after
// the files it might open as they are. What joins the converter's pieces is
// `converted-film.ts`, loaded only when a file gets here.

type Body = {
  /** What to hear, and what else will do. */
  audio: string
  fallback: string
  /** What she said yes to any other language than. */
  avoidAudio?: string
  /** Her languages, when no other may play. */
  acceptedAudio?: readonly string[]
  maxResolution?: number
  restricted?: ReadonlySet<string>
  held?: HeldQuality
  memory?: ReturnType<typeof conversionMemory>
  capabilities: {
    nativeContainers?: string[]
    skipUnplayable?: boolean
    convertLinks?: boolean
    cast?: boolean
  }
} & Record<string, unknown>
export type Listing = (ask: Asking, body: Body) => Sources

const LACKS_HERS =
  'A versão convertida não tem o idioma escolhido. Tente outra fonte.'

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
  original: readonly string[],
  language?: string,
) {
  return (language ? [language] : []).concat(
    ...wanted.map((code) => (code === 'original' ? original : code)),
  )
}

/** Whether every voice names its language, and none is of `codes`. A voice that
 * names none may be any. */
const speaksOnlyOthers = (
  { languages: spoken = [] }: Pick<Voices, 'languages'>,
  codes: readonly string[],
) =>
  codes.length > 0 &&
  spoken.length > 0 &&
  spoken.every(namesLanguage) &&
  !codes.some((code) => speaks(spoken, code))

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

/** What the converter said of the files of a title. It holds for every list of
 * them: the one of a picked quality starts from the first file again. */
export function conversionMemory() {
  const attempt = conversionAttempt()
  return {
    attempt,
    ...fileRestrictions(attempt),
    /** The conversions already counted (#4758). One asked for again was under way
     * before: its new wait is none that a conversion takes. */
    counted: new Set<string>(),
  }
}

/** Tells the server how the conversion ends: it knows by it, for every Casa,
 * whether the converter works. */
const tellServer = (
  ask: Asking,
  failures: ConversionFailures,
  file: { download: string } & Record<string, unknown>,
) =>
  failures.heard(
    file.download,
    (gave) => void ask('conversao', { ...file, gave }),
  )

function conversionMessage({
  status,
  reason,
}: NonNullable<Parameters<Troubles>[1]> = {}) {
  if (status && conversionResponse(status).answer === 'refused')
    return CONVERSION_MESSAGES.refused
  if (reason === 'no_answer' || reason === 'late')
    return CONVERSION_MESSAGES.slow
  if (reason === 'type_error') return CONVERSION_MESSAGES.network
  if (reason === 'media_decoding') return CONVERSION_MESSAGES.incompatible
  return undefined
}

function metadataMessage(answer: Answer) {
  if (!answer) return CONVERSION_MESSAGES.network
  if (answer.status === 0) return CONVERSION_MESSAGES.slow
  if (answer.status === 451) return CONVERSION_MESSAGES.refused
  return undefined
}

/** Automatic episodes exhaust distinct media. Other plays keep the outage limit. */
function converter(
  ask: Asking,
  { fallback, acceptedAudio, ...body }: Body,
  film: () => Promise<ToFilm>,
  trouble: Troubles,
  memory: ReturnType<typeof conversionMemory>,
  /** Whether another copy could already be converted in place of this one. */
  waits: (first: Found) => boolean,
  dropDirect: (file: Found) => void,
  limit: number,
  motor?: MotorProbe,
) {
  const { attempt, remember, denied, restricted, counted } = memory
  let asked = 0
  /** The files whose voices were read, and that were left for them (#6140).
   * They are no failure of who read them. */
  const spared = { motor: 0, converter: 0 }
  // Late callbacks from a replaced film can only update its own diagnosis.
  let latest: { message?: string } = {}
  /** Whether it was given a file and brought no film of it. */
  let doubted = false
  let doubtedBefore = false
  const wanted = acceptedAudio ?? [body.audio, fallback]
  let count: ReturnType<typeof countOf> | undefined
  /** For the server's anonymous counts. Async, so that nothing it throws
   * reaches the film that is being counted. */
  async function say(said: Omit<TvConversion, 'mode' | 'waiting'>, of: Found) {
    const mode = body.capabilities.cast ? 'cast' : 'browser'
    const conversion: TvConversion = { mode, ...said, waiting: waits(of) }
    await ask('desfecho', { conversion })
  }
  const broke = (error: Error) =>
    trouble('conversion_count', { reason: errorCode(error.name) })
  /** Counts one conversion of `download`, however often it is asked for. */
  function countOf(download: string, given: () => number, of: () => Found) {
    const counting = conversionCount(given, (said) => {
      if (counted.has(download)) return
      counted.add(download)
      void say(said, of())
        .catch(broke)
        // The report broke too: nobody is left to tell.
        .catch(() => {})
    })
    return { ...counting, download }
  }
  function acceptsVoice(
    play: NonNullable<ReturnType<ToFilm>>,
    original: string[],
    language?: string,
  ) {
    const { cast } = body.capabilities
    const heard = play.voices.language() ?? ''
    if (language) return !cast || speaks([heard], language)
    if (!acceptedAudio) return true
    const required = languages(acceptedAudio, original)
    if (required.some((code) => speaks([heard], code))) return true
    // The TV page also opens what nobody can tell is another language.
    return !cast && !(required.length && namesLanguage(heard))
  }
  /** What to hear in `file`, in order. With no known original, the voice of the
   * title's country passes for it (#6140); it is a guess, and "Só estes" takes
   * none. No converter says which track is the main one: the first stands for
   * it. */
  function toHear(
    { converts }: Found,
    audio: ConvertedFile['audio'],
    language?: string,
  ) {
    const { original, guessed } = converts
    const passes =
      original.length || acceptedAudio || !guessed?.length
        ? original
        : guessedFirst(guessed, audio[0]?.language)
    return languages(wanted, passes, language)
  }
  /** The file's voices, with the one that names no language taken for the first
   * of `wanted` that no other has and its release promised, as on the site
   * (#5556). */
  function named(
    { detail, audio: first }: Found,
    audio: ConvertedFile['audio'],
    wanted: readonly string[],
  ) {
    if (detail.assumedAudio) return audio
    const promised = (detail.audio ?? []).concat(first ?? [])
    for (const code of wanted) {
      const unnamed = unnamedTrack(audio, code, promised)
      if (unnamed)
        return audio.map((track) =>
          track === unnamed ? { ...track, language: code } : track,
        )
    }
    return audio
  }
  /** `file` with the film of its converted version. `given`: how long it has
   * for its first film, when that is not `FIRST_MS`. */
  async function filmOf(
    file: Found,
    about: ConvertedFile & { download: string },
    diagnosis: { message?: string },
    language?: string,
    given?: number,
  ): Promise<Found | undefined> {
    const { debridRef, resolution, original } = file.converts
    const patience = () => (doubted ? given : undefined)
    try {
      const counting = countOf(
        about.download,
        () => patience() ?? FIRST_MS,
        () => opens,
      )
      const hers = toHear(file, about.audio, language)
      const audio = named(file, about.audio, hers)
      const play = (await film())(
        { ...about, audio },
        {
          failures: attempt(debridRef),
          languages: hers,
          resolution,
          trouble: (kind, why) => {
            if (kind !== 'converted_film')
              diagnosis.message = conversionMessage(why)
            counting.trouble(kind, why)
            trouble(kind, why)
          },
          patience,
          works: () => {
            diagnosis.message = undefined
            doubted = false
            counting.works()
          },
        },
      )
      if (play && !acceptsVoice(play, original, language)) {
        trouble('source', { reason: 'voice_unavailable' })
        dropDirect(file)
        diagnosis.message = LACKS_HERS
        spare({})
        return
      }
      count = counting
      const opens: Found = { ...file, film: play && counting.of(play) }
      return play && opens
    } catch (error) {
      // The part did not load: the file does not open, as any other.
      trouble('converted_part', { reason: errorCode((error as Error).name) })
      return undefined
    }
  }
  const tried = new Set<string>()
  /** The files whose every voice the Motor read, and none is hers: a converted
   * version has the same ones. */
  const lacking = new Set<string>()
  function canTry(media: string | undefined): media is string {
    return !!media && !tried.has(media) && tried.size - spared.motor < limit
  }
  /** A file is left for its voices: who read them did answer. */
  function spare({ adapted }: Pick<Found, 'adapted'>) {
    spared[adapted ? 'motor' : 'converter'] += 1
    if (!adapted) doubted = doubtedBefore
  }
  function firstWait(inFull: boolean) {
    const given = doubted && !inFull ? DOUBTED_MS : undefined
    doubtedBefore = doubted
    doubted = true
    return given
  }
  async function probe(
    castMedia: string,
    motorProbe: MotorProbe,
    cancel?: AbortController,
  ) {
    tried.add(castMedia)
    const result = await motorProbe(castMedia, cancel?.signal)
    if (cancel?.signal.aborted) return
    if (!result) trouble('source', { reason: 'no_answer' })
    return result
  }
  async function adapt(
    file: Found,
    language?: string,
    cancel?: AbortController,
  ) {
    const { castMedia } = file
    if (!motor || !canTry(castMedia)) return
    const result = await probe(castMedia, motor, cancel)
    if (!result) return
    const { info, read } = result
    const requested = toHear(file, info.audio, language)
    const audio = named(file, info.audio, requested)
    const tracks = audio.map((track) => track.language)
    if (
      language
        ? !speaks(tracks, language)
        : acceptedAudio && !requested.some((code) => speaks(tracks, code))
    ) {
      trouble('source', { reason: 'voice_unavailable' })
      dropDirect(file)
      spare({ adapted: true })
      if (acceptedAudio && speaksOnlyOthers({ languages: tracks }, requested))
        lacking.add(file.url)
      return
    }
    try {
      const local = (await film())(
        { ...info, audio, download: castMedia, url: '' },
        { languages: requested, trouble, motor: read },
      )
      if (local) return { ...file, film: local, adapted: true }
    } catch (error) {
      trouble('converted_part', { reason: errorCode((error as Error).name) })
    }
  }
  async function remoteFilm(
    file: Found,
    failures: ConversionFailures,
    download: string,
    inFull: boolean,
    language?: string,
    cancel?: AbortController,
  ) {
    const { debridRef } = file.converts
    remember(file.detail.fileId, failures, download)
    tellServer(ask, failures, { ...body, download, debridRef })
    asked += 1
    const answer = await ask(
      'conversao',
      { ...body, download, debridRef },
      cancel,
    )
    if (cancel?.signal.aborted) return
    latest = {}
    if (!isRead(answer)) {
      failures.missing(download, answer?.status)
      trouble('metadata', requestFailure(answer))
      latest.message = metadataMessage(answer)
      return
    }
    const about = { ...(answer.body as ConvertedFile), download }
    return filmOf(file, about, latest, language, firstWait(inFull))
  }
  return {
    adapt,
    replaced() {
      latest = {}
      count?.replaced()
    },
    cutShort() {
      if (count?.cutShort()) counted.add(count.download)
    },
    denied,
    restricted,
    /** For a pick by hand. */
    again({ converts: { download, debridRef } }: Found) {
      if (download) attempt(debridRef).again(download)
    },
    asked: () => asked,
    message: () => latest.message,
    isOut: () => asked - spared.converter >= limit,
    spare,
    async of(
      file: Found,
      language?: string,
      cancel?: AbortController,
      /** Over a film, where each way has the same time (#4669). */
      inFull = false,
      remoteOnly = false,
    ): Promise<Found | undefined> {
      const { download, debridRef } = file.converts
      const failures = attempt(debridRef)
      const local = !remoteOnly && (await adapt(file, language, cancel))
      if (cancel?.signal.aborted) return
      if (local) return local
      if (!download || file.converts.never || !failures.mayAsk(download)) return
      // A file she picked by hand is hers to hear as it is.
      if (!inFull && lacking.has(file.url)) {
        latest = { message: LACKS_HERS }
        asked += 1
        spare({})
        return
      }
      return remoteFilm(file, failures, download, inFull, language, cancel)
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
  motor?: MotorProbe,
): Sources {
  const { restricted, held, memory = conversionMemory(), ...request } = asked
  const { fallback: _, ...body } = request
  const files = fileSources(ask, body, restricted, held)
  const refused = (file: Found) =>
    conversions.restricted(file) ||
    (file.detail.fileId && restricted?.has(file.detail.fileId))
  const { trouble } = files
  const opensMkv = body.capabilities.nativeContainers?.includes('mkv')
  const conversions = converter(
    ask,
    request,
    film,
    trouble,
    memory,
    waits,
    dropDirect,
    !held && body.episode !== undefined ? Infinity : MOST,
    motor,
  )
  /** The best first, as they came. */
  const kept: Found[] = []
  /** Those that `ask`, none of them opened as it is. */
  const unsaid: Found[] = []
  // A reader can reject the voices before a film reaches originalFirst.
  function dropDirect(file: Found) {
    const at = unsaid.findIndex(({ url }) => url === file.url)
    if (at >= 0) unsaid.splice(at, 1)
  }
  /** Unidentified voices can still be original. */
  const unidentified: Found[] = []
  let lastUnknown: Found | undefined
  let converting = false
  const ahead: (Found | NoSource)[] = []
  let never = false
  let end: NoSource | undefined
  /** The other way to play the last file of a quality she picked: it comes
   * before the next file (#4669). */
  let otherWay: typeof listed | undefined

  function canAdapt(file: Found) {
    return Boolean(
      (motor && file.castMedia) ||
      (file.converts.download && !file.converts.never),
    )
  }

  const strict =
    !held && body.episode !== undefined && onlyOriginal(body.acceptedAudio)
  function originalVoice(file: Found) {
    const heard = file.film
      ? selectedVoice(file.film)
      : !file.detail.assumedAudio && file.audio
    return heard && file.converts.original.some((code) => speaks([heard], code))
  }

  function verdict(file: Found, language?: string) {
    if (strict && !language && !originalVoice(file)) return 'convert'
    // Only the converted version lets this page choose what is heard.
    if (file.unsure && (body.acceptedAudio || body.capabilities.cast))
      return 'convert'
    const judged = judge(file, file.detail)
    // It may open as it is, and the converter is down (#4917): it comes
    // first, and the converted version stays for when it does not open.
    const said = judged === 'ask' && file.converts.down ? 'plays' : judged
    return languageVerdict(said, file, language)
  }

  function languageVerdict(
    said: ReturnType<Judge>,
    file: Found,
    language?: string,
  ) {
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
    pressed?: boolean,
  ) {
    if (conversions.denied(detail.fileId)) return 'file_restricted'
    const file = await files.pick(detail, language, cancel, pressed)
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
    if (canAdapt(file)) {
      conversions.again(file)
      const converted = await conversions.of(file, language, cancel, true)
      if (cancel.signal.aborted) return
      if (converted) return converted
    }
    if (refused(file)) return 'file_restricted'
    if (said === 'ask') return file
    return failedPick(file, language)
  }

  function failedPick(file: Found, language?: string) {
    if (file.unsure && body.capabilities.cast && language) {
      trouble('source', { reason: 'voice_unavailable' })
      return 'voice_unavailable' as const
    }
    return unsupported()
  }

  /** The way that `file` did not come in, once it did not open in this one:
   * converted, or as it is (#4669). */
  async function besidesThis(
    { film, adapted, ...file }: Found,
    language: string | undefined,
    cancel: AbortController,
  ) {
    if (refused(file)) return 'file_restricted'
    if (film && !adapted)
      return verdict(file, language) === 'ask' ? file : undefined
    if (!canAdapt(file)) return
    conversions.again(file)
    const converted = await conversions.of(
      file,
      selectedVoice(film) ?? language,
      cancel,
      true,
      adapted,
    )
    return converted ?? (refused(file) ? 'file_restricted' : undefined)
  }

  function unsupported() {
    trouble('source', { reason: 'source_unsupported' })
    return undefined
  }

  /** Keep borrowed resolutions in order, even after a slow probe. Only
   * the winner leaves this queue before a full foreground attempt. */
  async function beside(
    first: Found,
    cancel: AbortController,
    fits?: (detail: SourceDetail) => boolean,
  ) {
    // The next one may be of another quality than the one she picked.
    if (held || end || ahead.some((file) => 'error' in file)) return
    const ofTurn = await besideTurn(first, cancel, fits)
    if (!ofTurn || cancel.signal.aborted) return
    if (ofTurn !== 'next') return outOfTurn(ofTurn, first, cancel)
    const file = await nextListed(cancel, true)
    if (cancel.signal.aborted) return
    // A server that did not answer is asked again when the file has its turn.
    if ('error' in file && isPassing(file.error)) return
    ahead.push(file)
    if ('error' in file) return
    return direct(file, first) ? file : null
  }

  /** The row that the queue is at. */
  let row = 0
  async function nextListed(cancel?: AbortController, speculative?: boolean) {
    const file = await files.next(cancel, speculative)
    if (!('error' in file)) row = file.detail.next ?? row
    return file
  }

  /** Asked for before their turn in the queue, which still has them. */
  const early = new Set<string | number>()
  /** The ones of `early` that played: their turn is over. */
  const spent = new Set<string | number>()
  const idOf = ({ fileId, next }: Found['detail']) => fileId ?? next!

  /** What to ask for beside `first`, by what the list says: the next of the queue,
   * or a file by its name. On `next` the server goes on by itself past a file that
   * does not open, and would start the download of one that is not ready: with such
   * a file in the list, or a list that is not whole, only a name is asked for. */
  async function besideTurn(
    first: Found,
    cancel: AbortController,
    fits?: (detail: SourceDetail) => boolean,
  ) {
    const among = (listed: readonly SourceDetail[] = []) => {
      const left = listed.filter((detail) => hasTurn(detail, first))
      const detail = left.find(
        (each) =>
          mayStandFor(each, first) &&
          (!fits || (fits(each) && mayServe(each, first))),
      )
      return { detail, isNext: detail === left[0] }
    }
    const { detail, isNext } = among(first.listed)
    if (first.more) {
      // Add-ons are still searching. A list asks no link.
      if (detail) return detail
      const list = await files.availability?.(cancel)
      return among(list?.sourceDetails).detail
    }
    if (first.listed?.some(({ toFetch }) => toFetch)) return detail
    return !fits || (detail && isNext) ? 'next' : detail
  }

  const hasTurn = (detail: SourceDetail, first: Found) =>
    detail.next > Math.max(row, first.detail.next ?? 0) &&
    !early.has(idOf(detail))

  async function outOfTurn(
    detail: SourceDetail,
    first: Found,
    cancel: AbortController,
  ) {
    const id = idOf(detail)
    early.add(id)
    const file = await files.pick(detail, undefined, cancel)
    if (cancel.signal.aborted) return
    // As in the queue: a server that did not answer is asked for no other name,
    // and this one may be asked for again.
    if (typeof file === 'string' && isPassing(file)) {
      early.delete(id)
      return
    }
    return typeof file === 'object' && direct(file, first) ? file : null
  }

  function take(file: Found) {
    conversions.replaced()
    if (early.has(idOf(file.detail))) spent.add(idOf(file.detail))
    const index = ahead.indexOf(file)
    if (index >= 0) ahead.splice(index, 1)
  }

  function direct(file: Found, first: Found) {
    return (
      !file.converts.packed &&
      verdict(file) === 'plays' &&
      mayReplace(file, first) &&
      sameVoice(file, first)
    )
  }

  /** For the count alone: whether a file already known would go to the
   * converter. One of `kept` does, since it did not open as it is. */
  function waits(first: Found) {
    if (conversions.isOut()) return false
    const next = ahead.filter(
      (file): file is Found =>
        !('error' in file) &&
        (file.converts.packed || verdict(file) !== 'plays'),
    )
    return [...next, ...kept].some((file) => converts(file, first))
  }
  /** The converter gives any voice that the file lists. */
  function converts(file: Found, first: Found) {
    const { download, never } = file.converts
    return (
      Boolean(download && !never && download !== first.converts.download) &&
      mayReplace(file, first) &&
      speaks(file.detail.audio, first.film!.voices.language())
    )
  }

  function mayReplace(file: Found, first: Found) {
    return !refused(file) && mayStandFor(file.detail, first)
  }
  const mayStandFor = (detail: Found['detail'], first: Found) =>
    !sameFile(first, detail) &&
    opensBeside(detail, isOut, body.maxResolution) &&
    !detail.assumedAudio
  const isOut = (fileId: string) =>
    Boolean(restricted?.has(fileId)) || conversions.denied(fileId)

  /** Whether a file of the list, with no link yet, may take the place of `first`:
   * it is not known to speak another language, or several. */
  function mayServe(detail: SourceDetail, first: Found) {
    const { audio = [], ambiguousAudio, selfSufficient } = detail
    if (selfSufficient || !audio.length) return true
    const heard = [first.film?.voices.language() ?? first.audio ?? '']
    return !ambiguousAudio && audio.length === 1 && keepsLanguage(audio, heard)
  }

  function sameVoice(file: Found, first: Found) {
    const detail = file.detail
    // Cast opens the first direct track. Match the selected conversion track,
    // or keep automatic order when neither release names any language.
    return file.audio
      ? keepsLanguage(
          [file.audio],
          [first.film?.voices.language() ?? first.audio ?? ''],
        )
      : !(
          detail.ambiguousAudio ||
          detail.audio?.length ||
          first.audio ||
          first.detail.audio?.length
        )
  }

  function selectedVoice(film: Found['film']) {
    const voice = film?.voices.language()
    return namesLanguage(voice) ? voice : undefined
  }

  function resumePick({ film, adapted, ...file }: Found) {
    otherWay = undefined
    if (!file.castMedia || (film && !adapted)) return
    otherWay = async (stop) =>
      refused(file)
        ? undefined
        : conversions.of(
            file,
            selectedVoice(film) ?? file.audio,
            stop,
            false,
            adapted,
          )
  }

  async function next(cancel?: AbortController) {
    restart()
    for (;;) {
      if (cancel?.signal.aborted) return { error: 'cancelled', tried: 0 }
      // The rest of a file that already had the turn, or that she picked.
      const goesOn = Boolean(otherWay)
      const opens = converting ? await fallback(cancel) : await listed(cancel)
      if (!opens) continue
      if ('error' in opens) return opens
      if (lacksVoice(opens)) {
        dropDirect(opens)
        trouble('source', { reason: 'voice_unavailable' })
        continue
      }
      const plays = goesOn ? opens : originalFirst(opens)
      if (!plays) continue
      if (plays.adapted) resumeAdapted(plays)
      tellUnknown(plays)
      return plays
    }
  }

  const asksOriginal = !held && !body.avoidAudio && body.audio === 'original'

  const saysOriginal = ({ audio, converts }: Found) =>
    converts.original.some((code) => audio && speaks([audio], code))
  /** A known dub cannot replace the original, even after the last file. */
  function originalFirst(file: Found) {
    const { film, converts, detail } = file
    if (
      file === lastUnknown ||
      !asksOriginal ||
      !film ||
      (body.handPicked && detail.fileId === body.preferredFile) ||
      !converts.original.length ||
      originalVoice(file) ||
      (!selectedVoice(film) && !saysOriginal(file))
    )
      return file
    if (!selectedVoice(film) && !film.voices.languages?.some(namesLanguage))
      unidentified.push(file)
    trouble('source', { reason: 'voice_unavailable' })
    conversions.spare(file)
    // Its other way would bring the same voices.
    dropDirect(file)
    const at = kept.findIndex(({ url }) => url === file.url)
    if (at >= 0) kept.splice(at, 1)
  }

  /** Nobody knows what the title was made in: the log says what its voice was
   * chosen by. */
  function tellUnknown({ converts: { original, guessed } }: Found) {
    if (!asksOriginal || body.acceptedAudio || original.length || !guessed)
      return
    const reason = guessed.length ? 'country' : 'nothing'
    trouble('original_unknown', { reason })
  }

  function heardIn({ film, detail, audio }: Found) {
    if (film) return selectedVoice(film)
    return detail.assumedAudio ? undefined : audio
  }

  /** Whether the file is not heard in the voice this play must have. */
  function lacksVoice(file: Found) {
    if (strict && !originalVoice(file)) return true
    if (!held || body.episode === undefined) return false
    const wanted = dialogue(file)
    const heard = heardIn(file)
    return !wanted || !heard || !speaks([heard], wanted)
  }

  function resumeAdapted(file: Found) {
    if (!converting || held) resumePick(file)
  }

  /** The voice that `file` must have to open. One that says it has the original
   * opens without it too, and waits as a dub (#6140). */
  function promised(file: Found) {
    return asksOriginal && saysOriginal(file) ? undefined : file.audio
  }

  async function fallback(cancel?: AbortController) {
    if (otherWay) return listed(cancel)
    if (!motor || held) return remoteFallback(cancel)
    for (const file of kept) {
      if (refused(file)) continue
      const local = await conversions.adapt(file, promised(file), cancel)
      if (cancel?.signal.aborted) return
      if (local) {
        // The probe succeeded, but the stream can still fail. Leave
        // the file in remote order while trying the remaining PC files.
        kept[kept.indexOf(file)] = {
          ...file,
          audio: selectedVoice(local.film) ?? file.audio,
        }
        return local
      }
    }
    return remoteFallback(cancel)
  }

  async function remoteFallback(cancel?: AbortController) {
    if (conversions.isOut()) end ??= await files.end(cancel)
    else if (kept.length) return convertKept(kept.shift()!, cancel)
    return end ? last(end, cancel) : listed(cancel)
  }

  function convertKept(file: Found, cancel?: AbortController) {
    if (!refused(file))
      return conversions.of(
        file,
        file.castMedia ? promised(file) : undefined,
        cancel,
      )
  }

  async function last(why: NoSource, cancel?: AbortController) {
    if (unidentified.length) {
      lastUnknown = unidentified.shift()
      return lastUnknown
    }
    const file = unsaid.shift()
    if (file) return refused(file) ? undefined : file
    const result = whyNone(why, conversions.asked(), never)
    if (result.error !== 'conversion') return result
    const message = conversions.message()
    if (message) return withConversionMessage(result, message)
    return castDiagnosis(result, cancel)
  }

  async function castDiagnosis(result: NoSource, cancel?: AbortController) {
    if (!body.capabilities.cast || result.conversionMessage) return result
    const verdict = await files.diagnosis(cancel)
    return verdict ? { ...result, conversionMessage: verdict } : result
  }

  function withConversionMessage(last: NoSource, conversionMessage: string) {
    const { asks } = last
    if (!asks) return { ...last, conversionMessage }
    return {
      ...last,
      asks: { ...asks, message: conversionMessage + ' ' + asks.message },
    }
  }

  function restart() {
    // The debrid was preparing what was left, or a look at it got no answer: the
    // list is asked again.
    if (end && (end.error === 'preparing' || isPassing(end.error))) {
      end = undefined
      converting = false
    }
  }
  function eligible(file: Found) {
    // The recording she picked before is the one the server may give (#4331).
    const { camera, ...detail } = file.detail
    const hers =
      camera && body.handPicked && detail.fileId === body.preferredFile
    return eligibleChallenger(hers ? detail : file.detail, body.maxResolution)
  }

  /** The next file of the list, when it is one to open now. */
  async function listed(cancel?: AbortController): Promise<Found | undefined> {
    const way = otherWay
    otherWay = undefined
    if (way) return way(cancel)
    const file = ahead.shift() ?? (await nextListed(cancel))
    if (!('error' in file) && spent.has(idOf(file.detail))) return
    if ('error' in file) {
      end = file
      converting = true
      return undefined
    }
    if (!eligible(file) || refused(file)) return
    never ||= file.converts.never
    const said = verdict(file)
    if (held) return inTurn(file, said, held, cancel)
    return openListed(file, said, cancel)
  }

  function openListed(
    file: Found,
    said: ReturnType<Judge>,
    cancel?: AbortController,
  ) {
    if (said === 'plays') return asItIs(file)
    if (!deferCast(file)) return convert(file, said, cancel)
    if (canAdapt(file)) kept.push(file)
    if (said === 'ask') unsaid.push(file)
  }

  // The resolver ranks direct files first, but the resolved container may
  // invalidate that ranking. Keep the file while a peer in the same voice
  // might still play directly or through the sender.
  function deferCast(file: Found) {
    if (!body.capabilities.cast || body.handPicked) return false
    if (motor && kept.length) return true
    if (
      !motor &&
      (file.unsure ||
        castDelivery(false, file.detail) !== 'plays' ||
        castDelivery(false, file.detail, file.url) !== 'convert')
    )
      return false
    return file.listed?.some(
      (detail) =>
        detail.next > file.detail.next! &&
        eligibleChallenger(detail, body.maxResolution) &&
        (motor || castDelivery(false, detail) === 'plays') &&
        (!file.audio || speaks(detail.audio, file.audio)),
    )
  }

  function convert(
    file: Found,
    said: 'ask' | 'convert',
    cancel?: AbortController,
  ) {
    if (!canAdapt(file)) return said === 'ask' ? file : undefined
    if (said === 'ask') unsaid.push(file)
    return conversions.isOut()
      ? undefined
      : conversions.of(file, undefined, cancel)
  }
  function dialogue(file: Found) {
    const wanted = held?.voice ?? body.audio
    if (wanted !== 'original') return namesLanguage(wanted) ? wanted : undefined
    const originals = file.converts.original
    return originals.length === 1 ? originals[0] : undefined
  }

  /** How a file of an episode opens, by the voice it says it has. Nothing when
   * nobody knows which voice it must be. */
  function inDialogue(file: Found, said: ReturnType<Judge>) {
    if (body.episode === undefined) return said
    const wanted = dialogue(file)
    if (!wanted) {
      trouble('source', { reason: 'voice_unavailable' })
      return undefined
    }
    const { detail, audio } = file
    return detail.assumedAudio || !audio || !speaks([audio], wanted)
      ? 'convert'
      : said
  }

  function inTurn(
    file: Found,
    judged: ReturnType<Judge>,
    quality: HeldQuality,
    cancel?: AbortController,
  ) {
    const { packed } = file.converts
    const said = inDialogue(file, judged)
    if (!said) return
    const opens = said === 'plays' && (opensMkv || !packed)
    if (!canAdapt(file)) return opens || said === 'ask' ? file : undefined
    if (opens) {
      otherWay = async (stop) =>
        refused(file) ? undefined : convertHeld(file, quality, stop)
      return file
    }
    if (said === 'ask')
      otherWay = async () => (refused(file) ? undefined : file)
    return convertHeld(file, quality, cancel)
  }

  async function convertHeld(
    file: Found,
    { search }: HeldQuality,
    cancel?: AbortController,
  ) {
    // Remote conversion caps the picture at 1080p. A local remux can preserve 4K.
    if (body.episode !== undefined && (file.detail.resolution ?? 0) > 1080)
      return conversions.adapt(file, dialogue(file), cancel)
    const converted = await conversions.of(
      file,
      body.episode !== undefined ? dialogue(file) : undefined,
      cancel,
    )
    if (!converted && !cancel?.signal.aborted)
      search.had(file.detail.fileId ?? '', !conversions.restricted(file))
    return converted
  }
  /** A file that plays as it is, unless this browser does not open its kind:
   * the server puts those after all the rest. */
  function asItIs(file: Found) {
    const { packed } = file.converts
    if (canAdapt(file)) kept.push(file)
    const isOut = packed && !opensMkv
    converting ||= isOut
    return isOut ? undefined : file
  }
  return {
    trouble,
    atTheEnd: files.atTheEnd,
    availability: files.availability,
    next,
    pick,
    besidesThis,
    resumePick,
    beside,
    take,
    cutShort: () => conversions.cutShort(),
    look: files.look,
    again: files.again,
  }
}

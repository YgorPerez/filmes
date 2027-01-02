import { matchesPick } from '@filmes/finder/player-pick'
import { mayFallBack, namesLanguage } from '@filmes/finder/language-lists'
import { LANGUAGES } from '@filmes/finder/settings'
import { languageBase, languageName } from '@filmes/finder/subtitles'
import type { AskedLanguage } from '@filmes/finder/ask-language'
import type { Preparing } from '@filmes/finder/preparation-words'
import type { NotAired } from '@filmes/finder/not-aired'
import type { SourceDetail } from '@filmes/finder/source-details'
import { passes, type QualitySearch } from './quality-search'
import { requestFailure, type Troubles, troubles } from './trouble'
import type { AirDate, AtTheEnd } from '@filmes/finder/dates'
import type { Film } from './player'
import { type Answer, type Asking, failureOf, isRead } from './site'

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
  /** The server knows that conversion failed for this file or service. */
  down?: boolean
  /** The server knows that a browser does not open its container. */
  packed: boolean
  resolution?: number
  /** What the title was made in. */
  original: string[]
  /** With no original known, what its country speaks: empty when nobody knows
   * that either, and none from a server that does not say it. */
  guessed?: string[]
}
export type Found = {
  deliveryAttempt?: string
  castMedia?: string
  adapted?: boolean
  brazilianRating?: import('@filmes/finder/details-panel').AgeRating
  listed?: SourceDetail[]
  more?: boolean
  url: string
  /** Played in place of `url`. */
  film?: Film & { voices: Voices }
  converts: Convertible
  /** What its name says of it. */
  detail: Partial<SourceDetail>
  /** The language it is heard in, when only one is possible. */
  audio?: string
  /** It has several, and the TV opens it in the first,
   * whichever that is. */
  unsure?: boolean
  /** Its release name, which tells the subtitles made for it. */
  release?: string
  /** What the server knows it by, to read in it when its own lines start
   * (#5449). */
  fileLines?: string
  /** Who lists it, for the anonymous counts. */
  provider: string
  nextEpisode?: Episode
  stillToAir?: string
}
/** Why there is no other: the resolver's word, and how many were tried. */
export type NoSource = {
  conversionMessage?: string
  error: string
  tried: number
  /** With "Só estes": whether another language may play (#3940). */
  asks?: AskedLanguage
  /** The debrid downloads the file that plays next (#4669). */
  preparing?: Preparing
  /** The Episódio has not aired (#4920). */
  notAired?: NotAired
  /** With nothing else left, the gravações de cinema she may pick (#4331). */
  recordings?: SourceDetail[]
}
export type PickResult = Found | NoSource['error'] | undefined
export type Sources = {
  trouble: Troubles
  availability?: (
    cancel: AbortController,
  ) => Promise<
    { sources: number[]; sourceDetails?: SourceDetail[] } | undefined
  >
  /** What the site knows by now of the Episódio that follows; none with no
   * answer, or a later one than `limit`, in ms. */
  atTheEnd: (limit?: number) => Promise<AtTheEnd<Episode> | undefined>
  /** The next one that may open beside `first`. With `fits`, no link is asked
   * of a listed file that it refuses. */
  beside?: (
    first: Found,
    cancel: AbortController,
    fits?: (detail: SourceDetail) => boolean,
  ) => Promise<Found | null | undefined>
  take?: (file: Found) => void
  /** Keep the remaining routes of the file she picked ahead of the queue. */
  resumePick?: (file: Found) => void
  /** The time of her pick ended, whatever its file still had (#4669). */
  cutShort?: () => void
  next: (
    cancel?: AbortController,
    speculative?: boolean,
  ) => Promise<Found | NoSource>
  pick: (
    detail: SourceDetail,
    language: string | undefined,
    cancel: AbortController,
    /** She pressed for this very file. */
    pressed?: boolean,
  ) => Promise<PickResult>
  /** What the last look said of the file that is picked. */
  look?: () => Preparing | undefined
  /** She presses again: for the same file, or for what comes after `skip`. */
  again?: (skip?: string) => void
  /** The same file in the way that it did not come in. */
  besidesThis?: (
    file: Found,
    language: string | undefined,
    cancel: AbortController,
  ) => Promise<PickResult>
}
/** `end`: no other of them is wanted, and why there is none. */
export type Files = Sources & {
  diagnosis: (cancel?: AbortController) => Promise<string | undefined>
  end: (cancel?: AbortController) => Promise<NoSource>
}

/** So that a TV that opens nothing says so, and spends no more of the
 * debrid's account. */
const MOST = 8

type Resolved = {
  more?: boolean
  deliveryAttempt?: string
  castMedia?: string
  details?: { brazilianRating?: Found['brazilianRating'] | null }
  url: string
  fileId?: string
  next: number
  audio?: string[]
  selfSufficient?: boolean
  download?: string
  fileLines?: string
  debridRef?: string
  converts?: false
  converterDown?: boolean
  converterFailedFile?: boolean
  remux?: boolean
  originalAudio?: string[]
  guessedOriginal?: string[]
  sourceDetails?: SourceDetail[]
  nextEpisode?: Episode
  /** The Episódio that follows, when it has not aired yet. */
  stillToAir?: string
  /** Files passed over on the way to this one, by why: the debrid was slow to
   * open them. */
  failures?: Record<string, string>
}
type Refused = Preparing & {
  conversionMessage?: string
  cameraOnly?: boolean
  sourceDetails?: SourceDetail[]
  error?: unknown
  debrid?: string
  asks?: AskedLanguage
  notAired?: NotAired
  failures?: Record<string, string>
  /** The time ended with files still to try. */
  left?: true
}

/** What the TV hears first in the file: the one language it has, or the one
 * asked for, when the server knows that it comes first. */
function heard(found: Resolved, detail: Partial<SourceDetail>, wanted: string) {
  if (found.selfSufficient)
    return {
      audio: wanted === 'original' ? found.originalAudio?.[0] : wanted,
    }
  const codes = new Set((found.audio ?? []).concat(detail.audio ?? []))
  return detail.ambiguousAudio || codes.size > 1
    ? { unsure: true }
    : { audio: [...codes][0] }
}
function fileOf(said: Resolved, wanted: string): Found {
  const { url, next, nextEpisode, stillToAir, sourceDetails = [] } = said
  const detail: Partial<SourceDetail> =
    sourceDetails.find((each) => each.next === next) ?? {}
  return {
    url,
    deliveryAttempt: said.deliveryAttempt,
    castMedia: said.castMedia,
    brazilianRating: said.details?.brazilianRating ?? undefined,
    converts: {
      download: said.download,
      debridRef: said.debridRef,
      never: said.converts === false,
      down: said.converterDown || said.converterFailedFile,
      packed: said.remux === true,
      resolution: detail.resolution,
      original: said.originalAudio ?? [],
      guessed: said.guessedOriginal,
    },
    detail: { ...detail, next, fileId: said.fileId || detail.fileId },
    listed: sourceDetails,
    ...(said.more && { more: true }),
    ...heard(said, detail, wanted),
    release: detail.release,
    fileLines: said.fileLines,
    provider: detail.addons?.[0] ?? 'unknown',
    nextEpisode,
    stillToAir,
  }
}
/** Why Finder itself did not answer. */
const UNANSWERED = [
  'network_timeout',
  'network_error',
  'network_offline',
  'gateway_error',
]
/** Why a request got nothing to go by, which the next one may well get. */
export const isPassing = (error: string) =>
  [...UNANSWERED, 'provider_unavailable', 'unavailable'].includes(error)

/** Whether the server wrote it: a gateway answers in words, or in a shape of its
 * own. */
const isReason = (error: unknown): error is string =>
  typeof error === 'string' && /^[a-z_]+$/.test(error)
function refusalOf(answer: Answer): Omit<NoSource, 'tried'> {
  const {
    debrid,
    conversionMessage,
    error,
    asks,
    notAired,
    cameraOnly,
    sourceDetails = [],
  } = (answer?.body ?? {}) as Refused
  // With `debrid`, the Casa has one, and it refused the account.
  const said = debrid ?? (isReason(error) ? error : failureOf(answer))
  return {
    error: said,
    ...(conversionMessage && { conversionMessage }),
    asks,
    notAired,
    ...(said === 'preparing' && { preparing: preparingIn(answer) }),
    ...(cameraOnly && {
      recordings: sourceDetails.filter(({ camera }) => camera),
    }),
  }
}
function preparingIn(answer: Answer): Preparing {
  const { fileId, unsure, unknown } = (answer?.body ?? {}) as Refused
  return { fileId, unsure, unknown }
}

/** Whether no file is left, and not only no time or no service. */
function ranOut(answer: Answer) {
  const { error, left } = (answer?.body ?? {}) as Refused
  return !left && (error === 'no_source' || error === 'file_restricted')
}

/** The file of the answer, and the ones it passed over. */
const givenBy = ({ fileId = '', failures = {} }: Resolved) =>
  [fileId, ...Object.keys(failures)].filter(Boolean)

function picked(
  trouble: Troubles,
  answer: Answer,
  next: number,
  fileId?: string,
) {
  if (!isRead(answer)) {
    trouble('source', requestFailure(answer))
    const { failures = {} } = (answer?.body ?? {}) as Refused
    // Of the file itself, when the server says more than that none opened.
    return failures[fileId ?? ''] ?? refusalOf(answer).error
  }
  const said = answer.body as Resolved
  if (!said.url || said.next !== next || !matchesPick({ next, fileId }, said)) {
    trouble('source', { reason: 'source_changed' })
    return
  }
  return said
}

/** The quality she picked on Cast, once its file broke (#4669): its copies,
 * then lower ones, then the nearest above. With a `voice` she picked, no other
 * plays, and `failed` are not asked for again. */
export type HeldQuality = {
  quality: number
  voice?: string
  failed: readonly string[]
  search: QualitySearch
  /** The list of what played. */
  listed?: Listed
}
type Listed = Pick<Resolved, 'originalAudio' | 'sourceDetails'>
const holding = ({ quality, voice }: HeldQuality) => ({
  exactQuality: quality,
  anyAudio: true,
  // `audio` says the language of a row marked "só em".
  marksAudio: true,
  // She may be far from the control: without that quality, the nearest one
  // plays with a notice, and nobody is asked (#5985).
  nearestQuality: true,
  requestedAudio: voice,
})
/** Whether a file of another height than the one she picked may play here for
 * who asks for `asked`: a known original never gives way to a dub there. Another
 * language that she lets start plays once hers ran out (#4669), for nobody can
 * be asked at the TV (#5985). */
export const mayStandIn = (
  { audio, assumedAudio, ambiguousAudio }: Partial<SourceDetail>,
  asked: string | undefined,
  original: readonly string[],
) =>
  asked !== 'original' ||
  !original.length ||
  (!assumedAudio && !ambiguousAudio && mayFallBack(audio, asked, original))

function manualPick(next: number, expectedFile?: string) {
  return { manual: true, from: next - 1, expectedFile, failedFiles: [] }
}

/** The file whose download the answer waits for, or ''. */
const waitedFor = (answer: Answer) =>
  isRead(answer) ? '' : (preparingIn(answer).fileId ?? '')

/** The files of a quality she picked, one after another. It has no limit of its
 * own (#4669): the files are, and one that comes twice says that no new one is
 * left. */
function heldList(
  { failed, search, listed }: HeldQuality,
  {
    ask,
    fileIn,
    answers,
    end,
  }: {
    ask: (failedFiles: string[], cancel?: AbortController) => Promise<Answer>
    fileIn: (answer: NonNullable<Answer>) => Found
    /** Whether it may play; another has its turn in the place of one that may not. */
    answers: (
      detail: Partial<SourceDetail>,
      original: readonly string[],
    ) => boolean
    end: (cancel?: AbortController) => Promise<NoSource>
  },
) {
  const leftOut = new Set(failed)
  let tried = failed.length
  /** The ones that a list says may not play: asked for, each would be downloaded
   * first. */
  const refused = new Set<string>()
  let original = listed?.originalAudio ?? []
  function leaveListed({ originalAudio, sourceDetails = [] }: Listed) {
    original = originalAudio ?? original
    for (const file of sourceDetails) {
      const { fileId, audio, assumedAudio, ambiguousAudio } = file
      const states = audio?.some(namesLanguage)
      if (!fileId || !states || assumedAudio || ambiguousAudio) continue
      if (!answers(file, original)) refused.add(fileId)
    }
  }
  if (listed) leaveListed(listed)
  /** What the answer passed over. A file being prepared still has its turn. */
  function passOver(answer: Answer) {
    const { failures = {} } = (answer?.body ?? {}) as Refused
    for (const [file, why] of Object.entries(failures)) {
      if (why === 'preparing') continue
      search.had(file, passes(why))
      leftOut.add(file)
    }
  }
  /** What the answer says of the files, beside the one it gives. */
  function learn(answer: Answer) {
    passOver(answer)
    leaveListed((answer?.body ?? {}) as Listed)
  }
  /** The file of the answer, when it had no turn yet. */
  function fresh(answer: Answer) {
    const file = isRead(answer) ? fileIn(answer) : undefined
    const fileId = file?.detail.fileId
    if (!fileId || leftOut.has(fileId)) return
    search.had(fileId)
    leftOut.add(fileId)
    tried += 1
    return file
  }
  /** Whether files that an earlier try set aside have one more turn. */
  function hasMore() {
    if (search.unfinished) return false
    const back = search.back()
    for (const file of back) leftOut.delete(file)
    return back.length > 0
  }
  /** She asked for what comes after `file`: it may be there for the next try. */
  function skip(file: string) {
    search.had(file, true)
    leftOut.add(file)
  }
  async function next(cancel?: AbortController): Promise<Found | NoSource> {
    const out = new Set([...leftOut, ...refused])
    const answer = await ask([...out], cancel)
    if (cancel?.signal.aborted) return { error: 'cancelled', tried }
    learn(answer)
    const file = fresh(answer)
    if (file)
      return answers(file.detail, file.converts.original) ? file : next(cancel)
    // Nor is one of them waited for.
    const waited = waitedFor(answer)
    if (refused.has(waited) && !out.has(waited)) return next(cancel)
    search.unfinished = !isRead(answer) && !ranOut(answer)
    if (hasMore()) return next(cancel)
    return isRead(answer)
      ? { ...(await end(cancel)), tried }
      : { ...refusalOf(answer), tried }
  }
  return { next, skip }
}

/** `body`: the title, who watches and what this TV plays. */
export function fileSources(
  ask: Asking,
  {
    audio,
    pressed: starts,
    ...body
  }: { audio: string; pressed?: boolean } & Record<string, unknown>,
  restricted?: ReadonlySet<string>,
  held?: HeldQuality,
): Files {
  const trouble = troubles(ask)
  const only = Boolean(body.acceptedAudio)
  const episode = body.episode !== undefined && !held
  /** Not asked for again. */
  let leftOut: string[] = []
  /** The file her press covers: the first one it leads to, and that one alone while
   * it is waited for (#4669). */
  let pressed: true | string | undefined = starts || undefined
  /** She asked for what comes after some file: the list goes on by what it left
   * out. */
  let skips = false
  let looked: Preparing | undefined
  /** The pick whose file is waited for: the next look at it goes on with that. */
  let picking: { by: AbortController; fileId?: string } | undefined
  /** The last answer was of a file that is waited for, or none while it is: the
   * server counts the one that ends the wait (#4962). */
  let waiting = false
  /** The ones this queue gave. */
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
        // Ask for the stable file ID. Each of her languages starts from the
        // first file, less these: the ones that opened, and the ones it was
        // too slow for.
        failedFiles: only || skips ? leftOut : [],
        waits: true,
        waiting: waiting || undefined,
        pressed,
        blocked: restricted?.size ? [...restricted] : undefined,
        ...(held && holding(held)),
        ...more,
      },
      cancel,
    )
  /** The next of the list. Her press covers it, and it alone while it is waited
   * for. */
  async function listed(more?: object, cancel?: AbortController) {
    const answer = await resolve(more, cancel)
    if (cancel?.signal.aborted) return answer
    const { preparing, error } = isRead(answer)
      ? { preparing: undefined, error: '' }
      : refusalOf(answer)
    // Until Finder answers, it knows of no press.
    if (!UNANSWERED.includes(error)) pressed &&= preparing?.fileId
    waiting = Boolean(preparing) || (waiting && isPassing(error))
    return answer
  }
  const goesOn = () => episode || tried < MOST
  function refusalTo(answer: Answer, speculative?: boolean): NoSource {
    if (speculative) trouble('source', requestFailure(answer))
    return { ...refusalOf(answer), tried }
  }
  const repeats = ({ next }: Resolved, fileId?: string) =>
    next <= from && (!fileId || opened.has(fileId))
  /** Her languages may have more files, and the others still have a turn if
   * she says so (#3940). */
  async function end(cancel?: AbortController): Promise<NoSource> {
    const { asks, conversionMessage } = only
      ? refusalOf(await resolve({ askOnly: true }, cancel))
      : {}
    return { error: 'no_source', tried, asks, conversionMessage }
  }
  const list =
    held &&
    heldList(held, {
      ask: (failedFiles, cancel) => listed({ failedFiles }, cancel),
      fileIn: (answer) => fileOf(answer.body as Resolved, held.voice ?? audio),
      answers: (detail, original) =>
        detail.resolution === held.quality ||
        mayStandIn(detail, held.voice ?? audio, original),
      end,
    })
  return {
    end,
    // At the automatic limit there was no final resolver refusal. With
    // restricted audio, end already asked for the language question.
    async diagnosis(cancel) {
      if (only || tried < MOST) return
      const answer = await resolve({ askOnly: true }, cancel)
      if (cancel?.signal.aborted) return
      if (answer?.status === 404) return refusalOf(answer).conversionMessage
      trouble('source', requestFailure(answer))
    },
    trouble,
    async availability(cancel) {
      const answer = await resolve(
        { from: 0, list: true, failedFiles: [] },
        cancel,
      )
      if (cancel.signal.aborted) return
      if (isRead(answer)) {
        const list = answer.body as {
          sources?: number[]
          sourceDetails?: SourceDetail[]
        }
        if (list.sources)
          return { sources: list.sources, sourceDetails: list.sourceDetails }
      }
      trouble('source', requestFailure(answer))
    },
    async atTheEnd(limit) {
      const late = new AbortController()
      const timer = limit && setTimeout(() => late.abort(), limit)
      const answer = await resolve({ navigationOnly: true }, late)
      clearTimeout(timer)
      if (isRead(answer)) return answer.body as AtTheEnd<Episode>
      trouble(
        'source',
        late.signal.aborted ? { reason: 'late' } : requestFailure(answer),
      )
    },
    look: () => looked,
    again(skip) {
      pressed = true
      if (!skip) return
      list?.skip(skip)
      skips = true
      leftOut = leftOut.concat(skip)
    },
    async pick({ next, fileId }, _, cancel, hers) {
      // A manual choice may go back to a file we opened. An empty list
      // asks the resolver for the file ID without excluding earlier picks.
      const waits = picking?.by === cancel && picking.fileId === fileId
      const answer = await resolve(
        {
          ...manualPick(next, fileId),
          pressed: hers || undefined,
          waiting: waits || undefined,
        },
        cancel,
      )
      if (cancel.signal.aborted) return
      looked = isRead(answer) ? undefined : refusalOf(answer).preparing
      if (looked) picking = { by: cancel, fileId }
      const said = picked(trouble, answer, next, fileId)
      if (typeof said !== 'object') return said
      return fileOf(said, audio)
    },
    async next(cancel, speculative) {
      if (list) return list.next(cancel)
      // One row per file in the automatic queue. A row keeps its own
      // direct and converted routes, including a borrowed probe's retry.
      while (goesOn()) {
        const answer = await listed(undefined, cancel)
        if (cancel?.signal.aborted) return { error: 'cancelled', tried }
        if (!isRead(answer)) return refusalTo(answer, speculative)
        const said = answer.body as Resolved
        const file = fileOf(said, audio)
        const { fileId } = file.detail
        // The slow ones did not open: another row of theirs has its turn.
        leftOut = leftOut.concat(givenBy(said))
        // A repeated page is not another route. Stop a resolver that does
        // not advance instead of imposing the film budget on episodes.
        if (episode && repeats(said, fileId)) return end(cancel)
        from = said.next
        tried += 1
        if (!fileId) return file
        if (opened.has(fileId)) continue
        opened.add(fileId)
        return file
      }
      return end(cancel)
    },
  }
}

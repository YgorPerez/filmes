// What a client says when something fails (#2923, spec #2924): the player and, later, the pages and the app call
// `reportFailure` and go on; whoever `receiveFailures` named sends it. With nobody named, a failure goes nowhere. The
// server keeps only the fields it knows (`packages/engine/src/failures/fields.ts`), so a new one is added there too. The
// codes are one list for both (`packages/engine/src/failures/codes.ts`).

import type { FailureReport } from '@filmes/engine/failure-fields'
import type { ErrorCode, FailureCode } from '@filmes/engine/failure-codes'

/** One of the last steps before the failure, oldest first. */
export type FailureStep = {
  remaining?: number
  /** The resolver confirmed the download on this look, even if the player skips it. */
  waitConfirmed?: boolean
  discovery?: NonNullable<FailureReport['steps']>[number]['discovery']
  step: string
  /** Milliseconds before the failure. */
  ago: number
  duration?: number
  status?: number
  reason?: string
  format?: string
  origin?: string
  /** The Via of the file a `pick` step left; `link` for one that has none. */
  route?: 'debrid' | 'torrent' | 'link'
  /** The audio or subtitle a `track` step turned to; `off` for none. */
  language?: string
  /** Of a `left_file` step left for its audio (#5256): the languages the play
   * looked for, the ones the listing gave the file and the ones of its tracks. */
  wanted?: string[]
  advertised?: string[]
  actual?: string[]
  /** In seconds. */
  position?: number
  /** Of a `network` step (#5448): the bytes a second that the device said its
   * network brings. */
  speed?: number
}

/** The file that was playing or that she chose. */
export type FailureFile = {
  /** The opaque id the resolver gives it. */
  id?: string
  name?: string
  size?: number
  container?: string
  codec?: string
  /** The one of the track a browser plays by itself, as the page read it, or
   * as the listing names it (#5287). */
  audioCodec?: string
  resolution?: number
  audio?: string[]
  subtitles?: string[]
  provider?: string
  route?: 'debrid' | 'torrent'
  /** What came of reading its link once, after it failed (#2926). */
  link?: {
    /** The player may read what the link answers; never a web page (#4866). */
    readable: boolean
    status?: number
    /** Its content type. */
    type?: string
    /** A part of the file can be asked for. */
    ranges?: boolean
    /** What the client's own video cache did for the player: `answered` its
     * reads, `idle` with the file and no read, `none` without the file (never
     * given it, or lost it), `silent` when it does not say. Absent when the
     * client has none running. */
    cache?: 'answered' | 'idle' | 'none' | 'silent'
  }
}

/** How a pick in Qualidade, Voz or Fonte found no source (#4866): the file
 * found is the film's own, its quality does not take the film's place, the
 * source left the list, the files in the language ran out, or nothing that
 * opens was found. */
export type PickEnding =
  | 'same_file'
  | 'not_better'
  | 'left_list'
  | 'no_language'
  | 'nothing_found'

export type Failure = FailedPlay &
  (
    | { operation: 'playback'; code: FailureCode<'playback'> }
    /** "Relatar problema" on a page (#2928). */
    | { operation: 'page'; code: 'reported' }
  )

type FailedPlay = {
  /** Its code is why it failed: `no_source`, `media_error_4`,
   * `media_stalled`; or what went wrong with no error: `converter_failed`
   * (Real-Debrid's gave no film, and she is asked what to do),
   * `media_silent`, `seek_elsewhere`, `wrong_audio`, `wrong_subtitle`
   * (#2926), `media_paused`, `picture_stutter`, `missed_quality`,
   * `missed_audio` (#4057), `slow_start` (#4420), `original_unknown` (nobody
   * knows the title's own language, #6130); or `reported`, when she said so
   * and nothing had failed (#2928). `status`: the HTTP one that came with
   * it. */
  status?: number
  /** How long the play waited before its first frame or before she left, in
   * milliseconds (`slow_start`, #4420). */
  took?: number
  /** Of a pick that ended in `no_source`. */
  ending?: PickEnding
  /** How a play whose code is of its last file ended (#5287): the last answer,
   * with its status, or with none when the list ran out on the device. */
  playEnd?: { code: FailureCode<'playback'>; status?: number }
  /** The site's route (`/filme/$id`), never the address. */
  route?: string
  film?: string
  episodeId?: string
  season?: number
  episode?: number
  file?: FailureFile
  /** In seconds. */
  position?: number
  audio?: string
  /** `off` for no subtitle. */
  subtitle?: string
  opening?: FailureReport['opening']
  playbackStart?: FailureReport['playbackStart']
  steps?: FailureStep[]
  stutter?: Stutter
  missed?: Missed
}

/** How much a film stopped, or its picture did not follow it (#4057). In
 * milliseconds, but `times` and the frames. */
export type Stutter = {
  times: number
  total: number
  longest: number
  played: number
  /** Frames on the screen, and the ones that came too late for it. */
  shown?: number
  dropped?: number
  /** Of a film that stopped, its first stop (#5290): how long after the file
   * began to play, and what it followed. `subtitle` is the app's: one that
   * came late sets the film again. */
  first?: number
  after?: 'start' | 'jump' | 'change' | 'subtitle'
  /** Film held as it began, and as it stopped. */
  heldStart?: number
  heldStop?: number
  /** How fast the film came in the 10 s before it stopped: 100 is as fast as
   * it plays. */
  pace?: number
}

/** How a play is not as she asked (#4057). */
export type Missed = {
  /** The height she asked for. */
  resolution?: number
  /** The highest listed, and the highest listed in her language: 0 for
   * none. */
  listed?: number
  inLanguage?: number
  /** The language she hears. */
  heard?: string
}

/** Frame timing of a sluggish UI screen (`low_fps`, #4420): 1% low FPS,
 * average FPS, worst frame time in ms, and measured active window duration in
 * ms. The app says the screen's `refresh` rate too, in Hz: no browser tells
 * it. */
export type LowFps = {
  low: number
  mean: number
  worst: number
  ms: number
  /** How many frames the window had, and how many came late (#5290). */
  frames: number
  late: number
  /** Milliseconds since the page or the app was launched, and since the screen
   * opened. */
  launch: number
  open: number
}

/** What failed outside a play (#2929): an error on a page, or an action the
 * page did not expect to be refused. */
export type PageFailure = FailedPage &
  (
    | { operation: 'page'; code?: FailureCode<'page'> }
    | { operation: 'action'; code?: FailureCode<'action'> }
  )

/** Its code goes over the kind of its `error`; one of the two is there. */
type FailedPage = {
  /** The error itself, which never leaves: `errorFacts` says what goes. */
  error?: unknown
  /** The number the server gave the request it failed. */
  request?: string
  /** Of a slow screen (`openings.ts`) or low-FPS screen (`low-fps-watch.ts`):
   * its route, its title and how long it took, in milliseconds. */
  route?: string | undefined
  film?: string | undefined
  took?: number
  /** Of a slow screen, by its slowest read (#4867), in milliseconds: how long
   * the server's answer took, how much of it was the wait for the busy server
   * (#5288) and how much the server's own work, and how long the screen took
   * after it. `redirect` is what came before the page itself was asked for.
   * One nobody knows is left out. */
  redirect?: number
  answer?: number
  serverWait?: number
  server?: number
  after?: number
  fps?: LowFps
  /** The built files' lines, as `stackOf` or the app's `bundleStack` gives them. */
  stack?: string[]
  steps?: FailureStep[]
  /** As it failed (#5282): the page was hidden, and the device had no
   * connection. Who sends it says them. */
  hidden?: boolean
  offline?: boolean
}

/** Who was watching, by slug: only the server says whose report it is. */
export type FailureReceiver = {
  /** Whether a report about `watchers` may leave on its own. */
  leaves: (watchers: readonly string[]) => Promise<boolean>
  send: (failure: Failure | PageFailure, watchers: readonly string[]) => void
}

let receive: FailureReceiver | undefined

/** Names who sends the failures of this client; returns how to stop. */
export function receiveFailures(receiver: FailureReceiver) {
  receive = receiver
  return () => {
    if (receive === receiver) receive = undefined
  }
}

/** The messages that say what an error is, without what they quote: React's
 * build numbers its own, the server gives the page its request's number
 * (`failedRequest`), and a chunk or the network that is missing. */
export const TOLD =
  /^Minified React error #(\d{1,4})|^server_failure:([\da-f-]{36})$|(dynamically imported module|Importing a module script failed)|^(?:Failed to fetch(?! dyn)|Load failed|NetworkError|network error)/

/** `NotAllowedError` is `not_allowed_error`, and a name that is none of an
 * error's is `error`. Which one is thrown is known only then: the server logs
 * a kind that is not in the list. */
export const errorCode = (name: unknown) =>
  (/^[A-Z][A-Za-z]{2,40}Error$/.test(String(name))
    ? String(name)
        .replace(/([a-z])(?=[A-Z])/g, '$1_')
        .toLowerCase()
    : 'error') as ErrorCode

/** The kind of `error`, the one thing told of it: a request keeps the status
 * of a refusal as its cause. */
export function kindOf(error: unknown) {
  const { name, cause } = (error ?? {}) as Partial<Error>
  return typeof cause === 'number'
    ? (`http_${cause}` as const)
    : errorCode(name)
}

/** Why the server did not do what she asked: its refusal, or no answer. */
export const answerCode = (answer: { status: number } | null) =>
  answer ? (`refused_${answer.status}` as const) : 'network_error'

/** A failure as it waits on the device (#2929): what a page can say of it
 * with nothing else loaded. */
export type WaitingFailure = {
  /** When it failed. */
  at: number
  /** The site's version the page ran. */
  version: string
  /** Who was logged in: it goes in her name or not at all. */
  who?: string | undefined
  watchers: readonly string[]
  failure: Pick<
    PageFailure,
    | 'request'
    | 'stack'
    | 'took'
    | 'redirect'
    | 'answer'
    | 'serverWait'
    | 'server'
    | 'after'
    | 'fps'
    | 'hidden'
    | 'offline'
  > &
    Omit<Partial<Failure>, 'operation' | 'code'> & {
      /** As it was named, by this version of the site or by one before it. */
      code?: string
      operation: (Failure | PageFailure)['operation']
    }
  /** How many times it failed. */
  times?: number
  /** The error (`rawOf`) of a page that could not load what tells it, until
   * the next page takes its facts. */
  raw?: unknown
  /** That page was on its way out. */
  leaving?: boolean
}

/** An error as JSON keeps it, with what caused it. Of what it says, only the
 * words of `TOLD`: the rest can quote a name, a title or a link. */
export function rawOf(error: unknown): unknown {
  const { name, message, stack, cause } = (error ?? {}) as Error
  return (
    stack && {
      name,
      message: TOLD.exec(message)?.[0],
      stack: stack.replace(message, ''),
      cause: rawOf(cause),
    }
  )
}

/** What a page knows of itself as something fails: its route, with the
 * parameters' names, and who is logged in. */
export type FailurePage = {
  route?: string | undefined
  who?: string | undefined
}

/** A failure ready to wait, with its `error` left out. */
export function waitingOf(
  failed: PageFailure | (Failure & { error?: undefined }),
  watchers: readonly string[],
  version: string,
  { who, route }: FailurePage,
): WaitingFailure {
  const { error: _, ...said } = failed
  return {
    at: Date.now(),
    version,
    who,
    watchers,
    failure: { route, ...said },
  }
}

/** Whether `error` is someone who gave up, and no failure. */
export const isCancelled = (error: unknown) =>
  (error as { name?: unknown } | null | undefined)?.name === 'AbortError'

/** For the `catch` of a read whose screen would keep the error to itself, or
 * that TanStack Query makes: reports its kind and lets it go on. Of what the
 * server read and refused, its log has the reason. */
export function readFailed(error: { code?: unknown }): never {
  if (!isCancelled(error))
    reportFailure(
      error.code === 'timeout'
        ? { operation: 'page', code: 'network_timeout' }
        : { operation: 'page', error },
    )
  throw error
}

/** Where they wait; `/entrar`, where every sign-out ends, deletes it. */
export const WAITING = 'finder.failures'

/** Whether any waits; a browser that keeps nothing has none. */
export function anyWaiting() {
  try {
    return WAITING in localStorage
  } catch {
    return false
  }
}

export const readWaiting = () =>
  JSON.parse(localStorage.getItem(WAITING) ?? '[]') as WaitingFailure[]

/** The newest 20 of `failures` wait. */
export const saveWaiting = (failures: WaitingFailure[]) =>
  localStorage.setItem(WAITING, JSON.stringify(failures.slice(-20)))

/** Says that something failed. It never waits, throws or answers, so what
 * failed goes on the same whether or not a report leaves. With a file of her
 * own on the player, nothing at all is said (#2923). */
export function reportFailure(
  failure: Failure | PageFailure,
  watchers: readonly string[] = [],
) {
  try {
    if (playingNow() !== null) receive?.send(failure, watchers)
  } catch {
    /* A report that fails is not a failure to report. */
  }
}

/** Whether a report may leave, for what is done only for one (#2926): with
 * nobody to send it, or no answer, it may not. */
export async function reportsLeave(watchers: readonly string[]) {
  try {
    return (await receive?.leaves(watchers)) === true
  } catch {
    return false
  }
}

/** What "Relatar problema" (#2928) says of the title that is playing, or that
 * failed to: null when nothing about it may leave (a file of her own). */
type Playing = () =>
  | readonly [failure: Failure, watchers: readonly string[]]
  | null
  | undefined

let playing: Playing | undefined

/** The player says how to describe its play; returns how to stop. */
export function describePlaying(describe: Playing) {
  playing = describe
  return () => {
    if (playing === describe) playing = undefined
  }
}

/** The play as it is now; undefined with none. */
export const playingNow = () => playing?.()

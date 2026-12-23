// What a client says when something fails (#2923, spec #2924): the player and, later, the pages and the app call
// `reportFailure` and go on; whoever `receiveFailures` named sends it. With nobody named, a failure goes nowhere. The
// server keeps only the fields it knows (`packages/engine/src/failures/fields.ts`), so a new one is added there too.

/** One of the last steps before the failure, oldest first. */
export type FailureStep = {
  step: string
  /** Milliseconds before the failure. */
  ago: number
  duration?: number
  status?: number
  reason?: string
  format?: string
  origin?: string
  /** The audio or subtitle a `track` step turned to; `off` for none. */
  language?: string
  /** In seconds. */
  position?: number
}

/** The file that was playing or that she chose. */
export type FailureFile = {
  /** The opaque id the resolver gives it. */
  id?: string
  name?: string
  size?: number
  container?: string
  codec?: string
  resolution?: number
  audio?: string[]
  subtitles?: string[]
  provider?: string
  route?: 'debrid' | 'torrent'
  /** What came of reading its link once, after it failed (#2926). */
  link?: {
    /** The player may read what the link answers. */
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

export type Failure = {
  operation: 'playback' | 'page'
  /** Why it failed: `no_source`, `media_error_4`, `media_stalled`;
   * or what went wrong with no error: `media_silent`, `seek_elsewhere`,
   * `wrong_audio`, `wrong_subtitle` (#2926); or `reported`, when she said
   * so and nothing had failed (#2928). */
  code: string
  status?: number
  /** The site's route (`/filme/$id`), never the address. */
  page?: string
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
  steps?: FailureStep[]
}

/** Who was watching, by slug: only the server says whose report it is. */
export type FailureReceiver = {
  /** Whether a report about `watchers` may leave on its own. */
  leaves: (watchers: readonly string[]) => Promise<boolean>
  send: (failure: Failure, watchers: readonly string[]) => void
}

let receive: FailureReceiver | undefined

/** Names who sends the failures of this client; returns how to stop. */
export function receiveFailures(receiver: FailureReceiver) {
  receive = receiver
  return () => {
    if (receive === receiver) receive = undefined
  }
}

/** Says that something failed. It never waits, throws or answers, so what
 * failed goes on the same whether or not a report leaves. */
export function reportFailure(...said: Parameters<FailureReceiver['send']>) {
  try {
    receive?.send(...said)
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
type Playing = () => Parameters<FailureReceiver['send']> | null | undefined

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

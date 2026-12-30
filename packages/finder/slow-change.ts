// The change from a slow file, on the site (#5001, spec #4998): others get
// ready beside the film, one at a time, and the first that would keep up takes
// its place. `slow-file.ts` has the rule. What a file is, how it opens and
// what a change does are the player's.

import { speaks } from './playback-lifecycle.ts'
import {
  episodeLength,
  episodeSeconds,
  heldTo,
  holdReading,
  readingRests,
} from './media-reading.ts'
import { otherLength } from './set-aside-files.ts'
import { PICK_FILE_LIMIT_MS } from './player-pick.ts'
import {
  CandidatePace,
  CHANGES,
  ENOUGH_MS,
  FILES,
  FilmFirst,
  type FilmLook,
  KeptFile,
  lastsOther,
  LIMIT_MS,
  SlowFileWatch,
} from './slow-file.ts'
import type { SourceDetail } from './source-details.ts'

/** A track that arrived after canplay takes precedence over the file header.
 * A listing alone never establishes which voice will play. */
export function handoffVoice(
  video: HTMLVideoElement,
  wanted: string | undefined,
  originals: readonly string[] | undefined,
  confirmed?: string | null,
) {
  type Track = { enabled: boolean; language: string }
  const tracks = (video as { audioTracks?: ArrayLike<Track> }).audioTracks
  const heard = tracks?.length
    ? Array.from(tracks).find((track) => track.enabled)?.language
    : confirmed
  return Boolean(
    heard &&
    wanted &&
    speaks([heard], wanted) &&
    (!originals?.length || speaks(originals, heard)),
  )
}

/** The film's file, and the list it is of. */
type Playing = { fileId?: string; sourceDetails?: readonly SourceDetail[] }

function constrainedDevice() {
  if (typeof navigator === 'undefined') return true
  const device = navigator as Navigator & {
    deviceMemory?: number
    connection?: { saveData?: boolean }
  }
  return device.connection?.saveData || (device.deviceMemory ?? 0) < 4
}

/** What a play knows of its slow files. */
export class SlowFiles {
  readonly watch: SlowFileWatch

  constructor(constrained?: boolean) {
    this.watch = new SlowFileWatch(constrained ?? constrainedDevice())
  }
  /** How many changes it made. */
  private changes = 0
  /** Those that only arrived too slowly: she may still ask for them. */
  readonly files = new Set<string>()
  /** The one none could take the place of. */
  private kept?: KeptFile
  /** The quality a slow file took the play down to: nothing goes above it by
   * itself, unless nothing else plays. */
  lowered?: number

  get canChange() {
    return this.changes < CHANGES
  }

  mayLeave({ fileId, sourceDetails = [] }: Playing) {
    return (
      fileId !== undefined &&
      this.canChange &&
      !this.kept?.stays(fileId, sourceDetails)
    )
  }

  /** No other took the place of the film's file. */
  keeps({ fileId, sourceDetails = [] }: Playing) {
    if (fileId) this.kept = new KeptFile(fileId, sourceDetails)
  }

  isHigher({ resolution = 0 }: Pick<SourceDetail, 'resolution'>) {
    return this.lowered !== undefined && resolution > this.lowered
  }

  /** What the player does by itself passes over `file`. */
  passes(file: SourceDetail) {
    return this.files.has(file.fileId ?? '') || this.isHigher(file)
  }

  /** The play goes on from another file, `lower` when it is of a quality
   * below. */
  left(file: string | undefined, lower?: number) {
    this.changes++
    if (file) this.files.add(file)
    if (lower !== undefined) this.lowered = lower
  }
}

/** A decoder or network error after the preview had a picture. */
export class PreviewError extends Error {
  constructor(readonly code: number) {
    super()
  }
}

export class TooSlow extends Error {}
/** The file took too long to show a picture. */
export class TooLate extends Error {}
/** The file is not as long as the film. */
export class WrongLength extends Error {}

/** A file that gets ready: `opened` once it has a picture. */
type Trial<F, S> = {
  file: F
  stop: AbortController
  began: number
  pace: CandidatePace
  opened?: S
  element?: HTMLVideoElement
  /** Where it began to read, in ms. */
  from: number
}

export type SlowChangeOf<F, S> = {
  /** The film's length by the catalogue ("1h46"), for when its file does not
   * say its own. */
  length?: string | null
  runtime?: number | null
  /** The next file to try, of the same quality or of the one `below`. */
  next: (below: boolean) => F | undefined
  /** Opens `file` beside the film: `placed` hears its element once it is at
   * the film's place, and the answer comes with its picture. */
  open: (
    file: F,
    signal: AbortSignal,
    placed: (element: HTMLVideoElement) => void,
  ) => Promise<S>
  /** `file` does not take the place. False when no other would open. */
  failed: (file: F, error: unknown) => boolean
  /** Recheck the prepared stream immediately before either transfer. */
  refused: (opened: S, video: HTMLVideoElement) => Error | undefined
  won: (opened: S, began: number) => void
  /** None keeps up: the film stays on its file. */
  over: () => void
}

/** A place this far behind the film is brought to it. */
const BEHIND_MS = 4000

export class SlowChange<F, S> {
  private readonly of: SlowChangeOf<F, S>
  private readonly first: FilmFirst
  private trial?: Trial<F, S>
  private tried = 0
  private below = false
  private began: number
  private done = false
  /** The last look: when it was, and at what. */
  private now: number
  private film?: FilmLook

  /** `rate`: the film's pace alone. */
  constructor(of: SlowChangeOf<F, S>, rate: number, now: number) {
    this.of = of
    this.first = new FilmFirst(rate)
    this.began = this.now = now
  }

  cancel() {
    this.done = true
    this.trial?.stop.abort()
    this.trial = undefined
  }

  /** The film is gone, and the change with it (#4998). What was getting ready
   * is for whoever looks for the next file: with its picture there already, or
   * still on its way. `length` is the film's, in ms. */
  lose(position: number) {
    const { trial, film } = this
    const length = film?.left === undefined ? undefined : film.at + film.left
    const other =
      trial?.element && film ? this.isOther(trial.element, film) : false
    if (this.done || !trial || other) {
      this.cancel()
      return { length, another: other ? trial?.file : undefined }
    }
    if (trial.opened) {
      const error = trial.element
        ? this.refusal(trial, trial.element, position)
        : new TooLate()
      if (error) {
        this.cancel()
        this.of.failed(trial.file, error)
        return { length }
      }
    }
    this.done = true
    this.trial = undefined
    // One with its picture stays open: it is what plays next.
    if (!trial.opened) trial.stop.abort()
    else if (trial.element && this.first.waits)
      holdReading(trial.element, false)
    return {
      length,
      file: trial.file,
      opened: trial.opened,
      began: trial.began,
    }
  }

  /** Each look at the film, which may `stand` still. */
  look(now: number, film: FilmLook, stands: boolean) {
    if (this.done) return
    this.now = now
    this.film = film
    this.first.look(now, film.at, film.held, stands)
    if (now - this.began >= LIMIT_MS) return this.goDown()
    const { trial } = this
    if (!trial) {
      if (!this.first.waits) this.tryNext()
      return
    }
    if (trial.element?.error)
      return this.passOver(trial, new PreviewError(trial.element.error.code))
    if (trial.element && this.isOther(trial.element, film))
      return this.passOver(trial, new WrongLength())
    if (trial.element && this.keepsUp(now, trial, trial.element, film)) {
      const error = this.refusal(trial, trial.element, film.at)
      if (error) return this.passOver(trial, error)
      this.done = true
      return this.of.won(trial.opened!, trial.began)
    }
    if (trial.pace.keeps === false) this.passOver(trial, new TooSlow())
    else if (!trial.opened && now - trial.began >= PICK_FILE_LIMIT_MS)
      this.passOver(trial, new TooLate())
  }

  private refusal(trial: Trial<F, S>, video: HTMLVideoElement, at: number) {
    if (video.error) return new PreviewError(video.error.code)
    if (
      !Number.isFinite(at) ||
      video.ended ||
      video.seeking ||
      video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ||
      video.currentTime * 1000 > at ||
      heldTo(video) <= at
    )
      return new TooLate()
    return this.of.refused(trial.opened!, video)
  }

  /** Whether the file, which said its length as it opened, is not the film. */
  private isOther(video: HTMLVideoElement, { at, left }: FilmLook) {
    if (episodeLength(video, this.of.runtime) === 'short') return true
    const duration = episodeSeconds(video, this.of.runtime)
    if (duration === undefined) return false
    const film = left === undefined ? undefined : at + left
    return (
      lastsOther(duration * 1000, film, at) ||
      (film === undefined && otherLength(this.of.length, duration))
    )
  }

  /** Whether the file has its picture, and enough from where the film is. */
  private keepsUp(
    now: number,
    trial: Trial<F, S>,
    element: HTMLVideoElement,
    { at, speed }: FilmLook,
  ) {
    const { pace, from, opened } = trial
    const { waits } = this.first
    holdReading(element, waits)
    if (element.seeking) return false
    const until = heldTo(element)
    const ready = element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    const full = ready && !waits && readingRests(element)
    pace.look(now, Math.max(0, until - from), { speed, waits, full })
    const place = element.currentTime * 1000
    const behind = at - place
    const enough = until - at >= ENOUGH_MS
    // A seek would restart the download even while held.
    if (waits) return false
    // The film went on: what it may hold is counted from where it reads.
    if (behind > BEHIND_MS || (full && !enough && behind > 1000)) {
      element.currentTime = at / 1000
      trial.from = at
      pace.sent()
      return false
    }
    return Boolean(opened && ready && pace.keeps && (enough || full))
  }

  private tryNext() {
    const file = this.tried < FILES ? this.of.next(this.below) : undefined
    if (file === undefined) return this.goDown()
    this.tried++
    const trial: Trial<F, S> = {
      file,
      stop: new AbortController(),
      began: this.now,
      pace: new CandidatePace(),
      from: 0,
    }
    this.trial = trial
    void this.of
      .open(file, trial.stop.signal, (element) => {
        if (this.trial !== trial) return
        trial.element = element
        holdReading(element, this.first.waits)
        trial.from = element.currentTime * 1000
      })
      .then(
        (opened) => {
          trial.opened = opened
        },
        (error: unknown) => {
          if (trial === this.trial) this.passOver(trial, error)
        },
      )
  }

  /** The next look tries another. */
  private passOver(trial: Trial<F, S>, error: unknown) {
    this.trial = undefined
    trial.stop.abort()
    if (!this.of.failed(trial.file, error)) this.end()
    else if (this.tried >= FILES) this.goDown()
  }

  /** None of its quality keeps up: the next one down is tried, once. */
  private goDown() {
    this.trial?.stop.abort()
    this.trial = undefined
    if (this.below) return this.end()
    this.below = true
    this.tried = 0
    this.began = this.now
  }

  private end() {
    this.cancel()
    this.of.over()
  }
}

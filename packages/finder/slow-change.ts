// The change from a slow file, on the site (#5001, spec #4998): others get
// ready beside the film, one at a time, and the first that would keep up takes
// its place. `slow-file.ts` has the rule. What a file is, how it opens and
// what a change does are the player's.

import { heldTo, holdReading, readingRests } from './media-reading.ts'
import { otherLength } from './set-aside-files.ts'
import { PICK_FILE_LIMIT_MS } from './player-pick.ts'
import {
  CandidatePace,
  CHANGES,
  ENOUGH_MS,
  FILES,
  FilmFirst,
  FilmTime,
  type FilmLook,
  KeptFile,
  lastsOther,
  LIMIT_MS,
  SlowFileWatch,
  WINDOW_MS,
} from './slow-file.ts'
import type { SourceDetail } from './source-details.ts'

/** The film's file, and the list it is of. */
type Playing = { fileId?: string; sourceDetails?: readonly SourceDetail[] }

/** What a play knows of its slow files. */
export class SlowFiles {
  readonly watch = new SlowFileWatch()
  /** How many changes it made. */
  private changes = 0
  /** Those that only arrived too slowly: she may still ask for them. */
  readonly files = new Set<string>()
  /** The one none could take the place of. */
  private kept?: KeptFile
  /** The quality a slow file took the play down to: nothing goes above it by
   * itself, unless nothing else plays. */
  lowered?: number

  mayLeave({ fileId, sourceDetails = [] }: Playing) {
    return (
      fileId !== undefined &&
      this.changes < CHANGES &&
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
  left(file: string, lower?: number) {
    this.changes++
    this.files.add(file)
    if (lower !== undefined) this.lowered = lower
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
  /** The next file to try, of the same quality or of the one `below`, which is
   * not the one on trial. */
  next: (below: boolean, onTrial?: F) => F | undefined
  /** Asks for the link of `file`, whose turn is next, and opens nothing: `open`
   * goes on with it (#5304). */
  ask: (file: F, signal: AbortSignal) => void
  /** Opens `file` beside the film: `placed` hears its element once it is at
   * the film's place, and the answer comes with its picture. */
  open: (
    file: F,
    signal: AbortSignal,
    placed: (element: HTMLVideoElement) => void,
  ) => Promise<S>
  /** `file` does not take the place. False when no other would open. */
  failed: (file: F, error: unknown) => boolean
  won: (opened: S, began: number) => void
  /** None keeps up: the film stays on its file. */
  over: () => void
}

/** The file whose turn is next, of the quality `below` or not. */
type Turn<F> = { file: F; below: boolean }

/** A place this far behind the film is brought to it. */
const BEHIND_MS = 4000

export class SlowChange<F, S> {
  private readonly of: SlowChangeOf<F, S>
  private readonly first: FilmFirst
  private readonly time: FilmTime
  private trial?: Trial<F, S>
  /** The next one, whose link was asked for while another is on trial. */
  private ahead?: Turn<F> & { stop: AbortController }
  private tried = 0
  /** No other of the film's quality has a turn. */
  private spent = false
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
    this.time = new FilmTime(rate)
    this.began = this.now = now
  }

  cancel() {
    this.done = true
    this.trial?.stop.abort()
    this.trial = undefined
    this.ahead?.stop.abort()
    this.ahead = undefined
  }

  /** The film is gone, and the change with it (#4998). What was getting ready
   * is for whoever looks for the next file: with its picture there already, or
   * still on its way. `length` is the film's, in ms. */
  lose() {
    const { trial, film } = this
    const length = film?.left === undefined ? undefined : film.at + film.left
    const other =
      trial?.element && film ? this.isOther(trial.element, film) : false
    if (this.done || !trial || other) {
      this.cancel()
      return { length, another: other ? trial?.file : undefined }
    }
    this.done = true
    this.trial = undefined
    this.ahead?.stop.abort()
    // One with its picture stays open: it is what plays next.
    if (!trial.opened) trial.stop.abort()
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
    this.time.look(now, film, stands)
    if (now - this.began >= LIMIT_MS) return this.goDown()
    const { trial } = this
    if (!trial) return this.tryNext()
    if (trial.element && this.isOther(trial.element, film))
      return this.passOver(trial, new WrongLength())
    if (trial.element && this.keepsUp(now, trial, trial.element, film)) {
      this.done = true
      this.ahead?.stop.abort()
      return this.of.won(trial.opened!, trial.began)
    }
    if (trial.pace.keeps === false) this.passOver(trial, new TooSlow())
    else if (!trial.opened && now - trial.began >= PICK_FILE_LIMIT_MS)
      this.passOver(trial, new TooLate())
    else if (this.givesWay(now, trial)) this.goDown()
    else this.askNext(now, trial)
  }

  /** Whether the film stands and the file on trial is no help: one that
   * arrives well is there sooner than any other. */
  private givesWay(now: number, trial: Trial<F, S>) {
    const { stands, stopped } = this.time
    if (this.below || !stands || trial.pace.fast) return false
    if (!stopped && !this.fallsBehind(now, trial)) return false
    return this.of.next(true) !== undefined
  }

  private fallsBehind(now: number, { began, pace }: Trial<F, S>) {
    return pace.behind || (pace.silent && now - began >= WINDOW_MS)
  }

  /** Whose turn it is `after` that many ms: another of the same quality while
   * the film lasts for a whole try, or one of the quality below. */
  private turn(after = 0, onTrial?: F): Turn<F> | undefined {
    const { below, tried, time } = this
    const more = tried < FILES && (below || !this.spent)
    const same = more ? this.of.next(below, onTrial) : undefined
    const other = same !== undefined && { file: same, below }
    if (below) return other || undefined
    // The first has its turn whatever is held, unless the film stopped.
    if (other && (tried ? time.fits(after) : !time.stopped)) return other
    const lower = this.of.next(true)
    if (lower !== undefined) return { file: lower, below: true }
    return other || undefined
  }

  /** One that falls behind, or says nothing, will likely be left: the link of
   * the next one is asked for meanwhile, once. */
  private askNext(now: number, trial: Trial<F, S>) {
    if (this.ahead || this.first.waits || !this.fallsBehind(now, trial)) return
    const next = this.turn(trial.pace.left, trial.file)
    if (!next) return
    this.ahead = { ...next, stop: new AbortController() }
    this.of.ask(next.file, this.ahead.stop.signal)
  }

  /** The turn that comes now, with its link when that was asked for. */
  private takeTurn() {
    const next = this.turn()
    if (!next) return undefined
    const { ahead } = this
    // The film holds more than it seemed: the link of the quality below waits.
    if (!ahead || (ahead.below && !next.below))
      return { ...next, stop: new AbortController() }
    this.ahead = undefined
    if (ahead.below === next.below) return ahead
    // Or less, and that quality has the turn.
    ahead.stop.abort()
    return { ...next, stop: new AbortController() }
  }

  /** Whether the file, which said its length as it opened, is not the film. */
  private isOther({ duration }: HTMLVideoElement, { at, left }: FilmLook) {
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
    const turn = this.takeTurn()
    if (!turn) return this.end()
    const { file, below, stop } = turn
    if (below && !this.below) {
      this.below = true
      this.tried = 0
      this.began = this.now
    }
    this.tried++
    const trial: Trial<F, S> = {
      file,
      stop,
      began: this.now,
      pace: new CandidatePace(),
      from: 0,
    }
    this.trial = trial
    void this.of
      .open(file, trial.stop.signal, (element) => {
        trial.element = element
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

  /** The next look tries another, or now the one that was asked for. */
  private passOver(trial: Trial<F, S>, error: unknown) {
    this.trial = undefined
    trial.stop.abort()
    if (!this.of.failed(trial.file, error)) this.end()
    else if (this.ahead) this.tryNext()
  }

  /** No other of its quality has a turn: the next one down is tried, once. */
  private goDown() {
    this.trial?.stop.abort()
    this.trial = undefined
    if (this.below) return this.end()
    this.spent = true
    this.tryNext()
  }

  private end() {
    this.cancel()
    this.of.over()
  }
}

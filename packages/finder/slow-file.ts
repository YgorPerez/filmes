// A file that arrives slower than it plays gives way to another before the film
// stops (#4998). The Android player has the same rule (`SlowFile.kt`), and
// slow-arrival-golden.json holds the numbers and the cases of both.

import { speaks } from './playback-lifecycle.ts'
import type { SourceDetail } from './source-details.ts'

/** How long the film is looked at before its file is called slow. */
export const WINDOW_MS = 8000
/** What another file usually takes to be ready beside the film. */
export const READY_MS = 20_000
/** What the other file holds before it takes over. */
export const ENOUGH_MS = 4000
/** How often a play leaves a slow file: then the network is slow. */
export const CHANGES = 2
/** How many files of a quality are tried in the place of one, and for how
 * long; the next quality down has the same, once. */
export const FILES = 3
export const LIMIT_MS = 60_000
/** With less than this held, the film's own reading comes before the other
 * file's: another is looked for in time to leave it this much. */
export const FILM_LITTLE_MS = 5000
export const FIRST_WINDOW_MS = 3000
/** Of the pace it had alone: with less, the other file takes the network from
 * it. */
export const FIRST_SHARE = 0.75
/** How far a file's length may be from the one of the film in play: the film
 * at the pace of European TV is 4% shorter, and one with no credits a little
 * more. */
export const LENGTH_SHARE = 0.1

/** Whether a file that `lasts` this long is not the film in play, `film` long
 * and now `at` a place this file may not have: it would end early, or begin
 * over. A length nobody knows says nothing. */
export function lastsOther(
  lasts: number | undefined,
  film: number | undefined,
  at: number,
) {
  if (lasts === undefined || !Number.isFinite(lasts) || lasts <= 0) return false
  if (lasts <= at) return true
  return film !== undefined && Math.abs(lasts - film) > film * LENGTH_SHARE
}

/** Those of `files` with the `height` of the slow one, in the language she
 * hears: none when nobody knows one of the two. */
export const ofQuality = (
  files: readonly SourceDetail[],
  height: number | undefined,
  voice: string | undefined,
) =>
  files.filter(
    ({ resolution, audio }) =>
      height !== undefined &&
      voice !== undefined &&
      resolution === height &&
      speaks(audio, voice),
  )

/** The next quality down from `height` that `files` have in her language. */
export function nextDown(
  files: readonly SourceDetail[],
  height: number | undefined,
  voice: string | undefined,
) {
  const below = files
    .map(({ resolution = 0 }) => resolution)
    .filter(
      (each) =>
        each > 0 &&
        each < (height ?? 0) &&
        ofQuality(files, each, voice).length > 0,
    )
  return below.length ? Math.max(...below) : undefined
}

/** The first of `files` to try in the place of one of `height`: another of
 * that quality, or of the next one down when it is to be `below`. */
export const fileToTry = (
  files: readonly SourceDetail[],
  height: number | undefined,
  voice: string | undefined,
  below: boolean,
) => ofQuality(files, below ? nextDown(files, height, voice) : height, voice)[0]

type Listed = readonly Pick<SourceDetail, 'fileId'>[]

/** A `file` as slow as the film whose place none of the `listed` ones could
 * take: it stays while the list brings no other. */
export class KeptFile {
  private readonly file: string
  private readonly known: ReadonlySet<string | undefined>

  constructor(file: string, listed: Listed) {
    this.file = file
    this.known = new Set(listed.map(({ fileId }) => fileId))
  }

  stays(file: string, listed: Listed) {
    return (
      file === this.file && listed.every(({ fileId }) => this.known.has(fileId))
    )
  }
}

/** How fast a film arrives, by where what is held of it ends: ms of film a
 * ms. */
class FilmPace {
  private looks: { now: number; end: number }[] = []

  private readonly window: number

  constructor(window: number) {
    this.window = window
  }

  clear() {
    this.looks = []
  }

  look(now: number, end: number) {
    const { looks } = this
    const last = looks[looks.length - 1]
    // What it held is gone, as when the same file is opened again.
    if (last && end < last.end) looks.length = 0
    looks.push({ now, end })
    while (looks.length > 1 && looks[1]!.now <= now - this.window) looks.shift()
  }

  /** Since `ago`, or none before the whole window was seen. */
  rate(now: number, ago = this.window) {
    const { looks } = this
    const first = looks[0]
    if (!first || now - first.now < this.window) return undefined
    const from = looks.filter((each) => each.now <= now - ago).pop()!
    return (looks[looks.length - 1]!.end - from.end) / (now - from.now)
  }
}

/** The film at one look, in ms of it. */
export type FilmLook = {
  at: number
  /** What is held ahead of `at`. */
  held: number
  /** The film left from `at`, when it is known. */
  left?: number
  speed: number
}

/** Looked at twice a second while a film plays. */
export class SlowFileWatch {
  private readonly pace = new FilmPace(WINDOW_MS)
  private last?: number
  private warned = false
  private ready = READY_MS
  private readonly constrained: boolean
  /** The pace the file had when it was last found slow. */
  rate = 0

  constructor(constrained = false) {
    this.constrained = constrained
  }

  /** Time from warning to successful handoff, including failed attempts.
   * Limit how early another reader can start on the next drain. */
  prepared(ms: number) {
    this.again()
    const limit = this.constrained ? READY_MS : 2 * READY_MS
    this.ready = Math.min(limit, Math.max(WINDOW_MS, ms))
  }

  again() {
    this.last = undefined
    this.warned = false
    this.pace.clear()
  }

  /** Whether little would be left as another file gets ready. A look that does
   * not count, as when she paused or the player rests, starts the window
   * again. */
  slow(
    now: number,
    { at, held, left, speed }: FilmLook,
    counts: boolean,
    defer = false,
  ) {
    if (!counts) {
      this.again()
      return false
    }
    // Never project a gap in observations as zero delivery. Bound the
    // history even if callbacks bunch up after the player resumes.
    if (this.last !== undefined) {
      const gap = now - this.last
      if (gap < 0 || gap > WINDOW_MS / 2) this.again()
      else if (gap < (this.constrained ? 250 : 125)) return false
    }
    this.last = now
    this.pace.look(now, at + held)
    const whole = this.pace.rate(now)
    if (whole === undefined) return false
    // The end of the window alone tells one that recovered.
    const recent = this.pace.rate(now, WINDOW_MS / 2)!
    this.rate = Math.max(whole, recent)
    // A burst can interrupt a drain. Only recovery across both windows rearms it.
    if (Math.min(whole, recent) >= speed) this.warned = false
    const loses = speed - this.rate
    if (loses <= 0 || this.warned || defer) return false
    this.warned =
      (held - FILM_LITTLE_MS) / loses < this.ready &&
      (left === undefined || left / speed > held / loses)
    return this.warned
  }
}

/** Whether the file got ready beside the film would keep up in its place. */
export class CandidatePace {
  private last?: { now: number; held: number }
  private moved = false
  private arrived = 0
  private took = 0
  /** None while nobody knows. */
  keeps?: boolean

  /** It reads from another place now. */
  sent() {
    this.moved = true
  }

  /** It holds `held` where it is. The time it `waits` for the film's own
   * reading is not its own; one that is `full` holds all it may. */
  look(
    now: number,
    held: number,
    { speed, waits, full }: { speed: number; waits: boolean; full: boolean },
  ) {
    const before = this.last
    this.last = { now, held }
    if (this.keeps) return
    // What it holds at another place may have come before.
    if (this.moved) {
      this.moved = false
      return
    }
    // The time until its first bytes is the opening's, which has a limit of
    // its own.
    if (before && this.arrived > 0 && !waits && !full)
      this.took += now - before.now
    this.arrived += Math.max(0, held - (before?.held ?? 0))
    const fast = this.arrived >= this.took * speed
    if (this.arrived > 0 && fast && (held >= ENOUGH_MS || full))
      this.keeps = true
    else if (!fast && this.took >= WINDOW_MS) this.keeps = false
  }
}

/** The film reads before the file that gets ready beside it, which must not be
 * what stops it. */
export class FilmFirst {
  private readonly pace = new FilmPace(FIRST_WINDOW_MS)
  private since = 0
  private over = false
  /** The other file reads no more for now. */
  waits = false

  private readonly before: number

  /** `before`: the film's pace alone. */
  constructor(before: number) {
    this.before = before
  }

  look(now: number, at: number, held: number, stands: boolean) {
    this.pace.look(now, at + held)
    const rate = this.pace.rate(now)
    const lost = rate !== undefined && rate < this.before * FIRST_SHARE
    if (stands || held >= FILM_LITTLE_MS) this.waits = false
    // Its own source got slower: the wait would only take the other file from
    // her.
    else if (this.waits && lost && now - this.since >= FIRST_WINDOW_MS) {
      this.waits = false
      this.over = true
    } else if (lost && !this.waits && !this.over) {
      this.waits = true
      this.since = now
    }
  }
}

// A file that arrives slower than it plays gives way to another before the film
// stops (#4998). The Android player has the same rule (`SlowFile.kt`), and
// slow-arrival-golden.json holds the numbers and the cases of both.

import { speaks } from './playback-lifecycle.ts'
import type { SourceDetail } from './source-details.ts'

/** How long the film is looked at before its file is called slow. */
export const WINDOW_MS = 8000
/** What another file usually takes to be ready beside the film. */
export const READY_MS = 20_000
/** What it takes of that once its link is there: a link may take a window. */
export const OPENS_MS = READY_MS - WINDOW_MS
/** What the other file holds before it takes over. */
export const ENOUGH_MS = 4000
/** How often a play leaves a slow file: then the network is slow. */
export const CHANGES = 2
/** How many files of a quality are tried in the place of one, and for how
 * long; the next quality down has the same, once. */
export const FILES = 3
/** A film that holds this much and loses none of it has all that its player reads
 * ahead: that is room too, for going back to what she picked (#6253). */
export const PLENTY_MS = READY_MS + WINDOW_MS
export const LIMIT_MS = 60_000
/** How many files of the quality below get their links beside the search of the
 * film's own (#5304), so one bad file costs no time: one that is silent for a
 * window has another beside it, and this many are asked for in all. */
export const BELOW_READY = 2
export const BELOW_ASKED = 5
/** Read for this long and still behind, a file on trial has the next one asked
 * for (#5304): most that keep up are never behind for so long. */
export const BEHIND_MS = 2000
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
export const ofQuality = <F extends SourceDetail>(
  files: readonly F[],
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

type Listed = readonly Pick<SourceDetail, 'fileId' | 'toFetch'>[]

/** A `file` as slow as the film whose place none of the `listed` ones could
 * take: it stays while the list brings no other. */
export class KeptFile {
  private readonly file: string
  private readonly ready = new Set<string>()

  constructor(file: string, listed: Listed) {
    this.file = file
    for (const { fileId, toFetch } of listed)
      if (fileId && !toFetch) this.ready.add(fileId)
  }

  stays(file: string, listed: Listed) {
    return (
      file === this.file &&
      listed.every(
        ({ fileId, toFetch }) =>
          !fileId || fileId === file || toFetch || this.ready.has(fileId),
      )
    )
  }
}

/** How fast a film arrives, by where what is held of it ends: ms of film a
 * ms. */
export class FilmPace {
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

  surplus(now: number, speed: number) {
    return (
      (this.rate(now) ?? 0) >= speed * 1.25 &&
      (this.rate(now, this.window / 2) ?? 0) >= speed * 1.25
    )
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

/** Whether a film holds all that its player reads ahead. The player then reads
 * in bursts, or rests, and its pace says nothing: the most it held in a window
 * is compared with the most it held in the one before. */
class FullFilm {
  private looks: { now: number; held: number }[] = []

  look(now: number, { held, left, speed }: FilmLook) {
    const { looks } = this
    const last = looks[looks.length - 1]
    if (
      held < PLENTY_MS * speed ||
      (left !== undefined && left <= held + WINDOW_MS) ||
      (last && (now < last.now || now - last.now > WINDOW_MS / 2))
    )
      looks.length = 0
    if (held < PLENTY_MS * speed) return false
    looks.push({ now, held })
    while (looks.length > 1 && looks[1]!.now <= now - 2 * WINDOW_MS)
      looks.shift()
    if (now - looks[0]!.now < 2 * WINDOW_MS) return false
    const most = (from: number, to: number) =>
      Math.max(
        ...looks
          .filter((each) => each.now >= from && each.now <= to)
          .map((each) => each.held),
      )
    const half = now - WINDOW_MS
    return most(half, now) >= most(looks[0]!.now, half) - 1000 * speed
  }

  clear() {
    this.looks = []
  }
}

/** Looked at twice a second while a film plays. */
export class SlowFileWatch {
  private readonly full = new FullFilm()
  private readonly pace = new FilmPace(WINDOW_MS)
  private last?: number
  private warned = false
  private ready = READY_MS
  private readonly constrained: boolean
  private since?: { network: string; at: number }

  /** A whole extra window of surplus after the first full measurement.
   * A single burst followed by a flat buffer cannot earn a return. */
  headroom(now: number, film: FilmLook, network?: string, full = false) {
    const { held, left, speed } = film
    if (full && this.full.look(now, film) && network) return true
    if (
      !network ||
      !this.pace.surplus(now, speed) ||
      (left !== undefined && left <= held)
    ) {
      this.since = undefined
      return false
    }
    if (this.since?.network !== network) this.since = { network, at: now }
    return now - this.since.at >= WINDOW_MS && held >= READY_MS * speed
  }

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

  /** Another title begins. */
  clear() {
    this.again()
    this.full.clear()
    this.ready = READY_MS
    this.rate = 0
  }

  again(waitForRecovery = false) {
    this.since = undefined
    this.last = undefined
    this.warned = waitForRecovery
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

/** How long the film goes on by itself while others are tried in its place
 * (#5304). */
export class FilmTime {
  private readonly pace = new FilmPace(WINDOW_MS)
  private rate: number
  private film?: FilmLook
  stands = false
  /** It stood as others began to be looked for, and has stood since. */
  private stood = true

  /** `before`: the film's pace alone. */
  constructor(before: number) {
    this.rate = before
  }

  look(now: number, film: FilmLook, stands: boolean) {
    this.film = film
    this.stands = stands
    if (!stands) this.stood = false
    this.pace.look(now, film.at + film.held)
    const whole = this.pace.rate(now)
    if (whole !== undefined)
      this.rate = Math.max(whole, this.pace.rate(now, WINDOW_MS / 2)!)
  }

  /** What was seen says nothing of how it arrives now. */
  again() {
    this.pace.clear()
  }

  /** It stopped while others were tried: the quality below has its turn. One
   * that stood from the start still has a first try at its own. */
  get stopped() {
    return this.stands && !this.stood
  }

  /** Whether it lasts for one more whole try at its quality, which would begin
   * `after` ms from now. */
  fits(after = 0) {
    return this.lasts(READY_MS + after)
  }

  /** Whether it goes on for that many `ms` as it arrives now. */
  lasts(ms: number) {
    if (this.stands || !this.film) return !this.stands
    const { held, speed } = this.film
    const loses = speed - this.rate
    return loses <= 0 || held / loses >= ms
  }
}

// Observe at least one web interval after the opening, even on faster polling players.
const FRESH_MS = 500

/** Increment revision on every seek or effective track change, including undo. */
export type PreviewPlace = {
  atMs: number
  revision: number
  original: string
  network: string
  extraBytes: number
}

/** Verified cut identity and selected tracks only. Each timestamp carries
 * 8x6 luma and 32 mono 8 kHz signed 16-bit PCM samples as lowercase hex.
 * audioMs is the presentation time of the first PCM sample, null if unknown.
 * A null captions field means captions off. Times include the effective offset. */
export type PreviewEvidence = {
  edition: string
  language: string
  role: string
  captions: {
    language: string
    cues: { start: number; end: number; text: string }[]
  } | null
  /** Browser PCM from the first picture through the last 4 ms probe. */
  continuousPcm?: string
  samples: { ms: number; luma: string; audioMs: number | null; pcm: string }[]
}

// Exact, normalized decoded evidence only. A silent or static window cannot
// establish sync. No tolerance for lossy copies until calibrated (#6254).
function compareMedia(
  place: PreviewPlace,
  film: PreviewEvidence,
  candidate: PreviewEvidence,
) {
  if (
    !place.original.trim() ||
    !/^[a-z]{2,3}$/.test(place.original) ||
    ['und', 'mul', 'zxx'].includes(place.original) ||
    [film, candidate].some(
      (file) => file.language !== place.original || file.role !== 'original',
    )
  )
    return 'audio'
  const frames = film.samples
  if (!frames?.length || frames.length !== candidate.samples?.length)
    return 'scene'
  if (film.continuousPcm !== candidate.continuousPcm) return 'audio'
  if (film.continuousPcm !== undefined) {
    const length = (frames[frames.length - 1].ms - frames[0].ms) * 8 + 32
    if (
      film.continuousPcm.length !== length * 4 ||
      !/^[a-f0-9]+$/.test(film.continuousPcm)
    )
      return 'audio'
  }
  // One frame of the 4 fps control on either side. Distant motion cannot prove this cut.
  const at = frames.findIndex((frame) => frame.ms === place.atMs)
  const before = frames[at - 1]
  const after = frames[at + 1]
  if (
    !before ||
    !after ||
    place.atMs - before.ms > 250 ||
    after.ms - place.atMs > 250 ||
    (before.luma === frames[at].luma && after.luma === frames[at].luma)
  )
    return 'scene'
  for (const [i, frame] of film.samples.entries()) {
    const other = candidate.samples[i]
    if (
      !Number.isSafeInteger(frame.ms) ||
      frame.ms < 0 ||
      (i > 0 && frame.ms <= frames[i - 1].ms) ||
      !/^[a-f0-9]{96}$/.test(frame.luma) ||
      frame.luma !== other?.luma ||
      frame.ms !== other.ms
    )
      return 'scene'
    const offset = (frame.ms - frames[0].ms) * 8 * 4
    if (
      (film.continuousPcm !== undefined &&
        film.continuousPcm.slice(offset, offset + 128) !== frame.pcm) ||
      frame.audioMs !== frame.ms ||
      other.audioMs !== other.ms ||
      !/^[a-f0-9]{128}$/.test(frame.pcm) ||
      /^0+$/.test(frame.pcm) ||
      frame.pcm !== other.pcm
    )
      return 'audio'
  }
  return compareCaptions(place.atMs, film.captions, candidate.captions)
}

export function compareCaptions(
  atMs: number,
  active: PreviewEvidence['captions'],
  next: PreviewEvidence['captions'],
) {
  if (active === null && next === null) return 'aligned'
  if (
    !active?.language.trim() ||
    !active.cues.length ||
    !active.cues.some((cue) => cue.start <= atMs && cue.end > atMs) ||
    active.language !== next?.language ||
    active.cues.length !== next?.cues.length ||
    active.cues.some(({ start, end, text }, i) => {
      const cue = next?.cues[i]
      return (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end <= start ||
        !text.trim() ||
        start !== cue?.start ||
        end !== cue.end ||
        text !== cue.text
      )
    })
  )
    return 'captions'
  return 'aligned'
}

/** Whether the file got ready beside the film would keep up in its place. */
export class CandidatePace {
  private generation = 0

  /** Check before requesting bytes and again when the evidence arrives. */
  canPreview({ network, extraBytes }: PreviewPlace) {
    return (
      Number.isSafeInteger(extraBytes) &&
      extraBytes >= 0 &&
      (extraBytes === 0 || network === 'wifi' || network === 'wired')
    )
  }

  preview(place: PreviewPlace) {
    const { generation } = this
    const allowed = this.canPreview(place)
    const { atMs, revision, original } = place
    return (
      now: PreviewPlace,
      film: PreviewEvidence | null,
      candidate: PreviewEvidence | null,
    ) => {
      if (!allowed || !this.canPreview(now)) return 'network'
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        generation !== this.generation ||
        revision !== now.revision ||
        atMs !== now.atMs ||
        original !== now.original
      )
        return 'stale'
      if (!film || !candidate) return 'unknown'
      if (!film.edition.trim() || film.edition !== candidate.edition)
        return 'edition'
      return compareMedia(now, film, candidate)
    }
  }

  private readonly restoring: boolean

  constructor(restoring = false) {
    this.restoring = restoring
  }

  private last?: { now: number; held: number }
  private arrived = 0
  private took = 0
  private sustained = 0
  /** Seeking invalidates the sample, never the attempt budget. */
  private active = 0
  /** For how long the reader rested with nothing new, and whether it was held
   * back since it last read: it takes a while to begin again, and is no full
   * one meanwhile (#5886). */
  private rested = 0
  private heldBack = false
  private budget = WINDOW_MS
  private speed = 1
  /** None while nobody knows. */
  keeps?: boolean

  /** The opening range defers speculative requests but cannot qualify a file. */
  get fast() {
    if (!this.took) return Boolean(this.last?.held)
    return this.arrived > 0 && this.arrived >= this.took * this.speed
  }
  /** It would keep up no better so far, and is likely to be left. */
  get behind() {
    return this.took >= BEHIND_MS && !this.fast
  }
  /** Only more reading can tell whether it arrives well: held back now, it
   * would wait until the film stops (#5886). A host may pause between two
   * reads, so one that is behind has the same time as any other to show it. */
  get needsProof() {
    return (
      Boolean(this.last?.held) &&
      this.sustained < FRESH_MS &&
      (this.fast || this.took < BEHIND_MS)
    )
  }
  get silent() {
    return !this.last?.held && this.arrived === 0
  }
  /** How long it still has to keep up. */
  get left() {
    return Math.max(0, this.budget - this.active)
  }

  /** It reads from another place now. */
  sent() {
    this.generation++
    this.last = undefined
    this.keeps = undefined
    this.arrived = this.took = this.sustained = this.rested = 0
    this.heldBack = false
  }

  /** It holds `held` where it is. The time it `waits` for the film's own
   * reading is not its own; one that is `full` holds all it may. */
  look(
    now: number,
    held: number,
    { speed, waits, full }: { speed: number; waits: boolean; full: boolean },
    foregroundMs = Infinity,
  ) {
    const before = this.last
    this.last = { now, held }
    this.speed = speed
    this.keeps = undefined
    // Nothing more arrives until the film stops, so what came before decides
    // (#5886). An opening burst alone proves nothing.
    if (waits) {
      this.heldBack = true
      this.rested = 0
      if (
        this.fast &&
        this.took > 0 &&
        held >= ENOUGH_MS &&
        (this.sustained > 0 || full) &&
        !(this.restoring && this.active < WINDOW_MS)
      )
        this.keeps = true
      return
    }
    const came = before?.held ? held - before.held : 0
    // With little held and more on its way, the reader only paused between two
    // reads (#5886).
    const capped = full && held > 0 && (held >= ENOUGH_MS || came <= 0)
    let filling = false
    if (before?.held) {
      const elapsed = now - before.now
      this.active += elapsed
      // Count the last delivery into a full buffer, never time spent at rest:
      // it filled at some point of the interval (#5886).
      if (!capped || came > 0) {
        this.arrived += Math.max(0, came)
        filling = capped && this.arrived < (this.took + elapsed) * speed
        this.took += filling ? Math.min(elapsed, came / speed) : elapsed
        if (before.held >= ENOUGH_MS) this.sustained += elapsed
        else {
          // A split opening can leave a deficit but cannot earn a surplus.
          this.sustained = 0
          if (held >= ENOUGH_MS)
            this.arrived = Math.min(this.arrived, this.took * speed)
        }
      }
    }
    if (!full || came > 0) {
      this.rested = 0
      this.heldBack = false
    } else if (before?.held) this.rested += now - before.now
    if (this.restoring && this.active < WINDOW_MS) return
    if (capped) {
      // It may only pause between two reads: the next look tells whether it
      // rests (#5886).
      if (filling) return
      const well = this.arrived >= this.took * speed
      if (held >= ENOUGH_MS) this.keeps = well
      else if (well && this.rested >= (this.heldBack ? BEHIND_MS : FRESH_MS))
        this.keeps = true
      else if (this.active >= this.budget) this.keeps = false
      return
    }
    // Foreground time is what remains at the end of this interval.
    const opening =
      (before?.held ?? 0) < ENOUGH_MS &&
      held >= ENOUGH_MS &&
      this.active < this.budget
    if (!this.restoring && held >= ENOUGH_MS)
      this.budget = Math.min(this.budget, this.active + foregroundMs / speed)
    // Even a stalled film needs one reading after the opening baseline.
    if (!before?.held || opening) return
    const due = this.active >= this.budget
    if (
      came > 0 &&
      this.fast &&
      held >= ENOUGH_MS &&
      this.sustained > 0 &&
      ((this.took >= 2000 && this.sustained >= FRESH_MS) || due)
    )
      this.keeps = true
    // Little film left cuts the time of one that is behind, not of one that
    // arrives well (#5886).
    else if (due && !(this.fast && this.active < WINDOW_MS)) this.keeps = false
  }
}

/** The film reads before the file that gets ready beside it, which must not be
 * what stops it. */
export class FilmFirst {
  private readonly pace = new FilmPace(FIRST_WINDOW_MS)
  /** The other file reads no more for now. */
  waits = false

  private readonly before: number

  /** `before`: the film's pace alone. */
  constructor(before: number) {
    this.before = before
  }

  look(
    now: number,
    at: number,
    held: number,
    stands: boolean,
    needsProof = false,
  ) {
    this.pace.look(now, at + held)
    const rate = this.pace.rate(now)
    const lost = rate !== undefined && rate < this.before * FIRST_SHARE
    // Held back before its verdict, the other file could not take over until the
    // film stops, whatever is held (#5886).
    this.waits =
      !stands && !needsProof && held < FILM_LITTLE_MS && (this.waits || lost)
  }

  /** The file that read beside the film is gone: what the film lost to it says
   * nothing of the next one. */
  again() {
    this.pace.clear()
    this.waits = false
  }
}

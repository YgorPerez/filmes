// The change from a slow file, on the site (#5001, spec #4998): others get
// ready beside the film, one at a time, and the first that would keep up takes
// its place. `slow-file.ts` has the rule. What a file is, how it opens and
// what a change does are the player's.

import { isAside } from './audio-role.ts'
import { alignedPlayback, type Alignment } from './aligned-playback.ts'
export type { ReadAlignment } from './aligned-playback.ts'
import { namesLanguage } from './language-lists.ts'
import { browserNetwork } from './network-speed.ts'
import { isMetered, onWifi, watchConnection } from './playback-outcome.ts'
import { speaks } from './playback-lifecycle.ts'
import {
  episodeLength,
  episodeSeconds,
  heldTo,
  holdReading,
  readingRests,
} from './media-reading.ts'
import { otherLength } from './set-aside-files.ts'
import { PICK_FILE_LIMIT_MS, PICK_SILENT_LIMIT_MS } from './player-pick.ts'
import {
  BELOW_ASKED,
  BELOW_READY,
  CandidatePace,
  ENOUGH_MS,
  FILES,
  FilmFirst,
  FilmPace,
  FilmTime,
  type FilmLook,
  KeptFile,
  lastsOther,
  LIMIT_MS,
  nextDown,
  ofQuality,
  OPENS_MS,
  PLENTY_MS,
  READY_MS,
  SlowFileWatch,
  WINDOW_MS,
} from './slow-file.ts'
import type { SourceDetail } from './source-details.ts'

/** A track that arrived after canplay takes precedence over the file header.
 * A listing alone never establishes which voice will play, but a track that was
 * read and names no language does not prove it wrong (#5868): `confirmed` is
 * empty for one in the header. When nobody knows what the film is `wanted` in,
 * its original languages are what counts. A film in a dub goes on only in a
 * file that names that dub: a track with no language may be the original
 * (#5879). */
export function handoffVoice(
  video: HTMLVideoElement,
  wanted: string | undefined,
  originals: readonly string[] | undefined,
  confirmed?: string | null,
) {
  type Track = { enabled: boolean; language: string; label?: string }
  const tracks = (video as { audioTracks?: ArrayLike<Track> }).audioTracks
  const enabled = Array.from(tracks ?? []).filter((track) => track.enabled)
  const [track] = enabled
  if (tracks?.length && (enabled.length !== 1 || !track || isAside(track)))
    return false
  const film = names(wanted) ? wanted : undefined
  const expected = film ? [film] : (originals ?? [])
  if (!expected.length) return true
  const heard = [track?.language, confirmed].find(names)
  if (heard) return speaks(expected, heard)
  const dubbed = film && originals?.length && !speaks(originals, film)
  return !dubbed && (track !== undefined || confirmed === '')
}

const names = (tag?: string | null): tag is string =>
  namesLanguage(tag ?? undefined)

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

export const comparisonsAllowed = () => onWifi() && !isMetered()

/** A return that lasts this long ended the trouble. One that falls before it
 * failed, and no other begins for as long. */
const STEADY_MS = 600_000
/** The longest wait after one fell, in a few doublings. A whole film still has
 * room for a network that got better for good, and nobody sees the picture
 * change more than about twice an hour. */
const LONGEST_MS = 3 * STEADY_MS
/** How long the first return to what she picked that fell makes the next one
 * wait. Each that falls doubles it, up to ten minutes (#6253). */
const HERS_MS = 60_000

/** How many upgrades begin beside the same file. With the wait that doubles,
 * they cover the first five minutes: a link that fails for longer is no
 * passing trouble. */
const RISES = 6

/** How many times a play opens the same file beside the film on a network that
 * she pays for. */
const METERED_OPENS = 2

/** What a play knows of its slow files. */
export class SlowFiles {
  readonly watch: SlowFileWatch

  constructor(constrained?: boolean) {
    this.watch = new SlowFileWatch(constrained ?? constrainedDevice())
  }
  /** Those that only arrived too slowly: she may still ask for them. */
  readonly files = new Set<string>()
  /** The one none could take the place of. */
  private kept?: KeptFile
  private check?: AbortController
  private previous?: number
  private delay = 0
  private retryAt = 0
  /** Last unsuccessful upgrade candidate per height, across recovery windows. */
  readonly lastTrial = new Map<number, string>()
  private attemptedHeight = 0
  private afterFailure = 0
  /** The upgrades tried beside the file `from`: how many, and the files that
   * nothing could prove. It starts again with what may change the answer:
   * another file in play, a pick of hers, another title, or a network that did
   * not allow it. */
  private rises = { from: '', tries: 0, unproved: new Set<string>() }
  /** The searches that ended with nothing in the film's place: how many, and
   * until when the next one waits. */
  private idle = { times: 0, until: 0 }
  /** How many times each file was opened beside the film. */
  private readonly opened = new Map<string, number>()
  /** Those whose link expired as they waited, and may have another. */
  private readonly renewed = new Set<string>()
  /** The last look at the film. */
  private film?: FilmLook
  /** The last return to a higher quality, until it lasted or fell. */
  private risen?: { at: number; height?: number; hers?: string }

  /** One that fell counts as a failed trial, and as more than one: she saw
   * both changes. */
  private settle(now: number, fell: boolean) {
    const { risen } = this
    if (!risen) return
    if (now - risen.at >= STEADY_MS) this.delay = 0
    else if (!fell) return
    else {
      this.delay = risen.hers
        ? Math.min(STEADY_MS, Math.max(HERS_MS, this.delay * 2))
        : Math.min(LONGEST_MS, Math.max(STEADY_MS, this.delay * 2))
      this.retryAt = now + this.delay
    }
    this.risen = undefined
  }

  /** `to`: the quality that she picked and the film left. Nothing else is gone
   * back to, and it may be the one in play. `higher`: each step toward it. */
  restore(
    now: number,
    film: FilmLook,
    automatic: boolean,
    height?: number,
    eligible?: readonly SourceDetail[],
    to?: number | 'higher',
  ) {
    const fell = height && height < (this.risen?.height ?? 0)
    // A film that stopped went down by the search, which says nothing here.
    this.settle(now, Boolean(fell || (to && this.risen?.hers)))
    const network =
      automatic && comparisonsAllowed() ? browserNetwork() : undefined
    const room = this.watch.headroom(now, film, network, to !== undefined)
    if (!room || now < this.retryAt) return
    if (!height || !eligible) return this.previous
    const higher = eligible
      .map((file) => file.resolution ?? 0)
      .filter((value) =>
        typeof to === 'number' ? value === to : value > height,
      )
    if (!higher.length) return
    // Rotate after an unsuccessful trial, including a slow or unsynchronized
    // file. Wrapping keeps temporary failures eligible for another attempt.
    const remaining = higher.filter((value) => value > this.afterFailure)
    this.attemptedHeight = Math.min(...(remaining.length ? remaining : higher))
    return this.attemptedHeight
  }

  private risesFrom(from = '') {
    if (this.rises.from !== from)
      this.rises = { from, tries: 0, unproved: new Set() }
    return this.rises
  }

  /** Whether another upgrade may begin beside `from`. */
  mayRise(from?: string) {
    return this.risesFrom(from).tries < RISES
  }

  mayProve(from: string | undefined, file: string) {
    return !this.risesFrom(from).unproved.has(file)
  }

  rising(from?: string) {
    this.risesFrom(from).tries++
  }

  unproved(from: string | undefined, file: string) {
    this.risesFrom(from).unproved.add(file)
  }

  forgetRises() {
    this.rises = { from: '', tries: 0, unproved: new Set() }
  }

  /** A search ended and the film goes on: each time the next one begins later. */
  searched(now: number) {
    const { times } = this.idle
    const delay = Math.min(LONGEST_MS, 2 * WINDOW_MS * 2 ** times)
    this.idle = { times: times + 1, until: now + delay }
  }

  /** Whether the next search waits. Never for a film about to run out: another
   * has to be there by then. */
  waits(now: number, film: FilmLook) {
    return now < this.idle.until && !this.runsOut(film)
  }

  private runsOut({ held, speed }: FilmLook) {
    const loses = Math.max(0, speed - this.watch.rate)
    return held <= loses * READY_MS
  }

  sees(film: FilmLook) {
    this.film = film
  }

  opens(file: string) {
    this.opened.set(file, (this.opened.get(file) ?? 0) + 1)
  }

  /** She paused or jumped as `file` opened, which says nothing of it: that one
   * does not count. */
  interrupts(file: string) {
    this.opened.set(file, Math.max(0, (this.opened.get(file) ?? 0) - 1))
  }

  /** On a network she pays for, a file opened twice in a play did not help, and
   * opens no more: unless no other is left for a film about to run out. */
  openable<F extends SourceDetail>(files: F[]) {
    if (!isMetered()) return files
    const left = files.filter(
      ({ fileId = '' }) => (this.opened.get(fileId) ?? 0) < METERED_OPENS,
    )
    const needs = !left.length && this.film && this.runsOut(this.film)
    return needs ? files : left
  }

  /** The link of a file that waited expired. Whether another is asked for:
   * once, after the files that did not lose theirs. */
  renews(file: string) {
    if (this.renewed.has(file)) return false
    this.renewed.add(file)
    return true
  }

  isRenewed(file?: string) {
    return this.renewed.has(file ?? '')
  }

  restoreFailed(now: number, exhausted = this.attemptedHeight) {
    this.afterFailure = exhausted
    this.delay = Math.min(
      Math.max(STEADY_MS, this.delay),
      this.delay ? this.delay * 2 : ENOUGH_MS,
    )
    this.retryAt = now + WINDOW_MS * 2 + this.delay
    this.watch.again()
  }

  /** The return took over. What failed before still counts until it lasts.
   * `hers`: to the file that she picked. */
  restored(
    file?: string,
    height?: number,
    now = performance.now(),
    hers = false,
  ) {
    this.lastTrial.clear()
    this.attemptedHeight = this.afterFailure = 0
    this.risen = { at: now, height, hers: hers ? file : undefined }
    this.kept = undefined
    if (file) this.files.delete(file)
    this.lowered = undefined
    this.previous = undefined
  }

  picked() {
    this.lastTrial.clear()
    this.attemptedHeight = this.afterFailure = 0
    this.forgetRises()
    // What she picks next says nothing of the return.
    this.risen = undefined
    this.kept = undefined
    this.previous = undefined
    this.watch.again()
  }

  /** The quality a slow file took the play down to. */
  lowered?: number

  /** Another title begins. */
  clear() {
    this.cancelCheck()
    this.check = undefined
    this.previous = undefined
    this.lastTrial.clear()
    this.attemptedHeight = this.afterFailure = 0
    this.delay = this.retryAt = 0
    this.forgetRises()
    this.idle = { times: 0, until: 0 }
    this.opened.clear()
    this.renewed.clear()
    this.film = undefined
    this.risen = undefined
    this.watch.clear()
    this.files.clear()
    this.kept = undefined
    this.lowered = undefined
  }

  get canChange() {
    return !this.kept
  }

  mayLeave({ fileId, sourceDetails = [] }: Playing) {
    return fileId !== undefined && !this.kept?.stays(fileId, sourceDetails)
  }

  /** No other took the place of the film's file. */
  keeps({ fileId, sourceDetails = [] }: Playing) {
    if (fileId) this.kept = new KeptFile(fileId, sourceDetails)
  }

  /** The film filled again: the network that none kept up on is gone. */
  recovers() {
    this.kept = undefined
  }

  cancelCheck() {
    this.check?.abort()
  }

  /** One list-only check per play (#5588). Only the next silent trial can
   * prove a file plays. Keep the ranks of the active list and ignore new IDs. */
  async recheck(
    { fileId, sourceDetails = [] }: Playing,
    preparing: Set<string>,
    read: (
      cancel: AbortController,
    ) => Promise<
      { sources: number[]; sourceDetails?: SourceDetail[] } | undefined
    >,
  ) {
    if (this.check) return
    const waiting = new Set<string>()
    for (const d of sourceDetails) {
      if (
        d.fileId &&
        d.fileId !== fileId &&
        (d.toFetch || preparing.has(d.fileId))
      )
        waiting.add(d.fileId)
    }
    if (!waiting.size) return
    const check = new AbortController()
    this.check = check
    const fresh = await read(check)
    if (check.signal.aborted || !fresh) return
    const ready = new Map<string, SourceDetail>()
    for (const d of fresh.sourceDetails ?? []) {
      if (
        d.fileId &&
        waiting.has(d.fileId) &&
        !d.toFetch &&
        fresh.sources.includes(d.next)
      )
        ready.set(d.fileId, d)
    }
    if (!ready.size) return
    this.kept = undefined
    return sourceDetails.map((old) => {
      if (!old.fileId) return old
      const updated = ready.get(old.fileId)
      if (!updated) return old
      preparing.delete(old.fileId)
      return { ...updated, next: old.next }
    })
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
  left(
    file: string | undefined,
    lower?: number,
    previous?: number,
    now = performance.now(),
  ) {
    const hers = file !== undefined && this.risen?.hers === file
    this.settle(now, lower !== undefined || hers)
    if (file) this.files.add(file)
    this.previous = lower ? previous : undefined
    if (lower !== undefined) this.lowered = lower
  }
}

/** A decoder or network error after the preview had a picture. */
export class PreviewError extends Error {
  /** `rested`: it was ready, and waited for the film to need it. */
  constructor(
    readonly code: number,
    private readonly rested = false,
  ) {
    super()
  }
  /** What had its picture and then waited lost its link, whether the browser
   * calls it the network or a source that it cannot open. */
  get isExpired() {
    return this.rested && (this.code === 2 || this.code === 4)
  }
}

export class TooSlow extends Error {}
/** The file took too long to show a picture. */
export class TooLate extends Error {}
/** The file is not as long as the film. */
export class WrongLength extends Error {}
/** What the file was heard to speak is not what the film is heard in: another
 * language, a commentary or an audio description. */
export class WrongVoice extends Error {}

/** A file that gets ready: `opened` once it has a picture. */
type Trial<F, S> = {
  file: F
  stop: AbortController
  /** When its turn began, and when its link came and it began to open. */
  began: number
  opens: number
  alignment?: ReturnType<typeof alignedPlayback>
  /** Whether its sound was off before a comparison turned it off. */
  muted?: boolean
  pace: CandidatePace
  opened?: S
  element?: HTMLVideoElement
  /** Where it began to read, in ms. */
  from: number
  /** It holds too little from where the film is. */
  lacks?: boolean
  /** The reserve: ready, with nothing to prove the same scene, silent and
   * paused until the film really stops. One rule says when it goes: for what it
   * is (it broke, speaks otherwise, is another film, or brings nothing when the
   * film needs it), or because another file takes its place. A film that
   * recovers, a pause, a jump or another network only has it read no more. */
  standby?: {
    /** It was compared, and would prove no more another time. */
    compared: boolean
    /** Up to where it reads, in ms; none while it rests and leaves the network
     * to the film. */
    goal?: number
    /** The film arrives well: nothing is compared nor read. */
    parked?: boolean
    /** What the film held when this one was last seen to still bring something. */
    seen?: number
    /** The link of another was asked for, in case this one is lost. */
    spare?: boolean
  }
  /** Up to where it holds, in ms, and when that last grew or could not have. */
  until: number
  since: number
}

export type SlowChangeOf<F extends SourceDetail, S> = {
  /** The film's length by the catalogue ("1h46"), for when its file does not
   * say its own. */
  length?: string | null
  /** The episode's own, in minutes (#5929). */
  runtime?: number | null
  /** The quality of the film, and the language another file has to have. */
  restoring?: boolean
  /** It goes back to what she picked. */
  hers?: boolean
  /** The film in play is what she picked. */
  picked?: boolean
  lastTrial?: Map<number, string>
  height?: number
  voice?: string
  /** Those that may still take its place, best first. */
  files: () => readonly F[]
  /** Asks for the link of `file` and opens nothing: `open` goes on with it. The
   * answer comes with the link. `early`: another file has its turn meanwhile
   * (#5304). */
  ask: (file: F, signal: AbortSignal, early: boolean) => Promise<unknown>
  /** Opens `file` beside the film: `placed` hears its element once it is at
   * the film's place, and the answer comes with its picture. */
  open: (
    file: F,
    signal: AbortSignal,
    placed: (element: HTMLVideoElement) => void,
  ) => Promise<S>
  /** `file` does not take the place. False when no other would open. `early`:
   * its link did not come while another file has the turn (#5304). */
  failed: (file: F, error: unknown, early: boolean) => boolean
  /** Recheck the prepared stream immediately before either transfer. */
  refused: (opened: S, video: HTMLVideoElement) => Error | undefined
  /** What to compare before a change with the film in play. `unprovable`: the
   * film in play cannot be compared with any file, so a ready one waits for the
   * actual stop. None when `opened` itself may not take its place. */
  alignment?: (
    opened: S,
    video: HTMLVideoElement,
  ) => Alignment | 'unprovable' | undefined
  /** An upgrade to `file` cannot be proved beside the film in play: no more of
   * it while both are the same. */
  unproved?: (file: F) => void
  /** Dry observations in a row with lost playback time can trigger normal recovery:
   * it takes the ready file by `lose`. */
  stalled?: () => void
  won: (opened: S, began: number) => void
  /** None of these exhausts the list. `recovered`: the ready file was lost while
   * the film arrives well, and no other is needed for now. */
  interrupted?: (reason: 'network' | 'alignment' | 'recovered') => void
  /** None keeps up: the film stays on its file. */
  over: () => void
}

/** The link of a file, `asked` for at that time. */
type Link<F> = {
  file: F
  stop: AbortController
  asked: number
  came: boolean
  /** Why it did not come. */
  broke?: { error: unknown }
}

/** A place this far behind the film is brought to it. */
const BEHIND_MS = 4000
/** A film that moved this much more than it plays was moved by her. */
const JUMPS_MS = 2000
/** A player that stops may keep its last frames: with less than this ahead, one
 * that stands has nothing left to play. */
const DRY_MS = 250

export class SlowChange<F extends SourceDetail, S> {
  private readonly of: SlowChangeOf<F, S>
  private readonly first: FilmFirst
  private readonly time: FilmTime
  private trial?: Trial<F, S>
  /** Those asked for whose file did not have its trial. */
  private links: Link<F>[] = []
  /** The one of the quality asked for while another file is on trial. */
  private ahead?: Link<F>
  /** How many of the quality below were asked for before its turn. */
  private askedBelow = 0
  /** How many files of the quality did not take the place. */
  private tried = 0
  /** The quality below, once it has its turn: no other comes after it. */
  private down?: number
  private readonly mismatches = new Set<string | undefined>()
  /** A pending peer may still win. Expired links only return in a new comparison. */
  private readonly expired = new Set<string | undefined>()
  /** The provider or the account failed: nothing more is asked for. */
  private refused = false
  /** Since when no file is on trial; none as the next look begins a turn. */
  private waits?: number
  private began: number
  private done = false
  /** The last look: when it was, and at what. */
  private now: number
  private film?: FilmLook
  /** Whether it had nothing to play then, and the film lost since it has. */
  private wasDry = false
  private lost = 0
  /** The reserve was lost, and another is to take its place. */
  private replaces = false
  /** When she last jumped. */
  private jumped = -Infinity
  private readonly comparison = new FilmPace(WINDOW_MS)
  private readonly disconnect?: () => void

  /** `rate`: the film's pace alone. */
  constructor(of: SlowChangeOf<F, S>, rate: number, now: number) {
    this.of = of
    this.first = new FilmFirst(rate)
    this.time = new FilmTime(rate)
    this.began = this.now = now
    this.disconnect = watchConnection(() => this.onOtherNetwork())
  }

  /** What was measured was of the network before. That says nothing of the
   * files: the ready one and the search go on, and only what the new network
   * does not allow ends, a comparison or an upgrade. */
  private onOtherNetwork() {
    if (this.mayNotRise) return this.end('network')
    this.comparison.clear()
    const { trial } = this
    if (trial?.element && trial.alignment && !comparisonsAllowed())
      this.keep(trial, trial.element, false)
  }

  private get mayNotRise() {
    return this.of.restoring && !comparisonsAllowed()
  }

  /** A file is ready for when the film stops, or the next one is looked for as
   * that one was lost. */
  get holds() {
    return !this.done && (this.replaces || Boolean(this.trial?.standby))
  }

  /** It is there, and the film does without it. */
  get parked() {
    return Boolean(this.trial?.standby?.parked)
  }

  /** The file that opens, and is not ready yet. */
  get opening() {
    return this.holds ? undefined : this.trial?.file
  }

  private finish() {
    this.done = true
    this.disconnect?.()
  }

  cancel() {
    this.finish()
    this.trial?.stop.abort()
    this.trial = undefined
    this.dropLinks()
  }

  private dropLinks(which: (link: Link<F>) => boolean = () => true) {
    const left = this.links.filter(which)
    this.links = this.links.filter((link) => !left.includes(link))
    if (this.ahead && left.includes(this.ahead)) this.ahead = undefined
    for (const { stop } of left) stop.abort()
  }

  /** The film is gone, and the change with it (#4998). What was getting ready
   * is for whoever looks for the next file: with its picture there already, or
   * still on its way. `length` is the film's, in ms. */
  lose(position: number) {
    const { trial, film } = this
    const length = film?.left === undefined ? undefined : film.at + film.left
    const other =
      trial?.element && film ? this.isOther(trial.element, film) : false
    if (this.of.restoring || this.done || !trial || other) {
      this.cancel()
      return { length, another: other ? trial?.file : undefined }
    }
    if (trial.opened) {
      const error = trial.element
        ? trial.standby
          ? this.comesTo(trial, trial.element, position)
          : this.refusal(trial, trial.element, position)
        : new TooLate()
      if (error) {
        this.cancel()
        this.of.failed(trial.file, error, false)
        return { length, discarded: trial.file }
      }
      if (trial.alignment) this.silence(trial, trial.element!, position)
    }
    this.finish()
    this.trial = undefined
    this.dropLinks()
    // One with its picture stays open: it is what plays next.
    if (!trial.opened) trial.stop.abort()
    else if (trial.element) {
      if (this.first.waits || trial.standby) holdReading(trial.element, false)
      if (trial.muted !== undefined) trial.element.muted = trial.muted
    }
    return {
      length,
      file: trial.file,
      opened: trial.opened,
      began: trial.began,
    }
  }

  /** The reserve is brought to where the film is lost: it may hold another part
   * of it. Only what it is refuses it. */
  private comesTo(
    trial: Trial<F, S>,
    video: HTMLVideoElement,
    position: number,
  ) {
    const error = this.broke(trial) ?? this.of.refused(trial.opened!, video)
    if (error) return error
    if (this.now - trial.since >= ENOUGH_MS && trial.standby?.goal)
      return new TooLate()
    if (video.currentTime * 1000 > position || heldTo(video) <= position)
      video.currentTime = position / 1000
    return undefined
  }

  /** What was seen before she jumped, or before a long silence, says nothing of
   * how the film arrives now. */
  private follows(now: number, film: FilmLook) {
    if (!this.film) return
    const passed = now - this.now
    const moved = film.at - this.film.at
    const jumped = moved < -DRY_MS || moved > passed * film.speed + JUMPS_MS
    if (!jumped && passed <= WINDOW_MS / 2) return
    if (jumped) this.jumped = now
    this.comparison.clear()
    this.time.again()
    this.first.again()
    this.lost = 0
    this.wasDry = false
    if (this.trial) this.trial.since = now
  }

  /** A film that holds all it may loses a little while its reading rests. */
  private isFull({ held, speed }: FilmLook) {
    return Boolean(this.of.hers) && held >= PLENTY_MS * speed
  }

  /** Each look at the film, which may `stand` still. `paused`: by her, and only
   * the ready file is looked at. */
  look(now: number, film: FilmLook, stands: boolean, paused = false) {
    if (this.done) return
    this.follows(now, film)
    if (this.mayNotRise) return this.end('network')
    if (
      this.of.restoring &&
      (stands ||
        now - this.now > WINDOW_MS / 2 ||
        film.held < READY_MS * film.speed ||
        (this.film && film.held < this.film.held && !this.isFull(film)))
    )
      return this.end()
    this.comparison.look(now, film.at + film.held)
    if (this.of.restoring) {
      if (!this.comparison.surplus(now, film.speed))
        this.dropLinks((link) => link === this.ahead)
    }
    const dry = stands && film.held < DRY_MS
    // An empty range alone can be transient. Require the clock to have lost
    // at least half a normal observation interval while dry: at once, or a
    // little at each look when the film still trickles in.
    if (dry && this.wasDry && this.film)
      this.lost += (now - this.now) * film.speed - (film.at - this.film.at)
    else this.lost = 0
    this.wasDry = dry
    const stalled = dry && this.lost >= 250 * film.speed
    this.now = now
    this.film = film
    this.first.look(
      now,
      film.at,
      film.held,
      stands,
      this.trial && this.mayRead(this.trial),
    )
    this.time.look(now, film, stands)
    const { trial } = this
    if (!trial?.standby && now - this.began >= LIMIT_MS) return this.goDown()
    if (!trial) return this.waits === undefined ? this.tryNext() : this.wait()
    const broke = this.broke(trial)
    if (broke) return this.passOver(trial, broke)
    if (trial.element && this.isOther(trial.element, film))
      return this.passOver(trial, new WrongLength())
    if (
      trial.element &&
      (trial.standby ||
        trial.alignment ||
        this.keepsUp(now, trial, trial.element, film))
    ) {
      // With nothing of the film to compare, a ready one waits to know whether
      // it stopped.
      if (dry && this.of.alignment && !trial.standby)
        this.keep(trial, trial.element, false)
      if (trial.standby)
        return this.standBy(trial, trial.element, trial.standby, {
          film,
          dry,
          stalled,
          paused,
        })
      return this.promoteTrial(trial, trial.element, film.at)
    }
    if (stalled && trial.element && this.helps(trial, trial.element, film)) {
      this.keep(trial, trial.element, false)
      return this.of.stalled?.()
    }
    if (trial.pace.keeps === false) this.passOver(trial, new TooSlow())
    else if (
      (!trial.opened || trial.lacks) &&
      now - (trial.lacks ? trial.since : trial.opens) >= this.limit(trial)
    )
      this.passOver(trial, new TooLate())
    else if (this.givesWay(now, trial)) this.goDown()
    else this.askNext(now, trial)
  }

  /** What she picked stopped, and a smaller file is there. Measured with both
   * reading, it may look too slow: alone it brings more of the film. */
  private helps(trial: Trial<F, S>, video: HTMLVideoElement, { at }: FilmLook) {
    const { picked, height = 0 } = this.of
    const { resolution } = trial.file
    return Boolean(
      picked &&
      trial.opened &&
      resolution &&
      resolution < height &&
      !this.refusal(trial, video, at),
    )
  }

  /** Whether it reads on beside a film with little held: held back, one with no
   * verdict gets none, and one that arrives well but holds too little from where
   * the film is never has enough (#5886). */
  private mayRead({ pace, lacks, standby }: Trial<F, S>) {
    // It reads only for a film that is about to need it.
    if (standby) return standby.goal !== undefined
    return pace.needsProof || (Boolean(lacks) && pace.fast)
  }

  /** How long a file has to open: less for one whose host is silent, when the
   * link of another waits (#5304). */
  private limit({ pace }: Trial<F, S>) {
    const other = pace.silent && this.line.some(({ came }) => came)
    return other ? PICK_SILENT_LIMIT_MS : PICK_FILE_LIMIT_MS
  }

  /** Whether the film stands, or soon will, and the file on trial is no help:
   * one that arrives well is there sooner than any other. */
  private givesWay(now: number, trial: Trial<F, S>) {
    const { time } = this
    if (trial.pace.fast || !this.mayGoDown) return false
    // One of the quality that she picked goes on until the film stops.
    if (this.of.picked && trial.opened) return time.stopped
    const ends = time.stands || !time.lasts(OPENS_MS)
    return time.stopped || (ends && this.fallsBehind(now, trial))
  }

  private fallsBehind(now: number, { opens, pace }: Trial<F, S>) {
    return pace.behind || (pace.silent && now - opens >= WINDOW_MS)
  }

  /** The first file of a quality that was not asked for. */
  private next(height?: number) {
    if (this.refused) return
    const asked = [this.trial, ...this.links].map((each) => each?.file.fileId)
    const files = ofQuality(this.of.files(), height, this.of.voice)
    const last =
      this.of.restoring && height ? this.of.lastTrial?.get(height) : undefined
    const start = last ? files.findIndex((file) => file.fileId === last) + 1 : 0
    const ordered = start
      ? files.slice(start).concat(files.slice(0, start))
      : files
    return ordered.find(
      ({ fileId }) =>
        !asked.includes(fileId) &&
        !this.mismatches.has(fileId) &&
        !this.expired.has(fileId),
    )
  }

  /** The quality that has its turn. */
  private get height() {
    return this.down ?? this.of.height
  }

  /** The next one of the quality that has its turn. */
  private get same() {
    return this.turns > this.line.length ? this.next(this.height) : undefined
  }

  /** The quality that would come next, though all of it is on its way. */
  private get lower() {
    if (this.of.restoring) return
    if (this.down !== undefined) return
    const { links, of } = this
    // One whose ready file went silent, with no other, leaves its turn to the
    // next below.
    const files = this.refused
      ? links.map(({ file }) => file)
      : of.files().filter(({ fileId }) => !this.expired.has(fileId))
    return nextDown(files, of.height, of.voice)
  }

  private get mayGoDown() {
    return this.lower !== undefined
  }

  private ask(file: F, early: boolean) {
    const link: Link<F> = {
      file,
      stop: new AbortController(),
      asked: this.now,
      came: false,
    }
    this.links.push(link)
    void this.of.ask(file, link.stop.signal, early).then(
      () => {
        link.came = true
        this.hears(link)
      },
      (error: unknown) => {
        link.broke = { error }
        this.hears(link)
      },
    )
    return link
  }

  /** What came of a link counts at once when no other file is on trial. One
   * that did not come leaves its place to the next, whoever has the turn
   * (#5304). */
  private hears(link: Link<F>) {
    if (!this.links.includes(link)) return
    if (this.mayNotRise) return this.end('network')
    const turn = this.line.includes(link)
    if (!this.trial && turn) return this.takeTurn()
    if (!link.broke) return
    this.links = this.links.filter((each) => each !== link)
    if (this.ahead === link) this.ahead = undefined
    if (turn && !this.of.restoring) this.tried++
    if (!this.of.failed(link.file, link.broke.error, true)) this.refused = true
    link.stop.abort()
  }

  /** How many more files of the quality may have a turn. */
  private get turns() {
    if (!this.of.restoring) return FILES - this.tried - (this.trial ? 1 : 0)
    if (this.trial || this.tried) return 0
    return this.film && this.comparison.surplus(this.now, this.film.speed)
      ? 2
      : 1
  }

  /** The links that wait for the turn of their quality, which it is now: none
   * once no turn is left. */
  private get line() {
    if (this.turns <= 0) return []
    return this.links.filter(({ file }) => file.resolution === this.height)
  }

  /** One that falls behind, or says nothing, will likely be left: the link of
   * the next one is asked for meanwhile, once. */
  private askNext(now: number, trial: Trial<F, S>) {
    if (this.first.waits || trial.pace.fast) return
    if (!this.time.fits(READY_MS)) this.askBelow()
    if (this.ahead || !this.fallsBehind(now, trial)) return
    // One that came late has the next turn.
    if (this.line.some(({ came }) => came)) return
    const { same } = this
    if (this.mayGoDown && !(same && this.time.fits(trial.pace.left)))
      this.askBelow()
    else if (same) this.ahead = this.ask(same, true)
  }

  /** The links of the quality below, before its turn: with no time for two
   * whole tries they are asked for from the start (#5304). */
  private askBelow() {
    const { lower } = this
    if (lower === undefined) return
    const going = this.links.filter(
      ({ file, came, asked }) =>
        file.resolution === lower && (came || this.now - asked < WINDOW_MS),
    )
    for (let more = BELOW_READY - going.length; more > 0; more--) {
      const file = this.askedBelow < BELOW_ASKED ? this.next(lower) : undefined
      if (file === undefined) return
      this.askedBelow++
      this.ask(file, true)
    }
  }

  /** No link came yet (#5304): one that is silent keeps no other of its quality
   * waiting, and the one below has its turn while the film lasts for it to
   * open. */
  private wait() {
    const { now, time, mayGoDown, line } = this
    const late = line.find(
      ({ asked, came }) => !came && now - asked >= PICK_FILE_LIMIT_MS,
    )
    if (late) return this.passOver(late, new TooLate())
    const silent = now - this.waits! >= WINDOW_MS
    if (mayGoDown && (time.stopped || (silent && !time.lasts(OPENS_MS))))
      return this.goDown()
    if (this.first.waits) return
    // It came while the film read first.
    if (line.some(({ came }) => came)) return this.takeTurn()
    if (!time.fits(READY_MS)) this.askBelow()
    const { same } = this
    if (mayGoDown && (same === undefined || !time.fits())) {
      if (silent) this.askBelow()
    } else if (
      same !== undefined &&
      line.every(({ asked }) => now - asked >= WINDOW_MS)
    ) {
      const next = this.ask(same, true)
      if (this.of.restoring) this.ahead = next
    }
  }

  /** One that cannot play, as the browser said: no use as a reserve either. */
  private broke({ element, alignment, standby }: Trial<F, S>) {
    if (element?.error || alignment?.rejected)
      return new PreviewError(element?.error?.code ?? 0, Boolean(standby))
  }

  private refusal(trial: Trial<F, S>, video: HTMLVideoElement, at: number) {
    const broke = this.broke(trial)
    if (broke) return broke
    if (
      !Number.isFinite(at) ||
      video.ended ||
      video.seeking ||
      video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ||
      (!trial.alignment && video.currentTime * 1000 > at) ||
      heldTo(video) <= at
    )
      return new TooLate()
    return this.of.refused(trial.opened!, video)
  }

  get incompatibleHeight() {
    return this.of.restoring && this.mismatches.size ? this.height : undefined
  }

  private mismatch(trial: Trial<F, S>) {
    this.mismatches.add(trial.file.fileId)
    if (this.of.restoring) this.of.unproved?.(trial.file)
    this.trial = undefined
    trial.stop.abort()
    this.waits = undefined
  }

  /** What this file turned out to be may not take the place, and another may. */
  private ineligible(trial: Trial<F, S>) {
    if (this.of.restoring) return this.end('alignment')
    this.mismatch(trial)
    if (trial.standby) this.searchAgain()
  }

  /** For how long nothing more of the file came, in ms. */
  private still(trial: Trial<F, S>, until: number, rests: boolean) {
    if (until > trial.until || rests) trial.since = this.now
    trial.until = Math.max(trial.until, until)
    return this.now - trial.since
  }

  /** The reserve went silent. That is no failure of the file: whoever looks for
   * the next one may still ask for it. */
  private leave(trial: Trial<F, S>) {
    this.expired.add(trial.file.fileId)
    this.trial = undefined
    this.waits = undefined
    trial.stop.abort()
    this.searchAgain()
    // The film stands, and no other link is there: whoever takes care of a stop
    // takes what is on its way.
    if (this.wasDry && !this.links.some(({ came }) => came)) this.of.stalled?.()
  }

  /** One in the middle of a comparison runs on its own clock, and may be past
   * the film. */
  private silence(trial: Trial<F, S>, video: HTMLVideoElement, at: number) {
    trial.alignment?.stop()
    trial.alignment = undefined
    trial.muted ??= video.muted
    video.muted = true
    if (video.currentTime * 1000 > at) video.currentTime = at / 1000
  }

  /** Nothing proves the scene of the ready file with the film in play, and
   * nothing tells against its voice: whatever the reason, it is what plays if the
   * film stops. `compared`: it would prove no more another time. An upgrade
   * waits for a later comparison. */
  private keep(trial: Trial<F, S>, video: HTMLVideoElement, compared: boolean) {
    if (this.of.restoring) return this.end('alignment')
    this.silence(trial, video, this.film!.at)
    if (trial.standby) trial.standby.compared ||= compared
    else {
      const { at, speed } = this.film!
      // One that may still be compared has to hold more of the same scene.
      const goal = compared ? undefined : at + 2 * ENOUGH_MS * speed
      trial.standby = { compared, goal }
      trial.since = this.now
    }
    this.dropLinks()
  }

  /** Whether the film runs out in less than another takes to be there, as it
   * arrives now. */
  private runsOut({ held, speed }: FilmLook, pace = 0) {
    return held < (speed - Math.min(pace, speed)) * OPENS_MS
  }

  /** The reserve rests until the film is about to run out. It is then brought to
   * where the film ends, and reads a little from there: what it read before
   * that would be of no use. */
  private standBy(
    trial: Trial<F, S>,
    video: HTMLVideoElement,
    standby: NonNullable<Trial<F, S>['standby']>,
    {
      film,
      dry,
      stalled,
      paused,
    }: { film: FilmLook; dry: boolean; stalled: boolean; paused: boolean },
  ) {
    const { at, held, speed } = film
    const { comparison, now } = this
    const whole = comparison.rate(now)
    const pace =
      whole === undefined
        ? undefined
        : Math.min(whole, comparison.rate(now, WINDOW_MS / 2)!)
    if (pace !== undefined)
      standby.parked =
        pace >= speed && (standby.parked || held >= OPENS_MS * speed)
    const needs = dry || this.runsOut(film, pace)
    if (standby.parked) standby.seen = undefined
    // Its host may be gone since it rests. A little of it tells, each time the
    // film holds half of what it did, so few times however long that takes.
    const seen = Math.min(standby.seen ?? Infinity, 2 * ENOUGH_MS * speed)
    const probes = !standby.parked && held < seen / 2
    // The link alone: nothing of it is read beside the two.
    if (needs && !standby.spare) {
      standby.spare = true
      const other = this.next(this.height)
      if (other) this.ask(other, true)
    }
    const ends = at + held
    const until = heldTo(video)
    const still = this.still(
      trial,
      until,
      (standby.goal === undefined || this.first.waits) && !dry,
    )
    // A browser may hold no more than it has. One let go a moment ago takes a
    // while to begin again.
    const full = still >= ENOUGH_MS && readingRests(video)
    if (
      standby.goal !== undefined &&
      (until >= standby.goal || (full && until > at))
    )
      standby.goal = undefined
    // A player that stops may leave its last frames.
    const place = dry ? at : Math.max(at, ends - DRY_MS)
    const ahead = video.currentTime * 1000 > place
    if (needs ? ahead || until < ends + (ENOUGH_MS / 2) * speed : probes) {
      if (standby.goal === undefined) trial.since = now
      standby.seen = held
      standby.goal = ends + (needs ? 1 : 0.5) * ENOUGH_MS * speed
      if (!video.seeking && (ahead || until < place - JUMPS_MS / 2)) {
        video.currentTime = place / 1000
        // To be there is not to bring something.
        trial.until = place
      }
    }
    holdReading(video, standby.goal === undefined || this.first.waits)
    const unfit = this.of.refused(trial.opened!, video)
    if (unfit) return this.passOver(trial, unfit)
    if (this.refusal(trial, video, at)) {
      // Silent for that long, it is of no use to a film that needs it.
      if (
        standby.goal !== undefined &&
        still >= (stalled ? ENOUGH_MS : WINDOW_MS) &&
        until <= ends
      )
        this.leave(trial)
      return
    }
    if (paused) return
    if (stalled) {
      // A film that arrived well has a moment to fill again where she jumped.
      if (standby.parked && now - this.jumped < ENOUGH_MS) return
      if (!this.of.alignment?.(trial.opened!, video))
        return this.ineligible(trial)
      return this.of.stalled?.()
    }
    // What was missing may be there now, as a film that held too little.
    if (!dry && !standby.parked && !standby.compared)
      this.promoteTrial(trial, video, at)
  }

  private promoteTrial(
    trial: Trial<F, S>,
    video: HTMLVideoElement,
    at: number,
  ) {
    if (this.done || this.trial !== trial) return
    const error = this.refusal(trial, video, at)
    if (error) return this.passOver(trial, error)
    if (this.of.alignment) {
      const source = this.of.alignment(trial.opened!, video)
      if (!source) return this.ineligible(trial)
      if (
        source === 'unprovable' ||
        !source.film.requestVideoFrameCallback ||
        source.read.allowed?.(source.film, at) === false
      )
        return this.keep(trial, video, false)
      if (
        !video.requestVideoFrameCallback ||
        source.read.allowed?.(video, at) === false
      ) {
        // One that only holds too little may be compared once it read more.
        const short = heldTo(video) - at < ENOUGH_MS * (this.film?.speed ?? 1)
        const never = !video.requestVideoFrameCallback || !short
        if (never && this.of.restoring) this.of.unproved?.(trial.file)
        return this.keep(trial, video, never)
      }
      if (trial.standby) holdReading(video, false)
      trial.standby = undefined
      trial.muted ??= video.muted
      if (!trial.alignment) {
        trial.alignment = alignedPlayback(
          source,
          video,
          trial.stop.signal,
          () => {
            const film = source.film
            if (
              film.paused ||
              film.seeking ||
              this.trial !== trial ||
              this.done
            )
              return
            const position = film.currentTime * 1000
            if (
              this.of.restoring &&
              (!comparisonsAllowed() ||
                heldTo(film) - position < READY_MS * film.playbackRate)
            )
              return this.end()
            this.promoteTrial(trial, video, position)
          },
        )
      }
      const aligned = trial.alignment.promote(source)
      if (aligned === undefined) return
      if (aligned === 'voice')
        return this.of.restoring
          ? this.mismatch(trial)
          : this.passOver(trial, new WrongVoice())
      if (aligned === 'unproven' && this.of.restoring)
        return this.mismatch(trial)
      if (aligned !== true) return this.keep(trial, video, true)
    }
    this.finish()
    this.dropLinks()
    return this.of.won(trial.opened!, trial.began)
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
    { at, speed, held }: FilmLook,
  ) {
    const { pace, from, opened } = trial
    const { waits } = this.first
    holdReading(element, waits)
    if (element.seeking) {
      pace.sent()
      return false
    }
    const until = heldTo(element)
    this.still(trial, until, waits)
    const ready = element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    const full = ready && !waits && readingRests(element)
    pace.look(now, Math.max(0, until - from), { speed, waits, full }, held)
    if (pace.keeps === false) return false
    const place = element.currentTime * 1000
    const behind = at - place
    const enough = until - at >= ENOUGH_MS
    trial.lacks = !enough
    // A seek would restart the download even while held. One that proved itself
    // still takes over (#5886).
    if (waits) {
      const takes = Boolean(
        opened && ready && pace.keeps && enough && behind <= BEHIND_MS,
      )
      if (takes) holdReading(element, false)
      return takes
    }
    // The film went on: what it may hold is counted from where it reads.
    if (behind > BEHIND_MS || (full && !enough && behind > 1000)) {
      element.currentTime = at / 1000
      trial.from = at
      pace.sent()
      return false
    }
    return Boolean(opened && ready && pace.keeps && (enough || full))
  }

  /** The turn of another file begins. The first of a quality has it whatever is
   * held, unless the film stopped; the others, while it lasts for a whole try. */
  private tryNext() {
    const { tried, time } = this
    if (this.mayGoDown && (tried ? !time.fits() : time.stopped))
      return this.goDown()
    this.waits = this.now
    this.ahead = undefined
    this.takeTurn()
  }

  /** Whoever has its link is on trial; with none asked for, the next one is. */
  private takeTurn() {
    const { line } = this
    const next = line.find(({ came, broke }) => came || broke)
    if (next?.broke) return this.passOver(next, next.broke.error)
    // Nothing opens while the film reads first: the link waits for it.
    if (next && this.first.waits) return
    if (next) return this.open(next)
    if (line.length) return
    const { same } = this
    if (same === undefined) this.goDown()
    else this.ask(same, false)
  }

  private open(link: Link<F>) {
    const { file, stop } = link
    this.links = this.links.filter((each) => each !== link)
    const trial: Trial<F, S> = {
      file,
      stop,
      began: Math.max(link.asked, this.waits!),
      opens: this.now,
      pace: new CandidatePace(this.of.restoring),
      from: 0,
      until: 0,
      since: this.now,
    }
    this.trial = trial
    if (this.of.restoring) this.dropLinks()
    void this.of
      .open(file, stop.signal, (element) => {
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

  /** The next look tries another, or now the one that was asked for. */
  private passOver(left: Trial<F, S> | Link<F>, error: unknown) {
    const reserve = 'pace' in left && left.standby
    this.trial = undefined
    this.rememberTrial(left.file)
    this.links = this.links.filter((each) => each !== left)
    if (!this.of.restoring) this.tried++
    else if (error instanceof TooSlow || error instanceof TooLate) {
      this.expired.add(left.file.fileId)
      if (!this.links.length) this.tried++
    } else this.mismatches.add(left.file.fileId)
    this.waits = undefined
    const goesOn = this.of.failed(left.file, error, false)
    left.stop.abort()
    if (!goesOn) this.end()
    else if (reserve && reserve.parked) this.end('recovered')
    else if (reserve) this.searchAgain()
    else if (this.links.length) this.tryNext()
  }

  /** The reserve is lost, maybe long after it was found: the others have a whole
   * search of their own. */
  private searchAgain() {
    this.replaces = true
    this.down = undefined
    this.tried = this.askedBelow = 0
    this.began = this.now
    this.first.again()
  }

  /** No other of its quality has a turn: the next one down is tried, once. */
  private goDown() {
    this.trial?.stop.abort()
    this.trial = undefined
    const { lower } = this
    if (lower === undefined) return this.end()
    this.dropLinks(({ file }) => file.resolution !== lower)
    this.ahead = undefined
    this.first.again()
    this.down = lower
    this.tried = 0
    this.began = this.now
    this.tryNext()
  }

  private rememberTrial(file: F) {
    if (this.of.restoring && file.resolution && file.fileId)
      this.of.lastTrial?.set(file.resolution, file.fileId)
  }

  private end(reason?: 'network' | 'alignment' | 'recovered') {
    if (this.done) return
    if (reason !== 'network' && this.trial) this.rememberTrial(this.trial.file)
    this.cancel()
    // A later drain has a different alignment window. Upgrades already
    // retry through their own backoff and sustained headroom checks.
    if (this.of.interrupted) {
      if (reason === 'network' || reason === 'recovered')
        return this.of.interrupted(reason)
      if (
        !this.of.restoring &&
        (reason === 'alignment' || this.mismatches.size)
      )
        return this.of.interrupted('alignment')
    }
    this.of.over()
  }
}

import { eligibleChallenger, speaks } from '@filmes/finder/playback-lifecycle'
import { lookAt } from '@filmes/finder/media-reading'
import { recoveryKind } from '@filmes/finder/playback-recovery'
import { switchNotice } from '@filmes/finder/play-labels'
import {
  matchesQuality,
  type RestrictedFiles,
} from '@filmes/finder/player-pick'
import {
  comparisonsAllowed,
  handoffVoice,
  type ReadAlignment,
  PreviewError,
  SlowChange,
  SlowFiles,
  TooLate,
  TooSlow,
  WrongLength,
  WrongVoice,
} from '@filmes/finder/slow-change'
import { languageBase } from '@filmes/finder/language-lists'
import { lostMedia } from '@filmes/finder/quality-proof'
import {
  type FilmLook,
  LIMIT_MS,
  nextDown,
  ofQuality,
  PLENTY_MS,
  WINDOW_MS,
} from '@filmes/finder/slow-file'
import { type SourceDetail, sourceLabel } from '@filmes/finder/source-details'
import { errorCode } from '@filmes/finder/failure-report'
import { sameFile } from './cast-files'
import { passes } from './quality-search'
import {
  type Playing,
  videoFailure,
  videoPlayer,
  type VideoPlayer,
} from './player'
import { type Found, isPassing, type NoSource, type Sources } from './sources'

// A file that arrives slower than it plays gives way to another before the film
// stops (#4998), in the browser of a TV (#5001) and on a Chromecast (#6252). The
// rule and the change are the site's. While the film moves only a copy proved to
// show the same scene takes its place, and one that nothing proves waits, silent,
// for the film to stop. A device with no room for two films gets the link alone.

/** `detail`: the file as the list had it when it was chosen. */
export type SlowReady = {
  detail: SourceDetail
  file: Found
  probe: VideoPlayer
  /** The subtitle put on it, to be compared with the film's. */
  caption?: Caption
}

/** Why the other file did not open, of `TV_REASONS`; none when that was told
 * as its link was asked for. */
class Unopened extends Error {
  constructor(
    readonly reason?: string,
    /** What the server said, when it gave no link. */
    readonly said?: string,
  ) {
    super(reason)
  }

  /** It tells nothing of the file: it is being prepared, or was slow at the
   * provider (#4669). */
  get passing() {
    return this.said !== undefined && passes(this.said)
  }

  /** The provider or the account failed, and would for any other file. */
  get forAll() {
    return ['provider', 'account'].includes(recoveryKind(this.said))
  }
}
/** By the page's own clock, or by what the file said. */
function reasonOf(error: unknown) {
  if (error instanceof PreviewError) return videoFailure(error.code)
  if (error instanceof TooSlow) return 'slow'
  if (error instanceof TooLate) return 'media_stalled'
  if (error instanceof WrongLength) return 'wrong_length'
  if (error instanceof WrongVoice) return 'voice_unavailable'
  return error instanceof Unopened
    ? error.reason
    : errorCode((error as Error).name)
}

/** Whether `error` says nothing for good of the file: it was late, or the
 * connection, the provider or the account failed. */
function isPassingFailure(error: unknown) {
  if (error instanceof TooLate) return true
  if (error instanceof PreviewError) return lostMedia(videoFailure(error.code))
  return (
    error instanceof Unopened &&
    (error.passing ||
      error.forAll ||
      lostMedia(error.reason) ||
      (error.said !== undefined && isPassing(error.said)))
  )
}

type Caption = { url: string; language: string; delay: number }

/** A link that waited this long may have expired: when its file does not open,
 * another is asked for before the file is given up. */
const WAITED_MS = 5000
/** By how much a file left for being slow has to have arrived faster than the one
 * in play to play again, in seconds of film a second. */
const FASTER = 0.1
/** For how long that says how a file arrives. Then the network may be another,
 * and a film that goes on stopping gives the others a new turn, each time after
 * twice the wait and a few times in a play (#6252). */
const MEASURED_MS = 45_000
/** One that never played has no measure to outlive. */
const UNTRIED_MS = 15_000
const TURNS = 6
/** The longest that a file which failed for now waits for another turn. */
const ASIDE_MS = 600_000
/** What a browser says of an address that answers no more. */
const EXPIRED = ['media_error', 'media_error_2']
/** What it says of a picture it has no decoder for. With another film open, that
 * may be the second decoder it does not have. */
const UNDECODED = ['media_decoder', 'media_decoding']

/** The link of a file, asked for before anything opens it. */
class Link {
  private readonly stop = new AbortController()
  private free = false
  private came = Infinity
  /** It is another turn, and may be above the quality the play went down to. */
  retry = false
  readonly found: Promise<Found>
  constructor(
    readonly detail: SourceDetail,
    readonly voice: string,
    ask: (signal: AbortSignal) => Promise<Found>,
    beside?: AbortSignal,
  ) {
    beside?.addEventListener('abort', () => this.free || this.leave(), {
      once: true,
    })
    this.found = ask(this.stop.signal)
    this.found.then(
      () => (this.came = performance.now()),
      // Whoever waits for it hears why it did not come.
      () => undefined,
    )
  }
  get waited() {
    return performance.now() - this.came >= WAITED_MS
  }
  get isThere() {
    return this.came !== Infinity
  }
  /** It goes on without the change it was asked for. */
  outlives() {
    this.free = true
  }
  leave() {
    this.stop.abort()
  }
}

/** The file, or the quality, that she picked. The film leaves it only once it
 * stops, for none above the quality, and goes back to it alone. */
export type Hers = { fileId?: string; quality?: number }

type Of = {
  /** The list of now: a pick of quality on a Chromecast begins another. */
  files: () => Sources
  blocked: RestrictedFiles
  maxResolution: number
  output?: () => number | undefined
  /** What she picked by hand in this title. */
  hers?: () => Hers
  now: () => Playing
  read?: ReadAlignment
  /** The film in play, when it may be compared with another file. */
  comparable?: () => HTMLVideoElement | undefined
  caption?: () => Caption | undefined
  drawnTrack?: () => TextTrack | undefined
  /** Whether the device has room for another `<video>` beside the film. */
  holdsTwo?: () => boolean
  /** Whether a better file may take the place of `film`, which is not one she
   * picked by hand. */
  mayRise?: (film: Found) => boolean
  /** The play left as many slow files as it may for the first ones it met. */
  spent?: () => boolean
  /** An earlier title showed that it does not hold two films. */
  alone?: boolean
  /** The network's speed is known in a moment, and is waited for. */
  measures: (now: number, film: FilmLook) => boolean
  /** `file` starts to open beside the film. */
  opens?: (file: Found) => void
  /** `ready` takes the place of the film; `told`: what she is told of it. */
  takes: (ready: SlowReady, told: string) => void
}

const playingOf = ({ detail, listed }: Found) => ({
  fileId: detail.fileId,
  sourceDetails: listed,
})

function confirmedVoice(detail: SourceDetail, voice: string) {
  return !detail.assumedAudio && speaks(detail.audio, voice)
}

function confirmedLanguage(file: Found) {
  if (file.film) return file.film.voices.language()
  return file.detail.audioEvidence === 'confirmed' ? file.audio : undefined
}

export class SlowSource {
  private readonly _of: Of
  private readonly _slow = new SlowFiles(true)
  private _change:
    | {
        change: SlowChange<SourceDetail, SlowReady>
        film: Found
        voice: string
        /** Another `<video>` is open beside the film. */
        beside?: boolean
      }
    | undefined
  /** The links asked for whose file shows no picture yet, by file (#5304). */
  private readonly _links = new Map<string, Link>()
  /** The link of the file that plays next, with nothing of it read. */
  private _going?: Link
  /** The ones that played and were left only for being slow, each with the voice
   * it was heard in, how fast it arrived last and at best, and when that was. */
  private readonly _slower = new Map<
    string,
    { film: Found; voice: string; rate: number; best: number; at: number }
  >()
  /** How many times each file took the place of a slow one. */
  private readonly _tried = new Map<string, number>()
  /** The best that the film in play arrived, while it does. */
  private _best = 0
  /** The new turns that were given, and whether one that turns out slower may
   * still be undone. `changed`: since when the next one waits; `last`: when the
   * film last changed. */
  private readonly _turns = {
    given: 0,
    changed: performance.now(),
    last: performance.now(),
    undo: true,
  }
  /** The files that did not open, for what they are. */
  private readonly _failed = new Set<string>()
  /** The ones with no turn beside a film until a later time: they were late, or
   * the server or the connection failed. */
  private readonly _aside = new Map<string, { until: number; times: number }>()
  /** The ones with no picture beside the film, before any had one. */
  private readonly _undecoded = new Set<string>()
  /** The file that opens by itself with a link that waited. */
  private _rested?: { file: Found; detail: SourceDetail; voice: string }
  /** Two films were open here at once. */
  private _heldTwo = false
  private readonly _preparing = new Set<string>()
  /** The ones that took the place of a slow one: the list still has them. */
  private readonly _taken = new Set<string>()
  /** The language the film was in as it went down a quality. */
  private _voice: string | undefined
  /** The ones that played here, each with its voice, and the voice of now. */
  private readonly _played = new Map<string, { film: Found; voice: string }>()
  private _heard = ''
  /** When the film last moved, where that was, and when a file last failed for
   * now. */
  private _moved = -Infinity
  private _place = -1
  private _missed = -Infinity
  private readonly _stale = new Set<string>()
  /** With one turn more in the search of now, in order. */
  private _once: SourceDetail[] = []
  /** Found on the way and left for later, in order. */
  private _later: (Found | NoSource)[] = []
  private _above: Found[] = []
  /** This TV may not hold two films at once. */
  private _off: boolean
  private _late?: AbortController

  constructor(of: Of) {
    this._of = of
    this._off = of.alone ?? false
  }

  /** Only one film plays here at a time. */
  get alone() {
    return this._off
  }

  /** A copy may be opened beside the film in play. */
  get holdsTwo() {
    return !this._off && (this._of.holdsTwo?.() ?? true)
  }

  /** Each look at the film. `counts`: it is to play, and nothing she did just
   * now explains the wait. */
  look(video: HTMLVideoElement, film: Found, voice = '', counts = false) {
    const now = performance.now()
    const { position: at, duration, playing } = this._of.now()
    const look = lookAt(video, at, duration)
    const goes = counts && playing
    this._slow.sees(look.film)
    this._heard = voice
    if (at !== this._place) {
      this._moved = now
      this._once = []
    }
    this._place = at
    if (film.detail.fileId)
      this._played.set(film.detail.fileId, { film, voice })
    // It came back by itself, as when the one after it broke.
    if (this._going?.detail.fileId === film.detail.fileId)
      this.takeLink()?.leave()
    if (!goes) this._slow.cancelCheck()
    else if (film.more && !this._late) void this._finishList(film)
    const current = this._change
    if (current) {
      const { change } = current
      // She paused, jumped or turned to another voice: it is looked at anew. A
      // file that is ready stays, but for another voice.
      if (current.voice !== voice) return this.cancel()
      if (!goes && !change.holds)
        return playing ? this.cancel() : this.hold(true)
      change.look(now, look.film, look.stands && playing, !playing)
      if (this._change !== current) return
      // With the film well again, only a better file takes the place of the
      // ready one.
      if (!change.parked) return this._slow.watch.again()
    }
    this._consider(film, voice, now, look, goes)
  }

  /** One continuation of the original discovery, never a periodic search. */
  private async _finishList(film: Found) {
    const cancel = new AbortController()
    this._late = cancel
    const list = await this._of.files().availability?.(cancel)
    if (cancel.signal.aborted) return
    this._late = undefined
    film.more = false
    if (!list?.sourceDetails) return
    const additions = list.sourceDetails.filter(
      (detail) =>
        list.sources.includes(detail.next) &&
        detail.fileId &&
        !film.listed?.some(
          (old) => old.fileId === detail.fileId || old.next === detail.next,
        ),
    )
    if (additions.length) film.listed = [...(film.listed ?? []), ...additions]
  }

  private _consider(
    film: Found,
    voice: string,
    now: number,
    { film: look, reads }: ReturnType<typeof lookAt>,
    goes: boolean,
  ) {
    const measures = this._of.measures(now, look)
    const waits =
      this._change !== undefined ||
      !this._slow.mayLeave(playingOf(film)) ||
      this._slow.waits(now, look)
    if (this._slow.watch.slow(now, look, goes && reads, measures || waits))
      return this.holdsTwo
        ? this._leave(film, voice, now)
        : this._of.spent?.()
          ? undefined
          : this.borrow(film, voice)
    const { rate } = this._slow.watch
    // Before a whole look at it, that is how the one before it arrived.
    if (now - this._turns.last >= WINDOW_MS)
      this._best = Math.max(this._best, rate)
    if (!comparisonsAllowed()) this._slow.forgetRises()
    // A player that holds all it may reads no more.
    const arrives = reads || look.held >= PLENTY_MS * look.speed
    if (goes && arrives && !measures) this._rise(film, voice, now, look)
  }

  /** Back to a better quality, when the film arrives with room for it and the
   * new file can be proved. */
  private _rise(film: Found, voice: string, now: number, look: FilmLook) {
    const { mayRise, comparable, read } = this._of
    if (!this.holdsTwo || !this._goesBack(film, mayRise?.(film))) return
    // One that proves nothing itself opens no other.
    if (!this._slow.mayRise(film.detail.fileId)) return
    const video = comparable?.()
    if (!video || !read || read.allowed?.(video, look.at) === false) return
    const restore = this._slow.restore(
      now,
      look,
      true,
      film.detail.resolution,
      this._upwards(film, voice),
      this._target(film)?.resolution,
    )
    if (!restore) return
    this.cancel()
    this._slow.rising(film.detail.fileId)
    this._leave(film, voice, now, restore)
  }

  private get _hers(): Hers {
    return this._of.hers?.() ?? {}
  }

  private _isPicked({ fileId, resolution }: Partial<SourceDetail>) {
    const hers = this._hers
    return hers.fileId
      ? hers.fileId === fileId
      : hers.quality !== undefined && hers.quality === resolution
  }

  /** What the film left and goes back to, while it may: a file that was refused
   * for good leaves the play to itself. */
  private _target(film: Found): { resolution?: number } | undefined {
    const { fileId, quality } = this._hers
    if (this._isPicked(film.detail)) return undefined
    const file = film.listed?.find((detail) => detail.fileId === fileId)
    if (!fileId || !file || this._isRefused(file))
      return quality ? { resolution: quality } : undefined
    return file
  }

  private _isRefused(file: SourceDetail) {
    return this._failed.has(file.fileId!) || this._of.blocked.excludes(file)
  }

  private _goesBack(film: Found, rises = false) {
    return !this._isPicked(film.detail) && (rises || !!this._target(film))
  }

  /** The files that may take the place of `film` as it moves, for a better
   * picture or to go back to what she picked. */
  private _upwards(film: Found, voice: string) {
    const target = this._target(film)
    const files = this._eligible(film, voice).filter(({ fileId }) =>
      this._slow.mayProve(film.detail.fileId, fileId!),
    )
    if (!target) return files
    const hers = files.filter((detail) => this._isPicked(detail))
    return 'fileId' in target
      ? hers
      : files.filter(({ resolution }) => resolution === target.resolution)
  }

  /** None that plays by itself is above the quality that she picked. */
  private _isOverHers({ resolution = 0 }: Partial<SourceDetail>) {
    const { quality } = this._hers
    return quality !== undefined && resolution > quality
  }

  /** With room for one film only, the link of the next file is all that gets
   * ready: of the same quality once, and then of the one below. */
  borrow(film: Found, voice: string) {
    if (this._going) return
    const first = this._first(film, voice)
    const next = first ?? this._again(film, voice)
    if (next) this._keepsLink(next, voice, !first)
  }

  private _nextAlone(film: Found, voice: string) {
    return this._first(film, voice) ?? this._again(film, voice)
  }

  private _again(film: Found, voice: string) {
    return this._better() ?? this._turn(film, voice)
  }

  /** One that did not play yet, while the play may still leave slow files. */
  private _first(film: Found, voice: string) {
    if (this._of.spent?.()) return undefined
    const { same, below } = this._untried(film, voice)
    return this._slow.files.size ? (below ?? same) : (same ?? below)
  }

  /** The file that was left for the one in play, which arrives slower still. */
  private _better() {
    const { rate } = this._slow.watch
    const now = performance.now()
    const spent = this._of.spent?.()
    if (spent && !this._turns.undo) return undefined
    for (const [fileId, left] of this._slower) {
      const { film, at } = left
      // A network that dropped as it was left says nothing of it.
      const before = spent ? left.best : left.rate
      if (!this._mayReturn(fileId, film)) continue
      if (now - at >= MEASURED_MS) continue
      if (rate > 0 && before > rate + FASTER)
        return { ...film.detail, next: film.detail.next! }
    }
    return undefined
  }

  /** Whether a new turn is all there is for `film`, and it is time for it. */
  givesTurn(film: Found, voice: string) {
    return (
      !this._first(film, voice) &&
      !this._better() &&
      this._turn(film, voice) !== undefined
    )
  }

  private _mayReturn(fileId: string, { detail }: Found) {
    return (
      !this._failed.has(fileId) &&
      detail.next !== undefined &&
      !this._isOverHers(detail)
    )
  }

  /** The film still stops long after the last change, when what was measured
   * says no more: the file that had the fewest turns, and of those the best one.
   * One that never played and is below the quality in play counts one more. */
  private _turn(film: Found, voice: string) {
    const { given, changed } = this._turns
    if (given >= TURNS) return undefined
    const files = new Map<string, SourceDetail>()
    for (const [fileId, left] of this._slower)
      if (
        fileId !== film.detail.fileId &&
        this._mayReturn(fileId, left.film) &&
        speaks([left.voice], voice)
      )
        files.set(fileId, { ...left.film.detail, next: left.film.detail.next! })
    for (const detail of this._eligible(film, voice))
      files.set(detail.fileId!, detail)
    const playing = film.detail.resolution ?? 0
    const turns = ({ fileId, resolution = 0 }: SourceDetail) =>
      this._tried.get(fileId!) ?? Number(resolution < playing)
    const [next] = [...files.values()].sort(
      (a, b) =>
        turns(a) - turns(b) || (b.resolution ?? 0) - (a.resolution ?? 0),
    )
    const first = next && !this._tried.has(next.fileId!)
    const waits = (first ? UNTRIED_MS : MEASURED_MS) * 2 ** given
    return performance.now() - changed >= waits ? next : undefined
  }

  /** Whether one that is known, or has its turn, should play by itself once
   * `film` stands. */
  opensAlone(film: Found, voice: string) {
    if (this._of.spent?.())
      return this.hasLink || this._nextAlone(film, voice) !== undefined
    if (!this.holdsTwo) return true
    return (
      !this._first(film, voice) && this._nextAlone(film, voice) !== undefined
    )
  }

  /** What was too slow beside the film shared the network with it, and may keep
   * up alone. One that played did not. */
  private _wasSlowAlone(detail: SourceDetail) {
    return this._slower.has(detail.fileId!) || this._slow.isHigher(detail)
  }

  private _untried(film: Found, voice: string) {
    const { resolution } = film.detail
    const files = this._eligible(film, voice).filter(
      (detail) => !this._wasSlowAlone(detail),
    )
    const lower = nextDown(files, resolution, voice)
    const [same] = ofQuality(files, resolution, voice)
    const [below] = ofQuality(files, lower, voice)
    return { same, below }
  }

  private _keepsLink(file: SourceDetail, voice: string, retry: boolean) {
    const link = this._link(file, voice)
    link.retry = retry
    this._going = link
    link.found.catch((error: unknown) => {
      // One that was left says nothing of its file, and whoever took it hears.
      if (this._going !== link) return
      this._going = undefined
      this._reject(file, error, false)
    })
  }

  /** The link that waits for the film to stop, for whoever opens the next file. */
  takeLink() {
    const link = this._going
    this._going = undefined
    return link
  }

  /** Whether that link is there. */
  get hasLink() {
    return Boolean(this._going?.isThere)
  }

  /** The film stood too much on a device with room for it alone: the file whose
   * link is there plays next. Gives what she is told of it. */
  followsLink(film: Found, voice: string) {
    const { detail } = this._going!
    const { _turns: turns } = this
    const spent = this._of.spent?.()
    const undoes = this._better()?.fileId === detail.fileId
    if (spent) turns.undo = !undoes
    if (!undoes && (spent || this._slower.has(detail.fileId!))) turns.given++
    const { changed } = turns
    this._measured(film, voice)
    const told = this._leaves(film, detail, voice)
    // The wait for the next turn goes on from the one that is undone.
    if (undoes) turns.changed = changed
    return told
  }

  /** Files that were too slow beside the film may still keep up alone, so a film
   * that stands is left though none took its place as it moved. */
  get canRescue() {
    return !this._change
  }

  refusal(film: Found, file: Found, probe: VideoPlayer, voice: string) {
    const { resolution } = file.detail
    if (
      this._hers.quality &&
      (this._isOverHers(file.detail) ||
        !matchesQuality(resolution, probe.height(resolution)))
    )
      return 'source_changed'
    if (
      !handoffVoice(
        probe.video(),
        voice,
        film.converts.original,
        confirmedLanguage(file),
      )
    )
      return 'voice_unavailable'
    return undefined
  }

  rescued(
    film: Found,
    next: { detail: Partial<SourceDetail> },
    voice: string,
    previous?: number,
  ) {
    const height = next.detail.resolution
    const lower =
      height && height < (film.detail.resolution ?? 0) ? height : undefined
    if (lower) this._voice = voice
    this._slow.left(film.detail.fileId, lower, previous)
    this._measured(film, voice)
    if (next.detail.fileId) this._taken.add(next.detail.fileId)
    this._changed(next.detail)
  }

  private _changed({ fileId }: Partial<SourceDetail>) {
    this._turns.changed = this._turns.last = performance.now()
    this._best = 0
    if (fileId) this._tried.set(fileId, (this._tried.get(fileId) ?? 0) + 1)
  }

  private _measured(film: Found, voice: string) {
    const { fileId } = film.detail
    if (!fileId) return
    const { rate } = this._slow.watch
    const best = Math.max(rate, Math.min(1, this._best))
    this._slower.set(fileId, { film, voice, rate, best, at: performance.now() })
    if (!this._tried.has(fileId)) this._tried.set(fileId, 1)
  }

  /** Another file is on its way beside the film. */
  get changing() {
    return this._change !== undefined
  }

  cancel() {
    this._late?.abort()
    this._late = undefined
    this._slow.watch.again()
    this._slow.cancelCheck()
    const current = this._change
    this._change = undefined
    current?.change.cancel()
  }

  /** What she did may explain the wait. Only a file that is ready stays. `hers`:
   * she paused or jumped, which says nothing of the file that was opening. */
  hold(hers = false) {
    const change = this._change?.change
    if (!change?.holds) {
      const opening = hers && change?.opening?.fileId
      if (opening) this._slow.interrupts(opening)
      return this.cancel()
    }
    this._late?.abort()
    this._late = undefined
    this._slow.cancelCheck()
  }

  /** She picked `fileId`, or a quality: what was seen before says nothing of
   * it. */
  picked(fileId?: string) {
    this._slow.picked()
    this._slow.lowered = undefined
    if (!fileId) return
    this._failed.delete(fileId)
    this._aside.delete(fileId)
    this._slow.files.delete(fileId)
  }

  /** Whether the film goes back from `film` to what she picked in `next`. */
  returns(film: Found | undefined, next: Found) {
    return !!film && !this._isPicked(film.detail) && this._isPicked(next.detail)
  }

  /** What was prepared is for this film no more. */
  end() {
    this.cancel()
    this._going?.leave()
    this._going = undefined
  }

  /** The film broke. `again`: another `<video>` may be why, so none opens beside
   * it from here on and the same file is opened once more: not for a connection
   * that dropped (#4998). Otherwise the file that was ready, if any, plays. */
  broke(film: Found, reason: string, beside = false) {
    const current = this._change
    if ((beside || current?.beside) && !lostMedia(reason)) {
      this.cancel()
      this._off = true
      return 'again' as const
    }
    const ready = current && this._lose(current)
    this.cancel()
    const { fileId } = film.detail
    // One of the list may come again from it, converted. What the file itself
    // did twice it will do again; a connection may drop any number of times.
    const ends = this._aside.has(fileId ?? '') && !lostMedia(reason)
    if (fileId && (ends || this._taken.has(fileId))) this._failed.add(fileId)
    else if (fileId) this._setAside(fileId)
    return ready || undefined
  }

  /** The film is gone. The file with its picture takes its place, and the link
   * of one that had none yet is kept for the next search. */
  private _lose(current: NonNullable<SlowSource['_change']>) {
    const links = [...this._links.values()]
    for (const link of links) link.outlives()
    const { file, opened, another } = current.change.lose(
      this._of.now().position,
    )
    this._change = undefined
    this._links.clear()
    if (another?.fileId) this._failed.add(another.fileId)
    const next = opened
      ? undefined
      : (links.find(({ detail }) => file && detail.fileId === file.fileId) ??
        links.find(({ isThere }) => isThere))
    for (const link of links) if (link !== next) link.leave()
    if (next) {
      this._going?.leave()
      this._going = next
    }
    return opened && this._left(current.film, opened, current.voice)
  }

  private _setAside(fileId: string) {
    const times = this._aside.get(fileId)?.times ?? 0
    const delay = Math.min(ASIDE_MS, LIMIT_MS * 2 ** times)
    const until = performance.now() + delay
    this._aside.set(fileId, { until, times: times + 1 })
  }

  /** `file` did not open beside the film. Only what it is keeps it out for
   * good. */
  private _reject(
    { fileId }: SourceDetail,
    error: unknown,
    restoring: boolean,
  ) {
    const id = fileId!
    this._links.delete(id)
    const reason = reasonOf(error)
    if (error instanceof TooSlow || (restoring && error instanceof TooLate))
      this._slow.files.add(id)
    else if (error instanceof Unopened && error.said === 'preparing')
      this._preparing.add(id)
    else if (error instanceof PreviewError && error.isExpired) {
      if (!this._slow.renews(id)) this._setAside(id)
    } else if (isPassingFailure(error)) this._setAside(id)
    else this._failed.add(id)
    if (UNDECODED.includes(reason ?? '')) this._notDecoded(id)
    if (reason) this._of.files().trouble('source', { reason })
    return !(error instanceof Unopened && error.forAll)
  }

  /** Two different files with no picture, where none ever had one beside the
   * film: it is the device, and each may play by itself. */
  private _notDecoded(fileId: string) {
    if (this._heldTwo) return
    this._undecoded.add(fileId)
    if (this._undecoded.size < 2) return
    this._off = true
    for (const each of this._undecoded) {
      this._failed.delete(each)
      this._setAside(each)
    }
  }

  private _available(detail: SourceDetail) {
    const { fileId, toFetch } = detail
    // Nothing is downloaded beside the film (#4669).
    return (
      fileId !== undefined &&
      !toFetch &&
      !this._failed.has(fileId) &&
      !(performance.now() < (this._aside.get(fileId)?.until ?? 0))
    )
  }

  /** A picture larger than the screen is only for who picked it. */
  private _mayPlay(detail: Found['detail']) {
    const { maxResolution, output } = this._of
    const hers = this._isPicked(detail) ? detail.resolution : undefined
    return (
      !this._isOverHers(detail) &&
      eligibleChallenger(detail, maxResolution, hers, output?.())
    )
  }

  private _eligible(film: Found, voice: string) {
    const { blocked } = this._of
    const files = (film.listed ?? [])
      .filter(
        (detail) =>
          this._available(detail) &&
          !this._preparing.has(detail.fileId!) &&
          !sameFile(film, detail) &&
          !blocked.excludes(detail) &&
          this._mayPlay(detail) &&
          confirmedVoice(detail, voice),
      )
      .sort(
        (a, b) =>
          Number(this._slow.isRenewed(a.fileId)) -
            Number(this._slow.isRenewed(b.fileId)) || a.next - b.next,
      )
    return this._slow.openable(files)
  }

  private _leave(film: Found, voice: string, now: number, restore?: number) {
    const change = new SlowChange<SourceDetail, SlowReady>(
      {
        restoring: !!restore,
        hers: !!restore && !!this._target(film),
        picked: !restore && this._isPicked(film.detail),
        lastTrial: this._slow.lastTrial,
        height: restore ?? film.detail.resolution,
        voice,
        files: () =>
          restore
            ? this._upwards(film, voice).filter(
                ({ resolution }) => resolution === restore,
              )
            : this._eligible(film, voice).filter(
                (detail) => !this._slow.passes(detail),
              ),
        ask: (file, signal) => this._ask(file, voice, signal),
        open: (detail, signal, placed) => {
          this._slow.opens(detail.fileId!)
          mine.beside = true
          signal.addEventListener('abort', () => (mine.beside = false))
          return this._open(detail, voice, signal, placed)
        },
        failed: (file, error) => this._reject(file, error, !!restore),
        alignment: (ready) => this._alignment(film, ready, voice),
        unproved: ({ fileId }) =>
          this._slow.unproved(film.detail.fileId, fileId!),
        refused: ({ detail, file, probe }) => {
          if (
            detail.resolution &&
            probe.height(detail.resolution) !== detail.resolution
          )
            return new Unopened('source_changed')
          const reason = this.refusal(film, file, probe, voice)
          return reason && new Unopened(reason)
        },
        stalled: () => {
          if (this._change !== mine) return
          const ready = this._lose(mine)
          if (ready) this._of.takes(ready.ready, ready.told)
        },
        won: (ready) => {
          this._slow.watch.prepared(performance.now() - now)
          this._change = undefined
          const { told } = this._left(film, ready, voice)
          this._of.takes(ready, told)
        },
        interrupted: (reason) => {
          // It forgets what was seen, so the wait for a recovery comes after.
          this.cancel()
          this._slow.watch.again(reason === 'alignment')
          this._slow.searched(performance.now())
        },
        over: () => {
          this._change = undefined
          if (restore) return this._slow.restoreFailed(performance.now())
          this._kept(film)
        },
      },
      this._slow.watch.rate,
      now,
    )
    const mine: NonNullable<SlowSource['_change']> = { change, film, voice }
    this._change = mine
  }

  /** None took the place of `film`. It stays while the list is the same, unless
   * one of them only failed for now. */
  private _kept(film: Found) {
    const listed = film.listed ?? []
    if (listed.some(({ fileId }) => fileId && this._aside.has(fileId)))
      return this._slow.searched(performance.now())
    this._slow.keeps(playingOf(film))
    const { availability } = this._of.files()
    if (!availability) return
    void this._slow
      .recheck(playingOf(film), this._preparing, availability)
      .then((found) => {
        if (found) film.listed = found
      })
  }

  /** What to compare before `ready` takes the place of a film that moves. */
  private _alignment(film: Found, ready: SlowReady, voice: string) {
    const { file, probe } = ready
    const { comparable, read } = this._of
    if (!this._mayPlay(file.detail)) return undefined
    // What she picked stays until it stops, whatever is proved.
    if (this._isPicked(film.detail) && !this._isPicked(file.detail))
      return 'unprovable' as const
    const current = comparisonsAllowed() ? comparable?.() : undefined
    if (!current || !read || !speaks(film.converts.original, voice))
      return 'unprovable' as const
    if (!this._captioned(ready)) return 'unprovable' as const
    return {
      film: current,
      original: languageBase(voice),
      read,
      continuousAudio: true,
      track: (element: HTMLVideoElement) =>
        element === current ? this._of.drawnTrack?.() : probe.drawnTrack(),
    }
  }

  /** Whether the lines of both can be compared. The subtitle may have changed
   * since `ready` was. */
  private _captioned(ready: SlowReady) {
    const wanted = this._of.caption?.()
    const { caption, probe } = ready
    if (
      wanted?.url !== caption?.url ||
      wanted?.language !== caption?.language ||
      wanted?.delay !== caption?.delay
    ) {
      this._caption(ready, wanted)
      return !wanted
    }
    return !wanted || Boolean(this._of.drawnTrack?.() && probe.drawnTrack())
  }

  /** `film` was left for `ready`, and what she is told of it. */
  private _left(film: Found, ready: SlowReady, voice: string) {
    return { ready, told: this._leaves(film, ready.detail, voice) }
  }

  private _leaves(film: Found, next: SourceDetail, voice: string) {
    const from = film.detail.resolution ?? 0
    const to = next.resolution ?? 0
    const lower = to > 0 && to < from
    const hers = this._isPicked(next) && !this._isPicked(film.detail)
    if (to > from || hers) {
      this._slow.restored(next.fileId, to, performance.now(), hers)
      this._changed(next)
    } else this.rescued(film, { detail: next }, voice, from)
    return switchNotice(
      lower
        ? { kind: 'slow-quality', from, to }
        : {
            kind: 'source',
            label: sourceLabel(next),
            previous: to > from || hers ? undefined : 'slow',
          },
    )
  }

  private _link(file: SourceDetail, voice: string, beside?: AbortSignal) {
    return new Link(
      file,
      voice,
      (signal) => this._found(file, voice, signal),
      beside,
    )
  }

  /** The link of `file`, which waits for whoever opens it. */
  private _ask(file: SourceDetail, voice: string, signal: AbortSignal) {
    const fileId = file.fileId!
    const link = this._link(file, voice, signal)
    this._links.set(fileId, link)
    signal.addEventListener('abort', () => {
      if (this._links.get(fileId) === link) this._links.delete(fileId)
    })
    return link.found
  }

  private _pick(detail: SourceDetail, voice: string, signal: AbortSignal) {
    const cancel = new AbortController()
    signal.addEventListener('abort', () => cancel.abort())
    return this._of.files().pick(detail, voice, cancel)
  }

  private async _found(
    detail: SourceDetail,
    voice: string,
    signal: AbortSignal,
  ) {
    const file = await this._pick(detail, voice, signal)
    if (signal.aborted) throw new Unopened()
    if (typeof file !== 'object') throw new Unopened(undefined, file)
    return file
  }

  /** `detail` with its first picture, in another `<video>`, paused. */
  private async _open(
    detail: SourceDetail,
    voice: string,
    signal: AbortSignal,
    placed: (video: HTMLVideoElement) => void,
  ): Promise<SlowReady> {
    const link = this._links.get(detail.fileId!)!
    const file = await link.found
    if (signal.aborted) throw new Unopened()
    const ready = { detail, file }
    try {
      return await this._show(ready, voice, signal, placed)
    } catch (error) {
      const reason = error instanceof Unopened ? error.reason : undefined
      if (
        signal.aborted ||
        !link.waited ||
        !EXPIRED.includes(reason ?? '') ||
        !this._slow.renews(detail.fileId!)
      )
        throw error
      // The reason it did not open is told if the new link does not either.
      const again = await this._found(detail, voice, signal)
      return this._show({ detail, file: again }, voice, signal, placed)
    } finally {
      if (this._links.get(detail.fileId!) === link)
        this._links.delete(detail.fileId!)
    }
  }

  private async _show(
    { detail, file }: Omit<SlowReady, 'probe'>,
    voice: string,
    signal: AbortSignal,
    placed: (video: HTMLVideoElement) => void,
  ): Promise<SlowReady> {
    const { player: probe, video } = videoPlayer()
    video.muted = true
    const close = () => probe.close()
    signal.addEventListener('abort', close)
    this._of.opens?.(file)
    const opening = probe.open(file.url, this._of.now().position, file.film)
    // After the player's own, which takes it to the film's place.
    video.addEventListener('loadedmetadata', () => placed(video), {
      once: true,
    })
    const reason = await opening
    if (signal.aborted) throw new Unopened()
    if (!reason && this._speaks(file, voice)) {
      this._heldTwo = true
      const ready: SlowReady = { detail, file, probe }
      this._caption(ready, this._of.caption?.())
      return ready
    }
    signal.removeEventListener('abort', close)
    probe.close()
    throw new Unopened(reason ?? 'voice_unavailable')
  }

  /** Puts the film's subtitle on `ready`, only to compare the two. One that does
   * not come leaves the file as ready as it was. */
  private _caption(ready: SlowReady, caption?: Caption) {
    if (!caption) {
      ready.caption = undefined
      return ready.probe.subtitles(undefined, () => undefined)
    }
    if (!comparisonsAllowed()) return
    ready.caption = caption
    ready.probe.subtitles(
      caption.url,
      (ok, reason = 'subtitle_missing') => {
        if (ready.caption !== caption) return
        if (ok) {
          if (caption.delay) ready.probe.delaySubtitles(caption.delay)
        } else this._of.files().trouble('subtitle', { reason })
      },
      false,
      false,
      caption.language,
    )
  }

  private _speaks({ film, audio }: Found, voice: string) {
    const heard = film ? film.voices.language() : audio
    return !heard || speaks([heard], voice)
  }

  private _isOver({ detail: { fileId = '' } }: Found) {
    return this._slow.files.has(fileId) || this._failed.has(fileId)
  }
  /** The next file by itself: none that broke, nor one that was slow unless
   * `slower` and no other is left, nor above the quality the
   * play went down to while another film in her language is left. */
  async next(
    cancel: AbortController,
    slower = true,
  ): Promise<Found | NoSource> {
    const again = await this._onceMore(cancel)
    if (again) return again
    const later = this._later.shift()
    if (later) return this._orSlower(later, cancel, slower)
    const going = await this._goingFile(cancel)
    if (going) return going
    for (;;) {
      const next = await this._of.files().next(cancel)
      if (cancel.signal.aborted) return next
      if (!('error' in next) && this._passes(next)) continue
      if (!this._above.length || this._isHers(next))
        return this._orSlower(next, cancel, slower)
      this._slow.lowered = undefined
      this._later = [...this._above, next]
      this._above = []
      return this._later.shift()!
    }
  }
  private async _orSlower(
    next: Found | NoSource,
    cancel: AbortController,
    slower: boolean,
  ) {
    if (!('error' in next)) return next
    return (
      (await this._onceMore(cancel, this._playedWell())) ??
      (slower ? await this._slowerAgain(cancel) : undefined) ??
      (await this._onceMore(cancel, this._playedWell(true))) ??
      next
    )
  }
  /** The list goes on from its last file, and the film may have played well in
   * one before: it was left to go back to what she picked, or by her. One that
   * comes from here waits for its next turn as one that failed for now does.
   * `over`: those above the quality she picked, when no other is left. */
  private _playedWell(over = false) {
    const files: SourceDetail[] = []
    for (const [fileId, { film, voice }] of this._played) {
      const { next } = film.detail
      if (next === undefined) continue
      const detail = { ...film.detail, next }
      if (
        !this._slower.has(fileId) &&
        !this._slow.files.has(fileId) &&
        this._available(detail) &&
        !this._of.blocked.excludes(detail) &&
        this._isOverHers(detail) === over &&
        speaks([voice], this._heard)
      )
        files.push(detail)
    }
    return files.sort((a, b) => (b.resolution ?? 0) - (a.resolution ?? 0))
  }
  private async _onceMore(cancel: AbortController, files = this._once) {
    this._once = files
    for (;;) {
      const detail = this._once.shift()
      if (!detail) return undefined
      this._setAside(detail.fileId!)
      const voice = this._heard || undefined
      const file = await this._of.files().pick(detail, voice, cancel)
      if (cancel.signal.aborted) return undefined
      if (typeof file === 'object') return file
    }
  }
  /** `file` opened above the quality that she picked, so the network is there:
   * each of `below` has one turn more first, and `file` plays after them. When
   * others failed since the film moved, the network was why. Else one that
   * failed once has it at once, and the rest after their wait. */
  goesBelow(file: Found, below: readonly SourceDetail[]) {
    if (!this._isOverHers(file.detail)) return false
    this._once = below
      .filter(
        (detail) =>
          detail.fileId &&
          !detail.toFetch &&
          !this._isRefused(detail) &&
          !this._isOverHers(detail) &&
          (this._missed > this._moved ||
            this._available(detail) ||
            this._aside.get(detail.fileId)?.times === 1),
      )
      .sort((a, b) => (b.resolution ?? 0) - (a.resolution ?? 0))
    if (!this._once.length) return false
    // By a new link: the one it has may expire meanwhile.
    this._once.push({ ...file.detail, next: file.detail.next! })
    this._played.set(file.detail.fileId!, { film: file, voice: this._heard })
    return true
  }
  /** No other is left: one that plays in bits is better than none, and the last
   * one left goes first, by a new link. */
  private async _slowerAgain(cancel: AbortController) {
    const over = ([, { film }]: [string, { film: Found }]) =>
      Number(this._isOverHers(film.detail))
    for (const [fileId, { film, voice }] of [...this._slower]
      .reverse()
      .sort((a, b) => over(a) - over(b))) {
      this._slower.delete(fileId)
      const { next } = film.detail
      if (this._failed.has(fileId) || next === undefined) continue
      const detail = { ...film.detail, next }
      const again = await this._of.files().pick(detail, voice, cancel)
      if (cancel.signal.aborted) return undefined
      if (typeof again !== 'object') continue
      this._slow.keeps(playingOf(again))
      return again
    }
    return undefined
  }
  /** The file whose link was already asked for. */
  private async _goingFile(cancel: AbortController) {
    const link = this.takeLink()
    if (!link) return undefined
    const { detail } = link
    if (
      (this._slow.isHigher(detail) &&
        !this._slower.delete(detail.fileId!) &&
        !link.retry) ||
      this._failed.has(detail.fileId!) ||
      this._of.blocked.excludes(detail) ||
      this._isOverHers(detail)
    ) {
      link.leave()
      return undefined
    }
    const leave = () => link.leave()
    cancel.signal.addEventListener('abort', leave, { once: true })
    try {
      const { waited, voice } = link
      const file = await link.found
      this._taken.add(detail.fileId!)
      if (waited) this._rested = { file, detail, voice }
      return file
    } catch (error) {
      if (!cancel.signal.aborted) this._reject(detail, error, false)
      return undefined
    } finally {
      cancel.signal.removeEventListener('abort', leave)
    }
  }
  /** `file` did not open by itself. The list still has one that was picked from
   * it, and does not give it again. */
  failed({ detail: { fileId } }: Found, reason = '', waited = 0) {
    this._missed = performance.now()
    if (fileId && waited >= WAITED_MS && EXPIRED.includes(reason))
      this._stale.add(fileId)
    if (fileId && this._taken.has(fileId)) this._failed.add(fileId)
  }
  /** Whether it was so long in opening that its link may be why it did not. */
  isStale(fileId = '') {
    return this._stale.has(fileId)
  }
  /** Whether `file` did not open only because its link waited too long. */
  expired(file: Found, reason?: string) {
    return (
      this._rested?.file === file &&
      EXPIRED.includes(reason ?? '') &&
      !this._slow.isRenewed(file.detail.fileId)
    )
  }
  /** That file by another link, which is asked for once. */
  async renewed({ detail: { fileId } }: Found, cancel: AbortController) {
    const { detail, voice } = this._rested!
    this._rested = undefined
    this._slow.renews(fileId!)
    const again = await this._of.files().pick(detail, voice, cancel)
    return typeof again === 'object' && !cancel.signal.aborted
      ? again
      : undefined
  }
  /** Whether `file` has no turn now. One above the quality waits for later. */
  private _passes(file: Found) {
    if (this._isOver(file)) return true
    if (!this._slow.isHigher(file.detail)) return false
    this._above.push(file)
    return true
  }
  private _isHers(next: Found | NoSource) {
    if ('error' in next) return false
    const { audio = [] } = next.detail
    return !audio.length || speaks(audio, this._voice ?? '')
  }
}

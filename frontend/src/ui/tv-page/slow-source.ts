import { eligibleChallenger, speaks } from '@filmes/finder/playback-lifecycle'
import { lookAt } from '@filmes/finder/media-reading'
import { recoveryKind } from '@filmes/finder/playback-recovery'
import { switchNotice } from '@filmes/finder/play-labels'
import {
  matchesQuality,
  type RestrictedFiles,
} from '@filmes/finder/player-pick'
import {
  handoffVoice,
  type ReadAlignment,
  PreviewError,
  SlowChange,
  SlowFiles,
  TooLate,
  TooSlow,
  WrongLength,
} from '@filmes/finder/slow-change'
import { languageBase } from '@filmes/finder/language-lists'
import { lostMedia } from '@filmes/finder/quality-proof'
import type { FilmLook } from '@filmes/finder/slow-file'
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
import type { Found, NoSource, Sources } from './sources'

// A file that arrives slower than it plays gives way to another before the film
// stops (#4998), in the browser of a TV (#5001). The rule and the change are
// the site's. Both receivers promote only a proven, moving, muted preview.

/** `detail`: the file as the list had it when it was chosen. */
export type SlowReady = {
  detail: SourceDetail
  file: Found
  probe: VideoPlayer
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
  return error instanceof Unopened
    ? error.reason
    : errorCode((error as Error).name)
}

type Caption = { url: string; language: string; delay: number }

type Of = {
  /** The list of now: a pick of quality on a Chromecast begins another. */
  files: () => Sources
  blocked: RestrictedFiles
  maxResolution: number
  output?: () => number | undefined
  fixed?: () => number | undefined
  now: () => Playing
  read?: ReadAlignment
  current?: () => HTMLVideoElement | undefined
  caption?: () => Caption | undefined
  drawnTrack?: () => TextTrack | undefined
  /** The network's speed is known in a moment, and is waited for. */
  measures: (now: number, film: FilmLook) => boolean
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
    | { change: SlowChange<SourceDetail, SlowReady>; voice?: string }
    | undefined
  /** The links asked for that no player opened yet, by file (#5304). */
  private readonly _links = new Map<string, Promise<Found>>()
  /** The files that did not open beside the film. */
  private readonly _failed = new Set<string>()
  /** The ones that only get no other turn beside a film: they broke, or the
   * server may still open them. */
  private readonly _aside = new Set<string>()
  private readonly _preparing = new Set<string>()
  /** The ones that took the place of a slow one: the list still has them. */
  private readonly _taken = new Set<string>()
  /** The language the film was in as it went down a quality. */
  private _voice: string | undefined
  /** Found on the way and left for later, in order. */
  private _later: (Found | NoSource)[] = []
  private _above: Found[] = []
  /** This TV may not hold two films at once. */
  private _off = false
  private _late?: AbortController

  constructor(of: Of) {
    this._of = of
  }

  /** Each look at the film. `counts`: it is to play, and nothing she did just
   * now explains the wait. */
  look(video: HTMLVideoElement, film: Found, voice = '', counts = false) {
    const now = performance.now()
    const { position: at, duration, playing } = this._of.now()
    const look = lookAt(video, at, duration)
    const goes = counts && playing
    if (!goes) this._slow.cancelCheck()
    else if (film.more && !this._late) void this._finishList(film)
    if (!this._change) return this._consider(film, voice, now, look, goes)

    this._slow.watch.again()
    if (!goes || this._change.voice !== voice) return this.cancel()
    this._change.change.look(now, look.film, look.stands)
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
    if (this._isSlow(now, look, film, goes && reads))
      return this._leave(film, voice, now)
    if (!goes || this._off || this._of.fixed?.()) return
    const restore = this._slow.restore(
      now,
      look,
      true,
      film.detail.resolution,
      this._eligible(film, voice),
    )
    if (restore) this._leave(film, voice, now, restore)
  }

  private _isSlow(now: number, look: FilmLook, film: Found, reads: boolean) {
    const mayLeave = !this._off && this._slow.mayLeave(playingOf(film))
    return this._slow.watch.slow(
      now,
      look,
      reads && mayLeave,
      this._of.measures(now, look),
    )
  }

  canRescue(film: Found) {
    return (
      !this._off &&
      !this._change &&
      (film.detail.fileId
        ? this._slow.mayLeave(playingOf(film))
        : this._slow.canChange)
    )
  }

  refusal(film: Found, file: Found, probe: VideoPlayer, voice: string) {
    const fixed = this._of.fixed?.()
    if (
      fixed &&
      (file.detail.resolution !== fixed ||
        !matchesQuality(fixed, probe.height(fixed)))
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

  rescued(film: Found, next: Found, voice: string, previous?: number) {
    const height = next.detail.resolution
    const lower =
      height && height < (film.detail.resolution ?? 0) ? height : undefined
    if (lower) this._voice = voice
    this._slow.left(film.detail.fileId, lower, previous)
    if (next.detail.fileId) this._taken.add(next.detail.fileId)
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
    if (this._change) this._change.change.cancel()
    this._change = undefined
  }

  /** The film broke. Whether another `<video>` may be why, and then none opens
   * beside it again: not for a connection that dropped (#4998). */
  broke(film: Found, reason: string) {
    const again = this._change !== undefined && !lostMedia(reason)
    this.cancel()
    if (again) this._off = true
    else if (film.detail.fileId) {
      const { fileId } = film.detail
      // One of the list may come again from it, converted.
      ;(this._taken.has(fileId) ? this._failed : this._aside).add(fileId)
    }
    return again
  }

  private _available(detail: SourceDetail) {
    const { fileId, toFetch } = detail
    // Nothing is downloaded beside the film (#4669).
    return (
      fileId !== undefined &&
      !toFetch &&
      !this._failed.has(fileId) &&
      !this._aside.has(fileId)
    )
  }

  private _eligible(film: Found, voice: string) {
    const { blocked, maxResolution } = this._of
    const output = this._of.output?.()
    return (film.listed ?? [])
      .filter(
        (detail) =>
          this._available(detail) &&
          !this._preparing.has(detail.fileId!) &&
          !sameFile(film, detail) &&
          !blocked.excludes(detail) &&
          eligibleChallenger(
            detail,
            maxResolution,
            this._of.fixed?.(),
            output,
          ) &&
          confirmedVoice(detail, voice),
      )
      .sort((a, b) => a.next - b.next)
  }

  private _leave(film: Found, voice: string, now: number, restore?: number) {
    const change = new SlowChange<SourceDetail, SlowReady>(
      {
        restoring: !!restore,
        lastTrial: this._slow.lastTrial,
        height: restore ?? film.detail.resolution,
        fixed: !!this._of.fixed?.(),
        voice,
        files: () =>
          this._eligible(film, voice).filter((detail) =>
            restore
              ? detail.resolution === restore
              : !this._slow.passes(detail),
          ),
        ask: (file, signal) => this._ask(file, voice, signal),
        open: (detail, signal, placed) =>
          this._open(detail, voice, signal, placed),
        failed: ({ fileId }, error) => {
          this._links.delete(fileId!)
          if (error instanceof TooSlow || (restore && error instanceof TooLate))
            this._slow.files.add(fileId!)
          else if (error instanceof Unopened && error.said === 'preparing')
            this._preparing.add(fileId!)
          else if (error instanceof Unopened && error.passing)
            this._aside.add(fileId!)
          else this._failed.add(fileId!)
          const reason = reasonOf(error)
          if (reason) this._of.files().trouble('source', { reason })
          return !(error instanceof Unopened && error.forAll)
        },
        alignment: ({ file, probe }) => {
          const current = this._of.current?.()
          const read = this._of.read
          if (
            !current ||
            !read ||
            !speaks(film.converts.original, voice) ||
            !eligibleChallenger(
              file.detail,
              this._of.maxResolution,
              this._of.fixed?.(),
              this._of.output?.(),
            )
          )
            return
          const active = this._of.drawnTrack?.()
          const next = probe.drawnTrack()
          if (this._of.caption?.() && (!active || !next)) return
          return {
            film: current,
            original: languageBase(voice),
            read,
            track: (element: HTMLVideoElement) =>
              element === current
                ? this._of.drawnTrack?.()
                : probe.drawnTrack(),
          }
        },
        refused: ({ detail, file, probe }) => {
          if (
            detail.resolution &&
            probe.height(detail.resolution) !== detail.resolution
          )
            return new Unopened('source_changed')
          const reason = this.refusal(film, file, probe, voice)
          return reason && new Unopened(reason)
        },
        won: (ready) => {
          this._slow.watch.prepared(performance.now() - now)
          this._change = undefined
          this._won(film, ready, voice)
        },
        interrupted: (reason) => {
          this.cancel()
          this._slow.watch.again(reason === 'alignment')
        },
        over: () => {
          this._change = undefined
          if (restore) return this._slow.restoreFailed(performance.now())
          this._slow.keeps(playingOf(film))
          const { availability } = this._of.files()
          if (availability)
            void this._slow
              .recheck(playingOf(film), this._preparing, availability)
              .then((listed) => {
                if (listed) film.listed = listed
              })
        },
      },
      this._slow.watch.rate,
      now,
    )
    this._change = { change, voice }
  }

  private _won(film: Found, ready: SlowReady, voice: string) {
    const from = film.detail.resolution ?? 0
    const to = ready.file.detail.resolution ?? 0
    const lower = to > 0 && to < from
    if (to > from) this._slow.restored(ready.detail.fileId, to)
    else this.rescued(film, ready.file, voice, from)
    this._of.takes(
      ready,
      switchNotice(
        lower
          ? { kind: 'slow-quality', from, to }
          : {
              kind: 'source',
              label: sourceLabel(ready.detail),
              previous: to > from ? undefined : 'slow',
            },
      ),
    )
  }

  /** The link of `file`, which waits for whoever opens it. */
  private _ask(file: SourceDetail, voice: string, signal: AbortSignal) {
    const fileId = file.fileId!
    const found = this._found(file, voice, signal)
    this._links.set(fileId, found)
    signal.addEventListener('abort', () => {
      if (this._links.get(fileId) === found) this._links.delete(fileId)
    })
    return found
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
    const { now } = this._of
    const found = this._links.get(detail.fileId!)!
    this._links.delete(detail.fileId!)
    const file = await found
    if (signal.aborted) throw new Unopened()
    const { player: probe, video } = videoPlayer()
    video.muted = true
    signal.addEventListener('abort', () => probe.close())
    const opening = probe.open(file.url, now().position, file.film)
    // After the player's own, which takes it to the film's place.
    video.addEventListener('loadedmetadata', () => placed(video), {
      once: true,
    })
    const reason = await opening
    if (!reason && !signal.aborted && this._speaks(file, voice)) {
      const caption = this._of.caption?.()
      if (caption) await this._prepareCaption(probe, caption, signal)
      if (!signal.aborted) return { detail, file, probe }
    }
    if (!signal.aborted) probe.close()
    throw new Unopened(reason ?? 'voice_unavailable')
  }
  private _prepareCaption(
    probe: VideoPlayer,
    caption: Caption,
    signal: AbortSignal,
  ) {
    return new Promise<void>((resolve, reject) => {
      let loaded = false
      const stop = () => reject(new Unopened())
      signal.addEventListener('abort', stop, { once: true })
      probe.subtitles(
        caption.url,
        (ok, reason) => {
          signal.removeEventListener('abort', stop)
          if (!ok) {
            if (loaded)
              return this._of
                .files()
                .trouble('subtitle', { reason: reason ?? 'subtitle_missing' })
            return reject(new Unopened(reason ?? 'subtitle_missing'))
          }
          loaded = true
          if (caption.delay) probe.delaySubtitles(caption.delay)
          resolve()
        },
        false,
        false,
        caption.language,
      )
    })
  }
  private _speaks({ film, audio }: Found, voice: string) {
    const heard = film ? film.voices.language() : audio
    return !heard || speaks([heard], voice)
  }

  private _isOver({ detail: { fileId = '' } }: Found) {
    return this._slow.files.has(fileId) || this._failed.has(fileId)
  }
  /** The next file by itself: none that was slow or broke, nor above the quality the
   * play went down to while another film in her language is left. */
  async next(cancel: AbortController): Promise<Found | NoSource> {
    const later = this._later.shift()
    if (later) return later
    for (;;) {
      const next = await this._of.files().next(cancel)
      if (cancel.signal.aborted) return next
      if (!('error' in next) && this._passes(next)) continue
      if (!this._above.length || this._isHers(next)) return next
      this._slow.lowered = undefined
      this._later = [...this._above, next]
      this._above = []
      return this._later.shift()!
    }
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

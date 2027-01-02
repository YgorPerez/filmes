// What plays a file on the page of a TV (#4025): the browser's own `<video>`.
// The viewing knows only this interface, so that the Cast receiver can bring
// its own (#4029).

import { pictureHeight } from '@filmes/finder/player-pick'
import {
  movesByItself,
  watchFirstMotion,
} from '@filmes/finder/playback-start-watch'
import {
  applyDelay,
  betweenLines,
  cuesAt,
  isDialogue,
  watchDialogue,
} from '@filmes/finder/subtitle-delay'

/** In ms. */
export type Playing = {
  playing: boolean
  position: number
  duration: number
  buffering: boolean
}
export type PlayerEvent = 'seeked' | 'changed' | 'ended' | { failed: string }
/** A film that the page itself feeds to the `<video>` (#4026). */
export type Film = {
  /** From `at`, in ms. `lost`: it gives nothing more, for that `media_`
   * reason. */
  start: (
    video: HTMLVideoElement,
    at: number,
    lost: (reason: string) => void,
  ) => void
  stop: () => void
}
export type Player = {
  /** Shows the first picture from `at`, or says why it cannot, as a
   * `media_` reason. With a `film`, it plays that and no address. */
  open: (
    url: string,
    at: number,
    film?: Film,
    limit?: number,
  ) => Promise<string | undefined>
  /** The browser can distinguish a prepared file from a moving picture. */
  confirm?: (outcome: (reason?: string) => void) => void
  /** The `<video>` on now, for whoever looks at how the film arrives. */
  video?: () => HTMLVideoElement
  /** The hidden TextTrack the page actually draws. */
  drawnTrack?: () => TextTrack | undefined
  preparingTrack?: () => boolean
  /** Adopt a prepared file without loading it again. */
  promote?: (prepared: VideoPlayer) => void
  /** False when the browser wants a key of the TV before any sound. */
  play: () => Promise<boolean | 'media_error'>
  pause: () => void
  seek: (position: number) => void
  /** The quality of the picture on now, 0 with none: `label`, the one its
   * file is named by, when the picture fits it, or else its own. */
  height: (label?: number) => number
  now: () => Playing
  /** None takes the ones on away. */
  subtitles: (
    url: string | undefined,
    applied: (ok: boolean, reason?: string) => void,
    watch?: boolean,
    /** Take the place of the ones on only once no line of theirs shows. */
    between?: boolean,
    language?: string,
  ) => void
  delaySubtitles: (ms: number) => void
  /** Whoever plays now hears it. */
  heard: (event: PlayerEvent) => void
  /** Whoever measures the start hears which element shows the film (#4326). */
  watched?: (video: HTMLVideoElement) => void
  close: () => void
}

/** A paused direct copy shares the converter's first-picture deadline. */
export const FIRST_MS = 20_000
const OPENS_MS = 45_000
const STALLS_MS = 30_000
/** In seconds, as on the site. */
const SILENCE = 2

const ms = (seconds: number) =>
  Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0
const wordsOf = (cues: TextTrackCueList | null) =>
  Array.from(cues ?? [])
    .map((cue) => (cue as VTTCue).getCueAsHTML().textContent)
    .join('\n')

/** What the browser says of a file, when it says more than that it failed. A
 * dropped connection has the name the site's player gives it. */
const FAILURES: Partial<Record<number, string>> = {
  2: 'media_error_2',
  3: 'media_decoding',
}

export const videoFailure = (code: number) => FAILURES[code] ?? 'media_error'

export class VideoPlayer implements Player {
  private _video: HTMLVideoElement
  /** Where the subtitles go, drawn by the page. */
  private readonly _line: HTMLElement
  private _opening: ((reason?: string) => void) | undefined
  private _motion?: () => void
  private _outcome?: (reason?: string) => void
  private _moving = false

  confirm(outcome: (reason?: string) => void) {
    if (this._moving) outcome()
    else this._outcome = outcome
  }

  private _confirm(reason?: string) {
    this._moving = !reason
    this._outcome?.(reason)
    this._outcome = undefined
  }

  private _stall: ReturnType<typeof setTimeout> | undefined
  private _track: HTMLTrackElement | undefined
  private _pending: HTMLTrackElement | undefined
  private _paused = false
  private _film: Film | undefined
  /** Whoever has the film this one opened. */
  private _owner: VideoPlayer = this
  /** Some browser may count zero for every file, so a zero means silence only
   * after this one has counted some sound. */
  private _counts = false
  /** The file was already found silent. */
  private _silent = false
  heard: Player['heard'] = () => undefined
  watched: Player['watched']

  constructor(video: HTMLVideoElement, line: HTMLElement) {
    this._video = video
    this._line = line
    this._listen(video)
  }

  private _unbind: (() => void)[] = []
  private _listen(video: HTMLVideoElement) {
    const on = (events: string[], act: () => void) => {
      for (const event of events) {
        video.addEventListener(event, act)
        this._unbind.push(() => video.removeEventListener(event, act))
      }
    }
    on(['timeupdate', 'playing', 'pause'], () => this._moves())
    on(['playing', 'pause', 'waiting'], () => this._changed())
    on(['seeked'], () => {
      if (!this._opening && !video.seeking) this.heard('seeked')
    })
    on(['timeupdate'], () => this._listens())
    on(['waiting'], () => this._waits())
    on(['canplay'], () => this._ready())
    on(['ended'], () => this.heard('ended'))
    on(['error'], () => this._failed())
  }

  private _detach() {
    for (const remove of this._unbind) remove()
    this._unbind = []
  }

  video = () => this._video

  drawnTrack = () => this._track?.track
  preparingTrack = () => !!this._pending

  promote(prepared: VideoPlayer) {
    const old = this._video
    const next = prepared._video
    this._detach()
    old.pause()
    this.close()
    prepared._detach()
    this._film = prepared._film
    prepared._film = undefined
    prepared._owner = this
    this._track = prepared._track
    prepared._track = undefined
    prepared._pending?.remove()
    prepared._pending = undefined
    this._stopDialogue = prepared._stopDialogue
    prepared._stopDialogue = undefined
    this._line.textContent = prepared._line.textContent
    // Counting is a browser capability. Silence belongs to one file.
    this._counts ||= prepared._counts
    this._silent = false
    next.className = old.className
    next.onclick = old.onclick
    old.onclick = null
    this._video = next
    this._listen(next)
    old.replaceWith(next)
    this.watched?.(next)
  }

  private _stopDialogue?: () => void
  /** Gives up a change that waits for the line on to end. */
  private _keepLine?: () => void
  private _quiet() {
    this._stopDialogue?.()
    this._stopDialogue = undefined
    if (this._pending) this._pending.remove()
    this._pending = undefined
    if (this._track) {
      this._track.track.oncuechange = null
      this._track.remove()
      this._track = undefined
    }
    this._line.textContent = ''
  }
  private _moves() {
    clearTimeout(this._stall)
    this._stall = undefined
  }
  private _listens() {
    const { played, webkitAudioDecodedByteCount: bytes } =
      this._video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }
    if (bytes) this._counts = true
    // A jump starts another range, so this is time played without one.
    const last = played.length - 1
    if (bytes !== 0 || !this._counts || this._silent || last < 0) return
    this._silent = played.end(last) - played.start(last) > SILENCE
    if (this._silent) this.heard({ failed: 'media_silent' })
  }
  private _waits() {
    if (this._opening || this._video.paused) return
    this._stall ??= setTimeout(
      () => this.heard({ failed: 'media_stalled' }),
      STALLS_MS,
    )
  }
  private _changed() {
    if (!this._opening) this.heard('changed')
  }
  private _ready() {
    // A file whose picture it cannot decode may still play its sound.
    if (this._opening)
      this._opening(this._video.videoWidth ? undefined : 'media_decoder')
    else this.heard('changed')
  }
  private _failed() {
    // Taking the file out says an error too.
    if (!this._video.getAttribute('src')) return
    this._moves()
    this._fails(videoFailure(this._video.error?.code ?? 0))
  }
  private _fails(failed: string) {
    this._confirm(failed)
    this._motion?.()
    this._motion = undefined
    this._leaveFilm()
    if (this._opening) this._opening(failed)
    else this.heard({ failed })
  }

  private _leaveFilm() {
    if (this._film) this._film.stop()
    this._film = undefined
  }

  private _reset() {
    this._moving = false
    this._outcome = undefined
    this._motion?.()
    this._motion = undefined
    this._quiet()
    this._moves()
    this._opening?.('media_error')
    this._leaveFilm()
  }

  open(url: string, at: number, film?: Film, limit = OPENS_MS) {
    this._reset()
    this._silent = false
    const video = this._video
    this.watched?.(video)
    return new Promise<string | undefined>((resolve) => {
      const place = () => {
        if (!(at > 0)) return
        movesByItself(video)
        video.currentTime = at / 1000
      }
      const late = setTimeout(() => this._opening?.('media_stalled'), limit)
      this._opening = (reason) => {
        this._opening = undefined
        clearTimeout(late)
        video.removeEventListener('loadedmetadata', place)
        resolve(reason)
      }
      video.addEventListener('loadedmetadata', place)
      this._film = film
      if (film)
        return film.start(video, at, (reason) => {
          const { _owner: owner } = this
          if (film === owner._film) owner._fails(reason)
        })
      video.src = url
      video.load()
    })
  }
  async play(): ReturnType<Player['play']> {
    this._paused = false
    const video = this._video
    this._motion ??= watchFirstMotion(
      video,
      () => this._confirm(),
      (at) => {
        this._moves()
        if (video.currentTime !== at) {
          movesByItself(video)
          video.currentTime = at
        }
        this._fails('media_first_frame')
      },
    )
    try {
      await this._video.play()
      return true
    } catch (error) {
      const { name } = error as Error
      if (name === 'AbortError' && this._paused) return true
      return name === 'NotAllowedError' ? false : 'media_error'
    }
  }
  pause() {
    this._paused = true
    this._video.pause()
  }
  seek(position: number) {
    this._video.currentTime = position / 1000
  }
  height(label = 0) {
    const { videoWidth, videoHeight } = this._video
    return pictureHeight(videoWidth, videoHeight, label)
  }
  now() {
    const { paused, ended, seeking, readyState } = this._video
    return {
      playing: !(paused || ended),
      position: ms(this._video.currentTime),
      duration: ms(this._video.duration),
      buffering: seeking || (!paused && readyState < 3),
    }
  }
  delaySubtitles(delay: number) {
    applyDelay(this._video.textTracks, delay)
  }
  subtitles(
    url: string | undefined,
    applied: (ok: boolean, reason?: string) => void,
    watch?: boolean,
    between = false,
    language?: string,
  ) {
    this._keepLine?.()
    this._keepLine = undefined
    if (url === undefined) {
      this._quiet()
      return applied(true)
    }
    if (this._pending) this._pending.remove()
    const element = document.createElement('track')
    this._pending = element
    element.kind = 'subtitles'
    if (language) element.srclang = language
    element.src = url
    const failed = (reason: string) => {
      if (this._pending !== element) return
      element.remove()
      this._pending = undefined
      applied(false, reason)
    }
    element.onerror = () => failed('media_error')
    element.onload = () => {
      if (this._pending !== element) return
      if (element.track.cues?.length === 0) return failed('empty')
      if (between)
        this._keepLine = betweenLines(this._video, this._track?.track, show)
      else show()
    }
    const show = () => {
      if (this._pending !== element) return
      this._pending = undefined
      this._quiet()
      this._track = element
      const draw = () => {
        if (this._owner._track !== element) return
        try {
          this._owner._line.textContent = wordsOf(element.track.activeCues)
        } catch {
          // A replacement is loading. Reporting the outgoing track's
          // draw failure would trigger recovery over that newer choice.
          if (this._owner._pending) return
          this._owner._quiet()
          applied(false, 'media_decoding')
        }
      }
      element.track.oncuechange = draw
      draw()
      if (this._owner._track !== element) return
      if (watch) {
        this._owner._stopDialogue = watchDialogue(
          this._owner._video,
          () => {
            if (
              this._owner._pending ||
              this._owner._line.textContent?.trim() ||
              element.track.mode === 'disabled'
            )
              return
            return cuesAt(
              element.track,
              this._owner._video.currentTime,
            ).shown.find(isDialogue)
          },
          () => {
            this._owner._quiet()
            applied(false, 'subtitle_missing')
          },
        )
      }
      applied(true)
    }
    this._video.append(element)
    // The page draws them, to follow the profile's look.
    element.track.mode = 'hidden'
  }
  close() {
    if (!this._video.paused) this._video.pause()
    this._reset()
    this._video.removeAttribute('src')
    this._video.load()
  }
}

/** The same decoding and resume checks for the visible player and the paused probe. */
export function videoPlayer() {
  const video = document.createElement('video')
  video.preload = 'auto'
  const line = document.createElement('span')
  return { video, line, player: new VideoPlayer(video, line) }
}

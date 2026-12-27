// What plays a file on the page of a TV (#4025): the browser's own `<video>`.
// The viewing knows only this interface, so that the Cast receiver can bring
// its own (#4029).

import { applyDelay } from '@filmes/finder/subtitle-delay'

/** In ms. */
export type Playing = {
  playing: boolean
  position: number
  duration: number
  buffering: boolean
}
export type PlayerEvent = 'changed' | 'ended' | { failed: string }
/** A film that the page itself feeds to the `<video>` (#4026). */
export type Film = {
  /** From `at`, in ms. `lost`: it gives nothing more. */
  start: (video: HTMLVideoElement, at: number, lost: () => void) => void
  stop: () => void
}
export type Player = {
  /** Shows the first picture from `at`, or says why it cannot, as a
   * `media_` reason. With a `film`, it plays that and no address. */
  open: (url: string, at: number, film?: Film) => Promise<string | undefined>
  /** False when the browser wants a key of the TV before any sound. */
  play: () => Promise<boolean>
  pause: () => void
  seek: (position: number) => void
  now: () => Playing
  /** None takes the ones on away. */
  subtitles: (url?: string, applied?: (ok: boolean) => void) => void
  delaySubtitles?: (ms: number) => void
  /** Whoever plays now hears it. */
  heard: (event: PlayerEvent) => void
  close: () => void
}

const OPENS_MS = 45_000
const STALLS_MS = 30_000

const ms = (seconds: number) =>
  Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0
const wordsOf = (cues: TextTrackCueList | null) =>
  Array.from(cues ?? [])
    .map((cue) => (cue as VTTCue).getCueAsHTML().textContent)
    .join('\n')

export class VideoPlayer implements Player {
  readonly #video: HTMLVideoElement
  /** Where the subtitles go, drawn by the page. */
  readonly #line: HTMLElement
  #opening: ((reason?: string) => void) | undefined
  #stall: ReturnType<typeof setTimeout> | undefined
  #track: HTMLTrackElement | undefined
  #pending: HTMLTrackElement | undefined
  #film: Film | undefined
  heard: Player['heard'] = () => undefined

  constructor(video: HTMLVideoElement, line: HTMLElement) {
    this.#video = video
    this.#line = line
    const on = (events: string[], act: () => void) => {
      for (const event of events) video.addEventListener(event, act)
    }
    on(['timeupdate', 'playing', 'pause'], () => this.#moves())
    on(['playing', 'pause', 'seeked', 'waiting'], () => this.#changed())
    on(['waiting'], () => this.#waits())
    on(['canplay'], () => this.#ready())
    on(['ended'], () => this.heard('ended'))
    on(['error'], () => this.#failed())
  }

  #quiet() {
    this.#pending?.remove()
    this.#pending = undefined
    if (this.#track) this.#track.track.oncuechange = null
    this.#track?.remove()
    this.#track = undefined
    this.#line.textContent = ''
  }
  #moves() {
    clearTimeout(this.#stall)
    this.#stall = undefined
  }
  #waits() {
    if (this.#opening || this.#video.paused) return
    this.#stall ??= setTimeout(
      () => this.heard({ failed: 'media_stalled' }),
      STALLS_MS,
    )
  }
  #changed() {
    if (!this.#opening) this.heard('changed')
  }
  #ready() {
    // A file whose picture it cannot decode may still play its sound.
    const blind = this.#video.videoWidth === 0
    if (this.#opening) this.#opening(blind ? 'media_decoder' : undefined)
    else this.heard('changed')
  }
  #failed() {
    // Taking the file out says an error too.
    if (!this.#video.getAttribute('src')) return
    this.#moves()
    const decoding = this.#video.error?.code === 3
    this.#fails(decoding ? 'media_decoding' : 'media_error')
  }
  #fails(failed: string) {
    this.#leaveFilm()
    if (this.#opening) this.#opening(failed)
    else this.heard({ failed })
  }

  #leaveFilm() {
    this.#film?.stop()
    this.#film = undefined
  }

  open(url: string, at: number, film?: Film) {
    this.#quiet()
    this.#moves()
    this.#opening?.('media_error')
    this.#leaveFilm()
    const video = this.#video
    return new Promise<string | undefined>((resolve) => {
      const place = () => {
        if (at > 0) video.currentTime = at / 1000
      }
      const late = setTimeout(() => this.#opening?.('media_stalled'), OPENS_MS)
      this.#opening = (reason) => {
        this.#opening = undefined
        clearTimeout(late)
        video.removeEventListener('loadedmetadata', place)
        resolve(reason)
      }
      video.addEventListener('loadedmetadata', place)
      this.#film = film
      if (film) return film.start(video, at, () => this.#fails('media_stalled'))
      video.src = url
      video.load()
    })
  }
  async play() {
    try {
      await this.#video.play()
      return true
    } catch (error) {
      // Any other end of it comes as an `error`, or a pause came first.
      const { name } = error as Error
      if (name !== 'AbortError') console.warn('TV page: play', name)
      return name !== 'NotAllowedError'
    }
  }
  pause() {
    this.#video.pause()
  }
  seek(position: number) {
    this.#video.currentTime = position / 1000
  }
  now() {
    const { paused, ended, seeking, readyState } = this.#video
    return {
      playing: !(paused || ended),
      position: ms(this.#video.currentTime),
      duration: ms(this.#video.duration),
      buffering: seeking || (!paused && readyState < 3),
    }
  }
  delaySubtitles(delay: number) {
    applyDelay(this.#video.textTracks, delay)
  }
  subtitles(url?: string, applied?: (ok: boolean) => void) {
    this.#pending?.remove()
    if (url === undefined) {
      this.#quiet()
      return applied?.(true)
    }
    const element = document.createElement('track')
    this.#pending = element
    element.kind = 'subtitles'
    element.src = url
    element.onerror = () => {
      if (this.#pending !== element) return
      console.warn('TV page: subtitle load failed')
      element.remove()
      this.#pending = undefined
      applied?.(false)
    }
    element.onload = () => {
      if (this.#pending !== element) return
      this.#pending = undefined
      this.#quiet()
      this.#track = element
      const draw = () => {
        this.#line.textContent = wordsOf(element.track.activeCues)
      }
      element.track.oncuechange = draw
      draw()
      applied?.(true)
    }
    this.#video.append(element)
    // The page draws them, to follow the profile's look.
    element.track.mode = 'hidden'
  }
  close() {
    this.#quiet()
    this.#moves()
    this.#opening?.('media_error')
    this.#leaveFilm()
    this.#video.removeAttribute('src')
    this.#video.load()
  }
}

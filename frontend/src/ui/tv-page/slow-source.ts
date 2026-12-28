import { eligibleChallenger, speaks } from '@filmes/finder/playback-lifecycle'
import { heldTo, readingRests } from '@filmes/finder/media-reading'
import type { RestrictedFiles } from '@filmes/finder/player-pick'
import { SlowChange, SlowFiles, TooSlow } from '@filmes/finder/slow-change'
import { type FilmLook, nextDown, ofQuality } from '@filmes/finder/slow-file'
import {
  resolutionLabel,
  type SourceDetail,
} from '@filmes/finder/source-details'
import { sameFile } from './cast-files'
import { type Playing, videoPlayer, type VideoPlayer } from './player'
import type { Found, NoSource, Sources } from './sources'

// A file that arrives slower than it plays gives way to another before the film
// stops (#4998), in the browser of a TV (#5001). The rule and the change are
// the site's; here another `<video>` gets ready, paused, and the player takes
// it. A Chromecast does not have it.

export type SlowReady = { file: Found; probe: VideoPlayer }

type Of = {
  files: Sources
  blocked: RestrictedFiles
  maxResolution: number
  now: () => Playing
  /** `ready` takes the place of the film; `told`: what she is told of it. */
  takes: (ready: SlowReady, told?: string) => void
}

/** What is left of a file with less than this is its end. */
const ENDS_MS = 1000

export class SlowSource {
  private readonly _of: Of
  private readonly _slow = new SlowFiles()
  private _change:
    | { change: SlowChange<SourceDetail, SlowReady>; voice?: string }
    | undefined
  /** The files that broke, or did not open beside the film. */
  private readonly _failed = new Set<string>()
  /** The language the film was in as it went down a quality. */
  private _voice: string | undefined
  /** Found on the way and left for later, in order. */
  private _later: (Found | NoSource)[] = []
  private _above: Found[] = []
  /** This TV may not hold two films at once. */
  private _off = false

  constructor(of: Of) {
    this._of = of
  }

  /** Each look at the film. `counts`: it is to play, and nothing she did just
   * now explains the wait. */
  look(video: HTMLVideoElement, film: Found, voice = '', counts = false) {
    const now = performance.now()
    const { position: at, duration, playing } = this._of.now()
    const held = Math.max(0, heldTo(video) - at)
    const left = duration ? duration - at : undefined
    const look: FilmLook = { at, held, left, speed: video.playbackRate }
    const goes = counts && playing
    const { watch } = this._slow
    if (this._change) {
      watch.again()
      if (!goes || this._change.voice !== voice) return this.cancel()
      const stands = video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
      return this._change.change.look(now, look, { stands, lost: false })
    }
    const reads =
      !readingRests(video) && (left === undefined || left - held > ENDS_MS)
    const mayLeave = !this._off && this._slow.mayLeave(film.detail.fileId)
    if (watch.slow(now, look, goes && reads && mayLeave))
      this._leave(film, voice, now)
  }

  cancel() {
    if (this._change) this._change.change.cancel()
    this._change = undefined
  }

  /** The film broke. Whether another `<video>` may be why, and then none opens
   * beside it again. */
  broke(film: Found, reason: string) {
    const again = this._change !== undefined && reason !== 'media_stalled'
    this.cancel()
    if (again) this._off = true
    else if (film.detail.fileId) this._failed.add(film.detail.fileId)
    return again
  }

  private _besides(film: Found, voice: string) {
    const { blocked, maxResolution } = this._of
    return (film.listed ?? [])
      .filter(
        (detail) =>
          detail.fileId !== undefined &&
          !this._failed.has(detail.fileId) &&
          !sameFile(film, detail) &&
          !blocked.excludes(detail) &&
          !this._slow.passes(detail) &&
          eligibleChallenger(detail, maxResolution) &&
          speaks(detail.audio, voice),
      )
      .sort((a, b) => a.next - b.next)
  }

  private _leave(film: Found, voice: string, now: number) {
    const height = film.detail.resolution
    const change = new SlowChange<SourceDetail, SlowReady>(
      {
        next: (below) => {
          const files = this._besides(film, voice)
          const quality = below ? nextDown(files, height, voice) : height
          return ofQuality(files, quality, voice)[0]
        },
        open: (detail, signal, placed) =>
          this._open(detail, voice, signal, placed),
        failed: ({ fileId }, error) => {
          const slow = error instanceof TooSlow
          if (slow) this._slow.files.add(fileId!)
          else this._failed.add(fileId!)
          const reason = slow ? 'slow' : 'media_stalled'
          this._of.files.trouble('source', { reason })
          return true
        },
        won: (ready) => {
          this._change = undefined
          this._won(film, ready, voice)
        },
        over: () => {
          this._change = undefined
          this._slow.kept = film.detail.fileId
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
    this._slow.left(film.detail.fileId!, lower ? to : undefined)
    if (lower) this._voice = voice
    this._of.takes(
      ready,
      lower
        ? `A fonte de ${resolutionLabel(from)} estava lenta. Tocando em ${resolutionLabel(to)}.`
        : undefined,
    )
  }

  /** `detail` with its first picture, in another `<video>`, paused. */
  private async _open(
    detail: SourceDetail,
    voice: string,
    signal: AbortSignal,
    placed: (video: HTMLVideoElement) => void,
  ): Promise<SlowReady> {
    const { files, now } = this._of
    const cancel = new AbortController()
    signal.addEventListener('abort', () => cancel.abort())
    const file = await files.pick(detail, voice, cancel)
    if (signal.aborted || typeof file !== 'object') throw new Error('No source')
    const { player: probe, video } = videoPlayer()
    signal.addEventListener('abort', () => probe.close())
    const opening = probe.open(file.url, now().position, file.film)
    // After the player's own, which takes it to the film's place.
    video.addEventListener('loadedmetadata', () => placed(video), {
      once: true,
    })
    const reason = await opening
    if (!reason && !signal.aborted && this._speaks(file, voice))
      return { file, probe }
    if (!signal.aborted) probe.close()
    throw new Error(reason ?? 'voice_unavailable')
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
      const next = await this._of.files.next(cancel)
      if (cancel.signal.aborted) return next
      const file = 'error' in next ? undefined : next
      if (file && this._isOver(file)) continue
      if (file && this._slow.isHigher(file.detail)) {
        this._above.push(file)
        continue
      }
      const { audio = [] } = file?.detail ?? {}
      const hers = file && (!audio.length || speaks(audio, this._voice ?? ''))
      if (hers || !this._above.length) return next
      this._slow.lowered = undefined
      this._later = [...this._above, next]
      this._above = []
      return this._later.shift()!
    }
  }
}

import type { SourceDetail } from './source-details.ts'
import { languageBase, namesLanguage } from './language-lists.ts'
import { chooseSubtitle, type SubtitleCandidate } from './subtitles.ts'

type Track = { language: string; id?: string }

export const speaks = (audio: readonly string[] | undefined, wanted: string) =>
  Boolean(audio?.some((tag) => languageBase(tag) === languageBase(wanted)))

// Before attachment the full-window player has only its viewport. Read it
// again at each decision so moving the window never reopens the source.
export function outputResolution(
  video?: {
    clientWidth: number
    clientHeight: number
    videoWidth?: number
    videoHeight?: number
  },
  viewport:
    | Pick<Window, 'innerWidth' | 'innerHeight' | 'devicePixelRatio'>
    | undefined = typeof window === 'undefined' ? undefined : window,
) {
  if (!viewport) return undefined
  const { innerWidth, innerHeight, devicePixelRatio } = viewport
  const width = Math.min(video?.clientWidth ?? innerWidth, innerWidth)
  const height = Math.min(video?.clientHeight ?? innerHeight, innerHeight)
  // Fit the film, then count the tier by either dimension of the picture.
  const aspect =
    video?.videoWidth && video.videoHeight
      ? video.videoWidth / video.videoHeight
      : 16 / 9
  const lines =
    Math.min(width / aspect, height) *
    Math.max(1, (aspect * 9) / 16) *
    devicePixelRatio
  if (!Number.isFinite(lines) || lines <= 0) return undefined
  return lines <= 480 ? 480 : lines <= 720 ? 720 : lines <= 1080 ? 1080 : 2160
}

/** A profile limits automatic choices. An explicit quality also fixes the height. */
export function eligibleChallenger(
  file: Pick<SourceDetail, 'camera' | 'unplayable' | 'resolution'>,
  cap?: number,
  exact?: number,
  output?: number,
) {
  return (
    !file.camera &&
    !file.unplayable &&
    (!cap || (file.resolution ?? 0) <= cap) &&
    (exact
      ? file.resolution === exact
      : !output || (file.resolution ?? 0) <= output)
  )
}

/** What a listed file must be to open beside another, on the site and the TV
 * page alike, before a link of it is asked for. Nothing is downloaded beside
 * what plays (#4669), and a file refused before is not asked for again. */
export const opensBeside = (
  file: Parameters<typeof eligibleChallenger>[0] &
    Pick<SourceDetail, 'fileId' | 'toFetch'>,
  refused: (fileId: string) => boolean,
  ...limits: [cap?: number, exact?: number, output?: number]
) =>
  !file.toFetch &&
  !(file.fileId && refused(file.fileId)) &&
  eligibleChallenger(file, ...limits)

export function keepsLanguage(
  candidate: readonly string[] | undefined,
  current: readonly string[] | undefined,
  wanted?: string,
) {
  if (wanted && speaks(candidate, wanted)) return true
  if (wanted && speaks(current, wanted)) return false
  if (!current?.length) return !candidate?.length
  return current.some((tag) => speaks(candidate, tag))
}

export function preferred<T extends Track>(tracks: readonly T[], code: string) {
  return (
    tracks.find((t) => t.language.toLowerCase() === code.toLowerCase()) ??
    tracks.find((t) => languageBase(t.language) === languageBase(code))
  )
}

/** What a title's country speaks, in the order to look for it: a country may
 * speak several, and the one the file's `main` voice is in goes first (#6130). */
export const guessedFirst = (
  guessed: readonly string[],
  main: string | undefined,
) => (main && speaks(guessed, main) ? [main, ...guessed] : guessed)

/** The files a play leaves for their voices before it takes what there is
 * (#6130). */
export const VOICE_LEAVES = 3

/** The one track that says no language, taken for `code`: the source promised
 * it, and every other track says another (#5556). The app has the same rule
 * (`unnamedAudio`). */
export function unnamedTrack<T extends { language?: string }>(
  tracks: readonly T[],
  code: string,
  promised: readonly string[] | undefined,
) {
  if (!speaks(promised, code)) return undefined
  const [unnamed, ...more] = tracks.filter(
    ({ language = '' }) => !languageBase(language),
  )
  const others = tracks.filter((track) => track !== unnamed)
  return !more.length &&
    others.every(
      ({ language = '' }) =>
        namesLanguage(language) &&
        languageBase(language) !== 'mis' &&
        languageBase(language) !== languageBase(code),
    )
    ? unnamed
    : undefined
}

/** One file, at most five failed automatic selections. An embedded text
 * track has no URL, so the browser supplies the track object itself. */
export class SubtitleRecovery {
  private rejected = new Set<string | TextTrack>()

  allows(file: string | TextTrack) {
    return this.rejected.size < 5 && !this.rejected.has(file)
  }

  reject(file: string | TextTrack) {
    if (!this.allows(file)) return false
    this.rejected.add(file)
    return true
  }
}

/** Track numbers belong to a file. Explicit off, identity and language
 * survive a replacement, in that order, before profile defaults. */
export function subtitleTrack<T extends Track>(
  tracks: readonly T[],
  choice: Track | null | undefined,
  audio: string | null | undefined,
  profile: {
    subtitleLanguage: string
    subtitleFallbacks: readonly string[]
    subtitlesOnlyWhenAudioDiffers: boolean
    animeAudio?: string
  },
  describe: (track: T) => SubtitleCandidate,
) {
  if (choice === null) return
  if (choice) {
    const picked = tracks.find(
      (track) =>
        track === choice ||
        (track.id &&
          track.id === choice.id &&
          track.language === choice.language),
    )
    if (picked) return picked
    // Her language survives a replacement. Rank its new tracks by their
    // own evidence even when the previous file used the same track number.
    const index = chooseSubtitle(tracks.map(describe), {
      subtitleLanguage: choice.language,
      onlyWhenAudioDiffers: false,
    })
    if (index !== null) return tracks[index]
  }
  const index = chooseSubtitle(tracks.map(describe), {
    audio,
    subtitleLanguage: profile.subtitleLanguage,
    subtitleFallbacks: profile.subtitleFallbacks,
    onlyWhenAudioDiffers: profile.subtitlesOnlyWhenAudioDiffers,
    animeAudio: profile.animeAudio,
  })
  return index === null ? undefined : tracks[index]
}

/** A title owns one foreground stream. Opening another stream invalidates
 * its callbacks, but keeps pause and track intent. All positions are in ms. */
export class PlaybackLifecycle {
  private stream = 0
  private request = 0
  private wanted = true
  private target?: number
  private superseded?: number
  private ended = false

  replace() {
    this.stream++
    this.target = this.superseded = undefined
  }

  get playing() {
    return this.wanted
  }

  intend(playing: boolean) {
    this.wanted = playing
    if (playing) this.ended = false
  }

  /** A pause can cross play() even on the same stream. A superseded
   * rejection must not fail the new file or demand another gesture. */
  async resume<T>(start: () => Promise<T>, pause: () => void) {
    if (!this.wanted) return { paused: true } as const
    const stream = this.stream
    const request = ++this.request
    const answer = await start()
    if (stream !== this.stream) return
    if (!this.wanted) {
      pause()
      return { paused: true } as const
    }
    if (request === this.request) return { paused: false, answer } as const
  }

  seek(position: number, duration: number) {
    this.ended = false
    const next = Math.max(0, Math.min(position, duration || position))
    if (this.target !== next) this.superseded = this.target
    this.target = next
    return this.target
  }

  /** A previous seek can finish last. Never publish its position as
   * progress. Reapply the latest request when the decoder is idle. */
  settle(position: number, seek: (at: number) => void) {
    if (this.target === undefined) return true
    // Browsers can coalesce the two events or finish them in either
    // order. Keep the pair until both arrive or the next command.
    const target = this.target
    const previous = this.superseded
    const arrived = Math.abs(position - target) <= 1000
    if (previous !== undefined && arrived) return true
    this.target = this.superseded = undefined
    if (
      !arrived &&
      (previous === undefined || Math.abs(position - previous) <= 1000)
    ) {
      seek(target)
      return false
    }
    return true
  }

  finish() {
    this.ended = true
    this.wanted = false
    this.replace()
  }

  /** It played to its end, and nobody went back since. */
  get hasEnded() {
    return this.ended
  }

  hasFinished(position: number, duration: number) {
    return this.ended || pastCredits(position, duration)
  }
}

export function pastCredits(position: number, duration: number) {
  return duration > 0 && position > duration * 0.9
}

type Point = { position: number; completed?: boolean }
export function samePoint(a: Point, b?: Point) {
  if (a.completed) return b?.completed === true
  return !!b && a.position === b.position && !b.completed
}

type Result = 'saved' | 'retry' | 'released'

/** Only the latest confirmed sample waits behind a write. A reconnect
 * retries it with the same revisions. A refused revision or handoff
 * retires this owner permanently, including any queued work. */
export class ProgressOwner<T extends Point> {
  private waiting?: T
  private writing?: T
  private sending = Promise.resolve()
  private active = true
  private last?: Point
  private readonly send: (sample: T, exiting: boolean) => Promise<Result>

  constructor(
    send: (sample: T, exiting: boolean) => Promise<Result>,
    last?: Point,
  ) {
    this.send = send
    this.last = last
  }

  get owns() {
    return this.active
  }

  release() {
    this.active = false
    this.waiting = undefined
  }

  private async drain(sample: T, exiting: boolean) {
    this.writing = sample
    const result = await this.send(sample, exiting)
    if (this.writing !== sample || !this.active) return
    this.writing = undefined
    if (result === 'released') return this.release()
    if (result === 'saved') this.last = sample
    const next = this.waiting
    this.waiting = undefined
    if (next && !samePoint(next, this.last)) await this.drain(next, false)
    else if (!next && result === 'retry') this.waiting = sample
  }

  async save(sample = this.waiting, exiting = false) {
    if (!this.active) return true
    if (sample) {
      this.waiting = undefined
      if (this.writing) {
        if (!samePoint(sample, this.writing)) {
          // A browser's last keepalive can chain to an outstanding POST.
          if (exiting) this.sending = this.drain(sample, true)
          else this.waiting = sample
        }
      } else if (!samePoint(sample, this.last))
        this.sending = this.drain(sample, false)
    }
    await this.sending
    return !this.waiting
  }
}

// A file the browser may not open plays from its start through the page's own
// reader (#2764, map #2761): an MKV with Dolby sound, or one whose first
// track is not in her language. The video is copied, unless the browser has
// no decoder for it (#2878), and only Dolby and DTS sound is converted
// (embedded-audio-stream.ts, loaded for such a file alone). A Real-Debrid
// link, which no page may read, comes converted by it (converted-stream.ts).
// What the browser plays by itself stays with it, and so does a file this page
// cannot read.

import { guessedFirst, unnamedTrack } from '@filmes/finder/playback-lifecycle'
import { languageBase } from '@filmes/finder/source-details'
import type { EmbeddedTrack } from '@filmes/finder/embedded-audio'
import type { LanguageChoice } from '@filmes/finder/ask-first'
import {
  converterBack,
  type ConversionProbe,
  type Conversion,
} from '@filmes/finder/converted-file'
import { extensionVersion } from '@filmes/finder/extension'
import {
  RestrictedFile,
  failureOf,
  type EmbeddedFile,
  type EmbeddedPlayback,
  type ConverterAnswer,
  type SwitchFailure,
} from './embedded-file'
import {
  listTracks,
  openTracks,
  type Left,
  type OtherReaders,
} from './open-file'

function failureDetails(failure?: SwitchFailure, said?: ConverterAnswer) {
  return {
    ...(failure && { origin: said ? `${failure}/${said.answer}` : failure }),
    ...(said?.status && { status: said.status }),
  }
}

/** Where a play starts, the languages she wants to hear, and what hears that
 * the file has hers and only another plays here (#2904), then again with its
 * track once the converter plays it (#2936). */
export type FileStart = () => {
  time: number
  languages: readonly string[]
  /** Those that may start when the file has none of `languages`. */
  otherwise?: readonly string[]
  /** What the title's country speaks, while nobody knows its original. */
  guessed?: readonly string[]
  /** The languages the listing says the file has. */
  promised?: readonly string[]
  unheard?: (language: string, track?: number) => void
  /** Hears the file's tracks and its length, once the page read them (#4891).
   * Whether another file takes its place (#6130). */
  read?: (file: Pick<EmbeddedFile, 'tracks' | 'duration'>) => boolean
  /** Hears the language of the track that starts, when it is known. */
  plays?: (language?: string) => void
  /** Hears that the film waits for the server's converter, and that it no
   * longer does (#3242). */
  converting?: (on: boolean) => void
  /** Settles once no source in her language prepares beside this one. */
  besideOver?: () => Promise<void> | undefined
  /** The converter gave nothing, and the file would play in another language
   * than `language`, or in one nobody could read (#3319): what happens to it,
   * nothing when another one plays instead. */
  another?: (language?: string) => Promise<LanguageChoice | undefined>
  /** The converter gave nothing of this file's track: `gives` asks it for the
   * same again (#3391). */
  unconverted?: (gives: ConversionProbe) => void
  /** Hears each step of the page's own reading (#2926). */
  note?: (step: {
    step: string
    reason: string
    [more: string]: string | number
  }) => void
}

/** The file's track in the first of `languages` it has, the dialogue ahead of
 * a commentary, or the only one that can be it (#5556); else its first. */
function startTrack(
  tracks: readonly EmbeddedTrack[],
  languages: readonly string[],
  promised?: readonly string[],
) {
  for (const wanted of languages.map(languageBase)) {
    const own = tracks.filter(
      (track) =>
        track.role === 'main' && languageBase(track.language ?? '') === wanted,
    )
    if (own.length) return own.find((track) => !track.converts) ?? own[0]
    const unnamed = unnamedTrack(tracks, wanted, promised)
    if (unnamed?.role === 'unknown') return unnamed
  }
  return tracks[0]
}

/** Who reads the file, as the steps of a play name it. */
const READERS: Record<EmbeddedFile['reader'], string> = {
  page: 'device',
  proxy: 'proxy',
  motor: 'motor',
  converter: 'server',
}

const starts = new WeakMap<HTMLVideoElement, Start>()

/** The page's own start of the file on `video`, when it plays that way. */
export const startOf = (video: HTMLVideoElement | null) => {
  const start = video ? starts.get(video) : undefined
  return start?.track === undefined ? undefined : start
}

/** One file on one element: as it is, or read by the page. */
class Start {
  /** The track the page plays; none while the browser plays the file. */
  track?: number
  private file?: EmbeddedFile
  private playback?: EmbeddedPlayback
  private stopped = false
  private native = new AbortController()
  private readonly left = new AbortController()

  /** An element promoted from its preview keeps its play. */
  kept = true

  constructor(
    private readonly video: HTMLVideoElement,
    readonly url: string,
    private readonly from: FileStart,
    { converted, proxy }: OtherReaders,
  ) {
    this.proxy = proxy
    this.converted = converted && {
      ...converted,
      trouble: (reason, answer) => {
        if (this.stopped) return
        this.note(reason, 'converter', answer, 'converter')
        if (answer.status === 451) this.refused(451)
      },
      ask: () => {
        this.waits(true)
        return converted.ask()
      },
    }
  }

  private readonly converted?: Conversion
  private readonly proxy?: string

  private waits(on: boolean) {
    this.from().converting?.(on)
  }

  private restricted() {
    const { converted } = this
    if (!converted?.failures?.restricted(converted.download)) return false
    this.refused()
    return true
  }

  private refused(status?: number) {
    if (this.stopped) return
    const { converted } = this
    if (converted && status)
      converted.failures?.missing(converted.download, status)
    this.native.abort()
    this.video.removeAttribute('src')
    this.fail()
    this.stop()
  }

  async open() {
    if (this.restricted()) return
    // Likely in her language: the browser has it while the server answers.
    // With the extension the page reads the link itself (#3116).
    if (this.converted?.oneLanguage && !extensionVersion())
      return this.openAtOnce(this.converted)
    const read = await this.read()
    if (this.stopped) return
    if (!read) return this.unread()
    if (read.needed) {
      if (!(await this.play(read.track))) this.asItIs()
      return
    }
    // The browser may still not open the container: then the page reads it.
    this.asItIs(() => void this.takeOver(read.track))
  }

  /** Without the converter nobody knows which language comes first. */
  private async unread() {
    if (!this.converted || (await this.mayPlayAnother())) this.asItIs()
  }

  /** Whether the link may play in another language than hers: not while a
   * source in hers prepares beside it (#3242), nor before she says so. */
  private async mayPlayAnother(language?: string) {
    await this.from().besideOver?.()
    if (this.stopped) return false
    this.waits(false)
    const { another } = this.from()
    const next = another ? await another(language) : 'another'
    if (this.stopped) return false
    if (next === 'again') this.again()
    return next === 'another'
  }

  private again() {
    this.file?.dispose()
    this.file = undefined
    this.native = new AbortController()
    void this.open()
  }

  /** The browser plays the link from now on; the page takes it over once it
   * learns that the browser cannot play it, or plays another language. */
  private async openAtOnce({ ask }: Conversion) {
    let refused = false
    const reading = ask()
    this.setSource(() => {
      refused = true
      void this.read().then((read) =>
        read ? this.takeOver(read.track) : this.fail(),
      )
    })
    const read = await this.readForNative(reading)
    if (refused || this.stopped || this.restricted()) return
    if (!read?.needed) return this.waits(false)
    this.native.abort()
    if (!(await this.play(read.track))) this.asItIs()
  }

  private async readForNative(reading: ReturnType<Conversion['ask']>) {
    const available = await reading
    if (this.stopped || this.restricted()) return
    if (available || (await this.unheardHere())) return this.read()
  }

  /** When the converter gives no tracks, the original or its proxy can
   * still tell us whether the browser needs local conversion (#6215). */
  private async unheardHere() {
    if (this.proxy === undefined || this.stopped) return false
    const file = await listTracks(this.url, this.readers()).catch(
      (error: unknown) => this.readFailed(error),
    )
    file?.dispose()
    return Boolean(file?.pictureConverts || file?.tracks[0]?.converts)
  }

  private readers(): OtherReaders {
    return {
      signal: this.left.signal,
      converted: this.converted,
      proxy: this.proxy,
      unread: (why) =>
        this.from().note?.({
          step: 'link',
          reason: 'unread',
          format: READERS.proxy,
          ...why,
        }),
    }
  }

  private readFailed(error: unknown) {
    if (error instanceof RestrictedFile) {
      this.note('failed', error.reason, error.converter)
      this.refused(error.converter?.status)
    } else this.note('failed', failureOf(error, 'connection').reason)
    return undefined
  }

  /** The track to start on, and whether only the page can play it. */
  private async read() {
    const file = await openTracks(new URL(this.url, location.href).href, {
      ...this.readers(),
      preferOriginal: true,
      motorUnread: (why) =>
        this.from().note?.({
          step: 'link',
          reason: 'unread',
          format: 'motor',
          ...why,
        }),
      originalUnread: (why) =>
        !this.stopped &&
        this.from().note?.({
          step: 'link',
          reason: 'unread',
          format: READERS.page,
          ...why,
        }),
      moved: (left) => this.moved(left),
    }).catch((error: unknown) => this.readFailed(error))
    if (this.stopped) {
      file?.dispose()
      return undefined
    }
    const track = file && this.startsOn(file)
    if (!file || !track) return undefined
    this.file = file
    if (this.givesPlace(file)) return undefined
    this.tellReader(file)
    // A browser without the picture's decoder may play the sound alone.
    const needed =
      track !== file.tracks[0] || track.converts || file.pictureConverts
    if (!needed) this.plays(track.id)
    return { track: track.id, needed }
  }

  private startsOn({ tracks }: EmbeddedFile) {
    const { languages, otherwise = [], guessed = [], promised } = this.from()
    const main = tracks.find(({ role }) => role === 'main')
    const spoken = guessedFirst(guessed, main?.language)
    return startTrack(tracks, [...languages, ...spoken, ...otherwise], promised)
  }

  /** Whether another file comes for the tracks of this one: nothing of it
   * plays meanwhile. */
  private givesPlace(file: EmbeddedFile) {
    if (!this.from().read?.(file)) return false
    this.waits(false)
    this.native.abort()
    this.video.removeAttribute('src')
    this.stop()
    return true
  }

  private tellReader({ reader }: EmbeddedFile) {
    if (reader === 'proxy' || reader === 'motor')
      this.from().note?.({ step: 'link', reason: 'read', format: reader })
  }

  /** The Finder reads a link its converter gave nothing of (#3620): the steps
   * say why. */
  private moved({ reader, reason, said, timing }: Left) {
    this.note('failed', reason, said, reader, timing)
    if (this.file) this.tellReader(this.file)
  }

  private async takeOver(track: number) {
    if (!(await this.play(track))) this.fail()
  }

  /** The browser plays the file; `refused` hears that it cannot. */
  private asItIs(refused?: () => void) {
    if (this.stopped) return
    this.waits(false)
    this.setSource(refused)
  }

  private setSource(refused?: () => void) {
    if (this.file?.wrongColours) return this.fail()
    const { video } = this
    const { signal } = this.native
    if (refused) {
      video.addEventListener(
        'error',
        (event) => {
          event.stopImmediatePropagation()
          this.native.abort()
          refused()
        },
        { capture: true, signal },
      )
      video.addEventListener('loadeddata', () => this.native.abort(), {
        signal,
      })
    }
    // Without the picture's decoder a browser may play the sound alone, and
    // says nothing of it.
    if (this.file?.pictureConverts)
      video.addEventListener(
        'loadeddata',
        () => {
          if (!video.videoWidth) this.fail()
        },
        { once: true, signal: this.left.signal },
      )
    this.plays(this.file?.tracks[0]?.id)
    video.setAttribute('src', this.url)
  }

  private plays(track?: number) {
    if (track === undefined) return
    const playing = this.file?.tracks.find(({ id }) => id === track)
    // A first-track fallback can be commentary. It gives no evidence of
    // dialogue, even if the browser reports the same language.
    const aside =
      playing?.role === 'commentary' || playing?.role === 'description'
    this.from().plays?.(aside ? 'und' : playing?.language)
  }

  private note(
    reason: string,
    failure?: SwitchFailure,
    said?: ConverterAnswer,
    reader = this.file?.reader,
    timing?: Left['timing'],
  ) {
    const format = reader && READERS[reader]
    this.from().note?.({
      step: 'conversion',
      reason: said ? reason + '/' + said.stage : reason,
      ...(format && { format }),
      ...failureDetails(failure, said),
      ...timing,
    })
  }

  private async play(track: number, time = this.from().time) {
    this.track = track
    try {
      const playback = await this.file!.start(
        this.video,
        track,
        time,
        (reason, converter) => {
          this.note('failed', reason, converter)
          if (converter?.status === 451) return this.refused(451)
          if (this.restricted()) return
          this.unconverted(track)
          if (!this.leaveConverter(track)) this.fail()
        },
      )
      if (this.stopped) playback.stop()
      else {
        this.playback = playback
        this.note('started')
        this.plays(track)
        // The subtitle sync by the audio reads this track (#2641).
        this.video.dataset.audioTrack = String(track)
      }
      return true
    } catch (error) {
      this.note('failed', failureOf(error, 'format').reason)
      this.track = undefined
      if (error instanceof RestrictedFile) {
        this.refused(error.converter?.status)
        return true
      }
      return this.stopped
    }
  }

  private unconverted(track: number) {
    const { file } = this
    if (file?.reader !== 'converter' || !file.gives) return
    const { time, unconverted } = this.from()
    unconverted?.(() => file.gives!(track, time))
  }

  /** Real-Debrid's converter gave nothing of `track`: the browser plays the
   * link itself when it can, in the file's first language (#2904). */
  private leaveConverter(track: number) {
    const { video, file } = this
    const first = file?.tracks[0]
    if (
      file?.reader !== 'converter' ||
      !first ||
      first.converts ||
      file.pictureConverts ||
      file.wrongColours ||
      video.readyState !== HTMLMediaElement.HAVE_NOTHING
    )
      return false
    this.pause()
    this.track = undefined
    delete video.dataset.audioTrack
    const wanted = file.tracks.find(({ id }) => id === track)?.language
    if (wanted && languageBase(wanted) !== languageBase(first.language ?? ''))
      void this.inAnother(track, languageBase(wanted))
    else this.asItIs()
    return true
  }

  /** The link plays in another language than hers, if it may. */
  private async inAnother(track: number, language: string) {
    if (!(await this.mayPlayAnother(language))) return
    this.asItIs()
    await this.waitFor(track, language)
  }

  /** While the link plays in another language, asks the converter for hers
   * now and then, until it gives it (#2936). */
  private async waitFor(track: number, language: string) {
    const { video, url, file } = this
    this.from().unheard?.(language)
    const back = await converterBack(
      async () => (await file?.gives?.(track, video.currentTime)) ?? false,
      // Not with another file, nor once she chose the track herself.
      () => !this.stopped && video.getAttribute('src') === url,
    )
    if (back) this.from().unheard?.(language, track)
  }

  /** The player hears it as any file that broke. */
  private fail() {
    if (this.stopped) return
    this.playback?.stop()
    this.video.dispatchEvent(new Event('error'))
  }

  /** Leaves the element to another stream of the file. */
  pause() {
    this.playback?.stop()
    this.playback = undefined
  }

  /** Takes the element back, where it was. */
  resume(time: number) {
    this.pause()
    if (this.track === undefined) return
    void this.play(this.track, time).then((played) => played || this.fail())
  }

  stop() {
    this.stopped = true
    this.native.abort()
    this.left.abort()
    this.pause()
    this.file?.dispose()
  }
}

/** Whether `video` already plays `url` this way. */
export function keepsStart(video: HTMLVideoElement, url: string) {
  const start = starts.get(video)
  if (start?.url !== url) return false
  start.kept = true
  return true
}

export function startFile(
  video: HTMLVideoElement,
  url: string,
  from: FileStart,
  others: OtherReaders = {},
) {
  starts.get(video)?.stop()
  const start = new Start(video, url, from, others)
  starts.set(video, start)
  void start.open()
}

/** The element left the player, unless the same commit gives it back. */
export function leaveStart(video: HTMLVideoElement) {
  const start = starts.get(video)
  if (!start) return
  start.kept = false
  queueMicrotask(() => {
    if (start.kept) return
    start.stop()
    if (starts.get(video) === start) starts.delete(video)
  })
}

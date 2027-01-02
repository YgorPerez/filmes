// Who reads a file for the page: the page itself, or, for a Real-Debrid link,
// usually unreadable here (#2879), its converter. With the Finder's extension
// the page reads the link too, and the converter is what is left when that
// fails (#3116). What neither gives comes through the Finder's server, as does
// a file of another host that lets no page read it (#3619, #3620).

import {
  knownLocalService,
  metLocalService,
  openLocal,
} from '@filmes/finder/local-service'
import { browserStorage } from '@filmes/finder/settings'
import { languageBase } from '@filmes/finder/source-details'
import type { Conversion } from '@filmes/finder/converted-file'
import { leaveLink, neutralLink, readsLink } from '@filmes/finder/extension'
import {
  RestrictedFile,
  failureOf,
  EmbeddedSwitchError,
  type ConverterAnswer,
  type EmbeddedFile,
  type EmbeddedPlayback,
  type Lost,
  type SwitchFailure,
  type Unread,
} from './embedded-file'

/** Why a reader no longer gives the file. */
export type Left = {
  reader: EmbeddedFile['reader']
  reason: SwitchFailure
  /** What the converter did, when it was that. */
  said?: ConverterAnswer
  /** Temporary diagnostic for failure 162, only after a silent handoff. */
  timing?: { converterMs: number; proxyMs: number }
}

/** How long a play waits for the first byte of the converter while the
 * Finder's own path may still give the file, and how long that path has
 * then (#5751). The two never read at once: Real-Debrid may block a key that
 * plays from two addresses. */
const MUTE_MS = 7000
const FINDER_MS = 8000
const MUTE = { answer: 'silent', stage: 'first_byte' } as const

/** What else gives the file when this page does not read it. */
export type OtherReaders = {
  signal?: AbortSignal
  /** Try the original only when a track actually needs a stream. */
  preferOriginal?: boolean
  motorUnread?: (why: Unread) => void
  originalUnread?: (why: Unread) => void
  /** A Real-Debrid link's converter. */
  converted?: Conversion
  /** The Finder's own path to a file no page may read. */
  proxy?: string
  /** Hears that another reader gives the file from now on. */
  moved?: (left: Left) => void
  /** Hears the tracks `listTracks` read, one that plays as it is too (#4891). */
  read?: (file: EmbeddedFile) => void
  /** Hears why the Finder's own path gave no file. */
  unread?: (why: Unread) => void
}

async function readFile(
  url: string,
  { proxy, unread, signal }: OtherReaders = {},
) {
  const stream = await import('./embedded-audio-stream')
  const path = proxy && new URL(proxy, location.href).href
  return stream.openFile(url, path, unread, signal)
}

/** The file as the converter gives it; undefined when it gives none. */
async function convertFile({ ask, failures, download, trouble }: Conversion) {
  const file = await ask()
  const denied = failures?.restricted(download)
  if (denied) throw new RestrictedFile(denied)
  if (!file) return undefined
  const stream = await import('./converted-stream')
  return stream.convertedFile(file, failures, trouble)
}

/** The file's tracks and how to play them; undefined when nobody reads it. */
export async function openTracks(
  url: string,
  others: OtherReaders = {},
): Promise<EmbeddedFile | undefined> {
  const { converted, proxy, moved } = others
  if (!converted) return readFile(url, others)
  const denied = converted.failures?.restricted(converted.download)
  if (denied) throw new RestrictedFile(denied)
  const convert = () => convertFile(converted)
  const byFinder: NextReader[] = []
  const direct = original(url, others, byFinder)
  if (proxy || mayRelay(url)) byFinder.push(direct)
  const extension = readsLink(url)
  if (extension) {
    const file = await readFile(neutralLink(url), { signal: others.signal })
    const leave = () => {
      leaveLink(url)
      return convert()
    }
    if (file) {
      byFinder.unshift(leave)
      return new LinkFile(byPosition(file), byFinder, moved)
    }
    leaveLink(url)
  }
  if (converted.last && proxy) {
    const file = await beforeConverter(direct, byFinder, others)
    if (file) {
      byFinder.push(convert)
      return new LinkFile(file, byFinder, moved)
    }
  }
  const file = await convert()
  if (!file) return withoutConverter(direct, byFinder, others)
  // Prefer only an eligible reader. A converter-only link must not get a
  // speculative range request while another source prepares.
  const preferred =
    !extension && others.preferOriginal && !file.pictureConverts
      ? byFinder[0]
      : undefined
  return new LinkFile(file, byFinder, moved, preferred, () =>
    converted.failures?.gaveNone(converted, MUTE),
  )
}

async function withoutConverter(
  direct: NextReader,
  next: NextReader[],
  { signal = new AbortController().signal, moved }: OtherReaders,
) {
  const file = await firstOf(direct, next, signal)
  return file && new LinkFile(file, next, moved)
}

/** What the first of the readers to give the file gives. */
async function firstOf(
  direct: NextReader,
  next: NextReader[],
  signal: AbortSignal,
) {
  let read: NextReader | undefined = direct
  while (read && !signal.aborted) {
    const file = await read(signal)
    if (file) return file
    read = next.shift()
  }
  return undefined
}

/** The file without a converter that the server knows gives none now (#5111),
 * while the converter waits its turn: the two never read at once. */
async function beforeConverter(
  direct: NextReader,
  next: NextReader[],
  { signal: left = new AbortController().signal }: OtherReaders,
) {
  const signal = AbortSignal.any([left, AbortSignal.timeout(FINDER_MS)])
  const late = new Promise<undefined>((resolve) =>
    signal.addEventListener('abort', () => resolve(undefined), { once: true }),
  )
  const reading = firstOf(direct, next, signal).then(
    (file) => {
      if (!signal.aborted) return file
      file?.dispose()
      return undefined
    },
    (error: unknown) => {
      if (error instanceof RestrictedFile) throw error
      // It gives nothing, and the reader said why (`unread`).
      return undefined
    },
  )
  const file = await Promise.race([reading, late])
  if (!file) next.length = 0
  return file
}

/** Only a readable host may precede the converter. The Finder still
 * waits for a converter failure, and only follows a host refusal. */
function original(url: string, others: OtherReaders, next: NextReader[]) {
  return async (left: AbortSignal) => {
    next.length = 0
    const signal = AbortSignal.any([left, AbortSignal.timeout(4000)])
    const stream = await import('./embedded-audio-stream').catch(() => {
      // The optional local reader failed to load. Keep the server reader.
      others.originalUnread?.({ origin: 'unreachable' })
      return undefined
    })
    if (!stream || left.aborted) return
    const { file, blocked, why } = await stream.originalFile(url, signal)
    if (signal.aborted) {
      file?.dispose()
      if (left.aborted) return
      const timeout = { origin: 'unreachable' } as const
      others.originalUnread?.(timeout)
      queueFallbacks(url, others, next, stream, false, timeout)
      return
    }
    if (file) return byPosition(file)
    others.originalUnread?.(why)
    queueFallbacks(url, others, next, stream, blocked, why)
  }
}

function queueFallbacks(
  url: string,
  others: OtherReaders,
  next: NextReader[],
  stream: typeof import('./embedded-audio-stream'),
  blocked: boolean,
  why: Unread,
) {
  const proxy = others.proxy
  if (why.origin === 'unreachable' && mayRelay(url))
    next.push((left) => relay(url, others, left, stream))
  if (blocked && proxy)
    next.push(
      Object.assign(
        async (left: AbortSignal) => {
          const read = await stream.openProxy(
            new URL(proxy, location.href).href,
            others.unread,
            left,
          )
          return read && byPosition(read)
        },
        { finder: true as const },
      ),
    )
}

/** Only this browser's previously authorized Motor can relay the original.
 * Its range reader needs no ffmpeg or HLS session. */
function mayRelay(url: string) {
  const link = new URL(url, location.href)
  return (
    link.protocol === 'https:' &&
    !link.username &&
    !link.password &&
    metLocalService(browserStorage())
  )
}

async function relayPath(
  url: string,
  others: OtherReaders,
  left: AbortSignal,
  signal: AbortSignal,
) {
  const local = await knownLocalService(browserStorage(), (input, init) =>
    fetch(input, { ...init, signal, redirect: 'error', credentials: 'omit' }),
  )
  if (!local || signal.aborted) {
    if (!left.aborted) others.motorUnread?.({ origin: 'unreachable' })
    return
  }
  return openLocal(local, { url })
}

async function relay(
  url: string,
  others: OtherReaders,
  left: AbortSignal,
  stream: typeof import('./embedded-audio-stream'),
) {
  const signal = AbortSignal.any([left, AbortSignal.timeout(4000)])
  const path = await relayPath(url, others, left, signal)
  if (!path || signal.aborted) return
  const { file, why } = await stream.originalFile(path, signal, 'motor')
  if (!file || signal.aborted) {
    file?.dispose()
    if (!left.aborted)
      others.motorUnread?.(signal.aborted ? { origin: 'unreachable' } : why)
    return
  }
  return byPosition(file)
}

/** The file's tracks for the audio list; undefined when one audio track plays
 * as it is, or `openTracks` gives none. A converter that rests still lists
 * them (#2936): choosing one tries it again. */
export async function listTracks(
  url: string,
  { converted, proxy, read, signal, unread }: OtherReaders = {},
) {
  const file = await openTracks(url, {
    preferOriginal: true,
    converted: converted && { ...converted, ask: converted.about },
    proxy,
    signal,
    unread,
  })
  if (file) read?.(file)
  if (!file || file.tracks.length > 1 || file.tracks[0]?.converts) return file
  file.dispose()
  return undefined
}

/** `file` with its tracks numbered from 1, in order, as the converter's are:
 * a track is the same one whoever reads the link. */
function byPosition(file: EmbeddedFile): EmbeddedFile {
  const own = (position: number) =>
    file.tracks.find((track) => track.position === position)?.id ?? position
  return {
    ...file,
    tracks: file.tracks.map((track) => ({ ...track, id: track.position })),
    play: (element, track, time, lost) =>
      file.play(element, own(track), time, lost),
    start: (element, track, time, lost) =>
      file.start(element, own(track), time, lost),
  }
}

/** Gives the file another way; undefined when it does not. */
type NextReader = {
  (signal: AbortSignal): Promise<EmbeddedFile | undefined>
  /** The Finder's own path, which need not wait for all of a mute converter. */
  finder?: true
}

function matchesTrack(
  current: EmbeddedFile,
  original: EmbeddedFile,
  track: number,
) {
  const wanted = current.tracks.find((item) => item.id === track)
  const actual = original.tracks.find((item) => item.id === track)
  if (!wanted || !actual || actual.role !== wanted.role) return false
  return (
    !wanted.language ||
    languageBase(wanted.language) === languageBase(actual.language ?? '')
  )
}

/** A Real-Debrid link, which the next reader gives once one of them fails, by
 * the same track and at the same place. */
class LinkFile implements EmbeddedFile {
  private disposed = false
  private readonly left = new AbortController()
  private changing?: Promise<boolean>
  /** What the page read of the link holds when the converter plays it. */
  wrongColours?: boolean

  constructor(
    private file: EmbeddedFile,
    private readonly next: NextReader[],
    private readonly moved?: (left: Left) => void,
    private prefer?: (signal: AbortSignal) => Promise<EmbeddedFile | undefined>,
    /** Hears that the film goes on without a converter that said nothing. */
    private readonly muted?: () => void,
  ) {
    this.wrongColours = file.wrongColours
  }

  get reader() {
    return this.file.reader
  }

  get tracks() {
    return this.file.tracks
  }

  get duration() {
    return this.file.duration
  }

  get pictureConverts() {
    return this.file.pictureConverts
  }

  gives(track: number, time: number) {
    return this.file.gives?.(track, time) ?? Promise.resolve(true)
  }

  play: EmbeddedFile['play'] = (element, track, time, lost) =>
    this.run('play', element, track, time, lost)

  start: EmbeddedFile['start'] = (element, track, time, lost) =>
    this.run('start', element, track, time, lost)

  dispose() {
    this.disposed = true
    this.left.abort()
    this.file.dispose()
  }

  /** Concurrent switches share the same bounded queue of readers. */
  private async leave(
    file: EmbeddedFile,
    track: number,
    why: Omit<Left, 'reader'>,
  ) {
    if (why.said?.status === 451) {
      this.dispose()
      return false
    }
    if (file === this.file) {
      this.changing ??= this.change(track, why).finally(
        () => (this.changing = undefined),
      )
      await this.changing
    }
    return file !== this.file && !this.disposed
  }

  private async change(track: number, why: Omit<Left, 'reader'>) {
    while (this.next.length) {
      const read = this.next.shift()!
      if (this.disposed) return false
      // One that throws is one that gives nothing: `why` is what she hears.
      const file = await read(this.left.signal).catch((error: unknown) => {
        if (error instanceof RestrictedFile) {
          this.dispose()
          throw error
        }
        return undefined
      })
      if (!file) continue
      if (!matchesTrack(this.file, file, track)) {
        file.dispose()
        continue
      }
      const { reader } = this.file
      this.file.dispose()
      this.file = file
      this.wrongColours ||= file.wrongColours
      if (this.disposed) file.dispose()
      else this.moved?.({ reader, ...why })
      return true
    }
    return false
  }

  private async hurryOnce(track: number, converterMs: number) {
    this.changing = this.hurry(track, converterMs)
      .then(() => !this.disposed)
      .finally(() => (this.changing = undefined))
    return this.changing
  }

  /** The Finder's own path in place of a converter that said nothing yet. The
   * converter stays next in line, for its whole time. */
  private async hurry(track: number, converterMs: number) {
    const started = performance.now()
    const converted = this.file
    const read = this.next.shift()!
    const signal = AbortSignal.any([
      this.left.signal,
      AbortSignal.timeout(FINDER_MS),
    ])
    const file = await read(signal).catch((error: unknown) => {
      if (error instanceof RestrictedFile) {
        this.dispose()
        throw error
      }
      return undefined
    })
    if (!file) return
    if (signal.aborted || !matchesTrack(converted, file, track)) {
      file.dispose()
      return
    }
    this.next.unshift(async () => converted)
    this.file = file
    this.wrongColours ||= file.wrongColours
    this.muted?.()
    this.moved?.({
      reader: 'converter',
      reason: 'converter',
      said: MUTE,
      timing: { converterMs, proxyMs: Math.round(performance.now() - started) },
    })
  }

  private async choose(track: number, read: NonNullable<LinkFile['prefer']>) {
    this.prefer = undefined
    const { signal } = this.left
    const file = await read(signal).catch((error: unknown) => {
      if (error instanceof RestrictedFile) this.dispose()
      throw error
    })
    if (!file) return
    this.wrongColours ||= file.wrongColours
    if (
      signal.aborted ||
      file.pictureConverts ||
      !matchesTrack(this.file, file, track)
    ) {
      file.dispose()
      return
    }
    const converted = this.file
    this.next.unshift(async () => converted)
    this.file = file
  }

  /** The file as it is read now. */
  private async ready(track: number) {
    // Another voice, chosen while the film changes readers.
    if (this.changing) await this.changing
    if (this.prefer) await this.choose(track, this.prefer)
    if (this.disposed) throw new EmbeddedSwitchError('connection')
    return this.file
  }

  /** Calls `leave` when the converter of a play that starts said nothing in
   * time and the Finder's own path is next. */
  private watchMute(
    way: Place['way'],
    playback: EmbeddedPlayback,
    leave: (converterMs: number) => void,
  ) {
    if (way !== 'start' || !playback.mute || !this.next[0]?.finder) return 0
    const started = performance.now()
    return window.setTimeout(() => {
      const elapsed = Math.round(performance.now() - started)
      if (playback.mute?.()) leave(elapsed)
    }, MUTE_MS)
  }

  private async run(
    way: Place['way'],
    element: HTMLVideoElement,
    track: number,
    time: number,
    lost: Lost = () => undefined,
  ): Promise<EmbeddedPlayback> {
    const file = await this.ready(track)
    if (!this.next.length) return file[way](element, track, time, lost)
    let stopped = false
    let playback: EmbeddedPlayback | undefined
    let timer = 0
    const goOn = async (
      reason: SwitchFailure,
      said?: ConverterAnswer,
      converterMs?: number,
    ) => {
      window.clearTimeout(timer)
      const place = placeOf(element, { way, at: time })
      // Its reads end, and so does what it does on a seek.
      playback?.stop()
      playback = undefined
      const change =
        converterMs === undefined
          ? this.leave(file, track, { reason, said })
          : this.hurryOnce(track, converterMs)
      const changed = await change.catch((error: unknown) => {
        // A restricted original ends this file even after the converter failed.
        said = failureOf(error, 'connection').converter ?? said
        return false
      })
      if (changed && !stopped)
        playback = await this.run(
          place.way,
          element,
          track,
          place.at,
          lost,
          // `lost` tells why the first reader stopped, as when none is left.
        ).catch(() => undefined)
      if (stopped) playback?.stop()
      else if (!playback) lost(reason, said)
    }
    try {
      playback = await file[way](
        element,
        track,
        time,
        (reason, said) => void goOn(reason, said),
      )
      timer = this.watchMute(
        way,
        playback,
        (ms) => void goOn('converter', MUTE, ms),
      )
    } catch (error) {
      const { reason, converter: said } = failureOf(error, 'format')
      if (!(await this.leave(file, track, { reason, said }))) throw error
      return this.run(way, element, track, time, lost)
    }
    return {
      stop: () => {
        stopped = true
        window.clearTimeout(timer)
        playback?.stop()
      },
    }
  }
}

type Place = { way: 'play' | 'start'; at: number }

/** Where the film goes on: before its first frame the element stands at 0,
 * wherever it starts; later, from where it is. */
const placeOf = (element: HTMLVideoElement, start: Place): Place =>
  element.readyState === HTMLMediaElement.HAVE_NOTHING ||
  (element.readyState === HTMLMediaElement.HAVE_METADATA &&
    !element.currentTime)
    ? start
    : { way: 'play', at: element.currentTime }

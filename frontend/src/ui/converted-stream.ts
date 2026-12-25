// Real-Debrid's converted version of a file, for a page that may not read the
// file itself (#2879): its links have no CORS, so a second audio track, Dolby
// sound or an HEVC picture was out of reach without the Motor. The converter
// starts at any second and answers in fragmented MP4, but ends each answer
// after some 30 to 55 seconds of film, often in the middle of a fragment. So
// the page keeps the whole fragments of a piece, sees in the buffer how far
// they went, and asks for the next one from there, before the film gets to it.

import { audioRole } from '@filmes/finder/embedded-audio'
import {
  converterFailed,
  converterWorked,
  pieceAddress,
  type ConvertedFile,
} from '@filmes/finder/converted-file'
import {
  attach,
  covers,
  EmbeddedSwitchError,
  failureOf,
  playable,
  type ConverterAnswer,
  type EmbeddedFile,
} from './embedded-file'

const TYPE = 'video/mp4; codecs="avc1.640028, mp4a.40.2"'
/** Seconds of film past the playhead before the next piece is asked for: a
 * piece takes some 3 s to start and comes at twice the film's speed. */
const AHEAD = 30
/** Seconds before the playhead kept for a short seek back. */
const BEHIND = 15
/** Pieces in a row that may bring nothing, and the wait after each: at times
 * the converter answers with no film at all, and the same request works a
 * second later (#2936). */
const EMPTY_PIECES = 3
const RETRY_MS = 1000
/** A piece that sends nothing for this long is over. */
const SILENCE_MS = 10_000
/** The same before its first film, which takes some 3 s, over all the pieces
 * asked: a converter that is down says nothing for 20 s, and the file itself
 * must still open before the player takes the play for a stalled one. */
const FIRST_SILENCE_MS = 7000
/** Seconds a seek may land past the film buffered and still wait for the
 * piece in flight, which gets there before a new one starts. */
const SOON = 6
/** The converter may stop this short of the length it says. */
const ENDING = 5

/** The converter's codec names as Media Source Extensions know them; any
 * other is one the browser does not play. */
const SOUND: Record<string, string> = {
  aac: 'mp4a.40.2',
  mp3: 'mp3',
  opus: 'opus',
  flac: 'flac',
  ac3: 'ac-3',
  eac3: 'ec-3',
}
const PICTURE: Record<string, string> = {
  h264: 'avc1.640028',
  hevc: 'hvc1.2.4.L120.90',
  av1: 'av01.0.08M.08',
}

/** Whether the browser plays the codec from the file itself. */
function playsCodec(kind: 'audio' | 'video', name: string | undefined) {
  if (name === undefined) return true
  const codec = (kind === 'audio' ? SOUND : PICTURE)[name]
  return (
    codec !== undefined &&
    MediaSource.isTypeSupported(`${kind}/mp4; codecs="${codec}"`)
  )
}

/** The file through its pieces; undefined where the page cannot feed them
 * to a <video>. */
export function convertedFile(file: ConvertedFile): EmbeddedFile | undefined {
  if (
    typeof MediaSource === 'undefined' ||
    !MediaSource.isTypeSupported(TYPE) ||
    !file.audio.length
  )
    return undefined
  const begin = async (element: HTMLVideoElement, id: number) => {
    const audio = file.audio[id - 1]
    if (!audio) throw new EmbeddedSwitchError('format')
    const media = new MediaSource()
    try {
      await attach(element, media)
      media.duration = file.duration
      return new Pieces(element, media, file, audio.track)
    } catch (error) {
      throw failureOf(error, 'format')
    }
  }
  return {
    reader: 'converter',
    pictureConverts: !playsCodec('video', file.video),
    tracks: file.audio.map(({ language, codec, channels }, index) => ({
      id: index + 1,
      position: index + 1,
      language,
      channels: channels === undefined ? undefined : Math.ceil(channels),
      codec: codec?.toUpperCase(),
      role: audioRole({ language }),
      ...(playsCodec('audio', codec) ? {} : { converts: true as const }),
    })),
    play: async (element, id, time, lost) => {
      const stream = await begin(element, id)
      try {
        stream.seek(time)
        await stream.ready(time)
      } catch (error) {
        stream.stop()
        throw failureOf(error, 'format')
      }
      stream.lost = (error) => lost?.(error.reason, error.converter)
      return stream
    },
    start: async (element, id, time, lost) => {
      const stream = await begin(element, id)
      stream.lost = (error) => lost(error.reason, error.converter)
      stream.seek(time)
      return stream
    },
    gives: async (id, time) => {
      const audio = file.audio[id - 1]
      if (!audio) return false
      const over = new AbortController()
      const signal = AbortSignal.any([
        over.signal,
        AbortSignal.timeout(FIRST_SILENCE_MS),
      ])
      try {
        let boxes = 0
        for await (const _ of filmFrom(file, audio.track, time, signal)) {
          // The header alone is not film yet.
          if (++boxes < 2) continue
          converterWorked()
          return true
        }
      } catch {
        // Down, or silent for too long.
      } finally {
        over.abort()
      }
      return false
    },
    dispose: () => undefined,
  }
}

/** The whole boxes of the piece that starts at the second `at`, as they come:
 * the header first, then each fragment. */
export async function* filmFrom(
  file: ConvertedFile,
  audio: string,
  at: number,
  signal: AbortSignal,
) {
  const { body, ok } = await fetch(pieceAddress(file, audio, Math.floor(at)), {
    signal,
    referrerPolicy: 'no-referrer',
  })
  if (!ok || !body) return
  const fragments = new Fragments()
  const reader = body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    for (const bytes of fragments.add(value)) yield placed(bytes)
  }
}

/** Real-Debrid counts where each track's data is from its fragment's start,
 * without the flag that says so (`default-base-is-moof`). Browsers assume it;
 * Mediabunny goes by the standard and reads the sound from the wrong place
 * (#2936). */
function placed(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer)
  const inside = (from: number, to: number, path: readonly string[]) => {
    for (let at = from; at + 8 <= to; at += view.getUint32(at)) {
      if (NAME.decode(bytes.subarray(at + 4, at + 8)) !== path[0]) continue
      if (path.length > 1)
        inside(at + 8, at + view.getUint32(at), path.slice(1))
      else view.setUint8(at + 9, view.getUint8(at + 9) | 0x02)
    }
  }
  inside(0, bytes.length, ['moof', 'traf', 'tfhd'])
  return bytes
}

const NAME = new TextDecoder()

/** The MP4 cut in what the buffer takes whole: the header (`ftyp` and
 * `moov`), then each fragment (`moof` and `mdat`). What is left when the
 * answer ends is half a fragment. */
class Fragments {
  private pending = new Uint8Array(0)

  add(bytes: Uint8Array) {
    const whole: Uint8Array<ArrayBuffer>[] = []
    const joined = new Uint8Array(this.pending.length + bytes.length)
    joined.set(this.pending)
    joined.set(bytes, this.pending.length)
    const view = new DataView(joined.buffer)
    let from = 0
    let at = 0
    while (at + 8 <= joined.length) {
      const size = view.getUint32(at)
      if (size < 8) throw new EmbeddedSwitchError('format')
      if (at + size > joined.length) break
      const name = NAME.decode(joined.subarray(at + 4, at + 8))
      at += size
      if (name !== 'moov' && name !== 'mdat') continue
      whole.push(joined.slice(from, at))
      from = at
    }
    this.pending = joined.slice(from)
    return whole
  }
}

class Pieces {
  private readonly buffer: SourceBuffer
  private run?: AbortController
  private failure?: EmbeddedSwitchError
  private failed?: (error: EmbeddedSwitchError) => void
  /** Where the film started, and the piece in flight. */
  private from = 0
  private asked = 0
  /** The converter gave some of this film. */
  private works = false
  /** What it did last, when it gave no film. */
  private answer: ConverterAnswer = { answer: 'empty' }
  /** Hears a failure once the element plays. */
  lost?: (error: EmbeddedSwitchError) => void
  private readonly stopped = new AbortController()

  constructor(
    private readonly element: HTMLVideoElement,
    private readonly media: MediaSource,
    private readonly file: ConvertedFile,
    private readonly audio: string,
  ) {
    this.buffer = media.addSourceBuffer(TYPE)
    element.addEventListener(
      'seeking',
      () => {
        const time = element.currentTime
        const { asked } = this
        const soon = time >= asked && time < this.reached(asked) + SOON
        // The browser waits for good at a place just before its buffer, and
        // no piece in flight goes back for it (#3343).
        if (!soon && !covers(element, time, 0)) this.seek(time)
      },
      { signal: this.stopped.signal },
    )
  }

  ready(time: number) {
    return playable(this.element, time, (failed) => {
      this.failed = failed
      return this.failure
    })
  }

  /** Drops the pieces in flight and starts at `time`. */
  seek(time: number) {
    this.run?.abort()
    const run = new AbortController()
    this.run = run
    this.from = time
    void this.follow(time, run.signal).catch((error: unknown) => {
      if (run.signal.aborted) return
      const failure = failureOf(error, 'connection')
      this.failure = failure
      if (this.lost) this.lost(failure)
      else this.failed?.(failure)
    })
  }

  /** One piece after the other, from `time` to the end of the film. */
  private async follow(time: number, signal: AbortSignal) {
    let at = Math.floor(time)
    let empty = 0
    const until = Date.now() + FIRST_SILENCE_MS
    this.asked = at
    // What an earlier place left would fill the browser's buffer.
    if (this.buffer.buffered.length)
      await this.update(() => this.buffer.remove(0, Infinity), signal)
    while (!signal.aborted) {
      this.asked = at
      await this.room(at, signal)
      if (signal.aborted) return
      const reached = await this.piece(
        at,
        this.works ? SILENCE_MS : until - Date.now(),
        signal,
      )
      if (signal.aborted) return
      const ended = Math.max(at, reached) >= this.file.duration - ENDING
      if (Math.floor(reached) > at) {
        if (!this.works) converterWorked()
        this.works = true
        at = Math.floor(reached)
        empty = 0
        if (reached < this.file.duration - 1) continue
      }
      if (ended && (empty > 0 || reached >= this.file.duration - 1))
        return this.end(signal)
      empty++
      if (
        empty >= EMPTY_PIECES ||
        (!this.works && Date.now() + RETRY_MS >= until)
      ) {
        if (!this.works) converterFailed(this.file)
        throw new EmbeddedSwitchError(
          this.works || !navigator.onLine ? 'connection' : 'converter',
          this.answer,
        )
      }
      await new Promise((resolve) => window.setTimeout(resolve, RETRY_MS))
    }
  }

  /** Buffers the piece that starts at `at`, which has `patience` ms to begin,
   * and gives how far the film now goes without a gap. An answer cut short is
   * how a piece ends. */
  private async piece(at: number, patience: number, signal: AbortSignal) {
    const fragments = new Fragments()
    const silence = new AbortController()
    let timer = 0
    const heard = (wait = this.works ? SILENCE_MS : FIRST_SILENCE_MS) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => silence.abort(), wait)
    }
    try {
      heard(patience)
      this.answer = { answer: 'empty' }
      const { body, ok, status } = await fetch(
        pieceAddress(this.file, this.audio, at),
        {
          signal: AbortSignal.any([signal, silence.signal]),
          referrerPolicy: 'no-referrer',
        },
      )
      if (!ok) this.answer = { answer: 'refused', status }
      if (!ok || !body) return at
      const reader = body.getReader()
      let first = true
      for (;;) {
        const { done, value } = await reader.read()
        if (done || signal.aborted) break
        heard()
        for (const fragment of fragments.add(value)) {
          await this.append(fragment, first ? at : undefined, signal)
          first = false
        }
      }
    } catch (error) {
      // The network's failures are TypeErrors; the buffer's are not.
      const over = signal.aborted || silence.signal.aborted
      if (!over && !(error instanceof TypeError)) throw error
      this.answer = { answer: over ? 'silent' : 'unreachable' }
    } finally {
      window.clearTimeout(timer)
    }
    return this.reached(at)
  }

  private reached(at: number) {
    const { buffered } = this.buffer
    for (let index = 0; index < buffered.length; index++)
      if (buffered.start(index) <= at + 0.5 && buffered.end(index) > at)
        return buffered.end(index)
    return at
  }

  /** Waits while the film is buffered AHEAD seconds past the playhead. */
  private room(at: number, signal: AbortSignal) {
    const { element } = this
    // A fresh element says 0 until the first piece gives it metadata.
    const near = () =>
      at <=
      AHEAD +
        (element.readyState === HTMLMediaElement.HAVE_NOTHING
          ? Math.max(element.currentTime, this.from)
          : element.currentTime)
    if (near()) return
    return new Promise<void>((resolve) => {
      const stop = new AbortController()
      const check = () => {
        if (!signal.aborted && !near()) return
        stop.abort()
        resolve()
      }
      element.addEventListener('timeupdate', check, { signal: stop.signal })
      element.addEventListener('seeking', check, { signal: stop.signal })
      signal.addEventListener('abort', check, { signal: stop.signal })
    })
  }

  private idle() {
    if (!this.buffer.updating) return
    return new Promise<void>((resolve) =>
      this.buffer.addEventListener('updateend', () => resolve(), {
        once: true,
      }),
    )
  }

  private async update(change: () => void, signal: AbortSignal) {
    await this.idle()
    if (signal.aborted || this.media.readyState === 'closed') return
    change()
    await this.idle()
  }

  /** `offset` is there on a piece's header: its own clock starts at 0. */
  private async append(
    fragment: Uint8Array<ArrayBuffer>,
    offset: number | undefined,
    signal: AbortSignal,
  ) {
    const { buffer } = this
    const until = this.element.currentTime - BEHIND
    if (buffer.buffered.length && buffer.buffered.start(0) < until)
      await this.update(() => buffer.remove(0, until), signal)
    await this.update(() => {
      if (offset !== undefined) buffer.timestampOffset = offset
      buffer.appendBuffer(fragment)
    }, signal)
  }

  private async end(signal: AbortSignal) {
    await this.idle()
    if (!signal.aborted && this.media.readyState === 'open')
      this.media.endOfStream()
  }

  stop() {
    this.stopped.abort()
    this.run?.abort()
    this.failed = undefined
  }
}

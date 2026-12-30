// Real-Debrid's converted version of a file, for a page that may not read the
// file itself (#2879): its links have no CORS, so a second audio track, Dolby
// sound or an HEVC picture was out of reach without the Motor. The converter
// starts at any second and answers in fragmented MP4, but ends each answer
// after some 30 to 55 seconds of film, often in the middle of a fragment. So
// the page keeps the whole fragments of a piece, sees in the buffer how far
// they went, and asks for the next one from there, before the film gets to it.

import { readFilm } from '@filmes/finder/media-reading'
import { audioRole } from '@filmes/finder/embedded-audio'
import {
  ConversionFailures,
  converterFailed,
  converterWorked,
  conversionExhausted,
  conversionResponse,
  pieceAddress,
  type ConvertedFile,
  type Conversion,
} from '@filmes/finder/converted-file'
import { secondsAhead } from '@filmes/finder/playback-outcome'
import { FilmAhead, isFull } from './film-ahead'
import {
  attach,
  covers,
  EmbeddedSwitchError,
  failureOf,
  playable,
  type ConverterAnswer,
  type EmbeddedFile,
} from './embedded-file'
import { boxName, CONVERTED_TYPE, Fragments } from './mp4-fragments'

/** Seconds before the playhead kept for a short seek back. */
const BEHIND = 15
/** Pieces in a row that may bring nothing, and the wait after each: at times
 * the converter answers with no film at all, and the same request works a
 * second later (#2936). */
const EMPTY_PIECES = 3
const RETRY_MS = 1000
/** A piece that sends nothing for this long is over. */
const SILENCE_MS = 10_000
/** The same before its first film, which takes some 3 s on warm starts and up
 * to ~15 s on cold starts, over all the pieces asked: a converter that is down
 * says nothing for 20 s, and the file itself must still open before the player
 * takes the play for a stalled one (#4050). */
const FIRST_SILENCE_MS = 15_000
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
export function convertedFile(
  file: ConvertedFile,
  failures = new ConversionFailures(),
  trouble?: Conversion['trouble'],
): EmbeddedFile | undefined {
  if (
    typeof MediaSource === 'undefined' ||
    !MediaSource.isTypeSupported(CONVERTED_TYPE) ||
    !file.audio.length
  )
    return undefined
  const left = new AbortController()
  const begin = async (element: HTMLVideoElement, id: number) => {
    const audio = file.audio[id - 1]
    if (!audio) throw new EmbeddedSwitchError('format')
    const media = new MediaSource()
    try {
      await attach(element, media)
      media.duration = file.duration
      return new Pieces(element, media, file, audio.track, failures, trouble)
    } catch (error) {
      throw failureOf(error, 'format')
    }
  }
  return {
    reader: 'converter',
    duration: file.duration,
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
      if (lost) stream.lost = (error) => lost(error.reason, error.converter)
      return stream
    },
    start: async (element, id, time, lost) => {
      const stream = await begin(element, id)
      stream.lost = (error) => lost(error.reason, error.converter)
      stream.seek(time)
      return stream
    },
    gives: (id, time) => probe(file, failures, id, time, left.signal, trouble),
    dispose: () => left.abort(),
  }
}

async function probe(
  file: ConvertedFile,
  failures: ConversionFailures,
  id: number,
  time: number,
  left: AbortSignal,
  trouble: Conversion['trouble'],
): Promise<boolean | 'refused'> {
  const audio = file.audio[id - 1]
  if (!audio || left.aborted) return false
  const piece = failures.piece(file, audio.track, time)
  if (piece.previous?.answer === 'refused') return 'refused'
  const over = new AbortController()
  const signal = AbortSignal.any([
    left,
    over.signal,
    AbortSignal.timeout(FIRST_SILENCE_MS),
  ])
  const answer: ConverterAnswer = { stage: 'first_byte', answer: 'empty' }
  try {
    let boxes = 0
    for await (const _ of filmFrom(file, audio.track, time, signal, answer)) {
      if (left.aborted) return false
      if (++boxes < 2) continue
      piece.recovered()
      converterWorked()
      failures.gave(file)
      return true
    }
  } finally {
    over.abort()
  }
  return failedProbe(left, answer, piece, trouble)
}

/** Only a refusal rules out another probe. Leaving the page is not a failure. */
function failedProbe(
  left: AbortSignal,
  answer: ConverterAnswer,
  piece: ReturnType<ConversionFailures['piece']>,
  trouble: Conversion['trouble'],
): false | 'refused' {
  if (left.aborted) return false
  const refused = answer.answer === 'refused'
  if (refused) piece.fail(answer)
  trouble?.('probe', answer)
  return refused ? 'refused' : false
}

/** The whole boxes of the piece that starts at the second `at`, as they come:
 * the header first, then each fragment. */
export async function* filmFrom(
  file: ConvertedFile,
  audio: string,
  at: number,
  signal: AbortSignal,
  answer: ConverterAnswer,
) {
  try {
    const { body, ok, status } = await fetch(
      pieceAddress(file, audio, Math.floor(at)),
      {
        signal,
        referrerPolicy: 'no-referrer',
      },
    )
    if (!ok) Object.assign(answer, conversionResponse(status))
    if (!ok || !body) return
    const fragments = new Fragments()
    const reader = body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      if (value.length) answer.stage = 'fragment'
      for (const bytes of fragments.add(value)) yield placed(bytes)
    }
  } catch (error) {
    answer.answer = signal.aborted
      ? 'silent'
      : error instanceof EmbeddedSwitchError
        ? 'decode'
        : 'unreachable'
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
      const size = view.getUint32(at)
      if (size < 8 || at + size > to) throw new EmbeddedSwitchError('format')
      if (boxName(bytes, at) !== path[0]) continue
      if (path.length > 1) inside(at + 8, at + size, path.slice(1))
      else {
        if (size < 10) throw new EmbeddedSwitchError('format')
        view.setUint8(at + 9, view.getUint8(at + 9) | 0x02)
      }
    }
  }
  inside(0, bytes.length, ['moof', 'traf', 'tfhd'])
  return bytes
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
  /** Something came, film or not. */
  private spoke = false
  /** What it did last, when it gave no film. */
  private answer: ConverterAnswer = { answer: 'empty', stage: 'first_byte' }
  /** Hears a failure once the element plays. */
  lost?: (error: EmbeddedSwitchError) => void
  private readonly stopped = new AbortController()
  private readonly ahead: FilmAhead

  constructor(
    private readonly element: HTMLVideoElement,
    private readonly media: MediaSource,
    private readonly file: ConvertedFile,
    private readonly audio: string,
    private readonly failures: ConversionFailures,
    private readonly trouble: Conversion['trouble'],
  ) {
    this.buffer = media.addSourceBuffer(CONVERTED_TYPE)
    element.addEventListener(
      'error',
      (event) => {
        if (element.error?.code !== 3 || this.failure) return
        const answer = this.failures.decode(
          file,
          audio,
          element.currentTime || this.from,
        )
        if (!this.lost && !this.failed) return
        // Only the reader handling the failure advances to the next route.
        event.stopImmediatePropagation()
        this.run?.abort()
        this.fail(new EmbeddedSwitchError('format', answer))
      },
      { capture: true, signal: this.stopped.signal },
    )
    this.ahead = new FilmAhead(
      element,
      // A fresh element says 0 until the first piece gives it metadata.
      () =>
        element.readyState === HTMLMediaElement.HAVE_NOTHING
          ? Math.max(element.currentTime, this.from)
          : element.currentTime,
      secondsAhead,
      this.stopped.signal,
    )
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

  async ready(time: number) {
    try {
      await playable(this.element, time, (failed) => {
        this.failed = failed
        return this.failure
      })
    } catch (error) {
      // A track switch has its own deadline and may expire before the read.
      if (this.failure || this.run?.signal.aborted) throw error
      const failure = failureOf(error, 'format')
      const stage =
        this.reached(this.from) > this.from ? 'playback' : this.answer.stage
      const answer: ConverterAnswer = {
        stage,
        answer: failure.reason === 'connection' ? 'silent' : 'decode',
      }
      this.failures.piece(this.file, this.audio, this.from).fail(answer)
      throw new EmbeddedSwitchError(failure.reason, answer)
    } finally {
      this.failed = undefined
    }
  }

  /** Drops the pieces in flight and starts at `time`. */
  seek(time: number) {
    this.run?.abort()
    const run = new AbortController()
    this.run = run
    this.from = time
    void this.follow(time, run.signal).catch((error: unknown) => {
      if (run.signal.aborted) return
      this.fail(failureOf(error, 'connection'))
    })
  }

  private fail(failure: EmbeddedSwitchError) {
    this.failure = failure
    if (this.lost) this.lost(failure)
    else this.failed?.(failure)
  }

  private request(at: number, time: number, empty: number) {
    const piece = this.failures.request(
      this.file,
      this.audio,
      at,
      time,
      empty === EMPTY_PIECES - 1,
      this.answer,
    )
    if (piece.previous) {
      const reason =
        piece.previous.answer === 'decode'
          ? 'format'
          : this.works
            ? 'connection'
            : 'converter'
      throw new EmbeddedSwitchError(reason, piece.previous)
    }
    return piece
  }

  /** The converter gave film: the first of it says that it works. */
  private gave() {
    if (!this.works) {
      converterWorked()
      this.failures.gave(this.file)
    }
    this.works = true
  }

  /** The converter gave no film in all its tries: what the read ends with. */
  private gaveNone() {
    this.failures.gaveNone(this.file, this.answer)
    if (
      !this.works &&
      this.answer.answer === 'refused' &&
      this.answer.status !== 451
    )
      converterFailed(this.file)
    return new EmbeddedSwitchError(
      this.works || !navigator.onLine ? 'connection' : 'converter',
      this.answer,
    )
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
      await this.ahead.room(at, signal)
      if (signal.aborted) return
      const piece = this.request(at, time, empty)
      const reached = await this.piece(
        piece.start,
        this.works ? SILENCE_MS : until - Date.now(),
        signal,
      )
      if (signal.aborted) return
      const ended = Math.max(at, reached) >= this.file.duration - ENDING
      if (Math.floor(reached) > at) {
        if (this.answer.answer !== 'empty') this.trouble?.('cut', this.answer)
        this.gave()
        at = Math.floor(reached)
        empty = 0
        if (reached < this.file.duration - 1) continue
      }
      if (
        this.answer.answer !== 'refused' &&
        at > time &&
        ended &&
        (empty > 0 || reached >= this.file.duration - 1)
      )
        return this.end(signal)
      empty++
      if (
        conversionExhausted(this.answer, empty, {
          limit: EMPTY_PIECES,
          delay: RETRY_MS,
          deadline: this.works ? Infinity : until,
        })
      ) {
        piece.fail(this.answer, reached)
        throw this.gaveNone()
      }
      this.trouble?.('retry', this.answer)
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
    const deadline = Date.now() + patience
    const heard = (wait: number) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => silence.abort(), wait)
    }
    try {
      heard(patience)
      this.answer = { answer: 'empty', stage: 'first_byte' }
      const { body, ok, status } = await fetch(
        pieceAddress(this.file, this.audio, at),
        {
          signal: AbortSignal.any([signal, silence.signal]),
          referrerPolicy: 'no-referrer',
        },
      )
      if (signal.aborted) return at
      if (!ok) this.answer = conversionResponse(status)
      if (!ok || !body) return at
      const reader = body.getReader()
      let first = true
      for (;;) {
        const { done, value } = await readFilm(this.element, signal, reader)
        if (done || signal.aborted) break
        if (value.length) {
          this.answer.stage = 'fragment'
          this.spoke = true
        }
        // A full buffer waits for the film to go on, not for the converter.
        window.clearTimeout(timer)
        for (const fragment of fragments.add(value)) {
          await this.append(fragment, first ? at : undefined, signal)
          first = false
        }
        await this.ahead.turn(signal)
        heard(this.reached(at) > this.from ? SILENCE_MS : deadline - Date.now())
      }
    } catch (error) {
      // The network's failures are TypeErrors; the buffer's are not.
      if (signal.aborted) return at
      const over = silence.signal.aborted
      if (!over && !(error instanceof TypeError)) {
        const answer = { ...this.answer, answer: 'decode' } as const
        this.failures.piece(this.file, this.audio, at).fail(answer)
        throw new EmbeddedSwitchError(failureOf(error, 'format').reason, answer)
      }
      this.answer = { ...this.answer, answer: over ? 'silent' : 'unreachable' }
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
    for (;;) {
      const until = this.element.currentTime - BEHIND
      if (buffer.buffered.length && buffer.buffered.start(0) < until)
        await this.update(() => buffer.remove(0, until), signal)
      try {
        return await this.update(() => {
          if (offset !== undefined) buffer.timestampOffset = offset
          buffer.appendBuffer(fragment)
        }, signal)
      } catch (error) {
        if (!isFull(error) || !(await this.ahead.full(signal))) throw error
      }
    }
  }

  private async end(signal: AbortSignal) {
    await this.idle()
    if (!signal.aborted && this.media.readyState === 'open')
      this.media.endOfStream()
  }

  mute() {
    return !this.spoke && this.failure === undefined
  }

  stop() {
    this.stopped.abort()
    this.run?.abort()
    this.failed = undefined
  }
}

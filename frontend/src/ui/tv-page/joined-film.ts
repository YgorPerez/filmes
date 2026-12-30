import type { MotorRead } from './cast-motor'
import {
  type ConversionFailures,
  type ConversionFailure,
  conversionExhausted,
  conversionResponse,
  pieceAddress,
  type ConvertedFile,
} from '@filmes/finder/converted-file'
import { errorCode } from '@filmes/finder/failure-report'
import { readBy, readFilm } from '@filmes/finder/media-reading'
import { covers } from '../embedded-file'
import { isFull } from '../film-ahead'
import { CONVERTED_TYPE, Fragments } from '../mp4-fragments'
import { FIRST_MS } from './player'
import type { Troubles } from './trouble'
import { wait } from './wait'

// The converted version of a file on the page of a TV (#4026): the converter
// ends each answer after some 30 to 55 seconds of film, so the page asks for
// the next one from where the buffer got to, as the site does
// (`converted-stream.ts`). This one runs on Chromium 68, where a listener
// takes no `signal`, and holds little: an old Chromecast has room for some
// 30 MB of video. Times are in seconds.

const MOST_BYTES = 24 * 1024 * 1024
/** Held ahead at most, and the least it waits on, however heavy. */
const AHEAD = 60
const LEAST = 8
/** Kept for a short jump back. */
const BEHIND = 5
/** A jump this far past the buffer waits for the piece on its way. */
const SOON = 6
/** The converter may stop this short of the length it says. */
const ENDING = 5
/** Pieces in a row that may bring nothing. */
const EMPTY = 4
const RETRY_MS = 1000
/** A piece that says nothing for this long is over. */
const SILENCE_MS = 10_000
const CHECK_MS = 250

/** Leave up to seven seconds for a second connection, after the usual backoff.
 * A short opening splits the available read time equally. Only silence before
 * the first byte gives up this time, never a fragment already in flight. */
function firstByteWait(deadline: number, retry: boolean) {
  if (deadline === Infinity) return SILENCE_MS
  const left = deadline - Date.now()
  if (!retry || left <= RETRY_MS) return left
  const reading = left - RETRY_MS
  return reading - Math.min(7000, reading / 2)
}

const reasonOf = (error: unknown) => errorCode((error as Error).name)
/** Why a piece brought nothing: this page gave up on it, or it was cut. */
const emptyOf = (error: unknown, { aborted }: AbortSignal) =>
  aborted ? 'no_answer' : reasonOf(error)

/** Whether the converter ended the piece, or this page did: the network's
 * failures are TypeErrors, and the buffer's are not. */
const isCut = (error: unknown, { aborted }: AbortSignal) =>
  aborted || error instanceof TypeError

/** The piece did not come: it was cut, or said nothing in its time. A status is
 * an answer of the converter. */
const isLate = ({ answer, status }: ConversionFailure) =>
  status === undefined && (answer === 'silent' || answer === 'unreachable')

/** The pieces from one place on, until another place or track is asked. */
type Run = { answer: ConversionFailure; over: boolean; leave: () => void }

type Heard = {
  motor?: MotorRead
  /** The film is on from here, by the first piece. */
  works: () => void
  /** Nothing more comes, because the connection dropped (`media_stalled`), or
   * because the converter or the browser could not take the film. */
  lost: (reason: 'media_stalled' | 'media_error') => void
  failures: ConversionFailures
  trouble: Troubles
  /** How long it has now for its first film, when not `FIRST_MS`. */
  patience?: () => number | undefined
}

function pieceTimeout(abort: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  /** For `ms` more; while the buffer is full it waits for the film, not the
   * converter, and with none it is for good. */
  return (ms?: number) => {
    clearTimeout(timer)
    if (ms !== undefined) timer = setTimeout(abort, ms)
  }
}

export class JoinedFilm {
  private readonly _video: HTMLVideoElement
  private readonly _file: ConvertedFile
  private readonly _heard: Heard
  private readonly _media = new MediaSource()
  private readonly _url = URL.createObjectURL(this._media)
  private _track: string
  private _buffer: SourceBuffer | undefined
  private _run: Run | undefined
  /** Where the run started, and the piece on its way. */
  private _from: number
  private _asked = 0
  /** Each fragment in the buffer, by where the film got to with it. */
  private _held: { until: number; bytes: number }[] = []
  private _most = MOST_BYTES
  /** It holds all it may, and waits for room. */
  private _rests = false
  /** Another film reads first. */
  private _heldBack = false
  private readonly _unread: () => void

  constructor(
    video: HTMLVideoElement,
    file: ConvertedFile,
    { track, at }: { track: string; at: number },
    heard: Heard,
  ) {
    this._video = video
    this._file = file
    this._track = track
    this._from = at
    this._heard = heard
    this._unread = readBy(video, {
      rests: () => this._rests,
      hold: (on) => {
        this._heldBack = on
      },
    })
    this._media.addEventListener('sourceopen', this._opened, { once: true })
    video.addEventListener('seeking', this._seeking)
    // Record it before VideoPlayer closes the stream and advances the title.
    video.addEventListener('error', this._decode, true)
    video.src = this._url
    video.load()
  }

  private readonly _opened = () => {
    URL.revokeObjectURL(this._url)
    this._media.duration = this._file.duration
    this._buffer = this._media.addSourceBuffer(CONVERTED_TYPE)
    this._go(this._from)
  }
  private readonly _decode = () => {
    if (!this._run || this._video.error?.code !== 3) return
    this._heard.failures.decode(this._file, this._track, this._now())
    this._heard.trouble('playback', { reason: 'media_decoding' })
  }
  private readonly _seeking = () => {
    const time = this._video.currentTime
    const end = Math.max(this._asked, ...this._held.map(({ until }) => until))
    const soon = time >= this._asked && time < end + SOON
    // The browser waits for good at a place just before its buffer (#3343).
    if (this._buffer && !soon && !covers(this._video, time, 0)) this._go(time)
  }
  /** The other track, from where the film is. */
  hear(track: string) {
    this._track = track
    if (this._buffer) this._go(this._now())
  }
  stop() {
    this._leave()
    this._unread()
    URL.revokeObjectURL(this._url)
    this._media.removeEventListener('sourceopen', this._opened)
    this._video.removeEventListener('seeking', this._seeking)
    this._video.removeEventListener('error', this._decode, true)
  }

  private _leave() {
    if (!this._run) return
    this._run.over = true
    this._run.leave()
    this._run = undefined
  }
  private _go(from: number) {
    this._leave()
    const run: Run = {
      answer: { stage: 'first_byte', answer: 'empty' },
      over: false,
      leave: () => undefined,
    }
    this._run = run
    this._from = from
    this._follow(from, run).catch((error: unknown) => {
      if (run.over) return
      this._heard.trouble('converted_film', { reason: reasonOf(error) })
      this._leave()
      this._heard.lost(isLate(run.answer) ? 'media_stalled' : 'media_error')
    })
  }
  /** Before its first metadata the element says 0. */
  private _now() {
    return this._video.readyState === 0 ? this._from : this._video.currentTime
  }
  /** How far the film goes from `at` with no gap, or from where it is, once
   * what is before that is dropped. */
  private _reached(from: number) {
    const at = Math.max(from, this._now())
    const buffered = this._buffer?.buffered
    for (let index = 0; buffered && index < buffered.length; index++)
      if (buffered.start(index) <= at + 0.5 && buffered.end(index) > at)
        return buffered.end(index)
    return at
  }
  /** Waits until the buffer takes more. Whether `run` still stands. */
  private async _idle(run: Run) {
    const buffer = this._buffer!
    if (buffer.updating)
      await new Promise<void>((done) => {
        buffer.addEventListener('updateend', () => done(), { once: true })
      })
    return !run.over
  }

  private _request(at: number, from: number, empty: number, run: Run) {
    const piece = this._heard.failures.request(
      this._file,
      this._track,
      at,
      from,
      empty === EMPTY - 1,
      run.answer,
    )
    if (piece.previous) {
      run.answer = piece.previous
      throw new Error('Exhausted conversion')
    }
    run.answer = { stage: 'first_byte', answer: 'empty' }
    return piece
  }

  private _firstDeadline() {
    return Date.now() + (this._heard.patience?.() ?? FIRST_MS)
  }

  private async _follow(from: number, run: Run) {
    await this._forget(Infinity, run)
    let late = this._firstDeadline()
    let at = Math.floor(from)
    let empty = 0
    while (!run.over) {
      this._asked = at
      const piece = this._request(at, from, empty, run)
      const reached = await this._piece(piece.start, run, late, empty === 0)
      at = Math.max(at, Math.floor(reached))
      empty = at > this._asked ? 0 : empty + 1
      if (run.over || this._isWhole(at, from, reached, empty, run.answer)) break
      if (this._heard.motor) throw new Error('incomplete motor stream')
      if (!empty) {
        late = Infinity
        continue
      }
      const delay = RETRY_MS * empty
      if (
        conversionExhausted(run.answer, empty, {
          limit: EMPTY,
          delay,
          deadline: late,
        })
      ) {
        piece.fail(run.answer, reached)
        this._heard.failures.gaveNone(this._file, run.answer)
        throw new Error('The converter gave no film')
      }
      await wait(delay)
    }
    await this._end(run)
  }

  /** Whether the film got to its end, or as near as the converter takes it. */
  private _isWhole(
    at: number,
    from: number,
    reached: number,
    empty: number,
    failure: ConversionFailure,
  ) {
    if (failure.answer === 'refused' || at <= from) return false
    const { duration } = this._file
    return (
      reached >= duration - 1 ||
      (empty > 0 && Math.floor(reached) >= duration - ENDING)
    )
  }

  private _reportCut(
    error: unknown,
    signal: AbortSignal,
    at: number,
    run: Run,
  ) {
    if (run.over) return
    if (!isCut(error, signal)) {
      run.answer.answer = 'decode'
      this._heard.failures.piece(this._file, this._track, at).fail(run.answer)
      this._heard.trouble(run.answer.stage, { reason: 'media_error' })
      throw error
    }
    if (Math.floor(this._reached(at)) <= at) {
      run.answer.answer = signal.aborted ? 'silent' : 'unreachable'
      this._heard.trouble(run.answer.stage, {
        reason: emptyOf(error, signal),
      })
    }
  }

  private _reader({ ok, status, body }: Response, run: Run) {
    if (run.over) return
    if (!ok) {
      run.answer = conversionResponse(status)
      this._heard.trouble('first_byte', { status })
      return
    }
    if (!body) {
      this._heard.trouble('first_byte', { reason: 'empty' })
      return
    }
    return body.getReader()
  }

  private _silence(at: number, late: number) {
    return this._reached(at) > this._from || late === Infinity
      ? SILENCE_MS
      : Math.min(SILENCE_MS, late - Date.now())
  }

  /** Buffers the piece from the second `at` on, and gives how far the film now
   * goes. An answer cut short is how a piece ends. */
  private async _piece(at: number, run: Run, late: number, first: boolean) {
    const request = new AbortController()
    run.leave = () => request.abort()
    const patience = pieceTimeout(run.leave)
    try {
      patience(firstByteWait(late, first && !this._heard.motor))
      const response = this._heard.motor
        ? await this._heard.motor(this._track, at, request.signal)
        : await fetch(pieceAddress(this._file, this._track, at), {
            signal: request.signal,
            referrerPolicy: 'no-referrer',
          })
      const reader = this._reader(response, run)
      if (!reader) return at
      await this._read(reader, run, at, late, patience)
      if (!run.over && Math.floor(this._reached(at)) <= at)
        this._heard.trouble(run.answer.stage, { reason: 'empty' })
    } catch (error) {
      this._reportCut(error, request.signal, at, run)
    } finally {
      patience()
    }
    return this._reached(at)
  }

  private async _read(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    run: Run,
    at: number,
    late: number,
    patience: (ms?: number) => void,
  ) {
    let brought = false
    const fragments = new Fragments()
    for (;;) {
      const { done, value } = await readFilm(this._video, run, reader)
      if (done || run.over) break
      if (!value.length) continue
      run.answer.stage = 'fragment'
      patience()
      for (const bytes of fragments.add(value)) {
        await this._append(bytes, at, !brought, run)
        brought = true
      }
      patience(this._silence(at, late))
    }
  }

  /** `first` is the piece's header: its own clock starts at 0. */
  private async _append(
    bytes: Uint8Array<ArrayBuffer>,
    at: number,
    first: boolean,
    run: Run,
  ) {
    const buffer = this._buffer!
    for (;;) {
      await this._room(bytes.length, run)
      if (run.over) return
      try {
        if (first) buffer.timestampOffset = this._heard.motor ? 0 : at
        buffer.appendBuffer(bytes)
        break
      } catch (error) {
        // With almost nothing ahead, no waiting makes room.
        if (!isFull(error) || this._ahead() < 1) throw error
        this._most = Math.min(this._most, this._bytes() * 0.9)
        await wait(RETRY_MS)
      }
    }
    const stands = await this._idle(run)
    this._hold(at, bytes.length, !first && stands)
  }
  private _hold(at: number, bytes: number, playable: boolean) {
    const until = this._reached(at)
    this._held.push({ until, bytes })
    if (!playable || until <= this._from) return
    this._heard.failures.gave(this._file)
    this._heard.works()
  }
  private _bytes = () => this._held.reduce((sum, { bytes }) => sum + bytes, 0)
  private _ahead() {
    const now = this._now()
    return this._reached(now) - now
  }
  /** Waits until `bytes` more fit. */
  private async _room(bytes: number, run: Run) {
    for (;;) {
      await this._forget(this._now() - BEHIND, run)
      const ahead = this._ahead()
      const fits = ahead < AHEAD && this._bytes() + bytes <= this._most
      const waits = this._heldBack || (!fits && ahead >= LEAST)
      this._rests = waits && !run.over
      if (!this._rests) return
      await wait(CHECK_MS)
    }
  }
  /** Drops the whole fragments before `time`: a cut inside one takes its
   * pictures up to the next key frame, which may be the ones on now. */
  private async _forget(time: number, run: Run) {
    if (!(await this._idle(run))) return
    const gone = this._held.filter(({ until }) => until <= time)
    if (gone.length === 0) return
    this._held = this._held.filter(({ until }) => until > time)
    const cut = Math.max(...gone.map(({ until }) => until))
    this._buffer!.remove(0, time === Infinity ? time : cut)
    await this._idle(run)
  }

  private async _end(run: Run) {
    if ((await this._idle(run)) && this._media.readyState === 'open')
      this._media.endOfStream()
  }
}

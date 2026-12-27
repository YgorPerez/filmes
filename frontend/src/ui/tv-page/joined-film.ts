import { pieceAddress, type ConvertedFile } from '@filmes/finder/converted-file'
import { errorCode } from '@filmes/finder/failure-report'
import { covers } from '../embedded-file'
import { isFull } from '../film-ahead'
import { CONVERTED_TYPE, Fragments } from '../mp4-fragments'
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
/** All it has for its first film: past it, the converter is out. */
const FIRST_MS = 20_000
const CHECK_MS = 250

const reasonOf = (error: unknown) => errorCode((error as Error).name)
/** Why a piece brought nothing: this page gave up on it, or it was cut. */
const emptyOf = (error: unknown, { aborted }: AbortSignal) =>
  aborted ? 'no_answer' : reasonOf(error)

/** Whether the converter ended the piece, or this page did: the network's
 * failures are TypeErrors, and the buffer's are not. */
const isCut = (error: unknown, { aborted }: AbortSignal) =>
  aborted || error instanceof TypeError

/** The fragments of a piece as they come, until it ends or `run` does. */
async function* fragmentsOf(
  reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
  run: Run,
  patience: (ms?: number) => void,
) {
  const fragments = new Fragments()
  for (;;) {
    const { done, value } = await reader.read()
    if (done || run.over) return
    patience()
    yield* fragments.add(value)
    patience(SILENCE_MS)
  }
}

/** The pieces from one place on, until another place or track is asked. */
type Run = { over: boolean; leave: () => void }

/** What a run had of its pieces: how far the film goes, none before the first;
 * how many in a row brought nothing; and whether any brought film. */
type Got = { reached?: number; empty: number; works: boolean }

type Heard = {
  /** The film is on from here, by the first piece. */
  works: () => void
  /** Nothing more comes. */
  lost: () => void
  trouble: Troubles
  /** How long it has now for its first film, when not `FIRST_MS`. */
  patience?: () => number | undefined
}

export class JoinedFilm {
  readonly #video: HTMLVideoElement
  readonly #file: ConvertedFile
  readonly #heard: Heard
  readonly #media = new MediaSource()
  readonly #url = URL.createObjectURL(this.#media)
  #track: string
  #buffer: SourceBuffer | undefined
  #run: Run | undefined
  /** Where the run started, and the piece on its way. */
  #from: number
  #asked = 0
  /** Each fragment in the buffer, by where the film got to with it. */
  #held: { until: number; bytes: number }[] = []
  #most = MOST_BYTES

  constructor(
    video: HTMLVideoElement,
    file: ConvertedFile,
    { track, at }: { track: string; at: number },
    heard: Heard,
  ) {
    this.#video = video
    this.#file = file
    this.#track = track
    this.#from = at
    this.#heard = heard
    this.#media.addEventListener('sourceopen', this.#opened, { once: true })
    video.addEventListener('seeking', this.#seeking)
    video.src = this.#url
    video.load()
  }

  readonly #opened = () => {
    URL.revokeObjectURL(this.#url)
    this.#media.duration = this.#file.duration
    this.#buffer = this.#media.addSourceBuffer(CONVERTED_TYPE)
    this.#go(this.#from)
  }
  readonly #seeking = () => {
    const time = this.#video.currentTime
    const end = Math.max(this.#asked, ...this.#held.map(({ until }) => until))
    const soon = time >= this.#asked && time < end + SOON
    // The browser waits for good at a place just before its buffer (#3343).
    if (this.#buffer && !soon && !covers(this.#video, time, 0)) this.#go(time)
  }
  /** The other track, from where the film is. */
  hear(track: string) {
    this.#track = track
    if (this.#buffer) this.#go(this.#now())
  }
  stop() {
    this.#leave()
    URL.revokeObjectURL(this.#url)
    this.#media.removeEventListener('sourceopen', this.#opened)
    this.#video.removeEventListener('seeking', this.#seeking)
  }

  #leave() {
    if (!this.#run) return
    this.#run.over = true
    this.#run.leave()
    this.#run = undefined
  }
  #go(from: number) {
    this.#leave()
    const run: Run = { over: false, leave: () => undefined }
    this.#run = run
    this.#from = from
    this.#follow(from, run).catch((error: unknown) => {
      if (run.over) return
      this.#heard.trouble('converted_film', { reason: reasonOf(error) })
      this.#leave()
      this.#heard.lost()
    })
  }
  /** Before its first metadata the element says 0. */
  #now() {
    return this.#video.readyState === 0 ? this.#from : this.#video.currentTime
  }
  /** How far the film goes from `at` with no gap, or from where it is, once
   * what is before that is dropped. */
  #reached(from: number) {
    const at = Math.max(from, this.#now())
    const buffered = this.#buffer?.buffered
    for (let index = 0; buffered && index < buffered.length; index++)
      if (buffered.start(index) <= at + 0.5 && buffered.end(index) > at)
        return buffered.end(index)
    return at
  }
  /** Waits until the buffer takes more. Whether `run` still stands. */
  async #idle(run: Run) {
    const buffer = this.#buffer!
    if (buffer.updating)
      await new Promise<void>((done) => {
        buffer.addEventListener('updateend', () => done(), { once: true })
      })
    return !run.over
  }

  async #follow(from: number, run: Run) {
    await this.#forget(Infinity, run)
    const late = Date.now() + (this.#heard.patience?.() ?? FIRST_MS)
    const got: Got = { empty: 0, works: false }
    let at = Math.floor(from)
    while (await this.#goesOn(got, late, run)) {
      this.#asked = at
      got.reached = await this.#piece(at, run, got.works ? undefined : late)
      const brought = Math.floor(got.reached) > at
      at = Math.floor(got.reached)
      got.works ||= brought
      got.empty = brought ? 0 : got.empty + 1
    }
    await this.#end(run)
  }
  /** Whether another piece is to be asked, once its turn comes. */
  async #goesOn({ reached, empty, works }: Got, late: number, run: Run) {
    if (run.over || reached === undefined) return !run.over
    if (this.#isWhole(reached, empty)) return false
    if (empty === 0) return true
    if (empty >= EMPTY || (!works && Date.now() >= late))
      throw new Error('The converter gave no film')
    await wait(RETRY_MS * empty)
    return !run.over
  }
  /** Whether the film got to its end, or as near as the converter takes it. */
  #isWhole(reached: number, empty: number) {
    const { duration } = this.#file
    return (
      reached >= duration - 1 ||
      (empty > 0 && Math.floor(reached) >= duration - ENDING)
    )
  }

  /** Buffers the piece from the second `at` on, and gives how far the film now
   * goes. An answer cut short is how a piece ends. */
  async #piece(at: number, run: Run, late?: number) {
    const request = new AbortController()
    run.leave = () => request.abort()
    let timer: ReturnType<typeof setTimeout> | undefined
    /** For `ms` more; while the buffer is full it waits for the film, not the
     * converter, and with none it is for good. */
    const patience = (ms?: number) => {
      clearTimeout(timer)
      if (ms !== undefined) timer = setTimeout(() => request.abort(), ms)
    }
    let brought = false
    try {
      patience(late === undefined ? SILENCE_MS : late - Date.now())
      const { ok, status, body } = await fetch(
        pieceAddress(this.#file, this.#track, at),
        { signal: request.signal, referrerPolicy: 'no-referrer' },
      )
      if (!ok || !body) {
        this.#heard.trouble('converter', { status })
        return at
      }
      for await (const bytes of fragmentsOf(body.getReader(), run, patience)) {
        await this.#append(bytes, at, !brought, run)
        brought = true
      }
    } catch (error) {
      if (!isCut(error, request.signal)) throw error
      // One that brought film ended as they all do.
      if (!run.over && !brought)
        this.#heard.trouble('piece', { reason: emptyOf(error, request.signal) })
    } finally {
      patience()
    }
    return this.#reached(at)
  }

  /** `first` is the piece's header: its own clock starts at 0. */
  async #append(
    bytes: Uint8Array<ArrayBuffer>,
    at: number,
    first: boolean,
    run: Run,
  ) {
    const buffer = this.#buffer!
    for (;;) {
      await this.#room(bytes.length, run)
      if (run.over) return
      try {
        if (first) buffer.timestampOffset = at
        buffer.appendBuffer(bytes)
        break
      } catch (error) {
        // With almost nothing ahead, no waiting makes room.
        if (!isFull(error) || this.#ahead() < 1) throw error
        this.#most = Math.min(this.#most, this.#bytes() * 0.9)
        await wait(RETRY_MS)
      }
    }
    const stands = await this.#idle(run)
    this.#held.push({ until: this.#reached(at), bytes: bytes.length })
    if (!first && stands) this.#heard.works()
  }
  #bytes = () => this.#held.reduce((sum, { bytes }) => sum + bytes, 0)
  #ahead() {
    const now = this.#now()
    return this.#reached(now) - now
  }
  /** Waits until `bytes` more fit. */
  async #room(bytes: number, run: Run) {
    for (;;) {
      await this.#forget(this.#now() - BEHIND, run)
      const ahead = this.#ahead()
      const fits = ahead < AHEAD && this.#bytes() + bytes <= this.#most
      if (run.over || fits || ahead < LEAST) return
      await wait(CHECK_MS)
    }
  }
  /** Drops the whole fragments before `time`: a cut inside one takes its
   * pictures up to the next key frame, which may be the ones on now. */
  async #forget(time: number, run: Run) {
    if (!(await this.#idle(run))) return
    const gone = this.#held.filter(({ until }) => until <= time)
    if (gone.length === 0) return
    this.#held = this.#held.filter(({ until }) => until > time)
    const cut = Math.max(...gone.map(({ until }) => until))
    this.#buffer!.remove(0, time === Infinity ? time : cut)
    await this.#idle(run)
  }

  async #end(run: Run) {
    if ((await this.#idle(run)) && this.#media.readyState === 'open')
      this.#media.endOfStream()
  }
}

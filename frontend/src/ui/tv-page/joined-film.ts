import { pieceAddress, type ConvertedFile } from '@filmes/finder/converted-file'
import { covers } from '../embedded-file'
import { isFull } from '../film-ahead'
import { CONVERTED_TYPE, Fragments } from '../mp4-fragments'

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

const wait = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms)
  })

/** The pieces from one place on, until another place or track is asked. */
type Run = { over: boolean; leave: () => void }

type Heard = {
  /** The film is on from here, by the first piece. */
  works: () => void
  /** Nothing more comes. */
  lost: () => void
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
      console.warn('TV page: converted film', (error as Error).name)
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
  #idle() {
    const buffer = this.#buffer!
    if (!buffer.updating) return
    return new Promise<void>((done) => {
      buffer.addEventListener('updateend', () => done(), { once: true })
    })
  }

  async #follow(from: number, run: Run) {
    await this.#forget(Infinity, run)
    const late = Date.now() + FIRST_MS
    let at = Math.floor(from)
    let works = false
    let empty = 0
    while (!run.over) {
      this.#asked = at
      const reached = await this.#piece(at, run, works ? undefined : late)
      if (run.over) return
      if (Math.floor(reached) > at) {
        at = Math.floor(reached)
        works = true
        empty = 0
      } else empty += 1
      const { duration } = this.#file
      if (reached >= duration - 1 || (empty > 0 && at >= duration - ENDING))
        return this.#end(run)
      if (empty === 0) continue
      if (empty >= EMPTY || (!works && Date.now() >= late))
        throw new Error('The converter gave no film')
      await wait(RETRY_MS * empty)
    }
  }

  /** Buffers the piece from the second `at` on, and gives how far the film now
   * goes. An answer cut short is how a piece ends. */
  async #piece(at: number, run: Run, late?: number) {
    const request = new AbortController()
    run.leave = () => request.abort()
    let timer: ReturnType<typeof setTimeout> | undefined
    const patience = (ms: number) => {
      clearTimeout(timer)
      timer = setTimeout(() => request.abort(), ms)
    }
    const begins = late === undefined ? SILENCE_MS : late - Date.now()
    try {
      patience(begins)
      const { ok, status, body } = await fetch(
        pieceAddress(this.#file, this.#track, at),
        { signal: request.signal, referrerPolicy: 'no-referrer' },
      )
      if (!ok || !body) {
        console.warn('TV page: converter', status)
        return at
      }
      const reader = body.getReader()
      const fragments = new Fragments()
      let first = true
      for (;;) {
        const { done, value } = await reader.read()
        if (done || run.over) break
        // While the buffer is full it waits for the film, not the converter.
        clearTimeout(timer)
        for (const bytes of fragments.add(value)) {
          await this.#append(bytes, at, first, run)
          first = false
        }
        patience(SILENCE_MS)
      }
    } catch (error) {
      // The network's failures are TypeErrors; the buffer's are not.
      if (!request.signal.aborted && !(error instanceof TypeError)) throw error
      if (!run.over)
        console.warn('TV page: a piece ended', (error as Error).name)
    } finally {
      clearTimeout(timer)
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
    await this.#idle()
    this.#held.push({ until: this.#reached(at), bytes: bytes.length })
    if (!first && !run.over) this.#heard.works()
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
    await this.#idle()
    if (run.over) return
    const gone = this.#held.filter(({ until }) => until <= time)
    if (gone.length === 0) return
    this.#held = this.#held.filter(({ until }) => until > time)
    const cut = Math.max(...gone.map(({ until }) => until))
    this.#buffer!.remove(0, time === Infinity ? time : cut)
    await this.#idle()
  }

  async #end(run: Run) {
    await this.#idle()
    if (!run.over && this.#media.readyState === 'open')
      this.#media.endOfStream()
  }
}

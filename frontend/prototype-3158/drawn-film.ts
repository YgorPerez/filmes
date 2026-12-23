// PROTOTYPE (#3158), throwaway. The page's side of a drawn film: the element
// plays the sound alone through MSE and is the clock; the packets of the
// picture go to the worker, with the clock.

import {
  AppendOnlyStreamTarget,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  Input,
  MATROSKA,
  Mp4OutputFormat,
  Output,
  UrlSource,
  type EncodedPacket,
} from 'mediabunny'
import { now, type FromWorker, type ToWorker } from './protocol'

const AHEAD = 30
const BEHIND = 15

export type Options = {
  lanes: number
  cap: number
  resume: number
  alone: boolean
  hold: 'rate' | 'pause'
  /** What the worker does while the page is hidden. */
  hidden: 'keep' | 'stop'
}

/** The parameter sets of an HEVCDecoderConfigurationRecord as Annex B. */
function annexB(record: Uint8Array) {
  const out: number[] = []
  let off = 23
  for (let a = 0; a < record[22]!; a++) {
    const count = (record[off + 1]! << 8) | record[off + 2]!
    off += 3
    for (let n = 0; n < count; n++) {
      const size = (record[off]! << 8) | record[off + 1]!
      off += 2
      out.push(0, 0, 0, 1, ...record.subarray(off, off + size))
      off += size
    }
  }
  return new Uint8Array(out)
}

export class DrawnFilm {
  readonly worker = new Worker('/draw-worker.js', { type: 'module' })
  readonly events: { type: string; at: number; time: number; [k: string]: unknown }[] = []
  held = false
  private seeks = 0
  private userRate = 1
  private resumeAfter = false
  private run = new AbortController()
  private read = { from: 0, to: 0 }
  private buffer!: SourceBuffer
  private input!: Input
  heard?: (message: FromWorker) => void

  constructor(
    readonly element: HTMLVideoElement,
    readonly canvas: HTMLCanvasElement,
    readonly options: Options,
  ) {}

  private send(message: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer)
  }

  note(type: string, more: object = {}) {
    this.events.push({ type, at: now(), time: this.element.currentTime, ...more })
  }

  async start(url: string) {
    this.input = new Input({
      source: new UrlSource(url, { maxCacheSize: 16 << 20 }),
      formats: [MATROSKA],
    })
    const video = (await this.input.getPrimaryVideoTrack())!
    const audio = (await this.input.getAudioTracks())[0]!
    const [picture, sound] = await Promise.all([
      video.getDecoderConfig(),
      audio.getDecoderConfig(),
    ])
    const record = new Uint8Array(picture!.description as ArrayBuffer)
    const canvas = this.canvas.transferControlToOffscreen()
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.hear(data)
    this.send(
      {
        type: 'init',
        canvas,
        width: video.codedWidth,
        height: video.codedHeight,
        nalLengthSize: (record[21]! & 3) + 1,
        parameterSets: annexB(record),
        lanes: this.options.lanes,
        cap: this.options.cap,
        resume: this.options.resume,
        alone: this.options.alone,
      },
      [canvas],
    )
    const media = new MediaSource()
    this.element.src = URL.createObjectURL(media)
    await new Promise((resolve) => media.addEventListener('sourceopen', resolve, { once: true }))
    media.duration =
      (await this.input.getDurationFromMetadata()) ?? (await this.input.computeDuration())
    this.buffer = media.addSourceBuffer(
      `audio/mp4; codecs="${await audio.getCodecParameterString()}"`,
    )
    this.hold('start')
    this.follow()
    const copy = async (from: number) => {
      this.run.abort()
      const run = (this.run = new AbortController())
      const { signal } = run
      this.send({ type: 'reset' })
      const videoSink = new EncodedPacketSink(video)
      const audioSink = new EncodedPacketSink(audio)
      const key = (await videoSink.getKeyPacket(from)) ?? (await videoSink.getFirstKeyPacket())!
      this.read = { from: key.timestamp, to: key.timestamp }
      const output = new Output({
        format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 0.5 }),
        target: new AppendOnlyStreamTarget(
          new WritableStream<Uint8Array>({ write: (chunk) => this.append(chunk, signal) }),
        ),
      })
      const sounds = new EncodedAudioPacketSource(audio.codec!)
      output.addAudioTrack(sounds)
      await output.start()
      const pictures = videoSink.packets(key)
      const heard = audioSink.packets((await audioSink.getPacket(key.timestamp)) ?? undefined)
      let p: IteratorResult<EncodedPacket, void> = await pictures.next()
      let s: IteratorResult<EncodedPacket, void> = await heard.next()
      let first = true
      while (!signal.aborted && (!p.done || !s.done)) {
        const picture = !p.done && (s.done || p.value.timestamp <= s.value.timestamp)
        const item = picture ? p.value! : s.value!
        while (item.timestamp > this.element.currentTime + AHEAD && !signal.aborted)
          await new Promise((resolve) => {
            this.element.addEventListener('timeupdate', resolve, { once: true })
            this.element.addEventListener('seeking', resolve, { once: true })
            signal.addEventListener('abort', resolve, { once: true })
          })
        if (signal.aborted) break
        if (picture) {
          const data = item.data.slice().buffer
          this.send(
            {
              type: 'packet',
              ts: item.timestamp,
              dur: item.duration || 1 / 24,
              key: item.type === 'key',
              data,
            },
            [data],
          )
          this.read.to = Math.max(this.read.to, item.timestamp)
          p = await pictures.next()
        } else {
          await sounds.add(item, first ? { decoderConfig: sound! } : undefined)
          first = false
          s = await heard.next()
        }
      }
      await pictures.return()
      await heard.return()
      if (signal.aborted) return void output.cancel()
      this.send({ type: 'end' })
      this.read.to = Infinity
      await output.finalize()
      await this.idle()
      if (!signal.aborted && media.readyState === 'open') media.endOfStream()
    }
    this.element.addEventListener('seeking', () => {
      const time = this.element.currentTime
      this.note('seeking')
      if (time < this.read.from || time > this.read.to + 2) void copy(time)
      // The element stops here at once: the sound waits for the picture.
      this.hold('seek')
      this.send({ type: 'seek', time, seek: ++this.seeks })
    })
    void copy(0)
  }

  /** The element stands still, whatever the viewer asked of it. */
  hold(why: string) {
    if (this.held) return
    this.held = true
    this.note('hold', { why })
    const { element } = this
    if (this.options.hold === 'rate') {
      this.userRate = element.playbackRate || 1
      element.playbackRate = 0
    } else {
      this.resumeAfter = !element.paused || why === 'start'
      element.pause()
    }
  }

  private go() {
    if (!this.held) return
    this.held = false
    this.note('go')
    if (this.options.hold === 'rate') this.element.playbackRate = this.userRate
    else if (this.resumeAfter) void this.element.play()
  }

  private clock() {
    const { element } = this
    const runs = !this.held && !element.paused && !element.seeking && element.readyState > 2
    this.send({
      type: 'clock',
      time: element.currentTime,
      at: now(),
      rate: runs ? element.playbackRate : 0,
      seek: this.seeks,
    })
  }

  private follow() {
    const names = ['playing', 'pause', 'seeked', 'ratechange', 'timeupdate', 'waiting', 'ended']
    for (const name of names) this.element.addEventListener(name, () => this.clock())
    const loop = () => {
      this.clock()
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
    document.addEventListener('visibilitychange', () => {
      const { hidden } = document
      this.note(hidden ? 'hidden' : 'visible')
      this.send({ type: 'hidden', hidden, stop: this.options.hidden === 'stop' })
      if (hidden) return
      if (this.options.hidden === 'stop') {
        this.hold('back')
        this.send({ type: 'seek', time: this.element.currentTime, seek: ++this.seeks })
      }
      this.clock()
    })
  }

  private hear(message: FromWorker) {
    if (message.type === 'hold') this.hold('no frame')
    if (message.type === 'go' && message.seek === this.seeks) this.go()
    if (message.type === 'lost') this.note('lost')
    this.heard?.(message)
  }

  private idle() {
    if (!this.buffer.updating) return
    return new Promise((resolve) =>
      this.buffer.addEventListener('updateend', resolve, { once: true }),
    )
  }

  private async append(chunk: Uint8Array, signal: AbortSignal) {
    await this.idle()
    if (signal.aborted) return
    const { buffered } = this.buffer
    const old = this.element.currentTime - BEHIND
    if (buffered.length && buffered.start(0) < old - 5) {
      this.buffer.remove(0, old)
      this.send({ type: 'evict', before: old })
      await this.idle()
    }
    this.buffer.appendBuffer(chunk as Uint8Array<ArrayBuffer>)
    await this.idle()
  }

  test(message: ToWorker) {
    this.send(message)
  }
}

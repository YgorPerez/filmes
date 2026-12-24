// The page's side of a drawn picture (#3159): HDR the browser cannot decode.
// The element plays the film's sound alone and stays the player's clock; the
// packets of the picture go to a worker (show-worker.ts), which draws the frame
// of the element's time on a canvas over it.

import {
  EncodedPacketSink,
  type EncodedPacket,
  type InputVideoTrack,
} from 'mediabunny'
import { EmbeddedSwitchError, type SwitchFailure } from '../embedded-file'
import { drawingOf, hasBegun, setDrawing, type Drawing } from './drawing'
import { dolbyVisionOf, hevcUnits } from './hevc-units'
import {
  sharedNow,
  type FromShow,
  type PictureFormat,
  type ToShow,
  type Transfer,
} from './messages'

/** How long the film stands for its picture before the player says it. */
const SAID_MS = 500

/** How long a NAL unit's length is in the packets. */
const lengthSizeIn = (record: Uint8Array) => (record[21]! & 3) + 1

/** The parameter sets of an HEVCDecoderConfigurationRecord, as Annex B, and
 * how long a NAL unit's length is in the packets. */
function decoderRecord(record: Uint8Array) {
  const sets: number[] = []
  let at = 23
  for (let kinds = record[22]!; kinds > 0; kinds--) {
    let count = (record[at + 1]! << 8) | record[at + 2]!
    at += 3
    for (; count > 0; count--) {
      const size = (record[at]! << 8) | record[at + 1]!
      at += 2
      sets.push(0, 0, 0, 1, ...record.subarray(at, at + size))
      at += size
    }
  }
  return {
    nalLengthSize: lengthSizeIn(record),
    parameterSets: Uint8Array.from(sets),
  }
}

const bytesOf = (source: AllowSharedBufferSource) =>
  ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source)

/** What the first frame of `video` says of Dolby Vision: neither the codec
 * nor the light the file names tells, and Mediabunny passes over the box that
 * does, which some files lack. An MP4 tagged for Dolby Vision has no codec by
 * its name for it. */
export async function dolbyVision(video: InputVideoTrack) {
  const tagged = /^dv(?:h1|he)$/.test(String(await video.getInternalCodecId()))
  if (!tagged && video.codec !== 'hevc') return undefined
  const [packet, config] = await Promise.all([
    new EncodedPacketSink(video).getFirstKeyPacket(),
    video.getDecoderConfig(),
  ])
  if (!packet) return undefined
  const record = config?.description && bytesOf(config.description)
  const lengthSize = record ? lengthSizeIn(record) : tagged ? 4 : 0
  return dolbyVisionOf(hevcUnits(packet.data, lengthSize))
}

/** What the worker needs to know of `video`, whose light is `transfer`. */
export async function pictureFormat(
  video: InputVideoTrack,
  transfer: Transfer,
): Promise<PictureFormat> {
  const [config, { fullRange }] = await Promise.all([
    video.getDecoderConfig(),
    video.getColorSpace(),
  ])
  if (!config) throw new EmbeddedSwitchError('format')
  const { description } = config
  return {
    width: video.displayWidth,
    height: video.displayHeight,
    transfer,
    fullRange: fullRange ?? false,
    // Without a record the packets carry their own parameter sets.
    ...(description
      ? decoderRecord(bytesOf(description))
      : { nalLengthSize: 0 }),
  }
}

/** Decoder threads: one falls behind a 1080p film on most computers, and each
 * one takes the processor from the sound, the page and the painting. */
const threads = () => ((navigator.hardwareConcurrency || 4) >= 8 ? 3 : 2)

/** The element's own speed, under the one the player sees. */
const speed = Object.getOwnPropertyDescriptor(
  HTMLMediaElement.prototype,
  'playbackRate',
)!

/** Holds the element without pausing it: at speed 0 its sound stops at once.
 * Who reads or changes its speed meanwhile finds the viewer's. */
class Brake {
  held = false
  private wanted: number

  constructor(private readonly element: HTMLVideoElement) {
    this.wanted = element.playbackRate
    Object.defineProperty(element, 'playbackRate', {
      configurable: true,
      get: () => this.wanted,
      set: (wanted: number) => {
        // The browser refuses a speed it cannot play before it is kept.
        speed.set!.call(element, wanted)
        this.wanted = wanted
        if (this.held) this.hold()
      },
    })
  }

  hold() {
    this.held = true
    speed.set!.call(this.element, 0)
  }

  release() {
    this.held = false
    speed.set!.call(this.element, this.wanted)
  }

  /** How fast the element runs now. */
  get speed() {
    return speed.get!.call(this.element) as number
  }

  remove() {
    Reflect.deleteProperty(this.element, 'playbackRate')
    this.release()
  }
}

/** Keeps the screen on while the film plays: the browser does it by itself
 * only for an element with a picture. */
function keepAwake(element: HTMLVideoElement, signal: AbortSignal) {
  let lock: Promise<WakeLockSentinel | undefined> | undefined
  const release = () => {
    void lock?.then((held) => held?.release())
    lock = undefined
  }
  const follow = () => {
    if (element.paused || document.hidden) return release()
    // Missing on a page without HTTPS; a refusal leaves the screen to dim.
    lock ??= (navigator as Partial<Navigator>).wakeLock
      ?.request('screen')
      .catch(() => undefined)
  }
  for (const name of ['play', 'pause', 'ended'])
    element.addEventListener(name, follow, { signal })
  document.addEventListener('visibilitychange', follow, { signal })
  signal.addEventListener('abort', release)
  follow()
}

export class DrawnPicture {
  private readonly worker = new Worker(
    new URL('./show-worker.ts', import.meta.url),
    { type: 'module' },
  )
  private readonly stopped = new AbortController()
  private readonly brake: Brake
  private seeks = 0
  private saying?: number
  private drawing: Drawing
  /** Where the film goes, which the element learns once it has its metadata. */
  private from = 0

  /** `lost` hears why the picture cannot go on. It starts with a `seek`. */
  constructor(
    private readonly element: HTMLVideoElement,
    private readonly format: PictureFormat,
    private readonly lost: (reason: SwitchFailure) => void,
  ) {
    const { signal } = this.stopped
    const canvas = document.createElement('canvas')
    this.drawing = {
      canvas,
      width: format.width,
      height: format.height,
      state: hasBegun(element) ? 'showing' : 'starting',
      fit: () => this.fit(),
    }
    const size = this.sizeIn(element) ?? format
    canvas.width = size.width
    canvas.height = size.height
    this.worker.onmessage = ({ data }: MessageEvent<FromShow>) =>
      this.hear(data)
    this.worker.onerror = () => this.fail('format')
    const drawn = canvas.transferControlToOffscreen()
    this.send({ type: 'open', canvas: drawn, format, threads: threads() }, [
      drawn,
    ])
    this.brake = new Brake(element)
    this.brake.hold()
    this.followClock(signal)
    this.followPage(signal)
    keepAwake(element, signal)
    element.disablePictureInPicture = true
    setDrawing(element, this.drawing)
  }

  private send(message: ToShow, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer)
  }

  packet({ timestamp, type, data }: EncodedPacket) {
    const copy = data.slice().buffer
    const packet = { time: timestamp, key: type === 'key', data: copy }
    this.send({ type: 'packet', packet }, [copy])
  }

  /** The film has no more packets. */
  end() {
    this.send({ type: 'end' })
  }

  /** The packets start over, for a seek out of the ones read. */
  reset() {
    this.send({ type: 'reset' })
  }

  evict(before: number) {
    this.send({ type: 'evict', before })
  }

  /** The film goes to `time`, and stands there until its frame is drawn. */
  seek(time: number) {
    this.from = time
    this.wait()
    this.send({ type: 'seek', time, seek: ++this.seeks })
  }

  private followClock(signal: AbortSignal) {
    const say = () => this.sayClock()
    for (const name of [
      'playing',
      'pause',
      'seeked',
      'ratechange',
      'timeupdate',
      'waiting',
      'ended',
    ])
      this.element.addEventListener(name, say, { signal })
    // Another file took the element: nothing here is of it.
    this.element.addEventListener('emptied', () => this.stop(), { signal })
    const loop = () => {
      if (signal.aborted) return
      say()
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }

  private followPage(signal: AbortSignal) {
    const sayHidden = () =>
      this.send({ type: 'hidden', hidden: document.hidden })
    document.addEventListener('visibilitychange', sayHidden, { signal })
    if (document.hidden) sayHidden()
    const resized = new ResizeObserver(() => this.fit())
    resized.observe(this.drawing.canvas)
    signal.addEventListener('abort', () => resized.disconnect())
  }

  private sayClock() {
    const { element, brake } = this
    const { paused, ended, seeking, readyState } = element
    // Before its metadata the element stands at 0, wherever it starts.
    const time =
      readyState === HTMLMediaElement.HAVE_NOTHING
        ? this.from
        : element.currentTime
    const runs =
      !paused && !ended && readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    this.send({
      type: 'clock',
      time,
      at: sharedNow(),
      rate: runs && !seeking ? brake.speed : 0,
      wanted: runs ? element.playbackRate : 0,
      seek: this.seeks,
    })
  }

  /** The pixels the picture takes in `box`: no more than it has. */
  private sizeIn(box: HTMLElement) {
    const { width, height } = this.format
    const across = (box.clientWidth * devicePixelRatio) / width
    const down = (box.clientHeight * devicePixelRatio) / height
    if (!across || !down) return undefined
    const { objectFit } = getComputedStyle(box)
    const part =
      objectFit === 'contain' ? Math.min(across, down) : Math.max(across, down)
    const scale = Math.min(1, part)
    return {
      width: Math.round(width * scale),
      height: Math.round(height * scale),
    }
  }

  private fit() {
    const size = this.sizeIn(this.drawing.canvas)
    if (size) this.send({ type: 'size', ...size })
  }

  private hear(message: FromShow) {
    if (this.stopped.signal.aborted) return
    if (message.type === 'failed') return this.fail(message.reason)
    // An answer from before a seek is not about where the film is now.
    if (message.seek !== this.seeks) return
    if (message.type === 'hold') this.wait()
    else this.go()
  }

  /** The film stands until its picture is ready. */
  private wait() {
    this.brake.hold()
    this.sayClock()
    if (this.drawing.state !== 'showing') return
    this.saying ??= window.setTimeout(() => this.show('waiting'), SAID_MS)
  }

  private go() {
    window.clearTimeout(this.saying)
    this.saying = undefined
    this.brake.release()
    this.sayClock()
    this.show('showing')
  }

  private show(state: Drawing['state']) {
    if (this.drawing.state === state) return
    this.drawing = { ...this.drawing, state }
    setDrawing(this.element, this.drawing)
  }

  private fail(reason: SwitchFailure) {
    if (!this.stopped.signal.aborted) this.lost(reason)
  }

  stop() {
    if (this.stopped.signal.aborted) return
    this.stopped.abort()
    window.clearTimeout(this.saying)
    this.worker.terminate()
    this.brake.remove()
    this.element.disablePictureInPicture = false
    if (drawingOf(this.element)?.canvas === this.drawing.canvas)
      setDrawing(this.element)
  }
}

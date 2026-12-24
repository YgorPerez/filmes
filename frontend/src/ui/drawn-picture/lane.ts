// A decoder thread as the show sees it (#3159): it has one stretch at a time,
// and gives each frame with the time it shows.

import type { DolbyMetadata } from './dolby-metadata'
import { hevcUnits, metadataOf } from './hevc-units'
import { SAME, type Stretch } from './stretches'
import type { Frame, FromLane, Order, PictureFormat, ToLane } from './messages'

/** Packets sent to a thread and not answered yet. */
const IN_FLIGHT = 4

/** A packet fed: when it shows, and the metadata of its frame. */
type Due = { time: number; dolby?: DolbyMetadata }

type Heard = {
  frame: (time: number, frame: Frame) => void
  /** It answered: it may take more. */
  moved: () => void
  failed: () => void
}

const before = (a: Order, b: Order) =>
  a.cvsId === b.cvsId ? a.poc < b.poc : a.cvsId < b.cvsId

export class Lane {
  stretch?: Stretch
  /** Packets the thread has not answered. */
  waiting = 0
  private fed = 0
  private flushing = false
  /** The clock went past all it had to give. */
  private late = false
  /** The latest frame it gave. */
  private passed = -Infinity
  /** When the packets fed show, in order, until their frame comes. */
  private due: Due[] = []
  private suppressed: Order[] = []
  private readonly worker = new Worker(
    new URL('./lane-worker.ts', import.meta.url),
    { type: 'module' },
  )

  constructor(
    private readonly format: PictureFormat,
    private readonly heard: Heard,
  ) {
    this.worker.onmessage = ({ data }: MessageEvent<FromLane>) =>
      this.hear(data)
    this.worker.onerror = () => heard.failed()
    const { nalLengthSize, parameterSets } = format
    this.send({ type: 'open', nalLengthSize, parameterSets })
  }

  private send(message: ToLane, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer)
  }

  take(stretch: Stretch) {
    stretch.taken = true
    this.stretch = stretch
    this.fed = 0
    this.flushing = false
    this.late = false
    this.passed = -Infinity
    this.due = []
    this.suppressed = []
  }

  /** Whether the frame of `time` is still to come from it. */
  brings(time: number) {
    const { stretch } = this
    return (
      stretch !== undefined &&
      !this.late &&
      time >= stretch.start - SAME &&
      time < stretch.end &&
      this.passed < time
    )
  }

  /** Whether it takes another stretch, now or once it let go of this one. */
  get frees() {
    return this.stretch === undefined || this.late
  }

  /** What it has left is not decoded: the film is past it, or elsewhere. */
  giveUp() {
    this.late = true
    this.finish()
  }

  /** Whether it takes another packet now. */
  get hungry() {
    return (
      this.stretch !== undefined &&
      !this.late &&
      this.waiting < IN_FLIGHT &&
      this.fed < this.stretch.packets.length
    )
  }

  feed() {
    const { time, data } = this.stretch!.packets[this.fed++]!
    let dolby: DolbyMetadata | undefined
    try {
      dolby = this.dolbyOf(data)
    } catch (error) {
      console.error('Dolby Vision', error)
      this.stretch = undefined
      return this.heard.failed()
    }
    const place = this.due.findLastIndex((other) => other.time <= time)
    this.due.splice(place + 1, 0, { time, dolby })
    this.waiting++
    // The packet stays: a seek back decodes it again.
    const copy = data.slice(0)
    this.send({ type: 'decode', data: copy }, [copy])
  }

  /** Read here, where its time is known: the decoder gives the frames in
   * another order than it takes the packets. */
  private dolbyOf(data: ArrayBuffer) {
    const { transfer, nalLengthSize } = this.format
    if (transfer !== 'dolby-vision') return undefined
    return metadataOf(hevcUnits(new Uint8Array(data), nalLengthSize))
  }

  /** Once it has nothing more to take, its last frames come out. */
  finish() {
    const { stretch } = this
    if (!stretch || this.flushing || this.waiting) return
    if (!this.late && !(stretch.whole && this.fed === stretch.packets.length))
      return
    this.flushing = true
    this.send({ type: 'flush' })
  }

  private hear(message: FromLane) {
    if (message.type === 'failed') return this.heard.failed()
    if (message.type === 'decoded') {
      this.waiting--
      this.suppressed.push(...message.suppressed)
    }
    for (const { frame, ...order } of message.frames) this.give(order, frame)
    if (message.type === 'flushed') {
      // The decoder gave these packets no picture: nobody waits for one.
      this.forget(this.due)
      this.stretch = undefined
    }
    // Nobody feeds a thread that was told to give up.
    if (this.late) this.finish()
    this.heard.moved()
  }

  private give(order: Order, frame: Frame) {
    const waiting = this.suppressed.filter((other) => !before(other, order))
    const never = this.suppressed.length - waiting.length
    this.suppressed = waiting
    this.forget(this.due.splice(0, never))
    const due = this.due.shift()
    const { stretch } = this
    if (!due || !stretch) return
    const { time, dolby } = due
    this.passed = time
    if (this.late || time < stretch.start || time >= stretch.end) return
    this.heard.frame(time, { ...frame, dolby })
  }

  private forget(packets: readonly Due[]) {
    const { stretch } = this
    if (!stretch || !packets.length) return
    const gone = new Set(packets.map(({ time }) => time))
    stretch.times = stretch.times.filter((time) => !gone.has(time))
  }

  close() {
    this.worker.terminate()
  }
}

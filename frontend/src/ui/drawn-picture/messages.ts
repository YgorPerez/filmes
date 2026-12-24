// What the threads of a drawn picture say to each other (#3159): the page
// (page.ts), the worker that shows the frames (show-worker.ts) and its decoder
// threads (lane-worker.ts).

import type { DolbyUniforms } from './dolby-light'

/** Milliseconds of a clock that every thread shares. */
export const sharedNow = () => performance.timeOrigin + performance.now()

/** How the picture's signal becomes light: by a curve of its own, or by the
 * metadata of each frame. */
export type Transfer = 'pq' | 'hlg' | 'dolby-vision'

/** What the decoder and the painter need to know of a film's picture. */
export type PictureFormat = {
  width: number
  height: number
  transfer: Transfer
  /** The signal uses every level, not only the ones of a television. */
  fullRange: boolean
  /** The bytes of each NAL unit's length in a packet; 0 for Annex B. */
  nalLengthSize: number
  /** The film's parameter sets, as Annex B. */
  parameterSets?: Uint8Array
}

export type Packet = {
  time: number
  key: boolean
  data: ArrayBuffer
}

export type ToShow =
  | {
      type: 'open'
      canvas: OffscreenCanvas
      format: PictureFormat
      threads: number
    }
  | { type: 'packet'; packet: Packet }
  /** The film has no more packets. */
  | { type: 'end' }
  /** The packets start over, for a seek out of the ones read. */
  | { type: 'reset' }
  | { type: 'evict'; before: number }
  /** Where the element was `at` a moment, and how fast it runs (0 while it
   * stands). `wanted` is the speed it would run at with a picture ready. */
  | {
      type: 'clock'
      time: number
      at: number
      rate: number
      wanted: number
      seek: number
    }
  | { type: 'seek'; time: number; seek: number }
  | { type: 'hidden'; hidden: boolean }
  /** The pixels the picture takes on the screen. */
  | { type: 'size'; width: number; height: number }

export type FromShow =
  /** No frame is ready for the element's time. */
  | { type: 'hold'; seek: number }
  /** The frame of the time is on the screen, and the next ones are ready. */
  | { type: 'go'; seek: number }
  | { type: 'failed'; reason: 'graphics' | 'slow' | 'format' }

/** A decoded frame as the graphics card takes it: half floats from 0 to 1,
 * blue and red side by side in the chroma. */
export type Frame = {
  luma: Uint16Array<ArrayBuffer>
  chroma: Uint16Array<ArrayBuffer>
  width: number
  height: number
  chromaWidth: number
  chromaHeight: number
  /** What its own metadata makes of its samples (`dolby-vision`). */
  dolby?: DolbyUniforms
}

/** The place of a picture in the order shown. */
export type Order = { cvsId: number; poc: number }

export type ToLane =
  | {
      type: 'open'
      nalLengthSize: number
      parameterSets?: Uint8Array
    }
  | { type: 'decode'; data: ArrayBuffer }
  | { type: 'flush' }

export type FromLane =
  /** One for each packet: the frames it let out, in order, and the pictures
   * that will never come out. */
  | {
      type: 'decoded'
      frames: (Order & { frame: Frame })[]
      suppressed: Order[]
    }
  | { type: 'flushed'; frames: (Order & { frame: Frame })[] }
  | { type: 'failed' }

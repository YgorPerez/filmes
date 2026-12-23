// PROTOTYPE (#3158), throwaway. What the page and the drawing worker say.

/** Milliseconds of a clock both threads share. */
export const now = () => performance.timeOrigin + performance.now()

export type ToWorker =
  | {
      type: 'init'
      canvas: OffscreenCanvas
      width: number
      height: number
      nalLengthSize: number
      parameterSets: Uint8Array | null
      lanes: number
      /** The most decoded frames waiting, over every lane. */
      cap: number
      /** Frames ready before a held element goes on. */
      resume: number
      /** After a seek, only the lane that has its frame works. */
      alone: boolean
    }
  | { type: 'packet'; ts: number; dur: number; key: boolean; data: ArrayBuffer }
  /** The film has no more packets. */
  | { type: 'end' }
  /** Packets before `before` go. */
  | { type: 'evict'; before: number }
  /** The packets start over: a seek out of what was read. */
  | { type: 'reset' }
  /** The element's time at `at`, and how fast it runs (0: stopped). */
  | { type: 'clock'; time: number; at: number; rate: number; seek: number }
  | { type: 'seek'; time: number; seek: number }
  | { type: 'hidden'; hidden: boolean; stop: boolean }
  /** Test only: no decoded frame gets to the queue until `false`. */
  | { type: 'stall'; on: boolean }
  /** Test only: loses the graphics context. */
  | { type: 'lose' }
  | { type: 'stats' }

export type FromWorker =
  | { type: 'hold'; time: number }
  | { type: 'go'; seek: number }
  | { type: 'shown'; ts: number; at: number; seek: number }
  | { type: 'lost' }
  | { type: 'stats'; stats: Record<string, unknown> }

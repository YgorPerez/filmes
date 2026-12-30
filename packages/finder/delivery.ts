// A reader belongs to one file and route. Only time inside reads contributes
// to its delivery. Never feed these samples into the network estimate.
type State =
  | 'preparing'
  | 'active'
  | 'waiting'
  | 'full'
  | 'held'
  | 'seek'
  | 'idle'
  | 'cache'
  | 'unsupported'
  | 'overlap'

export type DeliverySample = {
  state: State
  bytes: number
  activeMs: number
  lastArrivalMs: number | null
  bytesPerSecond: number | null
}

export function unknownDelivery(state: State): DeliverySample {
  return {
    state,
    bytes: 0,
    activeMs: 0,
    lastArrivalMs: null,
    bytesPerSecond: null,
  }
}

export class Delivery {
  private route?: object
  private pending?: number
  private epoch = 0
  private reading = 0
  private overlap = false
  private last: number | null = null
  private warm = false
  private buckets: { bytes: number; ms: number }[] = []

  reset() {
    this.epoch++
    this.route = undefined
    this.reading = 0
    this.overlap = false
    this.pending = undefined
    this.clear()
  }

  private clear() {
    this.last = null
    this.warm = false
    this.buckets = []
  }

  start(route: object, now: number) {
    if (this.route !== route) this.reset()
    this.route = route
    if (this.last !== null && now - this.last >= 1000) this.clear()
    if (this.reading++) {
      this.overlap = true
      this.clear()
    }
    this.pending = now
    const generation = this.epoch
    return (end: number, bytes: number) => {
      if (generation !== this.epoch) return
      this.reading--
      this.pending = undefined
      if (this.overlap) {
        if (!this.reading) this.overlap = false
        return
      }
      if (!bytes) return
      this.last = end
      let bucket = this.buckets[this.buckets.length - 1]
      if (!bucket || bucket.ms >= 1000) {
        bucket = { bytes: 0, ms: 0 }
        this.buckets.push(bucket)
        if (this.buckets.length > 4) this.buckets.shift()
      }
      bucket.bytes += bytes
      bucket.ms += end - now
      if (!this.warm && bucket.ms >= 1000) {
        this.warm = true
        this.buckets = []
      }
    }
  }

  sample(now: number): DeliverySample {
    if (this.overlap) return unknownDelivery('overlap')
    const elapsed = this.pending === undefined ? 0 : now - this.pending
    if (this.last === null) return unknownDelivery('waiting')
    if (this.pending === undefined && now - this.last >= 1000)
      return unknownDelivery('idle')
    const activeMs = this.buckets.reduce((n, b) => n + b.ms, elapsed)
    const bytes = this.buckets.reduce((n, b) => n + b.bytes, 0)
    return {
      state: elapsed >= 1000 ? 'waiting' : 'active',
      bytes,
      activeMs,
      lastArrivalMs: this.last,
      bytesPerSecond:
        this.warm && bytes > 0 && activeMs >= 1000
          ? (bytes * 1000) / activeMs
          : null,
    }
  }
}

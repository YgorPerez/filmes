// The packets of a drawn picture (#3159), by stretch: what lies between two
// keyframes, which one decoder thread decodes by itself. They come in the
// order they are decoded; every question here is by the time they are shown.

import type { Packet } from './messages'

/** Seconds of packets past a time before the frame of that time is sure: a
 * packet may be shown before the ones that came ahead of it. */
const REORDER = 0.5
/** Seconds within which two times are the same one. */
export const SAME = 0.002
/** The frames that say how many there are in a second. */
const RATED = 24

export type Stretch = {
  start: number
  /** Where the next one starts, once it came. */
  end: number
  packets: Packet[]
  /** When its frames show, in order. */
  times: number[]
  /** No more packets of it will come. */
  whole: boolean
  /** A decoder thread has it, or had it. */
  taken: boolean
}

/** The place of the last of `times` at or before `time`; -1 before all. */
function lastAt(times: readonly number[], time: number) {
  let from = 0
  let to = times.length
  while (from < to) {
    const middle = (from + to) >> 1
    if (times[middle]! <= time + SAME) from = middle + 1
    else to = middle
  }
  return from - 1
}

function insert(stretch: Stretch, packet: Packet) {
  stretch.packets.push(packet)
  const { time } = packet
  if (time < stretch.start || time >= stretch.end) return
  stretch.times.splice(lastAt(stretch.times, time) + 1, 0, time)
}

export class Stretches {
  private list: Stretch[] = []
  private ended = false
  private latest = -Infinity

  add(packet: Packet) {
    this.latest = Math.max(this.latest, packet.time)
    const last = this.list.at(-1)
    if (packet.key) {
      // Only the pictures of `last` can still go to the one before it, and
      // they came already.
      const before = this.list.at(-2)
      if (before) before.whole = true
      if (last) last.end = packet.time
      const { time: start } = packet
      this.list.push({
        start,
        end: Infinity,
        packets: [packet],
        times: [start],
        whole: false,
        taken: false,
      })
      return
    }
    if (!last) return
    this.close(packet, last)
    insert(last, packet)
  }

  /** The pictures shown before a keyframe that came ahead of them need it and
   * the stretch before it: they go to that one, and the keyframe with them. */
  private close(packet: Packet, last: Stretch) {
    const before = this.list.at(-2)
    if (!before || before.whole) return
    if (packet.time >= last.start) {
      before.whole = true
      return
    }
    if (last.packets.length === 1) before.packets.push(last.packets[0]!)
    insert(before, packet)
  }

  end() {
    this.ended = true
    for (const stretch of this.list) stretch.whole = true
  }

  clear() {
    this.list = []
    this.ended = false
    this.latest = -Infinity
  }

  evict(before: number) {
    while (this.list[1] && this.list[1].start <= before) this.list.shift()
  }

  /** The stretch that `time` is in: the first one, before it. */
  at(time: number) {
    return (
      this.list.findLast(({ start }) => start <= time + SAME) ?? this.list[0]
    )
  }

  /** When the frame of `time` shows. */
  due(time: number) {
    const stretch = this.at(time)
    return stretch?.times[Math.max(0, lastAt(stretch.times, time))]
  }

  /** Whether no packet still to come changes the frame of `time`. */
  sure(time: number) {
    return this.ended || this.latest > time + REORDER
  }

  /** `count` frames from the one of `time` on, or as many as are known. */
  from(time: number, count: number) {
    const found: number[] = []
    let index = this.list.indexOf(this.at(time)!)
    for (; index >= 0 && index < this.list.length; index++) {
      const { times } = this.list[index]!
      const first = found.length ? 0 : Math.max(0, lastAt(times, time))
      found.push(...times.slice(first, first + count - found.length))
      if (found.length === count) break
    }
    return found
  }

  /** The frames a second of the film from `time` on; undefined while unknown,
   * and at its last frame. */
  rate(time: number) {
    const times = this.from(time, RATED)
    return times.length > 1
      ? (times.length - 1) / (times.at(-1)! - times[0]!)
      : undefined
  }

  /** The next stretch to decode, from the one `time` is in. */
  next(time: number) {
    return this.list.find(({ end, taken }) => !taken && end > time + SAME)
  }

  /** Every stretch may be decoded again. */
  release() {
    for (const stretch of this.list) stretch.taken = false
  }
}

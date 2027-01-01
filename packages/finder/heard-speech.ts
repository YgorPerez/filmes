/** The speech of one part of the film, as `[start, end]` in ms, and the part:
 * without `heard`, from its first speech to its last. */
export type HeardSpeech = { speech: number[][]; heard?: number[][] }

/** As the server takes them (`local.ts`). */
const MOST_SPANS = 300
const MOST_PARTS = 32

const partOf = ({ speech, heard }: HeardSpeech) =>
  heard?.[0] ?? [speech[0]![0]!, speech[speech.length - 1]![1]!]

/** What is left of `one` beside a newer reading of `[from, to]`. */
function beside(one: HeardSpeech, from: number, to: number): HeardSpeech[] {
  const [start, end] = partOf(one) as [number, number]
  if (end <= from || start >= to) return [one]
  const [low, high] = start < from ? [start, from] : [to, end]
  const speech = one.speech.filter(([a, b]) => a! >= low && b! <= high)
  return speech.length ? [{ speech, heard: [[low, high]] }] : []
}

/** The readings of a film with one more, each part of it once: the newer one
 * counts, and the oldest go when it is more than the server takes. */
export function withReading(before: HeardSpeech[], reading: HeardSpeech) {
  const [from, to] = partOf(reading) as [number, number]
  const all = [...before.flatMap((one) => beside(one, from, to)), reading]
  const spans = () => all.reduce((sum, { speech }) => sum + speech.length, 0)
  while (all.length > 1 && (all.length > MOST_PARTS || spans() > MOST_SPANS))
    all.shift()
  return all
}

/** The readings as one question to the server, in the order of the film. */
export function together(readings: HeardSpeech[]): HeardSpeech {
  if (readings.length === 1) return readings[0]!
  const inOrder = readings
    .map((one) => ({ speech: one.speech, part: partOf(one) }))
    .sort((a, b) => a.part[0]! - b.part[0]!)
  return {
    speech: inOrder.flatMap(({ speech }) => speech),
    heard: inOrder.map(({ part }) => part),
  }
}

// What the Marcadores do episódio (#1946) offer at a moment of the episode:
// "Pular resumo" or "Pular abertura" while one passes, and the next
// episode's countdown once the credits start. Both players follow these
// rules; the Android app has its own copy (`SkipMarkers.kt`).
import { child, elements, text, uint } from './matroska.ts'
type Segment = {
  start: number
  end: number
  duration?: number
  source?: 'introdb' | 'fingerprint' | 'aniskip' | 'chapter'
}
type Kind = 'recap' | 'intro' | 'credits'
type Parts = Partial<Record<Kind, Segment>>
export type EpisodeMarkers = Parts & {
  ending?: Segment
  chapter?: Parts | undefined
  aniSkip?: Array<Segment & { kind: Kind }>
  fingerprint?: Parts
}

function chapterKind(name: string) {
  if (
    /^(?:op|opening|abertura|イントロ|オープニング)(?:$|[\s\d:._-])/i.test(name)
  )
    return 'intro'
  if (
    /^(?:ed|ending|encerramento|créditos|credits|エンディング)(?:$|[\s\d:._-])/i.test(
      name,
    )
  )
    return 'credits'
  if (
    /^(?:recap|previously|resumo|前回までのあらすじ|あらすじ)(?:$|[\s:._-])/i.test(
      name,
    )
  )
    return 'recap'
  return undefined
}

/** Matroska ChapterTimeStart and ChapterTimeEnd are nanoseconds, independent of TimecodeScale. */
export function chaptersOf(chapters: Uint8Array) {
  const edition = child(chapters, 0x45b9)
  if (!edition || uint(edition, 0x45dd) === 1) return undefined
  const parts: Parts = {}
  const atoms = [...elements(edition)].filter((e) => e.id === 0xb6 && e.whole)
  for (const [i, { body }] of atoms.entries()) {
    const display = child(body, 0x80)
    const kind = display && chapterKind(text(display, 0x85)?.trim() ?? '')
    if (!kind || parts[kind] || uint(body, 0x4598) === 0) continue
    const start = uint(body, 0x91)
    const next = atoms[i + 1]
    const end = uint(body, 0x92) ?? (next && uint(next.body, 0x91))
    if (start !== undefined && end !== undefined && end > start)
      parts[kind] = { start: start / 1e9, end: end / 1e9, source: 'chapter' }
  }
  return Object.keys(parts).length ? parts : undefined
}

/** Pick after metadata arrives. A second covers containers rounding to whole seconds. */
export function episodeSkips(
  markers: EpisodeMarkers | undefined,
  duration: number,
) {
  if (!markers) return undefined
  const selected: EpisodeMarkers = {}
  const valid = (m: Segment | undefined) =>
    m &&
    m.start >= 0 &&
    m.end > m.start &&
    (!Number.isFinite(duration) || duration <= 0 || m.end <= duration + 1) &&
    ((m.source !== 'aniskip' && m.source !== 'introdb') ||
      (duration > 0 &&
        m.duration !== undefined &&
        Math.abs(m.duration - duration) <= 1))
  for (const kind of ['intro', 'recap', 'credits'] as const) {
    const options = [
      markers.chapter?.[kind],
      markers.aniSkip?.find((m) => m.kind === kind && valid(m)),
      markers[kind],
      markers.fingerprint?.[kind],
    ]
    const first = options.find(valid)
    if (first) selected[kind] = first
  }
  // A recap from a different edition must not immediately jump over a chapter.
  const order = ['chapter', 'aniskip', 'introdb', 'fingerprint'] as const
  const kinds = ['intro', 'recap', 'credits'] as const
  for (const kind of kinds) {
    const current = selected[kind]
    if (!current?.source) continue
    const rank = order.indexOf(current.source)
    if (
      kinds.some((other) => {
        const part = selected[other]
        return (
          part?.source &&
          order.indexOf(part.source) < rank &&
          part.start < current.end &&
          part.end > current.start
        )
      })
    )
      delete selected[kind]
  }
  const closing = selected.credits
  if (
    closing &&
    (closing.source === 'chapter' || closing.source === 'aniskip') &&
    Number.isFinite(duration) &&
    closing.end + 1 < duration
  ) {
    selected.ending = closing
    delete selected.credits
  }
  return selected
}

/** The button goes away this close to the segment's end: a jump there
 * would skip nothing. */
const TAIL = 0.5

const SKIPS = [
  ['recap', 'Pular resumo'],
  ['intro', 'Pular abertura'],
  ['ending', 'Pular encerramento'],
] as const

/** The skip on offer at `time`, in seconds: its label and where it jumps. */
export function skipAt(markers: EpisodeMarkers | undefined, time: number) {
  for (const [kind, label] of SKIPS) {
    const marker = markers?.[kind]
    if (marker && time >= marker.start && time < marker.end - TAIL)
      return {
        label,
        to: marker.end,
        ...(marker.source && { source: marker.source }),
      }
  }
  return undefined
}

/** The credits have started: the next episode's countdown may begin. */
export function inCredits(markers: EpisodeMarkers | undefined, time: number) {
  const credits = markers?.credits
  return credits !== undefined && time >= credits.start
}

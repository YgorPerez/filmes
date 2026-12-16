// What the Marcadores do episódio (#1946) offer at a moment of the episode:
// "Pular resumo" or "Pular abertura" while one passes, and the next
// episode's countdown once the credits start. Both players follow these
// rules; the Android app has its own copy (`SkipMarkers.kt`).
import type { EpisodeMarkers } from '@filmes/finder/web-player'

/** The button goes away this close to the segment's end: a jump there
 * would skip nothing. */
const TAIL = 0.5

const SKIPS = [
  ['recap', 'Pular resumo'],
  ['intro', 'Pular abertura'],
] as const

/** The skip on offer at `time`, in seconds: its label and where it jumps. */
export function skipAt(markers: EpisodeMarkers | undefined, time: number) {
  for (const [kind, label] of SKIPS) {
    const marker = markers?.[kind]
    if (marker && time >= marker.start && time < marker.end - TAIL)
      return { label, to: marker.end }
  }
  return undefined
}

/** The credits have started: the next episode's countdown may begin. */
export function inCredits(markers: EpisodeMarkers | undefined, time: number) {
  const credits = markers?.credits
  return credits !== undefined && time >= credits.start
}

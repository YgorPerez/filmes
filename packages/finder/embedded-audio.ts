// The audio tracks inside a file that the browser does not list (#2570, map
// #2567): Brave and Chrome play an MKV's first track and hide the rest. The
// web player reads them from the file itself; this is what it says of each.

import type { AudioRole } from './audio-role.ts'
import { audioTrackLabel } from './play-labels.ts'

export { audioRole, type AudioRole } from './audio-role.ts'

export type EmbeddedTrack = {
  /** The container's own id for the track. */
  id: number
  /** Its place among the file's audio tracks, from 1. */
  position: number
  language?: string
  /** The name the file gives it. */
  label?: string
  channels?: number
  codec?: string
  role: AudioRole
  /** The browser cannot play it as it is (AC-3 in Brave, DTS anywhere): the
   * device decodes it and encodes it again (#2572). */
  converts?: true
}

export const ROLE_NAMES: Partial<Record<AudioRole, string>> = {
  commentary: 'comentário',
  description: 'audiodescrição',
}

/** `Faixa 3 · Alemão · Kommentar · comentário`. */
export function embeddedLabel(track: EmbeddedTrack) {
  return [audioTrackLabel(track), ROLE_NAMES[track.role]]
    .filter(Boolean)
    .join(' · ')
}

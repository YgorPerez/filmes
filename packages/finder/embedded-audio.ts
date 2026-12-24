// The audio tracks inside a file that the browser does not list (#2570, map
// #2567): Brave and Chrome play an MKV's first track and hide the rest. The
// web player reads them from the file itself; this is what it says of each.

import { audioTrackLabel } from './play-labels.ts'
import { languageBase } from './subtitles.ts'

/** What a track is for: the dialogue, a commentary, an audio description,
 * or a track whose language the file does not say. */
export type AudioRole = 'main' | 'commentary' | 'description' | 'unknown'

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

/** The flags a container gives a track (Matroska's FlagCommentary and
 * FlagVisualImpaired). */
type Disposition = {
  commentary?: boolean
  visuallyImpaired?: boolean
}

const COMMENTARY = /comment|kommentar|coment[aá]rio/i
const DESCRIPTION =
  /audio\s*descri|audiodeskription|audiodescri[cç][aã]o|descriptive/i
/** "AD", in capitals: "ad" is a word in other languages. */
const AD = /\bAD\b/

const NO_LANGUAGE = new Set(['', 'mul', 'zxx'])

/** A file's flags first, then its name: many releases only name it. */
export function audioRole(track: {
  language?: string | null
  name?: string | null
  disposition?: Disposition
}): AudioRole {
  const name = track.name ?? ''
  if (track.disposition?.commentary || COMMENTARY.test(name))
    return 'commentary'
  if (
    track.disposition?.visuallyImpaired ||
    DESCRIPTION.test(name) ||
    AD.test(name)
  )
    return 'description'
  if (NO_LANGUAGE.has(languageBase(track.language ?? ''))) return 'unknown'
  return 'main'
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

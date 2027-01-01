// What an audio track is for, by the file's flags and the track's name. It is
// apart from the labels, so the player can choose a voice without them (#6130).
import { languageBase } from './subtitles.ts'

/** What a track is for: the dialogue, a commentary, an audio description,
 * or a track whose language the file does not say. */
export type AudioRole = 'main' | 'commentary' | 'description' | 'unknown'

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

type Named = {
  language?: string | null
  label?: string | null
  role?: AudioRole
}

/** A commentary or an audio description: it is in some language too, and is no
 * voice of the film. */
export const isAside = ({ role, language, label }: Named) =>
  ['commentary', 'description'].includes(
    role ?? audioRole({ language, name: label }),
  )

/** Of `tracks`, the ones that speak the film. All of them when no other is
 * there. */
export function dialogueOf<T extends Named>(tracks: readonly T[]) {
  const spoken = tracks.filter((track) => !isAside(track))
  return spoken.length ? spoken : tracks
}

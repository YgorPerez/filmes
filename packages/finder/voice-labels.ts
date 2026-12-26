// The rows of Voz (#3185, spec #3166, D12): each says its language, and only
// two that would read the same say what differs, in plain words. One wording
// for the site, the phone and the TV: the port is VoiceLabels.kt, and
// play-labels-golden.json holds the examples both read. The technical name of
// the track playing (`audioTrackLabel`) is in Detalhes.

import { audioRole, ROLE_NAMES, type AudioRole } from './embedded-audio.ts'
import {
  channelsLabel,
  UNKNOWN_LANGUAGE,
  type AudioTrack,
} from './play-labels.ts'
import { PREFERRED_AUDIO } from './settings.ts'
import { languageBase, languageName, namesLanguage } from './subtitles.ts'

/** A track, with what it is for when the file or the browser says it. */
export type VoiceTrack = AudioTrack & { role?: AudioRole }
export type VoiceRow = { label: string; note?: string }

const REGIONS = new Intl.DisplayNames(['pt-BR'], { type: 'region' })

function regionName(code: string) {
  try {
    const { region } = new Intl.Locale(code)
    return region && REGIONS.of(region)
  } catch {
    return undefined
  }
}

function rowLabel({ language = '' }: VoiceTrack) {
  const name = namesLanguage(language)
    ? languageName(languageBase(language))
    : UNKNOWN_LANGUAGE
  return name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1)
}

/** What can tell two tracks of one language apart, in the order it is said. */
const differences = (track: VoiceTrack) => [
  ROLE_NAMES[track.role ?? audioRole({ name: track.label })],
  regionName(track.language ?? ''),
  channelsLabel(track.channels),
]

/** What each track of one language says that the others do not; those still
 * alike give their number. */
function notesOf(alike: readonly VoiceTrack[]) {
  const said = alike.map(differences)
  const notes = said.map((parts) =>
    parts
      .filter((part, i) => part && said.some((other) => other[i] !== part))
      .join(' · '),
  )
  return notes.map((note, i) =>
    notes.indexOf(note) === notes.lastIndexOf(note)
      ? note
      : [note, 'faixa ' + alike[i]!.position].filter(Boolean).join(' · '),
  )
}

/** The rows of a file's tracks, in their order. */
export function voiceRows(tracks: readonly VoiceTrack[]): VoiceRow[] {
  const labels = tracks.map(rowLabel)
  return tracks.map((track, index) => {
    const label = labels[index]!
    const alike = tracks.filter((_, i) => labels[i] === label)
    const note = notesOf(alike)[alike.indexOf(track)]
    return note ? { label, note } : { label }
  })
}

/** A row in one line, for the notice after a switch: `Alemão · comentário`. */
export const voiceName = ({ label, note }: VoiceRow) =>
  [label, note].filter(Boolean).join(' · ')

const AND = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

/** The languages the site offers for one title before there is a file, `asked`
 * being the one in use. "Áudio original" names the languages the title was made
 * in. When that is a single one, asking for it by name finds the same files, so
 * the two are one line. With several, the original takes a file in any of them
 * and each name only its own, so each keeps its line. */
export function titleVoices(original: readonly string[], asked: string) {
  const made = [...new Set(original.filter(namesLanguage).map(languageBase))]
  const isOriginal = (code: string) =>
    made.length === 1 && languageBase(code) === made[0]
  const names = made.map((code) =>
    languageName(code).toLocaleLowerCase('pt-BR'),
  )
  return {
    value: isOriginal(asked) ? 'original' : asked,
    choices: PREFERRED_AUDIO.filter(([code]) => !isOriginal(code)).map(
      ([code, label]) =>
        code === 'original' && names.length
          ? ([code, `${label} (${AND.format(names)})`] as const)
          : ([code, label] as const),
    ),
  }
}

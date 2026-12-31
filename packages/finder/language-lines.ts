// Legenda and Voz as she reads them (#3938, spec #3936): one line per language,
// whose tap turns on the best of it, with the other versions behind its arrow.
// The Android app follows the same examples, language-lines-golden.json.

import {
  languageInWords,
  languageMark,
  type LanguageMark,
} from './language-flags.ts'
import {
  acceptsAudio,
  acceptsSubtitle,
  audioList,
  audioOrder,
  languageBase,
  namesLanguage,
  subtitleList,
  type AudioLists,
  type SubtitleLists,
} from './language-lists.ts'
import { audioRole } from './embedded-audio.ts'
import {
  brazilian,
  signs,
  subtitleRank,
  subtitleSections,
  type ListedTrack,
  type SubtitleOrigin,
} from './subtitles.ts'
import { UNHEARD_VOICE } from './unheard-voices.ts'
import { voiceRows, type VoiceRow, type VoiceTrack } from './voice-labels.ts'

/** One track of a language. `spoken` is its label with the language told in
 * full: `Espanhol latino 1`. */
export type LanguageVersion = {
  value: string
  label: string
  /** It does not play here (#6109). */
  disabled?: boolean
  note?: string
  spoken?: string
  mark?: LanguageMark
}

/** One language. Its `value`, `note` and flag are those of the version that is
 * on, or else of the one a tap turns on. `versions` has two or more, or none. */
export type LanguageLine = LanguageVersion & {
  versions: readonly LanguageVersion[]
}

const severalOf = <T>(versions: readonly T[]) =>
  versions.length > 1 ? versions : []

const inFull = (language: string) => {
  const words = languageInWords(language)
  return words.charAt(0).toLocaleUpperCase('pt-BR') + words.slice(1)
}

/** Legenda: her languages in her order, then the others by name. "Só estes"
 * leaves out the others, forced ones too, but not the track that is `on`. */
export function subtitleLines(
  tracks: readonly ListedTrack[],
  profile: SubtitleLists,
  on: string,
): LanguageLine[] {
  const byValue = new Map(tracks.map((track) => [track.value, track]))
  return subtitleSections(tracks, subtitleList(profile)).flatMap(
    ({ name, entries }) => {
      const tags = entries.map(({ value }) => byValue.get(value)!.language)
      const requested = subtitleList(profile).find(
        (tag) => languageBase(tag) === languageBase(tags[0]!),
      )
      const mixed = tags.some((tag) => /^(?:pt|por)$/i.test(tag.trim()))
      const listed = entries
        .map(({ value, label }) => {
          const track = byValue.get(value)!
          const { language } = track
          const kind =
            signs(track) && !track.forced ? 'só letreiros' : track.short
          const note =
            mixed && brazilian(language)
              ? ['PT-BR', kind].filter(Boolean).join(' · ')
              : kind
          const spoken = language ? inFull(language) : name
          const mark = language ? languageMark(language) : undefined
          const number = label.slice(name.length)
          return { track, spoken, number, version: { value, note, mark } }
        })
        .filter(
          ({ track }) =>
            track.value === on || acceptsSubtitle(profile, track.language),
        )
      const stands =
        listed.find(({ track }) => track.value === on) ??
        [...listed].sort(
          (a, b) =>
            subtitleRank(a.track, requested) - subtitleRank(b.track, requested),
        )[0]
      if (!stands) return []
      return {
        ...stands.version,
        label: name,
        spoken: stands.spoken,
        versions: severalOf(
          listed.map(({ version, spoken, number }) => ({
            ...version,
            label: name + number,
            spoken: spoken + number,
          })),
        ),
      }
    },
  )
}

/** The one voice of a file whose tracks nobody listed. */
const CURRENT_VOICE = 'current'
/** What a line with no track of its own is known by. */
const SEARCH = 'source:'
/** Whether a tap on the line of `value` looks for another file. */
export const isSearch = (value: string) => value.startsWith(SEARCH)

export type VoiceLine = LanguageLine & {
  /** The language to look for in another file; none when the file that plays
   * has a track of it to switch to. */
  search?: string
  /** The best file that says it has that language, by its number; none when
   * only the file that plays says so. */
  source?: number
}

export type Voices = {
  /** The file's own tracks, once they are known. */
  tracks: readonly (VoiceTrack & {
    value: string
    /** Nothing on this computer decodes it (#6109). */
    unheard?: boolean
  })[]
  /** The track that plays. */
  on?: string
  /** What the file says it speaks, for one whose tracks are not known. */
  said?: readonly string[]
  /** The language of its only track, when the browser says it. */
  heard?: string
  /** The audio it was opened for: `original` or a language. */
  asked?: string
  /** The other files that may play, the best first. */
  sources: readonly { next: number; audio?: readonly string[] }[]
  profile: AudioLists
  /** The languages the title was made in. */
  original?: readonly string[]
  /** The language she picked in another file, while that one opens. */
  opening?: string
}

const baseOf = (tag = '') => (namesLanguage(tag) ? languageBase(tag) : '')

/** A file that says two languages, with no track to tell them apart, has a
 * line for each. The one it was opened for passes for the one that plays. */
function saidTracks({
  said = [],
  heard,
  asked = '',
  profile,
  original,
}: Voices): Voices['tracks'] {
  const languages = [...new Set(said.map(baseOf))].filter(Boolean)
  if (!languages.length) languages.push(baseOf(heard))
  const wanted = [
    baseOf(heard),
    ...audioOrder([asked, ...audioList(profile)], original).map(baseOf),
  ]
  const playing =
    wanted.find((code) => code && languages.includes(code)) ?? languages[0]!
  return languages.map((language, index) => ({
    value: language === playing ? CURRENT_VOICE : SEARCH + language,
    language,
    position: index + 1,
  }))
}

/** The track a tap on its language plays: the dialogue and not a commentary,
 * in the country's version she asked for. */
function dialogue<T extends VoiceTrack>(
  tracks: readonly T[],
  hers: readonly string[],
) {
  const spoken = tracks.filter(
    ({ role, label }) =>
      !['commentary', 'description'].includes(
        role ?? audioRole({ name: label }),
      ),
  )
  return (
    spoken.find(({ language }) =>
      hers.some((code) => code.toLowerCase() === language?.toLowerCase()),
    ) ??
    spoken[0] ??
    tracks[0]!
  )
}

const originalLabel = (label: string) => label + ' (original)'

/** A voice language as Voz says it, `original` being those of the title. */
export function voiceLanguage(
  language: string,
  original: readonly string[] = [],
) {
  const [{ label }] = voiceRows([{ position: 1, language }]) as [VoiceRow]
  return original.some((tag) => baseOf(tag) === baseOf(language))
    ? originalLabel(label)
    : label
}

/** Voz: the languages of the file, then those only other files have, each on
 * one line. "Só estes" leaves out the others, but not the one that plays, nor a
 * track that does not say its language. */
export function voiceLines(voices: Voices) {
  const { sources, profile, original = [], opening } = voices
  const known = voices.tracks.length > 0
  const tracks = known ? voices.tracks : saidTracks(voices)
  const playing = known ? voices.on : CURRENT_VOICE
  const hers = audioOrder(audioList(profile), original)
  const accepted = (language: string) =>
    !language ||
    language === opening ||
    acceptsAudio(profile, [language], original)
  const made = new Set(original.map(baseOf))
  const rows = voiceRows(tracks)
  const listed = tracks
    .map((track, index) => ({
      track,
      language: baseOf(track.language),
      row: {
        value: track.value,
        ...rows[index]!,
        ...(track.unheard && { note: UNHEARD_VOICE, disabled: true }),
      },
    }))
    .filter(
      ({ track, language }) => track.value === playing || accepted(language),
    )
  const elsewhere = sources
    .flatMap(({ audio = [] }) => audio.map(baseOf))
    .filter((language) => language && accepted(language))
  const named = ({ label }: VoiceRow, language: string) =>
    language && made.has(language) ? originalLabel(label) : label

  const lines = [
    ...new Set([...listed.map(({ language }) => language), ...elsewhere]),
  ].map((language): VoiceLine => {
    const own = listed.filter((item) => item.language === language)
    const search = {
      search: language,
      source: sources.find(({ audio }) =>
        audio?.some((tag) => baseOf(tag) === language),
      )?.next,
    }
    const heard = own.filter(({ track }) => !track.unheard)
    // Another file has it, in a voice that may play here (#6109).
    if (!heard.length && search.source !== undefined) {
      const [row] = voiceRows([{ position: 1, language }])
      return {
        value: SEARCH + language,
        label: named(row!, language),
        versions: [],
        ...search,
      }
    }
    const { value } =
      own.find(({ track }) => track.value === playing)?.track ??
      dialogue(
        (heard.length ? heard : own).map(({ track }) => track),
        hers,
      )
    const { row } = own.find(({ track }) => track.value === value)!
    return {
      ...row,
      label: named(row, language),
      versions: severalOf(own.map((item) => item.row)),
      ...(isSearch(value) && search),
    }
  })
  const changing = lines.find(({ search }) => search && search === opening)
  return { lines, value: changing?.value ?? playing }
}

/** What sets a subtitle apart in Legenda (#3549), as `subtitleNote` in
 * SubtitleList.kt, in one short note: forced or image, then why it
 * fits what plays, the surest reason first. None for one found only by the
 * title. */
export function subtitleNote({
  origin,
  forced,
  image,
  synced,
  sameRelease,
}: {
  origin: SubtitleOrigin
  forced?: boolean
  image?: boolean
  synced?: boolean
  sameRelease?: boolean
}) {
  if (forced) return image ? 'forçada em imagem' : 'forçada'
  if (image) return 'imagem'
  if (origin === 'hash') return 'combina com este arquivo'
  if (synced) return 'sincronizada'
  if (sameRelease) return 'mesmo lançamento'
  return origin === 'embedded' ? 'embutida' : undefined
}

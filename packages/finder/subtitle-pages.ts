// Legenda in pages (#3551, #3655): what each one lists, the same on the site and in the app. The app's port is
// `subtitlePages` in SubtitleList.kt; both are held to subtitle-pages-golden.json.

import {
  languageInWords,
  languageMark,
  type LanguageMark,
} from './language-flags.ts'
import {
  subtitleSections,
  type ListedTrack,
  type SubtitleOrigin,
  type SubtitleSection,
} from './subtitles.ts'

/** A subtitle's line. `spoken` is its label with the language told in full:
 * `Espanhol latino 1`. */
export type SubtitleLine = {
  value: string
  label: string
  spoken: string
  note?: string
  mark?: LanguageMark
}

export type SubtitleLanguage = { name: string; lines: SubtitleLine[] }

/** What sets a track apart, in one short note: forced or image, then why it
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

/** The most tracks of her languages on the first page, beside the one that is
 * on. */
const PREFERRED = 3

/** The first page has the track `on`, in any language, and up to three more
 * of her languages; `more` is the rest of those, each behind its "Mais em
 * <idioma>", and `others` the languages behind Outros idiomas. No page repeats
 * a track. Without languages of hers, those of the first three tracks stand
 * for them. */
export function subtitlePages(
  tracks: readonly ListedTrack[],
  languages: readonly string[],
  on: string,
) {
  const sections = subtitleSections(tracks, languages)
  const known = languages.length > 0
  const preferred = new Set(
    sections
      .filter((section) => !known || !section.folded)
      .flatMap((section) => section.entries.map((entry) => entry.value))
      .filter((value) => value !== on)
      .slice(0, PREFERRED),
  )
  const first = (value: string) => value === on || preferred.has(value)
  const hers = ({ folded, entries }: SubtitleSection) =>
    known ? !folded : entries.some((entry) => preferred.has(entry.value))
  const byValue = new Map(tracks.map((track) => [track.value, track]))
  const all = sections.map((section) => ({
    name: section.name,
    hers: hers(section),
    lines: section.entries.map(({ value, label }): SubtitleLine => {
      const { language = '', short } = byValue.get(value) ?? {}
      if (!language) return { value, label, spoken: label, note: short }
      const words = languageInWords(language)
      return {
        value,
        label,
        spoken:
          words.charAt(0).toLocaleUpperCase('pt-BR') +
          words.slice(1) +
          label.slice(section.name.length),
        note: short,
        mark: languageMark(language),
      }
    }),
  }))
  const rest = (own: boolean): SubtitleLanguage[] =>
    all
      .filter((language) => language.hers === own)
      .map(({ name, lines }) => ({
        name,
        lines: lines.filter((line) => !first(line.value)),
      }))
      .filter(({ lines }) => lines.length > 0)
  return {
    first: all
      .flatMap(({ lines }) => lines)
      .filter((line) => first(line.value)),
    more: rest(true),
    others: rest(false),
  }
}

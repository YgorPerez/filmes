// Voz of one title before there is a file (#3777). A file of its own, apart
// from the tracks' words in voice-labels.ts: the site's loading screen reads
// this one alone, ahead of the player.

import { acceptsAudio, audioList, type AudioLists } from './language-lists.ts'
import { PREFERRED_AUDIO } from './settings.ts'
import { languageBase, languageName, namesLanguage } from './subtitles.ts'

const AND = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

/** The languages the site offers for one title before there is a file, `asked`
 * being the one in use. The original names the languages the title was made in.
 * When that is a single one, asking for it by name finds the same files, so the
 * two are one line, named as it is once the film plays (#3938). With several,
 * the original takes a file in any of them and each name only its own, so each
 * keeps its line. "Só estes" leaves out the ones that are not hers, but not the
 * one in use. */
export function titleVoices(
  original: readonly string[],
  asked: string,
  profile: AudioLists,
) {
  const made = [...new Set(original.filter(namesLanguage).map(languageBase))]
  const [only] = made.length === 1 ? made : []
  const isOriginal = (code: string) => languageBase(code) === only
  const value = isOriginal(asked) ? 'original' : asked
  const hers = (code: string) =>
    !profile.onlyAudioLanguages ||
    (code === 'original'
      ? audioList(profile).includes(code) || acceptsAudio(profile, made, made)
      : acceptsAudio(profile, [code], made))
  const names = made.map((code) =>
    languageName(code).toLocaleLowerCase('pt-BR'),
  )
  const labelOf = (label: string) =>
    only
      ? `${languageName(only)} (original)`
      : names.length
        ? `${label} (${AND.format(names)})`
        : label
  return {
    value,
    choices: PREFERRED_AUDIO.filter(
      ([code]) => !isOriginal(code) && (code === value || hers(code)),
    ).map(
      ([code, label]) =>
        [code, code === 'original' ? labelOf(label) : label] as const,
    ),
  }
}

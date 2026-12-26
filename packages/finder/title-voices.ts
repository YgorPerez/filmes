// Voz of one title before there is a file (#3777). A file of its own, apart
// from the tracks' words in voice-labels.ts: the site's loading screen reads
// this one alone, ahead of the player.

import { PREFERRED_AUDIO } from './settings.ts'
import { languageBase, languageName, namesLanguage } from './subtitles.ts'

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

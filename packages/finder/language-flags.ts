// A language's short code and its flag (#3645), the same in Fonte, Legenda and
// Qualidade, on the site and in the app. The flags are drawn by us, since
// Windows shows a flag emoji as two letters. language-flags.json holds the
// codes and the drawings: each flag is a list of filled paths on one grid,
// which an SVG and an Android VectorDrawable both read as they are.

import drawn from './language-flags.json' with { type: 'json' }
import { languageBase, languageName } from './subtitles.ts'

export type FlagName = keyof typeof drawn.flags

/** How a language is shown. The code always comes with the flag; a language
 * with no flag of its own has only the code. */
export type LanguageMark = { code: string; flag?: FlagName }

export const FLAG_SIZE = { width: drawn.width, height: drawn.height }

export const flagPaths = (
  flag: FlagName,
): readonly { fill: string; d: string }[] => drawn.flags[flag]

export const flagNames = Object.keys(drawn.flags) as FlagName[]

/** The flag as a picture, for the APK's assets. */
export const flagSvg = (flag: FlagName) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FLAG_SIZE.width} ${FLAG_SIZE.height}">` +
  flagPaths(flag)
    .map(({ fill, d }) => `<path fill="${fill}" d="${d}"/>`)
    .join('') +
  '</svg>'

/** One with a `name` is not left to the system, which may write it another
 * way: "híndi". */
const LANGUAGES: Record<
  string,
  { code: string; flag?: string; name?: string }
> = drawn.languages

/** Portuguese and Spanish are told apart by region; Spanish of any country but
 * Spain is Latin American. */
function regional(tag: string) {
  const base = languageBase(tag)
  const [, region] = tag.trim().toUpperCase().split(/[-_]/)
  if (base === 'pt' && region === 'PT') return 'pt-PT'
  if (base === 'es' && region && region !== 'ES') return 'es-419'
  return base
}

/** `pt-BR` is PT with Brazil's flag, `es-419` is LAT with Mexico's, `de` is
 * only DE. */
export function languageMark(tag: string): LanguageMark {
  const language = regional(tag)
  const known = LANGUAGES[language]
  return {
    code: known?.code ?? language.toUpperCase(),
    ...(known?.flag && { flag: known.flag as FlagName }),
  }
}

/** The language inside a sentence: `inglês`, `espanhol latino`. */
export function languageInWords(tag: string) {
  const language = regional(tag)
  return (
    LANGUAGES[language]?.name ??
    languageName(language).toLocaleLowerCase('pt-BR')
  )
}

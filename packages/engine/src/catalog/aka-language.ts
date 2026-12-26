// The language of a title in IMDb's title.akas (#3815). IMDb says it mostly where a country has several, so a title it
// marks in Finland as Swedish may have Denmark too, with none. A row with none counts as the usual language of its
// country, but only to agree or not with one that is said: alone, it says nothing.

/** IMDb's private codes, by what its rows show: Flemish, Spain's Spanish and
 * Serbo-Croatian. Another one (`qal`) has no known meaning. */
const PRIVATE: Readonly<Record<string, string>> = {
  qbn: 'nl',
  qbp: 'es',
  qbo: 'sh',
}

/** CLDR's codes for what IMDb calls `cmn` and `no`. */
const AS_IMDB: Readonly<Record<string, string>> = { zh: 'cmn', nb: 'no' }

const known = new Map<string, string>()

/** The language most used in `region`; '' where CLDR does not say. */
export const usualLanguage = (region: string): string => {
  const read = known.get(region)
  if (read !== undefined) return read
  const usual = /^[A-Z]{2}$/.test(region)
    ? new Intl.Locale(`und-${region}`).maximize().language
    : ''
  const language = AS_IMDB[usual] ?? usual
  known.set(region, language)
  return language
}

/** The language of an aka, as `lang` takes it, and whether IMDb says it (1);
 * null with neither a language nor a region, which agrees with any. */
export const akaLanguage = (
  language: string | null,
  region: string | null,
): readonly [string | null, 0 | 1] => {
  if (language === null)
    return [region === null ? null : usualLanguage(region), 0]
  if (!language.startsWith('q')) return [language, 1]
  const meant = PRIVATE[language]
  return meant === undefined ? ['', 0] : [meant, 1]
}

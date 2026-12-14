/** Each country the engine names after a converted rating, with the
 * article it takes in Portuguese. */
const COUNTRY_OF: Readonly<Record<string, string>> = {
  EUA: 'dos EUA',
  'Reino Unido': 'do Reino Unido',
  Alemanha: 'da Alemanha',
  'Países Baixos': 'dos Países Baixos',
  Dinamarca: 'da Dinamarca',
  Japão: 'do Japão',
  França: 'da França',
}

/** The country a converted rating came from, by its name in Portuguese
 * ("Alemanha"); null when the engine didn't name one. */
export const ratingCountry = (from: string): string | null =>
  from.startsWith('convertida ')
    ? (/\(([^()]+)\)$/u.exec(from)?.[1] ?? null)
    : null

/** Where a badge's rating came from, as a parent reads it (#1277): ClassInd
 * as it is, and another country's rating by its country only ("convertida
 * do Medierådet Suitable for a general audience (Dinamarca)" is
 * "classificação da Dinamarca"), never the foreign label. */
export const ratingOrigin = (from: string): string => {
  if (!from.startsWith('convertida ')) return from
  const country = ratingCountry(from)
  const of = country === null ? undefined : COUNTRY_OF[country]
  return `classificação ${of ?? 'de outro país'}`
}

// The search over a grid of countries (#4522), in "Ver tudo" of Estreias and of
// Outros títulos, on the site, the phone and the TV (`country-grid.tsx`).
import { plain } from './option-names.ts'

/** A country of the grid. Whoever opens it draws the rest. */
export type CountryTile = {
  /** What `CountryFlag` takes. */
  readonly code: string
  readonly name: string
  /** A line under the name. */
  readonly detail: string
  /** What `lang` takes, when the line is a title in another language. */
  readonly language?: string | null
}

export const COUNTRY_SEARCH = {
  label: 'Buscar um país',
  placeholder: 'Ex.: Japão',
  none: (typed: string) => `Nenhum país com “${typed.trim()}”.`,
} as const

/** The countries with `typed` in their names, whatever its accents and case,
 * in the order they come. */
export function countriesFound<T extends { readonly name: string }>(
  countries: readonly T[],
  typed: string,
): readonly T[] {
  const words = plain(typed.trim())
  return countries.filter(({ name }) => plain(name).includes(words))
}

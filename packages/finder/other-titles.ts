// The names a title has in other countries (#3815), in the words the site and
// the phone share.

/** A title of other countries, as the engine's `otherTitles` gives it. */
export type OtherTitle = {
  readonly title: string
  readonly countries: readonly string[]
  /** The code of each of `countries`, in the same order: what `CountryFlag`
   * takes. */
  readonly codes: readonly string[]
  /** What `lang` takes, when IMDb says it. */
  readonly language: string | null
}

export const OTHER_TITLES = {
  title: 'Outros títulos',
  failed: 'Não deu para carregar os títulos.',
} as const

/** "Alemanha, Áustria". */
export const countriesLine = ({ countries }: OtherTitle) =>
  countries.join(', ') || 'País não informado'

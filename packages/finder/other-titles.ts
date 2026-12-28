// The names a title has in other countries (#3815), in the words the site and
// the phone and the TV share.
import { countryMark } from './country-flags.ts'
import type { CountryTile } from './country-search.ts'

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

/** The country of a title that IMDb gives none. Its flag is a "?". */
const NO_COUNTRY = { code: '?', name: 'País não informado' } as const

/** "Alemanha, Áustria". */
export const countriesLine = ({ countries }: OtherTitle) =>
  countries.join(', ') || NO_COUNTRY.name

const countriesOf = ({ codes, countries }: OtherTitle) =>
  codes.length
    ? codes.map((code, at) => ({ code, name: countries[at]! }))
    : [NO_COUNTRY]

/** What a card is drawn over, the first country that has a flag, and the line
 * under its title: "Alemanha +2". */
export function titleFlag(other: OtherTitle) {
  const all = countriesOf(other)
  const { code, name } =
    all.find((country) => countryMark(country.code).flag) ?? all[0]!
  return { code, line: all.length > 1 ? `${name} +${all.length - 1}` : name }
}

/** A letter as wide as two: Chinese, Japanese and Korean, and their marks. */
const WIDE =
  /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/g

/** How large a card writes `title`, so that it fits whole: by its width in
 * letters, and by its longest word, which has to fit in a line. */
export function titleSize(title: string): 'short' | 'medium' | 'long' {
  // The marks over and under a letter take no room of their own.
  const letters = title.normalize('NFC').replace(/\p{Mn}/gu, '')
  const width = letters.replace(WIDE, 'xx').length
  // Those break a line anywhere.
  const words = letters.replace(WIDE, ' ').split(/[\s-]+/)
  const word = Math.max(...words.map(({ length }) => length))
  if (width <= 32 && word <= 14) return 'short'
  return width <= 56 && word <= 20 ? 'medium' : 'long'
}

/** A country of "Ver tudo", for the grid of `country-grid.tsx`. */
export type TitleCountry = CountryTile & {
  readonly titles: readonly {
    readonly title: string
    readonly language: string | null
    /** "Também: Áustria, Suíça". */
    readonly also: string | null
  }[]
}

/** The countries by letter, each with every title it uses. The titles with no
 * country come last, under one of their own. */
export function titleCountries(
  others: readonly OtherTitle[],
): readonly TitleCountry[] {
  const found = new Map<string, { name: string; titles: OtherTitle[] }>()
  for (const other of others)
    for (const { code, name } of countriesOf(other)) {
      const country = found.get(code) ?? { name, titles: [] }
      country.titles.push(other)
      found.set(code, country)
    }
  return [...found]
    .map(([code, { name, titles }]) => ({
      code,
      name,
      ...(titles.length === 1
        ? { detail: titles[0]!.title, language: titles[0]!.language }
        : { detail: `${titles.length} títulos`, language: null }),
      titles: titles.map(({ title, language, countries }) => {
        const rest = countries.filter((country) => country !== name)
        return {
          title,
          language,
          also: rest.length ? `Também: ${rest.join(', ')}` : null,
        }
      }),
    }))
    .sort(
      (a, b) =>
        Number(a.code === NO_COUNTRY.code) -
          Number(b.code === NO_COUNTRY.code) ||
        a.name.localeCompare(b.name, 'pt-BR'),
    )
}

import { Context } from 'effect'
import { isAnimeSql } from './title-kind.ts'
import { searchKey } from './search-key.ts'

// The names of a title and the two a Pessoa reads (#4187): the main name [main name] in the place of the title, and the
// second name [second name] beside it. Her choice is one pair for every title; without one she reads the Brazilian name
// and the original, or the romaji in an anime. This is the one rule: `title.ts` asks it in SQL (`mainNameSql`,
// `secondNameSql`), or in TypeScript (`namePairOf`) where TMDB may still give a Brazilian name.
//
// A name a title does not have falls back to its original, and the original to the Catálogo's title. TMDB's pt-BR title,
// where the read asked TMDB, comes before that for the Brazilian one. The second name is not said when it is the main one.

/** The names a title may have. */
export const TITLE_NAMES = [
  'brazilian',
  'english',
  'original',
  'romaji',
] as const
export type TitleName = (typeof TITLE_NAMES)[number]

/** What the second name may be. `automatic` is the romaji of an anime and the
 * original of any other title; under a main name that is one of these, the
 * Brazilian. */
export const SECOND_NAMES = ['automatic', ...TITLE_NAMES, 'none'] as const
export type SecondName = (typeof SECOND_NAMES)[number]

/** The names a Pessoa chose to read. */
export interface TitleNames {
  readonly main: TitleName
  readonly second: SecondName
}

/** The choice of who made none. */
export const DEFAULT_TITLE_NAMES: TitleNames = {
  main: 'brazilian',
  second: 'automatic',
}

export const isDefaultNames = ({ main, second }: TitleNames): boolean =>
  main === DEFAULT_TITLE_NAMES.main && second === DEFAULT_TITLE_NAMES.second

const isOneOf = <T extends string>(
  values: readonly T[],
  value: unknown,
): value is T => (values as readonly unknown[]).includes(value)

/** A choice someone sent or wrote, or what is wrong with it. */
export const checkTitleNames = (value: unknown): TitleNames | string => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return 'informe o nome principal e o segundo nome'
  const { main, second } = value as Record<string, unknown>
  if (!isOneOf(TITLE_NAMES, main))
    return `nome principal inválido (use ${TITLE_NAMES.join(', ')})`
  if (!isOneOf(SECOND_NAMES, second))
    return `segundo nome inválido (use ${SECOND_NAMES.join(', ')})`
  return { main, second }
}

/** Who reads the names, when it is not who asks: the slug of the profile a
 * device has open, or the choice itself, for a job another thread runs. */
export const NameReader = Context.Reference<string | TitleNames | null>(
  '@filmes/engine/catalog/NameReader',
  { defaultValue: () => null },
)

/** The second name `names` asks for, with `automatic` only where it depends on
 * the title. */
const secondAsked = ({ main, second }: TitleNames): SecondName =>
  second === 'automatic' && (main === 'original' || main === 'romaji')
    ? 'brazilian'
    : second

/** The choice in SQL, of who reads: `title_main()` and `title_second()`, each
 * read once per statement. */
export const NAME_FUNCTIONS: Readonly<
  Record<string, (names: TitleNames) => string>
> = {
  title_main: ({ main }) => main,
  title_second: secondAsked,
}

/** The column of `filmes` of each name a title may lack. */
const COLUMN = {
  brazilian: 'titulo_br',
  english: 'titulo_en',
  romaji: 'titulo_romaji',
} as const

const originalSql = (alias: string) =>
  `COALESCE(${alias}.titulo_original, ${alias}.titulo)`

const nameSql = (alias: string, name: TitleName) =>
  name === 'original'
    ? originalSql(alias)
    : `COALESCE(${alias}.${COLUMN[name]}, ${alias}.titulo_original, ${alias}.titulo)`

const cases = (alias: string, names: readonly TitleName[]) =>
  names.map((name) => `WHEN '${name}' THEN ${nameSql(alias, name)}`).join(' ')

/** The name of `filmes` under `alias` for who made no choice: what is written
 * down, for anyone to read later. */
export const defaultNameSql = (alias: string): string =>
  nameSql(alias, DEFAULT_TITLE_NAMES.main)

/** The main name of `filmes` under `alias`, with no TMDB. */
export const mainNameSql = (alias: string): string =>
  `CASE title_main() ${cases(alias, ['english', 'original', 'romaji'])} ELSE ${defaultNameSql(alias)} END`

/** The second name of `filmes` under `alias`, which may be the main one, or
 * NULL when she wants none. */
export const secondNameSql = (alias: string): string =>
  `CASE title_second() WHEN 'none' THEN NULL ${cases(alias, TITLE_NAMES)}
   ELSE CASE WHEN ${alias}.titulo_romaji IS NULL THEN ${originalSql(alias)}
     WHEN ${isAnimeSql(alias)} THEN ${alias}.titulo_romaji
     ELSE ${originalSql(alias)} END END`

/** Whether two names read the same: case, accents and punctuation aside. */
const same = (a: string, b: string) => a === b || searchKey(a) === searchKey(b)

/** The second name to say beside `main`: nothing when it is the same. */
export const secondBeside = (
  main: string,
  second: string | null,
): { readonly secondTitle?: string } =>
  second === null || second === '' || same(main, second)
    ? {}
    : { secondTitle: second }

/** The original name to say beside `main`: null when it is the same. */
export const originalBeside = (main: string, original: string): string | null =>
  same(main, original) ? null : original

/** The names a title has. */
export interface KnownNames {
  /** `titulo_br`. */
  readonly brTitle: string | null
  readonly originalTitle: string
  /** `titulo_en`. */
  readonly englishTitle?: string | null
  /** `titulo_romaji`. */
  readonly romajiTitle?: string | null
  /** An anime's second name is the romaji without a choice. */
  readonly anime?: boolean
}

const nameOf = (
  known: KnownNames,
  name: TitleName,
  tmdbTitle: string | null,
): string => {
  const own = {
    brazilian: known.brTitle ?? (tmdbTitle || null),
    english: known.englishTitle,
    original: known.originalTitle,
    romaji: known.romajiTitle,
  }[name]
  return own ?? known.originalTitle
}

/** Whether the main name is the Brazilian one, which the title's logo says. */
export const readsBrazilian = (known: KnownNames, names: TitleNames): boolean =>
  known.brTitle !== null && same(nameOf(known, names.main, null), known.brTitle)

/** The main and the second name of a title for who chose `names`; the second
 * may be the main one, or null when she wants none. */
export const namePairOf = (
  known: KnownNames,
  names: TitleNames,
  tmdbTitle: string | null = null,
): { readonly main: string; readonly second: string | null } => {
  const asked = secondAsked(names)
  return {
    main: nameOf(known, names.main, tmdbTitle),
    second:
      asked === 'none'
        ? null
        : nameOf(
            known,
            asked === 'automatic'
              ? known.anime
                ? 'romaji'
                : 'original'
              : asked,
            tmdbTitle,
          ),
  }
}

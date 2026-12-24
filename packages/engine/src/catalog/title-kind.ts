// What kind of Título a row of `filmes` is, and whether it is an Anime [anime] (#2713, #3188): an IMDb Animation in
// Japanese, or whose País do filme is Japan. This is the one definition. A filter over the whole Catálogo asks it with
// `ANIME_SQL`, which reads each set once; a read of a few titles asks it title by title, with `titleKindSql`.

/** The kind of a Título, as every read that names one says it. */
export interface TitleKindMark {
  /** A film or a Série de TV: which page it opens. An anime is one too. */
  readonly kind: 'film' | 'show'
  /** Only on an anime. */
  readonly anime?: true
}

/** Japanese and Japan, by their Wikidata items. */
const JAPANESE = 'Q5287'
const JAPAN = 'Q17'

/** The definition, over a test of whether `table` has a row of the title. */
const animeRule = (
  has: (table: string, title: string, test: string) => string,
): string =>
  `(${has('generos_imdb', 'filme_id', "genero = 'Animation'")}
  AND (${has('idiomas_originais', 'filme_id', `idioma_id = '${JAPANESE}'`)}
    OR ${has('main_countries', 'film_id', `country_id = '${JAPAN}'`)}))`

/** Whether the title of `filmes f` is an anime, for a filter. */
export const ANIME_SQL = animeRule(
  (table, title, test) =>
    `f.id IN (SELECT ${title} FROM ${table} WHERE ${test})`,
)

/** The column `anime` of the titles of `filmes` under `alias`, 0 or 1. */
export const animeSql = (alias: string): string =>
  `${animeRule(
    (table, title, test) =>
      `EXISTS (SELECT 1 FROM ${table} WHERE ${title} = ${alias}.id AND ${test})`,
  )} AS anime`

/** The columns `titleKindOf` reads, of `filmes` under `alias`. */
export const titleKindSql = (alias: string): string =>
  `${alias}.kind AS kind, ${animeSql(alias)}`

/** `{ anime: true }` on a row whose column says so, else nothing: what is
 * no anime does not say it. */
export const animeOf = (row: {
  readonly anime?: unknown
}): Pick<TitleKindMark, 'anime'> =>
  row.anime === 1 || row.anime === true ? { anime: true } : {}

/** The kind of a row that selected `titleKindSql`; a film when the
 * Catálogo has no row of it. */
export const titleKindOf = (
  row: Readonly<Record<string, unknown>> | undefined,
): TitleKindMark => ({
  kind: row?.['kind'] === 'show' ? 'show' : 'film',
  ...animeOf(row ?? {}),
})

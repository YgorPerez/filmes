// What kind of Título a row of `filmes` is, and whether it is an Anime [anime] (#2713, #3188, #4186): an IMDb Animation
// in Japanese, Chinese or Korean, or whose País do filme is Japan, China, Taiwan, Hong Kong or South Korea. This is the
// one definition. A filter over the whole Catálogo asks it with `ANIME_SQL`, which reads each set once; a read of a few
// titles asks it title by title, with `titleKindSql`.

/** The kind of a Título, as every read that names one says it. */
export interface TitleKindMark {
  /** A film or a Série de TV: which page it opens. An anime is one too. */
  readonly kind: 'film' | 'show'
  /** Only on an anime. */
  readonly anime?: true
}

// By their Wikidata items, each with the variants `config/origins.toml` joins to it; `anime.test.ts` fails when that
// file joins one that is missing here.

/** The original languages of an Anime, as Wikidata's items. */
export const ANIME_LANGUAGES: ReadonlyArray<string> = [
  // Japanese and Korean
  ['Q5287', 'Q9176'],
  // Mandarin, and Chinese that does not say which
  ['Q9192', 'Q727694', 'Q7850', 'Q24841726', 'Q262828', 'Q1048980'],
  ['Q2278732', 'Q2609239', 'Q1064504', 'Q3048775', 'Q107100968'],
  ['Q2681098', 'Q3285432', 'Q11124731', 'Q13414913', 'Q178528'],
  // Cantonese
  ['Q9186', 'Q7033959', 'Q5894342'],
  // Hokkien, Hakka and Wu
  ['Q36778', 'Q36495', 'Q1624231', 'Q3846528', 'Q11120689'],
  ['Q33375', 'Q2391532', 'Q17038519'],
  ['Q34290', 'Q36718'],
].flat()

/** The countries whose animation is an Anime, as Wikidata's items. */
export const ANIME_COUNTRIES: ReadonlyArray<string> = [
  // Japan
  ['Q17', 'Q188712'],
  // China
  ['Q148', 'Q13426199', 'Q19188', 'Q29520'],
  // Taiwan and South Korea
  ['Q865', 'Q884'],
  // Hong Kong
  ['Q8646', 'Q1054923'],
].flat()

const among = (ids: ReadonlyArray<string>) =>
  `IN (${ids.map((id) => `'${id}'`).join(', ')})`

/** The genre of the IMDb every Anime has. */
export const ANIME_GENRE = 'Animation'

/** The definition, over a test of whether `table` has a row of the title. */
const animeRule = (
  has: (table: string, title: string, test: string) => string,
): string =>
  `(${has('generos_imdb', 'filme_id', `genero = '${ANIME_GENRE}'`)}
  AND (${has('idiomas_originais', 'filme_id', `idioma_id ${among(ANIME_LANGUAGES)}`)}
    OR ${has('main_countries', 'film_id', `country_id ${among(ANIME_COUNTRIES)}`)}))`

/** Whether the title of `filmes f` is an anime, for a filter. */
export const ANIME_SQL = animeRule(
  (table, title, test) =>
    `f.id IN (SELECT ${title} FROM ${table} WHERE ${test})`,
)

/** Whether the title of `filmes` under `alias` is an anime, looked up by its
 * id. */
export const isAnimeSql = (alias: string): string =>
  animeRule(
    (table, title, test) =>
      `EXISTS (SELECT 1 FROM ${table} WHERE ${title} = ${alias}.id AND ${test})`,
  )

/** The column `anime` of the titles of `filmes` under `alias`, 0 or 1. */
export const animeSql = (alias: string): string =>
  `${isAnimeSql(alias)} AS anime`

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

// SQL guards of the similarity data of map #1401, one each, for every
// reader: a TMDB keyword and the plot vector's heavier weight count only on
// a film with no Tag Genome row (#1404, #1414), and a TMDB recommendation
// only between films with no MovieLens neighbour row (#1406).

/** SQL, 1 when `film` (a column or a parameter) has a Tag Genome row. */
export const hasGenomeSql = (film: string): string =>
  `EXISTS (SELECT 1 FROM genoma g WHERE g.filme_id = ${film})`

/** SQL: `film` has no Tag Genome row. */
export const noGenomeSql = (film: string): string => `NOT ${hasGenomeSql(film)}`

/** SQL: none of `films` has a MovieLens neighbour row, as seed or as
 * neighbour, looked up by key in the rebuild's `filmes_na_vizinhanca`
 * (`vizinhos` has no index on `vizinho_id`). */
export const noNeighbourRowSql = (...films: ReadonlyArray<string>): string =>
  `NOT EXISTS (SELECT 1 FROM filmes_na_vizinhanca m WHERE m.filme_id IN (${films.join(', ')}))`

import type { Row } from './Sqlite.ts'
import type { Kind, Link } from '../evidence/ruler.ts'

// Typed reads of one column of a row. The schema is the Python's and fixed, so a column of the wrong type is a
// defect (`internal` at the edge), not a user error.

const wrong = (column: string, value: unknown): Error =>
  new TypeError(`column ${column}: unexpected ${typeof value} ${String(value)}`)

export const text = (row: Row, column: string): string => {
  const value = row[column]
  if (typeof value !== 'string') throw wrong(column, value)
  return value
}

export const textOrNull = (row: Row, column: string): string | null =>
  row[column] === null ? null : text(row, column)

/** INTEGER or REAL as a number (REAL 4.0 comes back as 4: R2). */
export const num = (row: Row, column: string): number => {
  const value = row[column]
  if (typeof value !== 'number') throw wrong(column, value)
  return value
}

export const numOrNull = (row: Row, column: string): number | null =>
  row[column] === null ? null : num(row, column)

// The closed-list values the derived database stores. The Python engine builds it, and its rows stay in Portuguese
// until reconstruct is ported and Python leaves (#76 §2.2): a Nota's `tipo` is `nota`, an edge's `predicado` is
// `diretor`, a Veto to a tag group keeps the Portuguese group key. The engine reads them here into its English
// names, and a test keeps every map equal to Python's names (`test/python-names.ts`).

/** `tipo` of `notas`, `ja_visto`, `declarados`, `relatos`, `reacoes`. */
const KIND: Readonly<Record<string, Kind>> = {
  metadado: 'metadata',
  nota: 'rating',
  declarado: 'stated',
  relato: 'report',
  review: 'review',
  palpite: 'guess',
}

/** `predicado` of `arestas` for each content link. */
export const LINK_PREDICATE: Readonly<Record<Link, string>> = {
  director: 'diretor',
  writer: 'roteiro',
  series: 'serie',
  cast: 'elenco',
  genre: 'genero',
  // Born after Python left (#284): the predicates the catalog step already
  // stored from Wikidata's P344 and P162.
  cinematography: 'fotografia',
  producer: 'produtor',
  // A Série de TV's creator, Wikidata's P170 (#509).
  creator: 'criador',
  studio: 'estudio',
  country: 'pais',
  music: 'musica',
  editing: 'montador',
  production_design: 'diretor_de_arte',
  costume_design: 'figurinista',
}

/** A tag group key, as `vetos.alvo` stores it, and its `tag_vetoes.toml`
 * table. */
const TAG_GROUP: Readonly<Record<string, string>> = {
  comedia_boba: 'silly_comedy',
  lento: 'slow',
}

const read = <A extends string>(
  table: Readonly<Record<string, A>>,
  what: string,
  value: string,
): A => {
  const name = table[value]
  if (name === undefined)
    throw new Error(`the database has an unknown ${what}: '${value}'`)
  return name
}

/** The Kind of a stored `tipo`. */
export const kindOf = (value: string): Kind => read(KIND, 'tipo', value)

/** The link of a stored `predicado`; `undefined` for a predicate
 * that is not a content link (`pais`, `lista`...). */
export const linkOf = (predicate: string): Link | undefined =>
  (Object.keys(LINK_PREDICATE) as Link[]).find(
    (link) => LINK_PREDICATE[link] === predicate,
  )

/** A Veto target as the engine names it: a tag group by its English key,
 * a film or entity id as it is. */
export const targetOf = (value: string): string => TAG_GROUP[value] ?? value

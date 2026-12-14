// Names for the Galeria's search fields and the MCP (#1692). A composer
// need not have any of the roles the Catálogo's people search indexes.
import { Effect } from 'effect'
import { num, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { knownSagas } from './sagas.ts'
import { SEARCH_LIMIT, SEARCH_MIN_LENGTH } from './search.ts'
import { rankOf, searchKey } from './search-key.ts'

export const CREDIT_PREDICATES = {
  composers: 'musica',
  studios: 'estudio',
} as const

export type FilterItemField = 'sagas' | keyof typeof CREDIT_PREDICATES

/** Read the names and fold them once per catalog, not on each keystroke. */
const credits = (db: Connection, predicate: string) =>
  db.memo(
    `filter-credits-${predicate}`,
    Effect.map(
      db.all(
        `SELECT e.id, e.rotulo, count(DISTINCT a.filme_id) AS films
         FROM arestas a JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado = ? GROUP BY a.entidade_id`,
        predicate,
      ),
      (rows) =>
        rows.map((row) => {
          const label = text(row, 'rotulo')
          return {
            id: text(row, 'id'),
            label,
            keys: [searchKey(label)],
            films: num(row, 'films'),
          }
        }),
    ),
  )

/** A QID from a link, or a name, exact matches first. A subseries is a
 * filter in its own right even if the whole franchise covers it. */
export const searchFilterItems = (field: FilterItemField, query: string) =>
  Effect.gen(function* () {
    const key = searchKey(query)
    if (key.length < SEARCH_MIN_LENGTH) return []
    const sqlite = yield* Sqlite
    const qid = /^Q\d+$/iu.test(query.trim())
      ? query.trim().toUpperCase()
      : null
    // Opening a filtered link needs just the one credit, even on a cold catalog.
    if (qid !== null && field !== 'sagas') {
      const rows = yield* sqlite.read((db) =>
        db.all(
          `SELECT e.rotulo FROM entidades e WHERE e.id = ?
          AND EXISTS (SELECT 1 FROM arestas WHERE entidade_id = e.id AND predicado = ?)`,
          qid,
          CREDIT_PREDICATES[field],
        ),
      )
      return rows.map((row) => ({
        id: qid,
        label: text(row, 'rotulo'),
        exact: true,
      }))
    }
    const items =
      field === 'sagas'
        ? yield* knownSagas(false)
        : yield* sqlite.read((db) => credits(db, CREDIT_PREDICATES[field]))
    // A ternary, not an early return: v8 counts the implicit else of an `if`
    // that returns right after a `yield*` as -1, which fallow can't parse.
    return qid === null ? ranked(items, key) : exactItem(items, qid)
  })

type FilterItem = {
  readonly id: string
  readonly label: string
  readonly keys: ReadonlyArray<string>
  readonly films: number
}

const exactItem = (items: ReadonlyArray<FilterItem>, qid: string) => {
  const item = items.find(({ id }) => id === qid)
  return item ? [{ id: item.id, label: item.label, exact: true }] : []
}

const ranked = (items: ReadonlyArray<FilterItem>, key: string) =>
  items
    .flatMap(({ id, label, keys, films }) => {
      let rank = Infinity
      for (const name of keys)
        rank = Math.min(rank, rankOf(name, key) ?? Infinity)
      return rank === Infinity ? [] : [{ id, label, rank, films }]
    })
    .sort(
      (a, b) =>
        a.rank - b.rank || b.films - a.films || a.id.localeCompare(b.id),
    )
    .slice(0, SEARCH_LIMIT)
    .map(({ id, label, rank }) => ({ id, label, exact: rank === 0 }))

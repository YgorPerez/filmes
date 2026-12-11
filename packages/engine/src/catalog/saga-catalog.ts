import { num, text } from '../sqlite/row.ts'
import type { Row } from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'

/** How many cover films each saga carries. */
const COVERS = 3

export interface Saga {
  /** The saga's Wikidata id (Q...). */
  readonly id: string
  /** Its label: `config/saga_labels.toml`, then Wikidata's pt, pt-br and
   * en (`entidades.rotulo`). */
  readonly label: string
  /** `film_series` (P179 under Q24856) or `franchise` (Q196600). */
  readonly kind: 'film_series' | 'franchise'
  /** Its films in the Catálogo, 2 or more. */
  readonly films: number
  /** Up to 3 of its films, the most voted first, for the covers. */
  readonly covers: ReadonlyArray<string>
}

/** A saga as the memo keeps it: with its votes and search key. */
export interface KnownSaga extends Saga {
  readonly votes: number
  /** The search keys of its labels, the one shown first. */
  readonly keys: ReadonlyArray<string>
  readonly filmIds: ReadonlyArray<string>
}

/** Build the memo entry from one saga's films, already in vote order. */
function knownSaga(id: string, films: Row[]): KnownSaga[] {
  if (films.length < 2) return []
  const first = films[0]!
  const label = text(first, 'rotulo')
  const filmIds = films.map((row) => text(row, 'id'))
  return [
    {
      id,
      label,
      // A series wins over a franchise when both classifications exist.
      kind: num(first, 'franquia') === 1 ? 'franchise' : 'film_series',
      films: films.length,
      covers: filmIds.slice(0, COVERS),
      votes: films.reduce((sum, row) => sum + num(row, 'votos'), 0),
      keys: [searchKey(label)],
      filmIds,
    },
  ]
}

export function groupSagas(rows: ReadonlyArray<Row>): KnownSaga[] {
  const grouped = new Map<string, Row[]>()
  for (const row of rows) {
    const id = text(row, 'saga')
    const films = grouped.get(id) ?? []
    films.push(row)
    grouped.set(id, films)
  }
  return [...grouped].flatMap(([id, films]) => knownSaga(id, films))
}

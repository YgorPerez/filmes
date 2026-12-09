// What a Casa wants to see, as the Chegou reads it (#657, #1176): the films
// on its members' current Watchlists, less what each has seen (as Só das
// listas reads them), and the films on the Lista da Casa (#502), which
// stay until someone takes them off. Read by the daily check
// (`notifications/kinds/arrival.ts`) and by the Chegou page
// (`arrivals.ts`), so both name the same lists.

import { Effect } from 'effect'
import { displayTitleSql } from '../catalog/title.ts'
import { WANTED } from '../recommendation/signals/watchlist.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import type { Household } from './Household.ts'

/** A film the Casa wants: its title and whose list it is on. */
export interface WantedFilm {
  readonly title: string
  readonly year: number | null
  /** The members with it on their Watchlist, by slug. */
  readonly by: ReadonlyArray<string>
  /** It is on the Lista da Casa. */
  readonly household: boolean
}

/** The films the Casa wants, by id, in id order; a film that left the
 * Catálogo is not there. */
export const wantedFilms = (household: Household) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT x.pessoa, f.id AS filme_id, f.ano,
                  ${displayTitleSql('f')} AS titulo
             FROM (
               SELECT DISTINCT w.pessoa, w.filme_id
               ${WANTED}
                 AND w.pessoa IN (SELECT value FROM json_each(?1))
               UNION ALL
               SELECT NULL, value FROM json_each(?2)
             ) x JOIN filmes f ON f.id = x.filme_id
            ORDER BY f.id, x.pessoa`,
          JSON.stringify(household.members),
          JSON.stringify(household.list.map((e) => e.film)),
        ),
        (rows) => {
          const films = new Map<string, WantedFilm>()
          for (const row of rows) {
            const id = text(row, 'filme_id')
            const person = row['pessoa']
            const year = row['ano']
            const before = films.get(id)
            films.set(id, {
              title: text(row, 'titulo'),
              year: typeof year === 'number' ? year : null,
              by:
                typeof person === 'string'
                  ? [...(before?.by ?? []), person]
                  : (before?.by ?? []),
              household: (before?.household ?? false) || person === null,
            })
          }
          return films
        },
      ),
    ),
  )

const and = (parts: ReadonlyArray<string>) =>
  parts.length <= 1
    ? parts.join('')
    : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`

/** "Está na sua lista e na de Iara", as `person` reads it; the Lista da
 * Casa comes last ("Está na lista de Iara e na da Casa"). */
export const whoseList = (
  person: string,
  wanted: Pick<WantedFilm, 'by' | 'household'>,
  names: ReadonlyMap<string, string>,
): string => {
  const others = wanted.by
    .filter((p) => p !== person)
    .map((p) => names.get(p) ?? p)
  const tails = [
    ...(others.length === 0 ? [] : [`de ${and(others)}`]),
    ...(wanted.household ? ['da Casa'] : []),
  ]
  const parts = wanted.by.includes(person)
    ? ['na sua lista', ...tails.map((tail) => `na ${tail}`)]
    : tails.map((tail, i) => (i === 0 ? `na lista ${tail}` : `na ${tail}`))
  return `Está ${and(parts)}`
}

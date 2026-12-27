import { Effect } from 'effect'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { num, text } from '../sqlite/row.ts'

// What a film and a reference have in common in their countries (Wikidata's P495), for the order of the Parecidos
// (#3824). It is no source of the Parecença: a film with no country keeps the value it had, and one in common brings no
// film in.

/** The countries of a reference and a film, compared. */
export interface SharedCountry {
  /** From 0 to 1: the cosine of the two films' countries, each by its rarity, times how rare the rarest in common is. A
   * country that every film is from gives 0. */
  readonly value: number
  /** The rarest country in common. */
  readonly name: string
  readonly source: string
  readonly date: string
}

interface Country {
  readonly id: string
  readonly name: string
  readonly rarity: number
  readonly source: string
  readonly date: string
}

/** ln(titles with a country / titles from it), by country; the highest it could be is `top`. */
const readRarities = (db: Connection) =>
  db.memo(
    'country-rarities',
    Effect.gen(function* () {
      const total = num(
        (yield* db.get(
          "SELECT count(DISTINCT filme_id) AS n FROM arestas WHERE predicado = 'pais'",
        ))!,
        'n',
      )
      const rows = yield* db.all(
        "SELECT entidade_id, count(DISTINCT filme_id) AS n FROM arestas WHERE predicado = 'pais' GROUP BY entidade_id",
      )
      return {
        top: Math.log(total),
        of: new Map(
          rows.map((row) => [
            text(row, 'entidade_id'),
            Math.log(total / num(row, 'n')),
          ]),
        ),
      }
    }),
  )

const normOf = (countries: ReadonlyArray<Country>): number =>
  Math.sqrt(countries.reduce((sum, { rarity }) => sum + rarity ** 2, 0))

const compare = (
  ofReference: ReadonlyArray<Country>,
  ofFilm: ReadonlyArray<Country>,
  top: number,
): SharedCountry | undefined => {
  const own = new Set(ofReference.map(({ id }) => id))
  const shared = ofFilm.filter(({ id, rarity }) => own.has(id) && rarity > 0)
  if (shared.length === 0) return undefined
  const rarest = shared.reduce((a, b) => (b.rarity > a.rarity ? b : a))
  const cosine = normOf(shared) ** 2 / (normOf(ofReference) * normOf(ofFilm))
  const { name, source, date } = rarest
  return { value: (cosine * rarest.rarity) / top, name, source, date }
}

/** What each of `films` shares with each of `references`, by reference and then by film; none for a film that shares
 * no country. */
export const sharedCountries = (
  db: Connection,
  references: ReadonlySet<string>,
  films: Iterable<string>,
): Effect.Effect<
  ReadonlyMap<string, ReadonlyMap<string, SharedCountry>>,
  SqliteError
> =>
  Effect.gen(function* () {
    const { top, of } = yield* readRarities(db)
    const rows = yield* db.all(
      `SELECT a.filme_id, a.entidade_id, e.rotulo, min(a.fonte) AS fonte, max(a.data) AS data
         FROM arestas a JOIN entidades e ON e.id = a.entidade_id
        WHERE a.predicado = 'pais' AND a.filme_id IN (SELECT value FROM json_each(?))
        GROUP BY a.filme_id, a.entidade_id ORDER BY a.filme_id, a.entidade_id`,
      JSON.stringify([...references, ...films]),
    )
    const byFilm = Map.groupBy(rows, (row) => text(row, 'filme_id'))
    const countries = new Map(
      [...byFilm].map(([film, ofFilm]) => [
        film,
        ofFilm.map((row): Country => ({
          id: text(row, 'entidade_id'),
          name: text(row, 'rotulo'),
          rarity: of.get(text(row, 'entidade_id')) ?? 0,
          source: text(row, 'fonte'),
          date: text(row, 'data'),
        })),
      ]),
    )
    return new Map(
      [...references].map((reference) => {
        const ofReference = countries.get(reference) ?? []
        return [
          reference,
          new Map(
            [...countries].flatMap(([film, ofFilm]) => {
              const shared = compare(ofReference, ofFilm, top)
              return shared ? [[film, shared] as const] : []
            }),
          ),
        ]
      }),
    )
  })

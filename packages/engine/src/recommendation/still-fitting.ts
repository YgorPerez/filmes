import { Effect } from 'effect'
import { ADULT_TITLES_SQL } from '../catalog/credits.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import { SEEN_AGAINST } from '../people/actions.ts'
import { Environment } from '../runtime/EngineError.ts'
import { text } from '../sqlite/row.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import { resolveMoods } from './preferences.ts'
import { applyVetoes } from './vetoes.ts'

// Which titles of a home's rows still belong in them (#5151). The rows are kept for the day, and she goes on seeing,
// vetoing and leaving titles meanwhile, or a sync does it for her. This asks the current Fatos about the titles the rows
// have, in a few short reads, and ranks nothing:
//
// - every row loses what the Catálogo no longer shows, an adult title, what she has seen (`SEEN_AGAINST`, as the
//   `unseen` of every Prateleira) and what her Vetos or a Larguei take;
// - "Da sua lista" also loses what is on none of her lists;
// - a Clima that asks for a vetoed genre keeps its films, as when it was ranked.

interface Row {
  /** `watchlist` for "Da sua lista"; any other row has no rule of its own. */
  readonly key: string
  /** The Clima of the row. */
  readonly mood?: string
  readonly films: ReadonlyArray<{ readonly id: string }>
}

const idsIn = Effect.fnUntraced(function* (
  db: Connection,
  sql: string,
  ...params: string[]
) {
  const rows = yield* db.all(sql, ...params)
  return new Set(rows.map((row) => text(row, 'filme_id')))
})

const OF_IDS = 'IN (SELECT value FROM json_each(?))'

/** What the current Fatos say of the titles `ids`, for her. */
const factsOf = Effect.fnUntraced(function* (
  db: Connection,
  person: string,
  ids: string,
) {
  const shown = yield* idsIn(
    db,
    `SELECT id AS filme_id FROM filmes WHERE id ${OF_IDS} AND ${isShownSql('id')}`,
    ids,
  )
  const out = new Set([
    ...(yield* idsIn(db, ADULT_TITLES_SQL, ids)),
    ...(yield* idsIn(
      db,
      `SELECT filme_id FROM ${SEEN_AGAINST} WHERE pessoa = ? AND filme_id ${OF_IDS}`,
      person,
      ids,
    )),
  ])
  const listed = yield* idsIn(
    db,
    `SELECT DISTINCT filme_id FROM watchlist WHERE pessoa = ? AND filme_id ${OF_IDS}`,
    person,
    ids,
  )
  return { left: [...shown].filter((id) => !out.has(id)), listed }
})

/** `rows` of `person`, each with only the titles that still belong in it. One
 * that loses none is the same object. */
export const stillFitting = Effect.fnUntraced(function* <R extends Row>(
  person: string,
  rows: ReadonlyArray<R>,
) {
  const ids = new Set(rows.flatMap((row) => row.films.map((film) => film.id)))
  if (ids.size === 0) return rows
  const { weights } = yield* Environment
  return yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const facts = yield* factsOf(db, person, JSON.stringify([...ids]))
      const left = new Map(facts.left.map((id) => [id, {}]))
      const afterVetoes = (lifted?: ReadonlySet<string>) =>
        Effect.map(
          applyVetoes(db, [person], left, weights, lifted, true),
          ({ remaining }) => remaining,
        )
      const plain = yield* afterVetoes()
      return yield* Effect.forEach(rows, (row) =>
        Effect.gen(function* () {
          // Only a Veto that took something can be lifted by the Clima.
          const genres =
            row.mood === undefined || plain.size === left.size
              ? []
              : (yield* resolveMoods([row.mood])).moods.flatMap((m) => m.genres)
          const fits =
            genres.length > 0 ? yield* afterVetoes(new Set(genres)) : plain
          const films = row.films.filter(
            ({ id }) =>
              fits.has(id) && (row.key !== 'watchlist' || facts.listed.has(id)),
          )
          return films.length === row.films.length ? row : { ...row, films }
        }),
      )
    }),
  )
})

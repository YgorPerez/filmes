// Why a nominated film does not enter (#506, #1077), in the words the Link
// da Sessão, the Cartaz's sheet and the chat all show. A Veto names its
// target, never its text ("Veto de Iara a animação": the text is hers, and
// "odeio musical da Disney" read as the reason of whoever nominated); a Veto
// on the film itself is "Iara vetou este filme". "Só filmes que ninguém viu"
// names who saw it ("Teo já viu"). Any other Restrição says its label after
// "fora do pedido", never the word Restrição; the IMDb minimum says its own,
// and the votes one says only the minimum: the film's row already shows its
// votes (#1458).

import { Effect } from 'effect'
import { thousandsDot } from '../compat/number.ts'
import { SEEN_AGAINST } from '../people/rewatch.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Weights } from '../runtime/Weights.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import type { RemovalCause } from './kept.ts'
import { nominatorNames } from './nomination.ts'
import { applyVetoes, type TagMinimums } from './vetoes.ts'

/** What the refusal reads from the Session: its Presentes, their names
 * and the tag minimums the Vetos by tag group use. */
export interface RefusalContext {
  readonly db: Connection
  readonly attendees: ReadonlyArray<string>
  readonly minimums: TagMinimums
  readonly names: ReadonlyMap<string, string>
  readonly catalog: Weights['catalog']
}

const nameOf = (context: RefusalContext, slug: string): string =>
  context.names.get(slug) ?? slug

/** The Presentes who saw `film`, in the Session's order. */
const whoSaw = (context: RefusalContext, film: string) =>
  Effect.map(
    context.db.all(
      `SELECT DISTINCT pessoa FROM ${SEEN_AGAINST} WHERE filme_id = ? AND pessoa IN (${context.attendees.map(() => '?').join(', ')})`,
      film,
      ...context.attendees,
    ),
    (rows) => {
      const saw = new Set(rows.map((row) => text(row, 'pessoa')))
      return context.attendees.filter((slug) => saw.has(slug))
    },
  )

/** The Veto that keeps `film` out, by its target. */
const vetoWhy = (context: RefusalContext, film: string, person: string) =>
  Effect.gen(function* () {
    const { acted } = yield* applyVetoes(
      context.db,
      context.attendees,
      new Map([[film, film]]),
      context.minimums,
    )
    const veto = acted.find((v) => v.person === person) ?? acted[0]
    const who = nameOf(context, veto?.person ?? person)
    if (veto === undefined || veto.target === film)
      return `${who} vetou este filme`
    return `Veto de ${who} a ${veto.label}`
  })

/** The IMDb minimum's reason: the rating's as the cause says it; the
 * votes', the minimum alone ("poucos votos no IMDb (o mínimo é 1.000)"). */
const minimumWhy = (context: RefusalContext, film: string, label: string) =>
  Effect.map(
    context.db.get('SELECT nota_imdb FROM filmes WHERE id = ?', film),
    (row) => {
      if (row === undefined) return label
      const rating = numOrNull(row, 'nota_imdb')
      if (rating !== null && rating < context.catalog.min_imdb_rating)
        return label
      return `poucos votos no IMDb (o mínimo é ${thousandsDot(context.catalog.min_votes)})`
    },
  )

/** Why `film` does not enter, without its title: "Veto de Iara a
 * animação", "Teo já viu", "fora do pedido: nada triste". */
export const refusalWhy = (
  context: RefusalContext,
  film: string,
  cause: RemovalCause,
): Effect.Effect<string, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    if (cause.cause === 'veto')
      return yield* vetoWhy(context, film, cause.person)
    if (cause.cause === 'min_rating')
      return yield* minimumWhy(context, film, cause.label)
    if (cause.constraint === 'unseen') {
      const saw = yield* whoSaw(context, film)
      if (saw.length > 0)
        return `${nominatorNames(saw.map((slug) => nameOf(context, slug)))} ${saw.length > 1 ? 'já viram' : 'já viu'}`
    }
    return `fora do pedido: ${cause.label ?? cause.constraint}`
  })

/** The whole refusal: "Cais 3: Veto de Iara a terror". */
export const refusalText = (title: string, why: string): string =>
  `${title}: ${why}`

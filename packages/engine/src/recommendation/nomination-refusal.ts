// Why a nominated film does not enter (#506, #1077), in the words the Link
// da Sessão, the Cartaz's sheet and the chat all show. A Veto names its
// target, never its text ("Veto de Iara a animação": the text is hers, and
// "odeio musical da Disney" read as the reason of whoever nominated); a Veto
// on the film itself is "Iara vetou este filme". "Só filmes que ninguém viu"
// names who saw it ("Teo já viu"). Any other Restrição says its label after
// "fora do pedido", never the word Restrição; the IMDb minimum says its own.

import { Effect } from 'effect'
import { SEEN_AGAINST } from '../people/rewatch.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { text } from '../sqlite/row.ts'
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
    if (cause.cause === 'min_rating') return cause.label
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

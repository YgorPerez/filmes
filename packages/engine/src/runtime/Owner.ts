import { Context } from 'effect'

// Who a request is (`Run.ts`), apart so what `Run.ts` itself reads, the database (`Sqlite`), can ask it.

/** The logged-in Pessoa's slug, or `null` when the request has none. */
export const Owner = Context.Reference<string | null>(
  '@filmes/engine/runtime/Owner',
  { defaultValue: () => null },
)

/** What the request's Conta sees: the Pessoas it is `self` or `keeper` of,
 * and those of the Sessions it opened in this request. Mutable for the run
 * only: a Pessoa it creates, or the Presentes of a Session it sees, join it. */
export interface Access {
  /** '' for a profile someone else opened that has no Conta. */
  readonly account: string
  /** Her own Pessoa (`self`). */
  readonly self: string
  readonly people: Set<string>
  /** Someone else opened her profile (`RunOptions.borrowed`, #3676). */
  readonly borrowed?: true
  /** Who did (`RunOptions.openedBy`), by her slug. */
  readonly openedBy?: string
}

/** The request's Acesso, or `null` when it sees everything. */
export const AccountAccess = Context.Reference<Access | null>(
  '@filmes/engine/runtime/AccountAccess',
  {
    defaultValue: () => null,
  },
)

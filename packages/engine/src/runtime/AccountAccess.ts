// The account of a request and the Pessoas it may see (#516, map #458,
// ADR 0010): the edge passes the Conta (`engine.run(op, { account })`), or
// the logged-in Pessoa (`owner`), whose own Conta it is. Without either (a
// script, the tests, the Session link, which its HMAC already scopes), or a
// Dono of before sign-up who has no Conta yet, the request sees everything,
// as before accounts.

import { Context } from 'effect'

/** What the request's Conta sees: the Pessoas it is `self` or `keeper` of,
 * and those of the Sessions it opened in this request. Mutable for the run
 * only: a Pessoa it creates, or the Presentes of a Session it sees, join it. */
export interface Access {
  readonly account: string
  /** Her own Pessoa (`self`). */
  readonly self: string
  readonly people: Set<string>
}

/** The request's Acesso, or `null` when it sees everything. */
export const AccountAccess = Context.Reference<Access | null>(
  '@filmes/engine/runtime/AccountAccess',
  { defaultValue: () => null },
)

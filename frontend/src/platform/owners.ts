// Who may log in, on the web and on the MCP connector (#524): an account
// (#497, ADR 0010), any verified Google login, Dono of her own Pessoa, which
// the engine keeps in users.sqlite.

import {
  accountIdByEmail,
  accountLogin,
  signIn,
  type Engine,
  type GoogleIdentity,
  type Outcome,
  type SignIn,
} from '@filmes/engine'
import type { PersonIdentity } from './people-directory'

/** The Dono of the request: whoever is logged in. Server only: the email
 * never goes to the browser. */
export type Owner = PersonIdentity

/** The web login's accounts. Each answer is null when the engine cannot
 * give one (that goes to the log: no one gets in). */
export interface AccountDirectory {
  /** The account of a verified Google login, made at the first one. */
  signIn(identity: GoogleIdentity): Promise<SignIn | null>
  /** The Dono an account is: her own Pessoa, while she is Dono. */
  login(account: string): Promise<Owner | null>
  /** The account of a login cookie from before accounts, by its e-mail. */
  idByEmail(email: string): Promise<string | null>
}

/** The value of an engine run, or null with the error in the log. */
function valueOr<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  const { code, message } = outcome.output.error
  console.error(`engine: account: ${code}: ${message}`)
  return null
}

export function accountsFromEngine(engine: Engine): AccountDirectory {
  return {
    signIn: async (identity) => valueOr(await engine.run(signIn(identity))),
    login: async (account) => valueOr(await engine.run(accountLogin(account))),
    idByEmail: async (email) =>
      valueOr(await engine.run(accountIdByEmail(email))),
  }
}

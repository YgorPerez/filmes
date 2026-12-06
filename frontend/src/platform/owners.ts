// Who may log in. On the web, an account (#497, ADR 0010): any verified
// Google login, Dono of her own Pessoa, which the engine keeps in
// users.sqlite. The MCP connector still goes by a Pessoa with `owner: true`
// and an `email:` (map #72, until #524), as the engine finds her
// (`people-directory.ts`, #464).

import {
  accountIdByEmail,
  accountLimits,
  accountLogin,
  signIn,
  type Engine,
  type GoogleIdentity,
  type Outcome,
  type SignIn,
  type SignInOptions,
} from '@filmes/engine'
import { peopleDirectory, type PersonIdentity } from './people-directory'

/** The Dono of the request: whoever is logged in. Server only: the email
 * never goes to the browser. */
export type Owner = PersonIdentity

export interface OwnerDirectory {
  /** The Dono whose `email:` is this one, or null: no Pessoa has it, the
   * Pessoa who has it is not Dono, or two Donos have it. */
  ownerByEmail(email: string): Promise<Owner | null>
}

export function ownersFromEngine(engine: Engine): OwnerDirectory {
  const people = peopleDirectory(engine)
  return { ownerByEmail: (email) => people.byEmail(email, true) }
}

/** The web login's accounts. Each answer is null when the engine cannot
 * give one (that goes to the log: no one gets in). */
export interface AccountDirectory {
  /** The account of a verified Google login, made at the first one. */
  signIn(
    identity: GoogleIdentity,
    options?: SignInOptions,
  ): Promise<SignIn | null>
  /** New accounts a client IP may make in an hour (#527). */
  signUpsPerHour(): Promise<number | null>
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
    signIn: async (identity, options) =>
      valueOr(await engine.run(signIn(identity, options))),
    signUpsPerHour: async () =>
      valueOr(await engine.run(accountLimits))?.sign_ups.per_hour_per_ip ??
      null,
    login: async (account) => valueOr(await engine.run(accountLogin(account))),
    idByEmail: async (email) =>
      valueOr(await engine.run(accountIdByEmail(email))),
  }
}

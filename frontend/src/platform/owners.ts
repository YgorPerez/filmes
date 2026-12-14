import { createHmac, timingSafeEqual } from 'node:crypto'
import {
  claimByLink,
  readClaimLink,
  type ClaimByLink,
  type ClaimLinkRead,
  type Engine,
  type GoogleIdentity,
  accountIdByEmail,
  accountLimits,
  accountLogin,
  signIn,
  type Outcome,
  type SignIn,
  type SignInOptions,
} from '@filmes/engine'
import { CLAIM_PATH, CLAIMED_HOME, claimPagePath } from '#/content/paths'
import { appLinkEngine, logEngineError } from './engine'
import { serverEnv } from './server-env'
import { signingKey } from './session-link'
import type { PersonIdentity } from './people-directory'

// The Link de reivindicação on the app (#521, map #458): a keeper makes it
// on `/pessoas/<slug>/entregar`, and whoever opens `/reivindicar?chave=...`
// sees the Pessoa's name and signs in with Google to become her. The engine
// keeps the token's hash and says whether it still works; on top, the key
// carries an HMAC with the Session link's key (`session-link.ts`), so a key
// the app never issued is refused before the engine reads anything. The
// key rides in the query, which the Nginx log leaves out, as the Session
// link's does. Server only.

const KEY_SHAPE = /^[\w-]{43}\.[\w-]{43}$/u

const sign = (token: string, key: Uint8Array) =>
  createHmac('sha256', key)
    .update('claim-link:v1\0')
    .update(token)
    .digest('base64url')

/** The link's key: the engine's token and its signature. */
export function signed(token: string, database: string): string | null {
  const key = signingKey(database, true)
  return key === null ? null : `${token}.${sign(token, key)}`
}

/** The engine's token inside a key the app issued, or null. */
function verifiedToken(
  chave: string | undefined,
  database: string,
): string | null {
  if (chave === undefined || !KEY_SHAPE.test(chave)) return null
  const [token = '', signature = ''] = chave.split('.')
  const key = signingKey(database, false)
  return key !== null &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(sign(token, key)))
    ? token
    : null
}

/** What `/reivindicar` shows: the Pessoa, or why the link gives none. */
export async function claimPage(
  chave: string | undefined,
  engine: Engine,
  database: string,
): Promise<ClaimLinkRead | null> {
  const token = verifiedToken(chave, database)
  if (token === null) return { status: 'unknown' }
  const read = await engine.run(readClaimLink(token))
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** The Google login came back for a claim: the account becomes the
 * Pessoa, or the reason it does not; null when the engine failed. */
async function claimWithLink(
  chave: string,
  identity: GoogleIdentity,
  engine: Engine,
  database: string,
): Promise<ClaimByLink | null> {
  const token = verifiedToken(chave, database)
  if (token === null) return { kind: 'refused', reason: 'unknown' }
  const done = await engine.run(claimByLink({ token, identity }))
  if (done.exitCode === 0) return done.output
  logEngineError(done)
  return null
}

/** The address a keeper sends: the public page with the signed key. */
export const claimAddress = (chave: string, origin: string) =>
  new URL(`${CLAIM_PATH}?chave=${chave}`, origin).href

/** The login's claims, on the process's engine with no Conta. */
export const claimsFromEngine = (engine: Engine, database: string) => ({
  claim: (chave: string, identity: GoogleIdentity) =>
    claimWithLink(chave, identity, engine, database),
})

/** Where the login goes after a claim: her own page, with the invite to
 * bring her taste (#1295), signed in as the
 * account (`account`), or back to the link's page with the reason. A link
 * that stopped working shows why by itself. */
export function claimLanding(
  chave: string,
  done: ClaimByLink | null,
):
  | { location: string; account: string; email: string }
  | { location: string; account: null } {
  if (done === null)
    return { location: '/entrar?recusa=indisponivel', account: null }
  if (done.kind === 'account')
    return {
      location: CLAIMED_HOME,
      account: done.account,
      email: done.login.email,
    }
  const refusal =
    done.reason === 'has_ratings'
      ? 'notas'
      : done.reason === 'email_taken'
        ? 'email'
        : undefined
  return { location: claimPagePath(chave, refusal), account: null }
}

/** `/reivindicar` for the app: no Conta, as the Session link. */
export const appClaimPage = (chave: string | undefined) =>
  claimPage(chave, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

// Who may log in, on the web and on the MCP connector (#524): an account
// (#497, ADR 0010), any verified Google login, Dono of her own Pessoa, which
// the engine keeps in users.sqlite.

/** The Dono of the request: whoever is logged in. Server only: the email
 * never goes to the browser. */
export type Owner = PersonIdentity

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

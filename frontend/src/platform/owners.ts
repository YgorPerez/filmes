import {
  AnswerError,
  outsideFailed,
  successful,
} from '../../server/outside-failure'
import { attemptLimit } from './attempt-limit'
import { createElement } from 'react'
import { DeviceSignIn, TypeCode } from '#/ui/device-login'
import { deviceConnected, deviceExpired } from './device-page'
import { drawnPage } from './drawn-page'
import { existsSync } from 'node:fs'
import {
  createHmac,
  timingSafeEqual,
  randomBytes,
  randomInt,
} from 'node:crypto'
import {
  browserLogin,
  browserRemoteId,
  claimByLink,
  readClaimLink,
  type ClaimByLink,
  type ClaimLinkRead,
  type Engine,
  type GoogleIdentity,
  accountIdByEmail,
  accountIdBySubject,
  accountLimits,
  accountLogin,
  accountConsent,
  failureReportChoice,
  setFailureReportChoice,
  giveConsent,
  type AccountConsent,
  type GiveConsentInput,
  type ProfileChoice,
  signIn,
  type Outcome,
  type SignIn,
  type SignInOptions,
  listHouseholds,
  openableProfiles,
  pairTv,
  type HouseholdAccess,
  type OpenedProfile,
  type PersonLogin,
} from '@filmes/engine'
import {
  CLAIM_PATH,
  CLAIMED_HOME,
  claimPagePath,
  consentPath,
  ACCOUNT_DELETION_PAGE,
  CONFIRM_PATH,
  confirmPath,
  CONSENT_DELETION_PAGE,
  isClaimKey,
  loginBack,
  type LoginRefusal,
} from '#/content/paths'
import type { HouseholdActionInput } from '#/content/lists'
import type {
  ClaimKeeperActionInput,
  PersonActionInput,
} from '#/content/people-mutations'
import {
  appLinkEngine,
  appSignedEngine,
  logEngineError,
  normalizeEmail,
  appEngine,
} from './engine'
import type { PersonIdentity } from './people-directory'
import { triedPin } from './pin-tries'
import {
  closeProfile,
  keepProfile,
  keptProfile,
  openedFor,
  ownOwner,
  ProfileRefused,
  profilesFromEngine,
  provenUntil,
  type HandedProfile,
  type ProfileDirectory,
  type ProfileSession,
  type SignedConta,
} from './profile-session'
import { PAGE_ACCESS } from '@filmes/finder/web-profile'
import {
  fromThisSite,
  serverEnv,
  tokenHash as hash,
  type AuthDatabase,
  openAuthDatabase,
  readCookie,
  requestMemo,
  setBorrowedProfile,
  setRequestAccount,
  installationOf,
  LOGIN_ENDS,
} from './server-env'
import { CHOOSE_PROFILE } from '#/content/profile-reasons'
import { withinChild } from './child-profile'
import { forgetServices } from './connected-service'
import {
  casaAccess,
  casaFaces,
  casaProfile,
  casaRemote,
  closePages,
  type GroupFace,
  handedInCasa,
  hasCasaRemote,
  openHousehold,
  reopenPath,
  stillHandedInCasa,
  tvBack,
} from './shared-browsers'
import { signingKey } from './signing-key'
import { ownProfilePath } from '#/content/own-profile-path'
import { issueSiteLink, sitePath, takeSiteLink } from './site-sign-in'
import { SIGN_IN_RETURN } from '@filmes/finder/app-links'
import {
  appReturnPage,
  appSignInPage,
  leaveCode,
  RETURN_PAGE,
} from './app-sign-in'
import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from '@modelcontextprotocol/server'

// The Link de reivindicação on the app (#521, map #458): a keeper makes it on `/pessoas/<slug>/entregar`, and whoever
// opens `/reivindicar?chave=...` sees the Pessoa's name and signs in with Google to become her. The engine keeps the
// token's hash and says whether it still works; on top, the key carries an HMAC with the Session link's key
// (`session-link.ts`), so a key the app never issued is refused before the engine reads anything. The key rides in
// the query, which the Nginx log leaves out, as the Session link's does. Server only.

export const finderSigningKey = () =>
  signingKey(serverEnv().AUTH_DATABASE_PATH, true)!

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

/** Where she sets another PIN, back from Google (#3678). */
const NEW_PIN_PAGE = '/voce/perfil?feito=google#pin'

/** Where the login goes after a claim: her own page, with the invite to
 * bring her taste (#1295), signed in as the
 * account (`account`), or back to the link's page with the reason. A link
 * that stopped working shows why by itself. */
function claimLanding(
  chave: string,
  done: ClaimByLink | null,
):
  | { location: string; account: string; login: PersonLogin }
  | { location: string; account: null } {
  if (done === null)
    return { location: '/entrar?recusa=indisponivel', account: null }
  if (done.kind === 'account')
    return {
      location: CLAIMED_HOME,
      account: done.account,
      login: done.login,
    }
  const refusal =
    done.reason === 'has_ratings'
      ? 'notas'
      : done.reason === 'email_taken'
        ? 'email'
        : done.reason === 'changed'
          ? 'mudou'
          : undefined
  return { location: claimPagePath(chave, refusal), account: null }
}

/** `/reivindicar` for the app: no Conta, as the Session link. */
export const appClaimPage = (chave: string | undefined) =>
  claimPage(chave, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

// Who may log in, on the web and on the MCP connector (#524): an account (#497, ADR 0010), any verified Google login,
// Dono of her own Pessoa, which the engine keeps in users.sqlite.

/** The Dono of the request: whoever is logged in. Server only: the email
 * never goes to the browser. */
export type Owner = PersonIdentity & {
  /** Someone else opened her profile (#3676). */
  readonly borrowed?: true
  /** On a browser that entered with the Casa's password (#3679), where nobody
   * signed in: the address of the Casa's own page of who watches. */
  readonly casa?: string
  /** There too: the group that watches, whose pages are of who chooses. */
  readonly group?: readonly GroupFace[]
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
  /** The Dono an account is: her own Pessoa, while she is Dono and gave
   * the sign-up step; `beforeConsent`, even before it, for the
   * data-subject rights (LGPD art. 18). */
  login(account: string, beforeConsent?: boolean): Promise<Owner | null>
  idBySubject(subject: string): Promise<string | null>
  /** The account of a login cookie from before accounts, by its e-mail. */
  idByEmail(email: string): Promise<string | null>
  /** The sign-up step of an account (#2534): what it still has to give. */
  consent(account: string): Promise<AccountConsent | null>
  /** Records the step: whether the engine took it. */
  giveConsent(
    account: string,
    answers: Omit<GiveConsentInput, 'account'>,
  ): Promise<boolean>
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
    login: async (account, beforeConsent) =>
      valueOr(await engine.run(accountLogin(account, { beforeConsent }))),
    idBySubject: async (subject) =>
      valueOr(await engine.run(accountIdBySubject(subject))),
    idByEmail: async (email) =>
      valueOr(await engine.run(accountIdByEmail(email))),
    consent: async (account) =>
      valueOr(await engine.run(accountConsent(account))),
    giveConsent: async (account, answers) =>
      (await engine.run(giveConsent({ account, ...answers }))).exitCode === 0,
  }
}

/** Her Casas, for the page that signs the phone app in and connects it to one (#3199). */
export type OwnHouseholds = {
  /** The Casas she is in; null when they could not be read. */
  of(person: string): Promise<{ household: string; name: string }[] | null>
  /** This phone's access to a Casa, as she gives it at `/tv`: null when she is out of it by now. */
  pair(
    person: string,
    household: string,
    installation?: string,
  ): Promise<{ deviceToken: string; id: string } | null>
}

export const ownHouseholds = (engine: Engine): OwnHouseholds => ({
  of: async (person) =>
    valueOr(await engine.run(listHouseholds({}), { owner: person }))
      ?.households ?? null,
  pair: async (person, household, installation) =>
    valueOr(
      await engine.run(pairTv(household, false, installation), {
        owner: person,
      }),
    ),
})

const NO_HOUSEHOLDS: OwnHouseholds = {
  of: async () => [],
  pair: async () => null,
}

/** Requests per client, the same brake as `attemptLimit`, where every request counts, not only a wrong one: the
 * reads of a phone, the device codes a network asks for. */
export type RequestLimit = {
  /** Whether `client` must wait before asking again. */
  readonly waiting: (client: string, now: number) => boolean
  /** Counts a request of `client`. */
  readonly count: (client: string, now: number) => void
}

export function requestLimit(options: {
  max: number
  windowMs: number
  waitMs: number
}): RequestLimit {
  const { waiting, wrong } = attemptLimit(options)
  return { waiting, count: wrong }
}

// The hand-written Google login, in the shape of pesquisa-relacionamentos' `accounts.ts`: authorization code with
// PKCE, the state bound to the browser by a cookie and consumed once, and from Google only the verified email, its
// `sub` (what an account is, #497) and the name for a new Pessoa. Tokens and every other identity field are dropped.
//
// It knows nothing of who may enter. The caller starts an attempt with a
// `purpose` and a `payload` and gets them back with the email at the
// callback: the web login (`auth.ts`) uses `web`, and the MCP `/authorize` of
// #120 starts its own purpose and resumes its flow with the payload.

export type GoogleEndpoints = {
  authorize: string
  token: string
  userinfo: string
}

const GOOGLE_ENDPOINTS: GoogleEndpoints = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  userinfo: 'https://openidconnect.googleapis.com/v1/userinfo',
}

/** The same endpoints on a stand-in for Google (the e2e's `fake-google.ts`). */
const stubEndpoints = (origin: string): GoogleEndpoints => ({
  authorize: `${origin}/authorize`,
  token: `${origin}/token`,
  userinfo: `${origin}/userinfo`,
})

export type GoogleLoginOptions = {
  database: () => AuthDatabase
  clientId: string
  clientSecret: string
  /** The app's callback, registered on the Google OAuth client. */
  redirectUri: string
  /** Whether the cookie gets `__Host-` and `Secure` (https). */
  secure: boolean
  endpoints?: GoogleEndpoints
  fetch?: typeof fetch
  now?: () => number
}

export type GoogleResult =
  | {
      ok: true
      email: string
      /** Google's id for the person: stays when the e-mail changes. */
      sub: string
      /** Her name on Google, when the profile gives one. */
      name: string | null
      purpose: string
      payload: string
    }
  /** `expired`: no live attempt for this state and browser (old tab, second
   * use, another browser). `google`: Google refused or did not answer, or
   * the email is not verified; `purpose` and `payload` are what the login was for. */
  | { ok: false; reason: 'expired' }
  | { ok: false; reason: 'google'; purpose: string; payload: string }

const ATTEMPT_MS = 10 * 60_000
const random = () => randomBytes(32).toString('base64url')

export class GoogleLogin {
  private readonly options: GoogleLoginOptions
  private readonly endpoints: GoogleEndpoints
  private readonly fetch: typeof fetch
  private readonly now: () => number
  readonly cookieName: string

  constructor(options: GoogleLoginOptions) {
    this.options = options
    this.endpoints = options.endpoints ?? GOOGLE_ENDPOINTS
    this.fetch = options.fetch ?? fetch
    this.now = options.now ?? Date.now
    this.cookieName = options.secure ? '__Host-google' : 'local-google'
  }

  private cookie(value: string, seconds: number) {
    return `${this.cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${this.options.secure ? '; Secure' : ''}`
  }

  /** The cookie that forgets the attempt, for the callback's response. */
  readonly clearCookie = () => this.cookie('', 0)

  /** A 303 to Google's consent screen, with the browser cookie. */
  start(purpose: string, payload = ''): Response {
    const state = random(),
      browser = random(),
      verifier = random()
    const db = this.options.database()
    try {
      db.prepare('DELETE FROM google_attempts WHERE expires_at <= ?').run(
        this.now(),
      )
      db.prepare('INSERT INTO google_attempts VALUES (?, ?, ?, ?, ?, ?)').run(
        hash(state),
        hash(browser),
        verifier,
        purpose,
        payload,
        this.now() + ATTEMPT_MS,
      )
    } finally {
      db.close()
    }
    const target = new URL(this.endpoints.authorize)
    target.search = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: hash(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString()
    return new Response(null, {
      status: 303,
      headers: {
        location: target.href,
        'set-cookie': this.cookie(browser, ATTEMPT_MS / 1000),
        'cache-control': 'no-store',
      },
    })
  }

  /** Consumes the attempt (before calling Google, so a replay finds
   * nothing) and trades the code for the verified email. */
  async finish(request: Request): Promise<GoogleResult> {
    const url = new URL(request.url)
    const state = url.searchParams.get('state')
    const code = url.searchParams.get('code')
    const browser = readCookie(request, this.cookieName)
    if (!state || !browser) return { ok: false, reason: 'expired' }
    const db = this.options.database()
    let attempt: Record<string, unknown> | undefined
    try {
      attempt = db
        .prepare(
          'DELETE FROM google_attempts WHERE state_hash = ? AND browser_hash = ? AND expires_at > ? RETURNING verifier, purpose, payload',
        )
        .get(hash(state), hash(browser), this.now())
    } finally {
      db.close()
    }
    if (!attempt) return { ok: false, reason: 'expired' }
    const purpose = String(attempt.purpose)
    const payload = String(attempt.payload)
    const refusal = { ok: false, reason: 'google', purpose, payload } as const
    if (!code) return refusal
    try {
      const identity = await this.verifiedIdentity(
        code,
        String(attempt.verifier),
      )
      return identity
        ? {
            ok: true,
            ...identity,
            purpose,
            payload,
          }
        : refusal
    } catch {
      return refusal
    }
  }

  /** Google's answer to one step of the sign-in; null when it failed. Codes,
   * tokens and identity never reach the log: only the step and how. */
  private async asked(step: string, address: string, init: RequestInit) {
    try {
      const reply = await this.fetch(address, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      })
      const answer: unknown = await successful(reply).json()
      if (!isRecord(answer)) throw new AnswerError('malformed')
      return answer
    } catch (error) {
      outsideFailed('google', step, error)
      return null
    }
  }

  private async verifiedIdentity(code: string, verifier: string) {
    const token = await this.asked('token', this.endpoints.token, {
      method: 'POST',
      body: new URLSearchParams({
        code,
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
        redirect_uri: this.options.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    })
    if (!token) return null
    if (typeof token.access_token !== 'string') {
      outsideFailed('google', 'token', new AnswerError('empty'))
      return null
    }
    const identity = await this.asked('identity', this.endpoints.userinfo, {
      headers: { authorization: `Bearer ${token.access_token}` },
    })
    if (!identity) return null
    if (
      identity.email_verified === true &&
      typeof identity.email === 'string' &&
      identity.email.length <= 320 &&
      typeof identity.sub === 'string' &&
      identity.sub !== '' &&
      identity.sub.length <= 255
    )
      return {
        email: normalizeEmail(identity.email),
        sub: identity.sub,
        name: nameOf(identity.name),
      }
    outsideFailed('google', 'identity', new AnswerError('empty'))
    return null
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Google's name, when it is one a Pessoa can take. */
const nameOf = (name: unknown) =>
  typeof name === 'string' && name.trim() !== '' && name.length <= 100
    ? name.trim()
    : null

// The OAuth authorization server of the MCP connector (#120, ADR 0007), hand-written because SDK v2 dropped its own
// (#75): the SDK only verifies the tokens this file issues (`mcp-endpoint.ts`). What claude.ai's custom connector
// needs and nothing more:
//
//   GET  /.well-known/oauth-authorization-server   RFC 8414 metadata
//   POST /oauth/register    dynamic client registration (RFC 7591), public
//                           clients only, redirects from the allowlist
//   GET  /oauth/authorize   authorization code with PKCE S256; the login is
//                           the web login's Google flow, which makes the
//                           account at the first one, as the web does
//                           For the phone app (#3198), a page of the site
//                           instead, with her web session: who she is and
//                           one confirmation
//   POST /oauth/authorize   that page's button: the code, back to the app
//   GET  /oauth/app         where the code goes. Android opens the app on
//                           it; the browser leaves the code behind
//   GET  /oauth/voltar      the page it shows then, which no app claims
//   POST /oauth/token       code exchange and refresh with rotation
//   POST /oauth/revoke      RFC 7009: ends the grant of a token
//   POST /oauth/device_authorization   the device flow (RFC 8628, #433):
//                           a short code for a client that cannot take a
//                           redirect (an agent on another machine)
//                           The client polls, or waits on an open
//                           request (#4069)
//   GET  /oauth/device      the page where a Dono types that code and, with
//   POST /oauth/device      her Conta open on the site, confirms it with no
//                           other login (#4069); for a phone in no Casa,
//                           with her Casa too (#3985)
//
// Every code and token is random, given to the client once and stored only by its hash (`auth.sqlite`). A grant keeps
// the account (#524), not the Pessoa: the gate, "the account is there and her own Pessoa is Dono", runs again on each
// refresh and each MCP request, and every tool runs as that account. A grant from before accounts kept only the
// e-mail: the e-mail finds the account on its first use, and the grant keeps it. Nothing here logs a value.

/** What a token carries: the account every call runs as, and her own
 * Pessoa (the `Owner` of each call, her e-mail and whether she is admin,
 * for the MCP's admin tools). */
type Holder = { account: string; owner: Owner }

/** What Google says of the login `resume` finishes. */
type Identity = { sub: string; email: string; name: string | null }

/** The login's account, made at the first one: the caller's, which counts
 * the sign-ups of the client's IP (#527), or the accounts' own. */
export type AccountSignIn = (identity: Identity) => Promise<SignIn | null>

export type OAuthServerOptions = {
  /** The site's address (`APP_ORIGIN`): the issuer. */
  origin: string
  google: GoogleLogin
  database: () => AuthDatabase
  /** The web login's accounts (`owners.ts`): the login makes one, and the
   * gate asks for her own Pessoa on each use. */
  accounts: AccountDirectory
  /** Who is signed in on the site in this browser, past the gate; for the
   * pages that sign the phone app in (#3198) and confirm a code (#4069). */
  onSite: (request: Request) => Promise<Holder | null>
  /** The Casas the same page may connect the phone to (#3199). */
  households: OwnHouseholds
  now: () => number
}

/** The scope of the MCP connector's tokens; `offline_access` is accepted
 * and adds nothing (a refresh token always comes). */
export const MCP_SCOPE = 'mcp'
/** The Entrada pessoal of the Android phone (#2102): her screens and actions
 * through `/api/pessoal/*`, and the site signed in as her, never the MCP. A
 * token gets it only when asked, and then without `mcp`. */
export const FINDER_SCOPE = 'finder'
const SCOPES = [MCP_SCOPE, FINDER_SCOPE, 'offline_access']
/** How often a checked token marks its grant used (#2112). */
const USED_EVERY_MS = 60_000

/** The Conta whose grants Meu gosto lists (#2112). */
export type GrantHolder = { account: string; email: string }

/** One grant of hers, as `grantsOf` reads it. */
export type GrantRow = {
  id: string
  /** The name the client registered with. */
  client: string
  scopes: string[]
  createdAt: number
  usedAt: number | null
}

/** Device codes a client IP may ask for, like the TV's pairing codes. */
const DEVICE_STARTS = { max: 10, windowMs: 10 * 60_000, waitMs: 60_000 }

const CODE_MS = 5 * 60_000
const ACCESS_SECONDS = 60 * 60
const REFRESH_MS = 90 * 24 * 60 * 60_000
/** A client nobody finished connecting with goes after a day. */
const IDLE_CLIENT_MS = 24 * 60 * 60_000
const MAX_BODY_BYTES = 16 * 1024
/** RFC 8628: how long a device code waits for the Dono, and how often the
 * client may ask. */
const DEVICE_MS = 10 * 60_000
const DEVICE_INTERVAL_SECONDS = 5
/** What wakes each open request that waits for a code, by the code's hash (#4069). Of the process, because each request
 * has an `Auth` of its own (`authFromEnvironment`). */
const deviceWaits = new Map<string, Set<() => void>>()
/** The longest an open request waits for the Dono (#4069): less than any proxy on the way waits for an answer. */
const DEVICE_WAIT_SECONDS = 45
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
/** Consonants only (RFC 8628 §6.1): no word, no 0/O or 1/I to misread. */
const USER_CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
const GRANTS = ['authorization_code', 'refresh_token', DEVICE_GRANT]
const MAX_REDIRECTS = 10

/** Where claude.ai (web, Desktop, mobile, Cowork) sends the code back (#75).
 * claude.com is Anthropic's other domain for the same app. */
const CLAUDE_CALLBACKS = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
])
// Stable ChatGPT callback for issuers that identify themselves per RFC 9207.
const CHATGPT_CALLBACK = 'https://chatgpt.com/connector_platform_oauth_redirect'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const oauthServerRandom = () => randomBytes(32).toString('base64url')

/** Eight letters, shown as `BCDF-GHJK`: 20^8, about 2^34 codes, for ten
 * minutes. */
function userCode() {
  const letters = Array.from(
    { length: 8 },
    () => USER_CODE_LETTERS[randomInt(USER_CODE_LETTERS.length)],
  )
  return `${letters.slice(0, 4).join('')}-${letters.slice(4).join('')}`
}

/** What the Dono typed, as stored: upper case, without dash or spaces. */
const typedCode = (code: string | null | undefined) =>
  (code ?? '').toUpperCase().replace(/[^A-Z]/g, '')
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/

function loopback(uri: string): URL | null {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return null
  }
  return url.protocol === 'http:' &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    !url.username &&
    !url.password &&
    !url.hash
    ? url
    : null
}

/** Hosted callbacks match exactly. Loopback clients can use any port (RFC 8252). */
export const allowedRedirect = (uri: string) =>
  uri === CHATGPT_CALLBACK ||
  CLAUDE_CALLBACKS.has(uri) ||
  loopback(uri) !== null

/** Whether `requested` is `registered`; a loopback redirect matches on any
 * port (RFC 8252 §7.3), since the client picks a free one each time. */
function sameRedirect(registered: string, requested: string) {
  if (registered === requested) return true
  const a = loopback(registered)
  const b = loopback(requested)
  if (!a || !b) return false
  a.port = ''
  b.port = ''
  return a.href === b.href
}

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

const noStore = {
  'cache-control': 'no-store',
  pragma: 'no-cache',
  // Discovery, registration and the token endpoint are called from
  // browsers too (the MCP Inspector); no cookie counts on them.
  'access-control-allow-origin': '*',
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: noStore })

const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status)

const plain = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'text/plain; charset=utf-8',
    },
  })

const preflight = () =>
  new Response(null, {
    status: 204,
    headers: {
      ...noStore,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers':
        'authorization, content-type, mcp-protocol-version',
    },
  })

/** The body as text, or null past the bound. */
async function readBody(request: Request) {
  const text = await request.text()
  return Buffer.byteLength(text) > MAX_BODY_BYTES ? null : text
}

/** One value per name (RFC 6749 §3.1): a repeated one is refused. */
function single(params: URLSearchParams, name: string) {
  const values = params.getAll(name)
  if (values.length > 1) throw new ParamError(name)
  return values[0] || undefined
}

class ParamError extends Error {
  constructor(readonly param: string) {
    super(param)
  }
}

/** The return address of a request: the one it names, if registered, or the
 * only one there is. */
function redirectFor(registered: readonly string[], asked: string | undefined) {
  if (asked === undefined)
    return registered.length === 1 ? registered[0] : undefined
  return registered.some((uri) => sameRedirect(uri, asked)) ? asked : undefined
}

/** What `/oauth/authorize` hands the Google flow, back at the callback. */
type Pending = {
  clientId: string
  redirectUri: string
  state: string | undefined
  codeChallenge: string
  scope: string
  resource: string
  /** The phone is in no Casa, so the confirmation connects it to hers (#3199). */
  casa?: boolean
}

/** The page of the site that signs the app in (#3198), for what it asked. */
const appAddress = (pending: Pending) =>
  `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: pending.clientId,
    redirect_uri: pending.redirectUri,
    code_challenge: pending.codeChallenge,
    code_challenge_method: 'S256',
    scope: pending.scope,
    ...(pending.state !== undefined && { state: pending.state }),
    ...(pending.casa && { casa: 'sim' }),
  })}`

/** The page of a device code, which the web login comes back to. */
const deviceAddress = (shown: string) =>
  `/oauth/device?${new URLSearchParams({ user_code: shown })}`

type Row = Record<string, unknown>

/** The registration's fields we keep, or the RFC 7591 error to answer.
 * `appReturn`: the phone app's own redirect. */
function clientMetadata(text: string | null, appReturn: string) {
  const invalid = (description: string) =>
    oauthError('invalid_client_metadata', description)
  if (text === null) return invalid('The body is too big.')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return invalid('The body is not JSON.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return invalid('The body is not an object.')
  const metadata = body as Row
  const grants = metadata.grant_types
  // A client of the device flow takes no redirect, so it may name none.
  const deviceOnly =
    Array.isArray(grants) &&
    grants.includes(DEVICE_GRANT) &&
    !grants.includes('authorization_code')
  const uris = metadata.redirect_uris ?? (deviceOnly ? [] : undefined)
  if (
    !Array.isArray(uris) ||
    (uris.length === 0 && !deviceOnly) ||
    uris.length > MAX_REDIRECTS ||
    !uris.every(
      (uri) =>
        typeof uri === 'string' && (uri === appReturn || allowedRedirect(uri)),
    )
  )
    return oauthError(
      'invalid_redirect_uri',
      'Only the supported host callbacks and loopback redirects are allowed.',
    )
  const grantsOk =
    grants === undefined ||
    (Array.isArray(grants) &&
      grants.every((g) => typeof g === 'string' && GRANTS.includes(g)))
  if (!grantsOk)
    return invalid(
      'Only authorization_code, refresh_token and device_code are supported.',
    )
  const name =
    typeof metadata.client_name === 'string'
      ? metadata.client_name.slice(0, 200)
      : ''
  return {
    uris: uris as string[],
    name,
    grants: Array.isArray(grants)
      ? GRANTS.filter((g) => grants.includes(g))
      : ['authorization_code', 'refresh_token'],
  }
}

type SignedAccount = Extract<SignIn, { kind: 'account' }>

/** `/aceite`'s "perfil" field (#2535): "Perfil público" or "Perfil
 * privado"; null for none, or anything else. */
const profileChoice = (field: string | null): ProfileChoice | null =>
  field === 'publico' ? 'public' : field === 'privado' ? 'private' : null

/** The account the MCP connector's login gives a code to, or why not, as
 * the OAuth error and its description. */
function connectorAccount(
  signed: SignIn | null,
): SignedAccount | [string, string] {
  if (!signed)
    return [
      'temporarily_unavailable',
      'The accounts could not be read; try again.',
    ]
  if (signed.kind === 'claim')
    return [
      'access_denied',
      'A Pessoa of filmes has this e-mail: claim her on the site first.',
    ]
  if (signed.kind === 'limited')
    return [
      'access_denied',
      'Too many new accounts from this network in the last hour; try again in an hour.',
    ]
  return signed.consentPending
    ? [
        'access_denied',
        'Confirm your age and accept the Terms on the site first, then connect again.',
      ]
    : signed
}

/** What a client says when it asks for the tokens of a device code, or the error to answer. */
function deviceAsk(form: URLSearchParams) {
  const code = single(form, 'device_code')
  const clientId = single(form, 'client_id')
  const wait = Number(single(form, 'wait') ?? 0)
  return code && clientId && wait >= 0
    ? { code, clientId, wait }
    : oauthError(
        'invalid_request',
        'device_code and client_id are required; wait is a number of seconds.',
      )
}

export class OAuthServer {
  private readonly options: OAuthServerOptions
  /** The connector URL, the `resource` of every token. */
  readonly resource: string
  /** Where a code for the phone app goes (#3198), and no other client's. */
  private readonly appReturn: string
  /** The device codes each client IP asked for, in this process. */
  private readonly deviceStarts = requestLimit(DEVICE_STARTS)

  constructor(options: OAuthServerOptions) {
    this.options = options
    this.resource = `${options.origin}/mcp`
    this.appReturn = options.origin + SIGN_IN_RETURN
  }

  /** RFC 8414. claude.ai uses DCR: CIMD is not advertised. */
  metadata() {
    const { origin } = this.options
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      device_authorization_endpoint: `${origin}/oauth/device_authorization`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: GRANTS,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: SCOPES,
      authorization_response_iss_parameter_supported: true,
    }
  }

  /** Each route, by `METHOD /path`. */
  private readonly routes: Record<
    string,
    (request: Request) => Response | Promise<Response>
  > = {
    'GET /.well-known/oauth-authorization-server': () => json(this.metadata()),
    'POST /oauth/register': (request) => this.register(request),
    'GET /oauth/authorize': (request) => this.authorize(request),
    'POST /oauth/authorize': (request) => this.confirmApp(request),
    [`GET ${SIGN_IN_RETURN}`]: () => leaveCode(this.options.origin),
    [`GET ${RETURN_PAGE}`]: () => appReturnPage(),
    'POST /oauth/token': (request) => this.token(request),
    'POST /oauth/revoke': (request) => this.revoke(request),
    'POST /oauth/device_authorization': (request) =>
      this.deviceAuthorization(request),
    'GET /oauth/device': (request) =>
      this.openDevicePage(
        request,
        new URL(request.url).searchParams.get('user_code'),
      ),
    'POST /oauth/device': (request) => this.confirmDevice(request),
  }

  /** The answer for a path of this server, or null for any other. */
  async handle(request: Request): Promise<Response | null> {
    const { pathname } = new URL(request.url)
    if (
      pathname !== '/.well-known/oauth-authorization-server' &&
      !pathname.startsWith('/oauth/')
    )
      return null
    if (request.method === 'OPTIONS') return preflight()
    const route = this.routes[`${request.method} ${pathname}`]
    if (!route) return plain(404, 'Página não encontrada.')
    try {
      return await route(request)
    } catch (error) {
      if (!(error instanceof ParamError)) throw error
      return pathname === '/oauth/authorize'
        ? plain(400, `Parâmetro repetido: ${error.param}.`)
        : oauthError('invalid_request', `Repeated parameter: ${error.param}.`)
    }
  }

  private db<A>(task: (db: AuthDatabase) => A): A {
    const db = this.options.database()
    try {
      return task(db)
    } finally {
      db.close()
    }
  }

  private async register(request: Request) {
    const metadata = clientMetadata(await readBody(request), this.appReturn)
    if (metadata instanceof Response) return metadata
    const { uris, name, grants } = metadata
    const clientId = oauthServerRandom()
    const now = this.options.now()
    this.db((db) => {
      db.prepare(
        `DELETE FROM oauth_clients WHERE created_at <= ? AND NOT EXISTS
          (SELECT 1 FROM oauth_grants g WHERE g.client_id = oauth_clients.client_id)`,
      ).run(now - IDLE_CLIENT_MS)
      db.prepare('INSERT INTO oauth_clients VALUES (?, ?, ?, ?)').run(
        clientId,
        name,
        JSON.stringify(uris),
        now,
      )
    })
    // Whatever authentication the client asked for, it is public: the
    // answer says so (RFC 7591 §3.2.1 lets the server replace a value).
    return json(
      {
        client_id: clientId,
        client_id_issued_at: Math.floor(now / 1000),
        client_name: name || undefined,
        redirect_uris: uris,
        grant_types: grants,
        response_types: uris.length > 0 ? ['code'] : [],
        token_endpoint_auth_method: 'none',
      },
      201,
    )
  }

  private client(clientId: string | undefined) {
    if (!clientId) return null
    const row = this.db((db) =>
      db
        .prepare('SELECT redirect_uris FROM oauth_clients WHERE client_id = ?')
        .get(clientId),
    )
    return row ? (JSON.parse(String(row.redirect_uris)) as string[]) : null
  }

  private clientName(clientId: string) {
    const row = this.db((db) =>
      db
        .prepare('SELECT name FROM oauth_clients WHERE client_id = ?')
        .get(clientId),
    )
    return row ? String(row.name) : null
  }

  /** The scopes asked for, or null if one is unknown. A token gets `mcp`
   * unless it asks for `finder`, which never comes with `mcp`: the phone
   * gets no more than its own screens. A client registered with the ChatGPT
   * callback never gets `finder`: it has the Sessions tools only (ADR 0007). */
  private scope(requested: string | undefined, clientId: string | undefined) {
    const asked = (requested ?? '').split(' ').filter(Boolean)
    if (!asked.every((scope) => SCOPES.includes(scope))) return null
    if (asked.includes(FINDER_SCOPE))
      return asked.includes(MCP_SCOPE) ||
        this.client(clientId)?.includes(CHATGPT_CALLBACK)
        ? null
        : [...new Set(asked)].join(' ')
    return [...new Set([MCP_SCOPE, ...asked])].join(' ')
  }

  /** A resource the client named must be this server (RFC 8707). */
  private sameResource(resource: string | undefined) {
    return (
      resource === undefined || resource.replace(/\/$/, '') === this.resource
    )
  }

  /** What a client asked `/oauth/authorize` for, or the answer that refuses
   * it. */
  private pending(params: URLSearchParams): Pending | Response {
    const clientId = single(params, 'client_id')
    const registered = this.client(clientId)
    // Until the client and the redirect are known, the error stays here:
    // a redirect to an unchecked address is an open redirector.
    if (!registered)
      return plain(
        400,
        'Este aplicativo não está registrado no Finder. Conecte o Finder de novo no seu chat.',
      )
    const redirectUri = redirectFor(registered, single(params, 'redirect_uri'))
    if (redirectUri === undefined)
      return plain(
        400,
        'O endereço de retorno deste aplicativo não confere. Conecte o Finder de novo no seu chat.',
      )
    const state = single(params, 'state')
    const back = (error: string, description: string) =>
      this.toClient(redirectUri, {
        error,
        error_description: description,
        state,
      })
    if (single(params, 'response_type') !== 'code')
      return back('unsupported_response_type', 'Only response_type=code.')
    const codeChallenge = single(params, 'code_challenge')
    if (
      single(params, 'code_challenge_method') !== 'S256' ||
      !codeChallenge ||
      !CHALLENGE.test(codeChallenge)
    )
      return back('invalid_request', 'PKCE with S256 is required.')
    const scope = this.scope(single(params, 'scope'), clientId)
    // The app's own screens for the app, and for no other client: a `finder`
    // token elsewhere comes only from the code typed by hand.
    if (
      scope === null ||
      scope.split(' ').includes(FINDER_SCOPE) !==
        (redirectUri === this.appReturn)
    )
      return back('invalid_scope', 'Unknown scope.')
    const resource = single(params, 'resource')
    if (!this.sameResource(resource))
      return back('invalid_target', 'Unknown resource.')
    return {
      clientId: clientId!,
      redirectUri,
      state,
      codeChallenge,
      scope,
      resource: this.resource,
      casa: redirectUri === this.appReturn && single(params, 'casa') === 'sim',
    }
  }

  private async authorize(request: Request) {
    const pending = this.pending(new URL(request.url).searchParams)
    if (pending instanceof Response) return pending
    if (pending.redirectUri !== this.appReturn)
      return this.options.google.start('mcp', JSON.stringify(pending))
    const address = appAddress(pending)
    const holder = await this.options.onSite(request)
    // Not signed in: the web login, which comes back to this page.
    return holder
      ? appSignInPage(
          holder.owner,
          address,
          pending.casa
            ? await this.options.households.of(holder.owner.person)
            : [],
        )
      : this.options.google.start('web', address)
  }

  /** The Casa her tap named, or null when the page has to come again: she is out of it by now, or did not pick one. */
  private async chosenHousehold(
    asked: { casa?: boolean },
    person: string,
    named: string,
  ) {
    if (!asked.casa) return { household: undefined }
    const hers = await this.options.households.of(person)
    const household = hers?.find((h) => h.household === named)?.household
    return (named || hers?.length) && !household ? null : { household }
  }

  /** The page's button (#3198): a code for whoever the page said she is.
   * Someone else signed in meanwhile, or no one, sees the page again. */
  private async confirmApp(request: Request) {
    if (!fromThisSite(request, this.options.origin))
      return plain(403, 'Pedido de outro site.')
    const pending = this.pending(new URL(request.url).searchParams)
    if (pending instanceof Response) return pending
    if (pending.redirectUri !== this.appReturn)
      return plain(404, 'Página não encontrada.')
    const form = await this.form(request)
    if (form instanceof Response) return form
    const holder = await this.options.onSite(request)
    if (!holder || single(form, 'pessoa') !== holder.owner.person)
      return redirect(appAddress(pending))
    const chosen = await this.chosenHousehold(
      pending,
      holder.owner.person,
      single(form, 'casa') ?? '',
    )
    if (!chosen) return redirect(appAddress(pending))
    return this.toClient(pending.redirectUri, {
      code: this.issueCode(
        pending,
        holder.account,
        holder.owner.email,
        chosen.household,
      ),
      state: pending.state,
    })
  }

  /** A one-use code of `account` for what the client asked, and the Casa the phone goes into with it. */
  private issueCode(
    pending: Pending,
    account: string,
    email: string,
    household?: string,
  ) {
    const code = oauthServerRandom()
    const now = this.options.now()
    this.db((db) => {
      db.prepare('DELETE FROM oauth_codes WHERE expires_at <= ?').run(now)
      db.prepare(
        `INSERT INTO oauth_codes (code_hash, client_id, redirect_uri,
          code_challenge, scope, resource, email, account, household, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        hash(code),
        pending.clientId,
        pending.redirectUri,
        pending.codeChallenge,
        pending.scope,
        pending.resource,
        email,
        account,
        household ?? null,
        now + CODE_MS,
      )
    })
    return code
  }

  /** A 303 back to the client with `values` in the query and the issuer
   * (RFC 9207). */
  private toClient(
    redirectUri: string,
    values: Record<string, string | undefined>,
    cookies: string[] = [],
  ) {
    const target = new URL(redirectUri)
    for (const [name, value] of Object.entries({
      ...values,
      iss: this.options.origin,
    }))
      if (value !== undefined) target.searchParams.set(name, value)
    const headers = new Headers({
      location: target.href,
      'cache-control': 'no-store',
    })
    for (const cookie of cookies) headers.append('set-cookie', cookie)
    return new Response(null, { status: 303, headers })
  }

  /** The Google callback of an `/oauth/authorize`: the account of the
   * login, made at the first one by `signIn`, then our own code to the
   * client. `clear` forgets the Google attempt. */
  async resume(
    identity: Identity,
    payload: string,
    clear: string,
    signIn: AccountSignIn = (login) => this.options.accounts.signIn(login),
  ): Promise<Response> {
    const pending = JSON.parse(payload) as Pending
    const signed = connectorAccount(await signIn(identity))
    const refuse = (error: string, description: string) =>
      this.toClient(
        pending.redirectUri,
        { error, error_description: description, state: pending.state },
        [clear],
      )
    if (Array.isArray(signed)) return refuse(...signed)
    const { account, login } = signed
    const code = this.issueCode(pending, account, login.email)
    return this.toClient(pending.redirectUri, { code, state: pending.state }, [
      clear,
    ])
  }

  /** The gate on a code, a device code or a grant: its account, while it
   * is there and her own Pessoa is Dono. A row from before accounts has
   * only the e-mail, which finds the account. */
  private async holder(row: Row): Promise<Holder | null> {
    const account =
      typeof row.account === 'string'
        ? row.account
        : await this.options.accounts.idByEmail(String(row.email))
    if (!account) return null
    const owner = await this.options.accounts.login(account)
    return owner ? { account, owner } : null
  }

  /** The form of a token or revocation request, or the error to answer. */
  private async form(request: Request) {
    const type = request.headers.get('content-type') ?? ''
    if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded'))
      return oauthError('invalid_request', 'The body must be form-encoded.')
    const text = await readBody(request)
    if (text === null)
      return oauthError('invalid_request', 'The body is too big.')
    return new URLSearchParams(text)
  }

  private async token(request: Request) {
    const form = await this.form(request)
    if (form instanceof Response) return form
    const grantType = single(form, 'grant_type')
    if (grantType === 'authorization_code')
      return this.exchange(form, installationOf(request))
    if (grantType === 'refresh_token') return this.refresh(form)
    if (grantType === DEVICE_GRANT) return this.deviceToken(form, request)
    return oauthError(
      'unsupported_grant_type',
      'Only authorization_code, refresh_token and device_code.',
    )
  }

  private async exchange(form: URLSearchParams, installation?: string) {
    const code = single(form, 'code')
    const verifier = single(form, 'code_verifier')
    const clientId = single(form, 'client_id')
    const redirectUri = single(form, 'redirect_uri')
    if (!code || !clientId)
      return oauthError('invalid_request', 'code and client_id are required.')
    // Consumed before any check, so a second use finds nothing.
    const row = this.db((db) =>
      db
        .prepare('DELETE FROM oauth_codes WHERE code_hash = ? RETURNING *')
        .get(hash(code)),
    )
    const dead = () =>
      oauthError('invalid_grant', 'The code is invalid or expired.')
    if (!row || Number(row.expires_at) <= this.options.now()) return dead()
    if (row.client_id !== clientId) return dead()
    if (redirectUri !== undefined && redirectUri !== row.redirect_uri)
      return oauthError('invalid_grant', 'redirect_uri does not match.')
    if (
      !verifier ||
      !VERIFIER.test(verifier) ||
      !sameHash(hash(verifier), String(row.code_challenge))
    )
      return oauthError('invalid_grant', 'The PKCE verifier does not match.')
    if (!this.sameResource(single(form, 'resource')))
      return oauthError('invalid_target', 'Unknown resource.')
    const holder = await this.holder(row)
    if (!holder) return dead()
    return this.grantInCasa(clientId, row, holder, installation)
  }

  /** The grant of a phone, with the access to the Casa she confirmed for it (#3199, #3985), if any. */
  private async grantInCasa(
    clientId: string,
    row: Row,
    holder: Holder,
    installation?: string,
  ) {
    if (typeof row.household !== 'string')
      return this.grant(clientId, row, holder)
    // Asked again now: she may have left the Casa since her tap. She is in with her Conta all the same.
    const household = await this.options.households.pair(
      holder.owner.person,
      row.household,
      installation,
    )
    return this.grant(clientId, row, holder, { household })
  }

  /** A new grant of the client for the account, with the scope and
   * resource of `row` (a code or a device code), and its first tokens. */
  private grant(
    clientId: string,
    row: Row,
    holder: Holder,
    extra: Record<string, unknown> = {},
  ) {
    const grantId = oauthServerRandom()
    return this.db((db) => {
      db.prepare(
        `INSERT INTO oauth_grants (grant_id, client_id, email, scope, resource,
          created_at, account) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        grantId,
        clientId,
        holder.owner.email,
        String(row.scope),
        String(row.resource),
        this.options.now(),
        holder.account,
      )
      const scope = String(row.scope)
      // The phone keeps whose Conta it is, for the PIN that guards it.
      const person = scope.split(' ').includes(FINDER_SCOPE) && {
        person: holder.owner.person,
      }
      return this.issue(db, grantId, scope, { ...person, ...extra })
    })
  }

  /** RFC 8628 §3.1–3.2: a device code for the client to poll with and a
   * user code for the Dono, with the page that takes it. */
  private async deviceAuthorization(request: Request) {
    const client = clientIpHash(request)
    const now = this.options.now()
    if (this.deviceStarts.waiting(client, now))
      return oauthError(
        'slow_down',
        'Too many device codes; wait a minute.',
        429,
      )
    const form = await this.form(request)
    if (form instanceof Response) return form
    const clientId = single(form, 'client_id')
    if (!clientId || !this.client(clientId))
      return oauthError('invalid_client', 'Unknown client.', 401)
    const scope = this.scope(single(form, 'scope'), clientId)
    if (scope === null) return oauthError('invalid_scope', 'Unknown scope.')
    if (!this.sameResource(single(form, 'resource')))
      return oauthError('invalid_target', 'Unknown resource.')
    this.deviceStarts.count(client, now)
    const deviceCode = oauthServerRandom()
    const code = userCode()
    this.db((db) => {
      db.prepare('DELETE FROM oauth_device_codes WHERE expires_at <= ?').run(
        now,
      )
      db.prepare(
        `INSERT INTO oauth_device_codes
          (device_hash, user_hash, client_id, scope, resource, expires_at, casa)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        hash(deviceCode),
        hash(typedCode(code)),
        clientId,
        scope,
        this.resource,
        now + DEVICE_MS,
        // Only the app's own scope puts a phone in a Casa.
        scope.split(' ').includes(FINDER_SCOPE) &&
          single(form, 'casa') === 'sim'
          ? 1
          : 0,
      )
    })
    const page = `${this.options.origin}/oauth/device`
    return json({
      device_code: deviceCode,
      user_code: code,
      verification_uri: page,
      verification_uri_complete: `${page}?${new URLSearchParams({ user_code: code })}`,
      expires_in: DEVICE_MS / 1000,
      interval: DEVICE_INTERVAL_SECONDS,
    })
  }

  /** The device code a Dono typed, while it still waits for one. */
  private waitingDevice(code: string | null | undefined) {
    const typed = typedCode(code)
    if (typed.length !== 8) return null
    const row = this.db((db) =>
      db
        .prepare(
          `SELECT client_id, scope, casa FROM oauth_device_codes WHERE user_hash = ?
            AND email IS NULL AND expires_at > ?`,
        )
        .get(hash(typed), this.options.now()),
    )
    return row
      ? {
          key: hash(typed),
          shown: `${typed.slice(0, 4)}-${typed.slice(4)}`,
          client: this.clientName(String(row.client_id)) || 'Um aplicativo',
          personal: String(row.scope).split(' ').includes(FINDER_SCOPE),
          casa: Number(row.casa) === 1,
        }
      : null
  }

  /** The page of `verification_uri`: the code to type, or, once known, the one confirmation of who is signed in on the
   * site (#4069), with her Casas for a phone in none (#3985). Not signed in: the web login, which comes back here. */
  private async openDevicePage(request: Request, code: string | null) {
    const device = this.waitingDevice(code)
    if (!device) return this.typeCodePage(code !== null)
    const address = deviceAddress(device.shown)
    const holder = await this.options.onSite(request)
    if (!holder) return this.options.google.start('web', address)
    const { person, name } = holder.owner
    return drawnPage(
      'Conectar um aplicativo ao Finder',
      createElement(DeviceSignIn, {
        device,
        name,
        person,
        address,
        households: device.casa ? await this.options.households.of(person) : [],
      }),
    )
  }

  /** The button of that page: the code is hers, with the Casa she confirmed, for the phone's next poll. */
  private async confirmDevice(request: Request) {
    if (!fromThisSite(request, this.options.origin))
      return plain(403, 'Pedido de outro site.')
    const form = await this.form(request)
    if (form instanceof Response) return form
    const device = this.waitingDevice(single(form, 'user_code'))
    if (!device) return this.typeCodePage(true)
    const again = () => redirect(deviceAddress(device.shown))
    const holder = await this.options.onSite(request)
    if (!holder || single(form, 'pessoa') !== holder.owner.person)
      return again()
    const chosen = await this.chosenHousehold(
      device,
      holder.owner.person,
      single(form, 'casa') ?? '',
    )
    if (!chosen) return again()
    return this.letDeviceIn(device.key, {
      account: holder.account,
      email: holder.owner.email,
      household: chosen.household,
    })
      ? deviceConnected(holder.owner.person)
      : deviceExpired()
  }

  /** The code becomes hers, and whoever waits for it is told. False when it waits no more. */
  private letDeviceIn(
    key: string,
    entering: { account: string; email: string; household?: string },
  ) {
    const changed = this.db(
      (db) =>
        db
          .prepare(
            `UPDATE oauth_device_codes SET email = ?, account = ?, household = ?
              WHERE user_hash = ? AND email IS NULL AND expires_at > ?`,
          )
          .run(
            entering.email,
            entering.account,
            entering.household ?? null,
            key,
            this.options.now(),
          ).changes > 0,
    )
    if (changed) for (const wake of deviceWaits.get(key) ?? []) wake()
    return changed
  }

  /** The page to type the code. `refused`: the one she came with waits no more. */
  private typeCodePage(refused: boolean) {
    return drawnPage(
      'Conectar um aplicativo ao Finder',
      createElement(TypeCode, { refused }),
      { status: refused ? 400 : 200 },
    )
  }

  /** Resolves when the code is confirmed, after `seconds`, or when the client hangs up, whichever comes first. */
  private deviceNews(key: string, seconds: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      const waits = deviceWaits.get(key) ?? new Set()
      deviceWaits.set(key, waits)
      const done = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', done)
        waits.delete(done)
        if (!waits.size) deviceWaits.delete(key)
        resolve()
      }
      const timer = setTimeout(done, seconds * 1000)
      waits.add(done)
      signal.addEventListener('abort', done)
      if (signal.aborted) done()
    })
  }

  /** The row of a device code, spent once it was confirmed or expired. */
  private takeDevice(
    code: string,
    clientId: string,
  ): { row: Row; waiting: boolean } | null {
    return this.db((db) => {
      const row = db
        .prepare('SELECT * FROM oauth_device_codes WHERE device_hash = ?')
        .get(hash(code))
      if (!row || row.client_id !== clientId) return null
      const waiting =
        row.email === null && Number(row.expires_at) > this.options.now()
      if (!waiting)
        db.prepare('DELETE FROM oauth_device_codes WHERE device_hash = ?').run(
          hash(code),
        )
      return { row, waiting }
    })
  }

  /** Whether the client asked again before the interval. Marks that it asked now. */
  private polledTooSoon(row: Row) {
    const now = this.options.now()
    this.db((db) =>
      db
        .prepare(
          'UPDATE oauth_device_codes SET polled_at = ? WHERE device_hash = ?',
        )
        .run(now, String(row.device_hash)),
    )
    return now - Number(row.polled_at) < DEVICE_INTERVAL_SECONDS * 1000
  }

  /** The row again, once she confirms or `seconds` pass. A client that hung up gets no tokens: the code keeps them for
   * its next request. */
  private async deviceAfterWait(
    waiting: { row: Row; waiting: boolean },
    seconds: number,
    ask: { code: string; clientId: string; signal: AbortSignal },
  ) {
    if (seconds === 0) return waiting
    await this.deviceNews(
      String(waiting.row.user_hash),
      Math.min(seconds, DEVICE_WAIT_SECONDS),
      ask.signal,
    )
    return ask.signal.aborted
      ? waiting
      : this.takeDevice(ask.code, ask.clientId)
  }

  /** RFC 8628 §3.4–3.5: the client's poll. Pending until the Dono confirms;
   * then the device code is spent and the grant made, once. With `wait`, ours
   * and not the RFC's (#4069), the answer holds up to that many seconds and
   * comes as soon as she confirms. */
  private async deviceToken(form: URLSearchParams, request: Request) {
    const ask = deviceAsk(form)
    if (ask instanceof Response) return ask
    const { code, clientId, wait } = ask
    let device = this.takeDevice(code, clientId)
    if (device?.waiting && this.polledTooSoon(device.row))
      return oauthError('slow_down', 'Poll less often.')
    if (device?.waiting)
      device = await this.deviceAfterWait(device, wait, {
        code,
        clientId,
        signal: request.signal,
      })
    if (!device)
      return oauthError('invalid_grant', 'The device code is invalid.')
    return device.waiting
      ? oauthError('authorization_pending', 'The Dono has not confirmed yet.')
      : this.deviceGrant(clientId, device.row, request)
  }

  /** The tokens of a device code that waits no more, or why there are none. */
  private async deviceGrant(clientId: string, row: Row, request: Request) {
    if (row.email === null)
      return oauthError('expired_token', 'The device code expired.')
    const holder = await this.holder(row)
    if (!holder)
      return oauthError('access_denied', 'The account is no longer there.')
    return this.grantInCasa(clientId, row, holder, installationOf(request))
  }

  /** New access and refresh tokens for the grant, in one answer. */
  private issue(
    db: AuthDatabase,
    grantId: string,
    scope: string,
    extra: Record<string, unknown> = {},
  ) {
    const access = oauthServerRandom()
    const refresh = oauthServerRandom()
    const now = this.options.now()
    db.prepare('DELETE FROM oauth_tokens WHERE expires_at <= ?').run(now)
    const insert = db.prepare('INSERT INTO oauth_tokens VALUES (?, ?, ?, ?)')
    insert.run(hash(access), grantId, 'access', now + ACCESS_SECONDS * 1000)
    insert.run(hash(refresh), grantId, 'refresh', now + REFRESH_MS)
    db.prepare('UPDATE oauth_grants SET used_at = ? WHERE grant_id = ?').run(
      now,
      grantId,
    )
    return json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_SECONDS,
      refresh_token: refresh,
      scope,
      ...extra,
    })
  }

  /** Rotation: the refresh token is spent on use, the grant's old access
   * tokens go, and the answer brings the new pair. */
  private async refresh(form: URLSearchParams) {
    const token = single(form, 'refresh_token')
    const clientId = single(form, 'client_id')
    if (!token || !clientId)
      return oauthError(
        'invalid_request',
        'refresh_token and client_id are required.',
      )
    const dead = () =>
      oauthError('invalid_grant', 'The refresh token is invalid or expired.')
    // The gate before the transaction, which cannot wait for it; the
    // rotation checks the grant still has the account the gate let in.
    const grant = this.db((db) =>
      db
        .prepare(
          `SELECT g.email, g.account FROM oauth_tokens t
            JOIN oauth_grants g USING (grant_id)
            WHERE t.token_hash = ? AND t.kind = 'refresh'`,
        )
        .get(hash(token)),
    )
    const holder = grant ? await this.holder(grant) : null
    return this.db((db) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        const answer = this.rotate(
          db,
          token,
          holder?.account ?? null,
          clientId,
          single(form, 'scope'),
          single(form, 'resource'),
          dead,
        )
        db.exec('COMMIT')
        return answer
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
  }

  private rotate(
    db: AuthDatabase,
    token: string,
    account: string | null,
    clientId: string,
    scope: string | undefined,
    resource: string | undefined,
    dead: () => Response,
  ) {
    const row = db
      .prepare(
        `DELETE FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'
          RETURNING grant_id, expires_at`,
      )
      .get(hash(token))
    if (!row || Number(row.expires_at) <= this.options.now()) return dead()
    const grant = db
      .prepare('SELECT * FROM oauth_grants WHERE grant_id = ?')
      .get(row.grant_id)
    if (!grant || grant.client_id !== clientId) return dead()
    if (account === null || (grant.account ?? account) !== account) {
      db.prepare('DELETE FROM oauth_grants WHERE grant_id = ?').run(
        row.grant_id,
      )
      return dead()
    }
    keepAccount(db, String(row.grant_id), account)
    const granted = new Set(String(grant.scope).split(' '))
    const asked = scope?.split(' ').filter(Boolean) ?? []
    if (!asked.every((s) => granted.has(s)))
      return oauthError('invalid_scope', 'The scope is wider than the grant.')
    if (!this.sameResource(resource))
      return oauthError('invalid_target', 'Unknown resource.')
    db.prepare(
      `DELETE FROM oauth_tokens WHERE grant_id = ? AND kind = 'access'`,
    ).run(row.grant_id)
    return this.issue(db, String(row.grant_id), String(grant.scope))
  }

  /** RFC 7009: the grant of the token ends, access and refresh. An unknown
   * token is still a 200. */
  private async revoke(request: Request) {
    const form = await this.form(request)
    if (form instanceof Response) return form
    const token = single(form, 'token')
    if (!token) return oauthError('invalid_request', 'token is required.')
    const clientId = single(form, 'client_id')
    this.db((db) =>
      db
        .prepare(
          `DELETE FROM oauth_grants WHERE grant_id =
            (SELECT grant_id FROM oauth_tokens WHERE token_hash = ?)
            AND (? IS NULL OR client_id = ?)`,
        )
        .run(hash(token), clientId ?? null, clientId ?? null),
    )
    return new Response(null, { status: 200, headers: noStore })
  }

  /** Marks the grant used now, at most once a minute: a token checked on
   * each request writes no more than that. */
  private used(grantId: string) {
    const now = this.options.now()
    this.db((db) =>
      db
        .prepare(
          `UPDATE oauth_grants SET used_at = ? WHERE grant_id = ?
            AND (used_at IS NULL OR used_at <= ?)`,
        )
        .run(now, grantId, now - USED_EVERY_MS),
    )
  }

  /** Her grants (#2112): each phone and connector that holds a live token of
   * her Conta, with the client's name, the scope, when it was made and when it
   * was last used, the last used first. One whose tokens all expired connects
   * nothing. */
  grantsOf(holder: GrantHolder): GrantRow[] {
    return this.db((db) =>
      db
        .prepare(
          `SELECT g.grant_id, c.name, g.scope, g.created_at, g.used_at
            FROM oauth_grants g JOIN oauth_clients c USING (client_id)
            WHERE ${OF_HOLDER} AND EXISTS (SELECT 1 FROM oauth_tokens t
              WHERE t.grant_id = g.grant_id AND t.expires_at > ?)
            ORDER BY coalesce(g.used_at, g.created_at) DESC, g.grant_id`,
        )
        .all(holder.account, holder.email, this.options.now()),
    ).map((row) => ({
      id: String(row.grant_id),
      client: String(row.name),
      scopes: String(row.scope).split(' '),
      createdAt: Number(row.created_at),
      usedAt: row.used_at === null ? null : Number(row.used_at),
    }))
  }

  /** Disconnects one of her grants (#2112): it goes with its access and
   * refresh tokens at once. False when no grant of hers has the id. */
  endGrant(holder: GrantHolder, grantId: string): boolean {
    const gone = this.db((db) =>
      db
        .prepare(
          `DELETE FROM oauth_grants AS g WHERE g.grant_id = ? AND ${OF_HOLDER}`,
        )
        .run(grantId, holder.account, holder.email),
    )
    return Number(gone.changes) > 0
  }

  /** The SDK's token check (`requireBearerAuth` in `mcp-endpoint.ts`): a
   * live access token whose account is still there. The account and her
   * own Pessoa ride in `extra`. */
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const row = this.db((db) =>
      db
        .prepare(
          `SELECT g.grant_id, g.client_id, g.email, g.account, g.scope,
                g.resource, g.created_at, t.expires_at,
                EXISTS (SELECT 1 FROM json_each(c.redirect_uris) WHERE value = ?) AS chatgpt
              FROM oauth_tokens t JOIN oauth_grants g USING (grant_id)
              JOIN oauth_clients c USING (client_id)
              WHERE t.token_hash = ? AND t.kind = 'access' AND t.expires_at > ?`,
        )
        .get(CHATGPT_CALLBACK, hash(token), this.options.now()),
    )
    const holder = row ? await this.holder(row) : null
    if (!row || !holder)
      throw new OAuthError(
        OAuthErrorCode.InvalidToken,
        'The token is invalid or expired.',
      )
    if (row.account === null)
      this.db((db) => keepAccount(db, String(row.grant_id), holder.account))
    this.used(String(row.grant_id))
    return {
      token,
      clientId: String(row.client_id),
      scopes: String(row.scope).split(' '),
      expiresAt: Math.floor(Number(row.expires_at) / 1000),
      resource: new URL(String(row.resource)),
      extra: {
        account: holder.account,
        owner: holder.owner,
        chatgpt: Number(row.chatgpt) === 1,
        grantedAt: Number(row.created_at),
      },
    }
  }
}

/** Who a grant may be of: her account, or, from before accounts, only her
 * e-mail (as `eraseAccount` reads them). */
const OF_HOLDER = '(g.account = ? OR (g.account IS NULL AND g.email = ?))'

/** A grant from before accounts keeps the account its e-mail found. */
const keepAccount = (db: AuthDatabase, grantId: string, account: string) =>
  db
    .prepare(
      'UPDATE oauth_grants SET account = ? WHERE grant_id = ? AND account IS NULL',
    )
    .run(account, grantId)

/** The account `verifyAccessToken` put on a verified token. */
export const accountOf = (authInfo: AuthInfo | undefined): string | null =>
  (authInfo?.extra?.account as string | undefined) ?? null

/** The slug of the account's own Pessoa `verifyAccessToken` put on a
 * verified token. */
export const ownerOf = (authInfo: AuthInfo | undefined): string | null =>
  (authInfo?.extra?.owner as Owner | undefined)?.person ?? null

/** Whether that Dono has `admin: true` (read with her on every request). */
export const adminOf = (authInfo: AuthInfo | undefined): boolean =>
  (authInfo?.extra?.owner as Owner | undefined)?.admin === true

// The web login and the Dono gate. Any verified Google login is an account (#497, ADR 0010), Dono of her own Pessoa:
// the first one makes the account and the Pessoa, and lands on the home's setup guide. The gate is the account and
// runs again on every request: the session keeps the account, and `current` asks the engine for its Pessoa each time
// (#464), so a Pessoa who stops being Dono is out at once.
//
// Routes, all under `/auth/`:
//   GET  /auth/google    starts the Google login; `?voltar=` is the title's
//                        page it comes back to (#1175)
//   GET  /auth/callback  Google's return, shared by the web login and the
//                        MCP connector's `/oauth/authorize` (#120)
//   POST /auth/confirmar the page `/confirmar`'s button (#3203): to Google,
//                        for what waits on the server; the callback runs it
//   POST /auth/logout    ends the session
//   POST /auth/perfil    opens the profile of `pessoa`, in the Casa `casa`
//                        with her, or her own again; `pin` when she has one
//                        (#3676). JSON: the page loads whole after it
//   POST /auth/pin       she forgot her own PIN (#3678): to Google, and the
//                        callback opens her profile to set another
//   GET  /auth/app       a site link the phone asked for (#2173,
//                        `site-sign-in.ts`): her session, then the page
// A refusal goes back to `/entrar?recusa=<code>` (`LoginRefusal`).

export type AuthOptions = {
  /** The site's own address: the Google redirect and the only origin a
   * POST may come from. Without it, login stays off. */
  origin?: string
  clientId?: string
  clientSecret?: string
  databasePath: string
  /** The accounts, of the web login and of the MCP connector's (#524). */
  accounts: AccountDirectory
  /** The Casas the app's sign-in connects a phone to (#3199); without it, none. */
  households?: OwnHouseholds
  /** The Link de reivindicação's claim (#521); without it, off. */
  claims?: {
    claim(chave: string, identity: GoogleIdentity): Promise<ClaimByLink | null>
  }
  /** The profiles a signed-in Conta opens (#3676); without it, only its own. */
  profiles?: ProfileDirectory
  /** The profile a Casa's browser has open (#3679); without it, none. */
  casa?: (request: Request) => ReturnType<typeof casaProfile>
  /** Whether that profile stands for what a Chromecast plays (#4068). */
  casaHanded?: (handed: HandedProfile) => ReturnType<typeof stillHandedInCasa>
  /** Runs what waited for Google (#3203); without it, nothing does. */
  finishAsked?: FinishAsked
  endpoints?: GoogleEndpoints
  fetch?: typeof fetch
  now?: () => number
}

/** What needs Google again (#3203, D30 of #3166), with the form as she sent it: to delete her Conta, a Pessoa or a Casa,
 * to change who has Acesso to a Pessoa, and to hand her over. `target` is the Pessoa's or the Casa's slug. */
export type Asked = { readonly target: string } & (
  | { readonly action: 'conta'; readonly input: { readonly confirm: string } }
  | {
      readonly action: 'excluir' | 'acesso'
      readonly input: PersonActionInput
    }
  | { readonly action: 'entregar'; readonly input: ClaimKeeperActionInput }
  | { readonly action: 'casa'; readonly input: HouseholdActionInput }
)

/** `Asked` while it waits for Google. `id` names it on the page's form and in the login attempt, never in an address;
 * `origin` is where its form came from, already checked and checked again when it runs. */
export type Waiting = Asked & { readonly id: string; readonly origin: string }

/** Finishes what waited, as `owner`: where the browser goes, or null when it was refused, and the cookie to set. */
export type FinishAsked = (
  waiting: Waiting,
  owner: Owner,
  request: Request,
) => Promise<{ to: string | null; cookie?: string }>

/** Null when the login behind `request` is recent enough to do what is `asked`. If not, `asked` waits on the server and
 * the answer is the page that asks for Google. Only for a form the caller already took (`authorize`). */
export function confirmation(request: Request, asked: Asked): string | null {
  const auth = authFromEnvironment()
  if (auth.confirmed(request, scopeOf(asked))) return null
  auth.ask(request, asked)
  return CONFIRM_PATH
}

const scopeOf = ({ action, target }: Asked) => `${action}:${target}`

/** A row of `asked_actions`. Only `ask` writes them, from a typed form. */
const waitingOf = (row: Record<string, unknown> | undefined) =>
  row
    ? ({
        id: row.id,
        action: row.action,
        target: row.target,
        input: JSON.parse(String(row.input)),
        origin: row.origin,
      } as Waiting)
    : null

/** How long a login counts as recent, and what was asked waits. */
const CONFIRMATION_MS = 5 * 60_000
/** The longest form that waits, in characters: a real one is a few hundred. */
const MAX_ASKED = 8192
const SESSION_SECONDS = 30 * 24 * 60 * 60
const HOUR = 60 * 60 * 1000
/** Wrong keys of a site link (#2173) a network may try before it waits. */
const SITE_LINK_GUESSES = {
  max: 10,
  windowMs: 10 * 60_000,
  waitMs: 10 * 60_000,
}
const siteLinkGuesses = attemptLimit(SITE_LINK_GUESSES)

/** The hash of the client's IP: the last address of `X-Forwarded-For`, the
 * one Nginx appends (`nginx/filmes.conf`), since the client may write the
 * ones before it. Behind Cloudflare that address is the visitor's, which
 * Nginx takes from `CF-Connecting-IP` only on a connection from Cloudflare
 * (`nginx/cloudflare-ips.conf`, #893). Without the header (no Nginx in
 * front), one bucket. */
export const clientIpHash = (request: Request) => hash(clientIp(request))

function clientIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for') ?? ''
  return forwarded.split(',').at(-1)?.trim() || 'local'
}

/** As `clientIpHash`, with an IPv6 address counted by its /64: that is what
 * one connection is given, and it may write from any address in it. */
export function clientNetworkHash(request: Request) {
  const ip = clientIp(request)
  // `::ffff:203.0.113.7` is an IPv4 one.
  if (!ip.includes(':') || ip.includes('.'))
    return hash(ip.split(':').at(-1) ?? ip)
  const [start = [], end = []] = ip
    .split('::')
    .map((part) => part.split(':').filter(Boolean))
  const zeros = Array.from<string>({
    length: Math.max(0, 8 - start.length - end.length),
  }).fill('0')
  const network = [...start, ...zeros, ...end]
    .slice(0, 4)
    .map((group) => parseInt(group, 16))
  return hash(network.join(':'))
}
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

function redirect(location: string, cookies: string[] = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status: 303, headers })
}

/** `back`: what the login that failed was for, so the next try still goes there. */
const refused = (
  refusal: LoginRefusal,
  cookies: string[] = [],
  back?: string,
) =>
  redirect(
    `/entrar?recusa=${refusal}${back ? `&voltar=${encodeURIComponent(back)}` : ''}`,
    cookies,
  )

const authPlain = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'text/plain; charset=utf-8',
    },
  })

/** Why a profile did not open: its PIN, a Casa that is not of both, or an
 * engine that could not say. */
function profileNotOpened(
  outcome: Extract<Outcome<never>, { exitCode: 1 | 2 }>,
) {
  const { code, reason } = outcome.output.error
  if (reason === 'profile_locked') return json({ error: 'pin' }, 403)
  if (code === 'unknown_person') return json({ error: 'not_found' }, 404)
  logEngineError(outcome)
  return json({ error: 'unavailable' }, 503)
}

/** The Conta's own profile, opened with no PIN. */
const ownProfile = (person: string): OpenedProfile => ({
  person,
  household: null,
  membership: '',
  signedMembership: '',
  pin: null,
})

/** Her, in a profile someone else opened: neither her e-mail nor what she is
 * as an admin goes to who opened it. */
export const borrowedActor = ({
  person,
  name,
  avatar,
  theme,
}: Pick<Owner, 'person' | 'name' | 'avatar' | 'theme'>): Owner => ({
  person,
  name,
  email: '',
  admin: false,
  borrowed: true,
  ...(avatar && { avatar }),
  ...(theme && { theme }),
})

/** Server only. Never send the email or a token to the browser. */
export class Auth {
  private readonly options: AuthOptions
  private readonly now: () => number
  private readonly secure: boolean
  private readonly sessionName: string
  private readonly proofName: string
  readonly google: GoogleLogin | null
  /** The MCP connector's authorization server (#120): on with the login. */
  readonly oauth: OAuthServer | null

  constructor(options: AuthOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.secure = options.origin?.startsWith('https://') ?? true
    this.sessionName = this.secure ? '__Host-session' : 'local-session'
    this.proofName = this.secure ? '__Host-profile' : 'local-profile'
    const { origin, clientId, clientSecret } = options
    this.google =
      origin &&
      clientId &&
      clientSecret &&
      (this.secure || LOCAL_ORIGIN.test(origin))
        ? new GoogleLogin({
            database: () => this.database(),
            clientId,
            clientSecret,
            redirectUri: `${origin}/auth/callback`,
            secure: this.secure,
            endpoints: options.endpoints,
            fetch: options.fetch,
            now: this.now,
          })
        : null
    this.oauth =
      this.google && origin
        ? new OAuthServer({
            origin,
            google: this.google,
            database: () => this.database(),
            accounts: options.accounts,
            // A code of hers is for her alone: in someone else's profile,
            // Google asks who it is first.
            onSite: (request) => this.ownHolder(request),
            households: options.households ?? NO_HOUSEHOLDS,
            now: this.now,
          })
        : null
  }

  /** `auth.sqlite`, migrated. The caller closes it. */
  database() {
    return openAuthDatabase(this.options.databasePath)
  }

  private cookie(value: string, seconds: number) {
    return `${this.sessionName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${this.secure ? '; Secure' : ''}`
  }

  /** The proof of the PIN typed for the profile in use; no Max-Age, so it
   * ends with the browser. Null clears it. */
  private proofCookie(proof: string | null) {
    return `${this.proofName}=${proof ?? ''}; Path=/; HttpOnly; SameSite=Lax${proof === null ? '; Max-Age=0' : ''}${this.secure ? '; Secure' : ''}`
  }

  /** The live login cookie's account (null for a session from before
   * accounts), its e-mail and the cookie's hash. Not a gate: `current` is. */
  verifiedSession(
    request: Request,
  ): { email: string; account: string | null; hash: string } | null {
    const token = readCookie(request, this.sessionName)
    if (!token || !this.google) return null
    const sessionHash = hash(token)
    using db = this.database()
    const row = db.session(sessionHash, this.now())
    if (!row) return null
    return { email: row.email, account: row.account, hash: sessionHash }
  }

  /** What a TV remembers of this browser (#3040): the start of its login's
   * hash, which opens nothing and ends with the login. One in a Casa with no
   * login has its own (#4068, `casaRemote`). */
  browserRemote(request: Request) {
    const session = this.verifiedSession(request)
    return session ? browserRemoteId(session.hash) : casaRemote(request)
  }

  /** Whether that login is still in. */
  hasBrowserRemote(id: string) {
    const login = browserLogin(id)
    using db = this.database()
    return Boolean(
      db
        .prepare(
          `SELECT 1 FROM web_sessions WHERE substr(token_hash, 1, ?) = ? AND ${LOGIN_ENDS} > ?`,
        )
        .get(login.length, login, this.now()),
    )
  }

  /** Whether the browser brings a login's cookie, live or not. */
  bringsLogin(request: Request) {
    return Boolean(readCookie(request, this.sessionName))
  }

  confirmed(request: Request, scope: string) {
    const session = this.verifiedSession(request)
    if (!session?.account) return false
    using db = this.database()
    return Boolean(
      db
        .prepare(
          'SELECT 1 FROM web_sessions WHERE token_hash = ? AND confirmed_until > ? AND (confirmation_scope IS NULL OR confirmation_scope = ?)',
        )
        .get(session.hash, this.now(), scope),
    )
  }

  /** The Dono of this request: the session's account and its own Pessoa,
   * or null. Strict (#3676): in someone else's profile, or with none open,
   * it fails with `ProfileRefused`. */
  async current(
    request: Request,
    session?: ProfileSession,
  ): Promise<Owner | null> {
    return ownOwner(request, session ?? (await this.profileSession(request)))
  }

  /** As `current`, for an ordinary page or write: the Pessoa whose profile
   * is in use, also when someone else opened it. With none open, it fails. */
  async acting(
    request: Request,
    session?: ProfileSession,
  ): Promise<Owner | null> {
    const opened = openedFor(
      request,
      session ?? (await this.profileSession(request)),
    )
    return opened && opened.actor
  }

  /** Who signed in and whose profile is in use (#3676), the only reader of
   * what the session keeps of it. What the engine cannot confirm now is not
   * open; what it says is over is closed for good. The rest of the request
   * runs as the answer (#516). */
  async profileSession(
    request: Request,
    beforeConsent = false,
  ): Promise<ProfileSession> {
    const signed = await this.holder(request, beforeConsent)
    const login = signed && this.verifiedSession(request)
    if (!login) return this.openedInCasa(request)
    const session = await this.openedIn(request, login.hash, signed)
    if (session.state === 'active') {
      if (session.borrowed)
        setBorrowedProfile(session.actor.person, {
          openedBy: signed.owner.person,
        })
      else setRequestAccount(signed.account)
    }
    return session
  }

  /** The profile a browser that entered with the Casa's password has open
   * (#3679). A login always wins, also one with the sign-up step pending. */
  private async openedInCasa(request: Request): Promise<ProfileSession> {
    const found = this.verifiedSession(request)
      ? null
      : await this.options.casa?.(request)
    if (!found) return { state: 'none' }
    const { home, household, group, ...profile } = found
    setBorrowedProfile(profile.person, { openedIn: household ?? '' })
    return {
      state: 'active',
      signed: null,
      actor: {
        ...borrowedActor(profile),
        casa: home,
        ...(group && { group }),
      },
      borrowed: true,
      household,
    }
  }

  private keptIn(request: Request, session: string) {
    const proof = readCookie(request, this.proofName)
    return this.withDatabase((db) =>
      keptProfile(db, session, { proof, now: this.now() }),
    )
  }

  /** The profile `session` has in use, for what plays it on another screen
   * (#4029), and until when it may; null with none open. */
  handedProfile(
    request: Request,
    session: ProfileSession,
  ): (HandedProfile & { until: number | null }) | null {
    if (session.state !== 'active') return null
    if (!session.signed) return handedInCasa(request)
    const login = this.verifiedSession(request)
    if (!login) return null
    const kept = this.keptIn(request, login.hash)
    if (kept === 'closed') return null
    return {
      session: login.hash,
      account: session.signed.account,
      opened: kept === 'own' ? ownProfile(session.actor.person) : kept,
      until: this.withDatabase((db) => provenUntil(db, login.hash)),
    }
  }

  /** Who plays as `handed`, while its login is in and that profile stands,
   * whatever the browser has open now: the rest of the request runs as them.
   * Null once it is over; `unavailable` when nobody could say. */
  async stillHanded(
    handed: HandedProfile,
  ): Promise<Owner | null | 'unavailable'> {
    if (handed.casa) return this.stillInCasa(handed)
    const { session, account, opened } = handed
    if (!this.withDatabase((db) => db.session(session, this.now()))) return null
    const signed = await this.options.accounts.login(account, false)
    if (!signed) return null
    const found = await this.options.profiles?.inUse(account, opened)
    if (found?.exitCode !== 0) {
      if (found) logEngineError(found)
      return 'unavailable'
    }
    if (found.output === null) return null
    if (found.output.own) {
      setRequestAccount(account)
      return signed
    }
    setBorrowedProfile(opened.person, { openedBy: signed.person })
    return borrowedActor(found.output)
  }

  /** The same of a browser that entered with the Casa's password (#4068). */
  private async stillInCasa(handed: HandedProfile) {
    const profile = await this.options.casaHanded?.(handed)
    if (!profile || profile === 'unavailable') return profile ?? null
    const { person, household } = handed.opened
    setBorrowedProfile(person, { openedIn: household ?? '' })
    return borrowedActor(profile)
  }

  private async openedIn(
    request: Request,
    session: string,
    signed: SignedConta,
  ): Promise<Exclude<ProfileSession, { state: 'none' }>> {
    const own = {
      state: 'active',
      signed,
      actor: signed.owner,
      borrowed: false,
      household: null,
    } as const
    const choose = { state: 'choose', signed } as const
    const opened = this.keptIn(request, session)
    // Her own with a PIN keeps the proof too: a login that has none is from
    // before the PIN, or was opened again since.
    if (opened === 'own') return signed.owner.pinned ? choose : own
    if (opened === 'closed') return choose
    const profile = await this.stillInUse(session, signed, opened)
    if (!profile) return choose
    if (profile.own) return own
    return {
      state: 'active',
      signed,
      actor: borrowedActor(profile),
      borrowed: true,
      household: opened.household,
    }
  }

  /** The profile `opened` in the session, while it stands; null for one that
   * does not, which closes, or that nobody could check, which stays shut for
   * this request. */
  private async stillInUse(
    session: string,
    signed: SignedConta,
    opened: OpenedProfile,
  ) {
    const found = await this.options.profiles?.inUse(signed.account, opened)
    if (found?.exitCode !== 0) {
      if (found) logEngineError(found)
      return null
    }
    if (found.output === null)
      this.withDatabase((db) => closeProfile(db, session, opened))
    return found.output
  }

  private withDatabase<A>(task: (db: AuthDatabase) => A): A {
    using db = this.database()
    return task(db)
  }

  /** The Conta of this request for her data-subject rights (LGPD art. 18):
   * the Dono, even before she gave the sign-up step (#2534). Downloading
   * and deleting her data never wait for the Termos. */
  async rightsHolder(request: Request): Promise<Owner | null> {
    return ownOwner(request, await this.profileSession(request, true))
  }

  /** A session's Conta: its own, or the one of its e-mail for a session
   * from before accounts. */
  private async accountOf(session: { account: string | null; email: string }) {
    return (
      session.account ?? (await this.options.accounts.idByEmail(session.email))
    )
  }

  private async holder(
    request: Request,
    beforeConsent: boolean,
  ): Promise<Holder | null> {
    const login = this.verifiedSession(request)
    const account = login && (await this.accountOf(login))
    if (!account) return null
    const owner = await this.options.accounts.login(account, beforeConsent)
    return owner && { account, owner }
  }

  /** The signed-in Conta while its own profile is the one in use, or null. */
  private async ownHolder(request: Request, beforeConsent = false) {
    const session = await this.profileSession(request, beforeConsent)
    return session.state === 'active' && !session.borrowed
      ? session.signed
      : null
  }

  /** The answer for a `/auth/*` request, or null for any other path. */
  async handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/auth/')) return null
    const route = this.routes[`${request.method} ${url.pathname}`]
    return route
      ? route(request, url.searchParams)
      : authPlain(404, 'Página não encontrada.')
  }

  /** Each `/auth/*` route, by `METHOD /path`. */
  private readonly routes: Record<
    string,
    (request: Request, query: URLSearchParams) => Promise<Response> | Response
  > = {
    'GET /auth/google': (_request, query) =>
      this.start(query.get('reivindicar'), query.get('voltar')),
    'GET /auth/callback': (request) => this.callback(request),
    'GET /auth/app': (request, query) =>
      this.fromApp(request, query.get('chave')),
    'POST /auth/logout': (request) =>
      request.headers.get('origin') === this.options.origin
        ? this.logout(request)
        : authPlain(403, 'Abra o Finder neste site e tente de novo.'),
    'POST /auth/perfil': (request) =>
      request.headers.get('origin') === this.options.origin
        ? this.openProfile(request)
        : authPlain(403, 'Abra o Finder neste site e tente de novo.'),
    'POST /auth/pin': (request) =>
      request.headers.get('origin') === this.options.origin
        ? this.forgotPin(request)
        : authPlain(403, 'Abra o Finder neste site e tente de novo.'),
    'POST /auth/confirmar': (request) =>
      request.headers.get('origin') === this.options.origin
        ? this.confirmWithGoogle(request)
        : authPlain(403, 'Abra o Finder neste site e tente de novo.'),
    'POST /auth/aceite': (request) =>
      request.headers.get('origin') === this.options.origin
        ? this.consent(request)
        : authPlain(403, 'Abra o Finder neste site e tente de novo.'),
  }

  /** The sign-up step this request's session still has to give (#2534),
   * or null: no session, or the step is given. */
  async pendingConsent(request: Request): Promise<AccountConsent | null> {
    const login = this.verifiedSession(request)
    if (!login) return null
    const account = await this.accountOf(login)
    if (!account) return null
    const consent = await this.options.accounts.consent(account)
    return consent && consent.missing.length > 0 ? consent : null
  }

  /** Opens another profile in this session (#3676), as the Conta that signed
   * in, whatever profile is in use. A refusal leaves the one there was. */
  private async openProfile(request: Request) {
    const form = new URLSearchParams((await readBody(request)) ?? '')
    const signed = await this.holder(request, false)
    const session = signed && this.verifiedSession(request)
    const { profiles } = this.options
    if (!session || !profiles) return json({ error: 'unauthorized' }, 401)
    const pin = form.get('pin') ?? undefined
    const open = () =>
      profiles.open(signed.account, {
        person: form.get('pessoa') ?? '',
        household: form.get('casa') ?? undefined,
        pin,
      })
    // Asking without a PIN is no try of one.
    const opened = await (pin === undefined
      ? open()
      : triedPin(clientNetworkHash(request), open))
    if (opened instanceof Response) return opened
    if (opened.exitCode !== 0) return profileNotOpened(opened)
    const { person } = opened.output
    const proof = this.withDatabase((db) =>
      keepProfile(db, session.hash, opened.output, {
        own: person === signed.owner.person,
        now: this.now(),
      }),
    )
    const answer = json({ person })
    answer.headers.append('set-cookie', this.proofCookie(proof))
    return answer
  }

  /** Opens her own profile in `session` for who has just proved to be her: by
   * Google, or by setting the PIN itself (#3678). The cookie of the proof. */
  private async openOwn(session: string, account: string, person: string) {
    const { profiles } = this.options
    const opened = await profiles?.open(account, { person, fromGoogle: true })
    // The browser then chooses, and she types the PIN.
    if (opened && opened.exitCode !== 0) logEngineError(opened)
    return this.proofCookie(
      opened?.exitCode === 0
        ? this.withDatabase((db) =>
            keepProfile(db, session, opened.output, {
              own: true,
              now: this.now(),
            }),
          )
        : null,
    )
  }

  /** Google has just said who she is: what asks for that again does not, for a
   * while. */
  private noteConfirmed(session: string) {
    this.withDatabase((db) =>
      db
        .prepare(
          'UPDATE web_sessions SET confirmed_until = ? WHERE token_hash = ?',
        )
        .run(this.now() + CONFIRMATION_MS, session),
    )
  }

  /** Her own profile goes on open here after she set or removed its PIN,
   * which closes it in every other browser. */
  async keepOwnOpen(request: Request) {
    const signed = await this.holder(request, false)
    const session = signed && this.verifiedSession(request)
    return session
      ? this.openOwn(session.hash, signed.account, signed.owner.person)
      : null
  }

  /** "Esqueci o PIN" (#3678), whatever profile is in use: Google again. */
  private async forgotPin(request: Request) {
    const signed = await this.holder(request, false)
    const session = signed && this.verifiedSession(request)
    if (!this.google || !session) return redirect('/entrar')
    return this.google.start('pin', session.hash)
  }

  /** Back from Google: the same Conta is in her own profile, where she sets
   * another PIN. Anyone else changes nothing. */
  private async afterForgotPin(
    request: Request,
    result: GoogleIdentity & { payload: string },
    clear: string,
  ) {
    const refusal = await this.notHers(request, result.payload, result.sub)
    if (refusal) return redirect(ownProfilePath('/', refusal), [clear])
    const proof = await this.keepOwnOpen(request)
    this.noteConfirmed(result.payload)
    return redirect(NEW_PIN_PAGE, [clear, ...(proof ? [proof] : [])])
  }

  /** `/aceite`'s form (#2534): every choice it asks records the step and goes
   * on to the page she came for; one missing comes back to the page. */
  private async consent(request: Request) {
    const session = this.verifiedSession(request)
    if (!session) return redirect('/entrar')
    const account = await this.accountOf(session)
    if (!account) return redirect('/entrar')
    // Only she accepts the Termos: not whoever has another profile open.
    const { state } = await this.profileSession(request, true)
    if (state !== 'none' && !(await this.ownHolder(request, true)))
      return refused('expirou')
    const text = await readBody(request)
    const form = new URLSearchParams(text ?? '')
    const back = loginBack(form.get('voltar'))
    const given = await this.options.accounts.giveConsent(account, {
      adult: form.get('adulto') === 'sim',
      terms: form.get('aceito') === 'sim' ? Number(form.get('termos')) : 0,
      visibility: profileChoice(form.get('perfil')),
    })
    return given ? redirect(back ?? '/') : redirect(consentPath(back, 'faltou'))
  }

  /** A one-use link for `holder` to a page of this site (`sitePath`), or
   * null for any other path or with the login off. */
  siteLink(holder: { account: string; email: string }, path: unknown) {
    const target = sitePath(path)
    const { origin } = this.options
    if (!target || !origin || !this.google) return null
    using db = this.database()
    const key = issueSiteLink(db, holder, target, this.now())
    return `${origin}/auth/app?chave=${key}`
  }

  /** A site link opened: the browser gets a session of its Conta, while it
   * is Dono, and lands on its page. A browser already in that Conta keeps
   * its session. A wrong key counts for the network, which waits after
   * ten; while it waits, no key is read, so none is spent. */
  private async fromApp(request: Request, key: string | null) {
    const ip = clientIpHash(request)
    const now = this.now()
    if (!this.google || siteLinkGuesses.waiting(ip, now))
      return refused('expirou')
    const taken = (() => {
      using db = this.database()
      return takeSiteLink(db, key, now)
    })()
    if (!taken) {
      siteLinkGuesses.wrong(ip, now)
      return refused('expirou')
    }
    const login = await this.options.accounts.login(taken.account)
    if (!login) return refused('expirou')
    // Not one with someone else's profile open: the page is hers.
    const same = (await this.ownHolder(request))?.account === taken.account
    const page = redirect(
      taken.path,
      same ? [] : await this.createSession(request, taken.account, login),
    )
    page.headers.set('referrer-policy', 'no-referrer')
    return page
  }

  /** Keeps what this request's session `asked` until Google confirms her. One per session: the last asked is the one
   * that waits. A form past `MAX_ASKED` keeps nothing, and the page says to ask again. */
  ask(request: Request, asked: Asked) {
    const session = this.verifiedSession(request)
    const input = JSON.stringify(asked.input)
    if (!session || input.length > MAX_ASKED) return
    using db = this.database()
    this.sweepAsked(db)
    db.prepare(
      'INSERT OR REPLACE INTO asked_actions (session_hash, id, action, target, input, origin, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      session.hash,
      randomBytes(32).toString('base64url'),
      asked.action,
      asked.target,
      input,
      request.headers.get('origin') ?? '',
      this.now() + CONFIRMATION_MS,
    )
  }

  /** What this request's session asked and still waits for Google, or null. */
  asked(request: Request): Waiting | null {
    const session = this.verifiedSession(request)
    if (!session) return null
    using db = this.database()
    return waitingOf(
      db
        .prepare(
          'SELECT * FROM asked_actions WHERE session_hash = ? AND expires_at > ?',
        )
        .get(session.hash, this.now()),
    )
  }

  /** What `session` asked under `id`, spent by this read: whoever takes it is the only one to run it. */
  private takeAsked(session: string, id: string) {
    using db = this.database()
    return waitingOf(
      db
        .prepare(
          'DELETE FROM asked_actions WHERE session_hash = ? AND id = ? AND expires_at > ? RETURNING *',
        )
        .get(session, id, this.now()),
    )
  }

  private sweepAsked(db: AuthDatabase) {
    db.prepare('DELETE FROM asked_actions WHERE expires_at <= ?').run(
      this.now(),
    )
  }

  /** The page's button: to Google, for the very thing the page showed. */
  private async confirmWithGoogle(request: Request) {
    const form = new URLSearchParams((await readBody(request)) ?? '')
    const session = this.verifiedSession(request)
    const waiting = (await this.ownHolder(request, true)) && this.asked(request)
    if (!this.google || !session || waiting?.id !== form.get('pedido'))
      return redirect(confirmPath('expirou'))
    return this.google.start('confirm', `${session.hash}|${waiting.id}`)
  }

  /** Back from Google: the same session and the same Conta finish what was asked, once. Anyone else leaves it as it
   * was, waiting for its few minutes. */
  private async finishAsked(
    request: Request,
    result: GoogleIdentity & { payload: string },
    clear: string,
  ) {
    const [key = '', id = ''] = result.payload.split('|')
    const refusal = await this.notHers(request, key, result.sub)
    if (refusal) return redirect(confirmPath(refusal), [clear])
    // Asked in her own profile, and finished only there. Deleting her Conta
    // is one of her rights: no sign-up step first.
    const signed = await this.ownHolder(
      request,
      this.asked(request)?.action === 'conta',
    )
    const waiting = signed && this.takeAsked(key, id)
    if (!waiting || !this.options.finishAsked)
      return redirect(confirmPath('expirou'), [clear])
    this.confirm(key, scopeOf(waiting))
    const { to, cookie } = await this.options.finishAsked(
      waiting,
      signed.owner,
      request,
    )
    return redirect(to ?? confirmPath('falha'), [
      clear,
      ...(cookie ? [cookie] : []),
    ])
  }

  /** Why the trip to Google does not count for this browser: it began in
   * another login (`key`), or Google's account is not this Conta's. */
  private async notHers(
    request: Request,
    key: string,
    sub: string,
  ): Promise<'expirou' | 'conta' | null> {
    const session = this.verifiedSession(request)
    if (!session?.account || session.hash !== key) return 'expirou'
    const account = await this.options.accounts.idBySubject(sub)
    return account === session.account ? null : 'conta'
  }

  /** The recent proof of a login: `scope` alone, for a few minutes. */
  private confirm(session: string, scope: string) {
    using db = this.database()
    db.prepare(
      'UPDATE web_sessions SET confirmed_until = ?, confirmation_scope = ? WHERE token_hash = ?',
    ).run(this.now() + CONFIRMATION_MS, scope, session)
  }

  /** A trip to Google that ended with no identity. The one that confirms
   * what she asked goes back to its page, which says that nothing changed;
   * so does an old one of someone signed in, whose purpose is gone. */
  private unfinished(
    request: Request,
    result: Extract<GoogleResult, { ok: false }>,
    clear: string,
  ) {
    if (result.reason === 'google' && result.purpose === 'pin')
      return redirect(ownProfilePath('/', 'google'), [clear])
    if (result.reason === 'google')
      return result.purpose === 'confirm'
        ? redirect(confirmPath('google'), [clear])
        : refused(
            'google',
            [clear],
            result.purpose === 'web' ? loginBack(result.payload) : undefined,
          )
    return this.verifiedSession(request)
      ? redirect(confirmPath('expirou'), [clear])
      : refused('expirou', [clear])
  }

  /** The web login, which keeps the title's page it comes back to
   * (#1175), or the claim of a Link de reivindicação (#521). */
  private start(chave: string | null, back: string | null) {
    if (!this.google) return refused('indisponivel')
    return isClaimKey(chave) && this.options.claims
      ? this.google.start('claim', chave)
      : this.google.start('web', loginBack(back) ?? '')
  }

  private async callback(request: Request) {
    if (!this.google) return refused('indisponivel')
    const clear = this.google.clearCookie()
    const result = await this.google.finish(request)
    if (!result.ok) return this.unfinished(request, result, clear)
    const ip = clientIpHash(request)
    const signIn = (identity: GoogleIdentity) => this.signIn(identity, ip)
    // The MCP connector's login (`auth.ts`) answers its client; it
    // makes the account too, as below, under the same limit.
    if (result.purpose === 'mcp' && this.oauth)
      return this.oauth.resume(result, result.payload, clear, signIn)
    if (result.purpose === 'claim') return this.claim(request, result, clear)
    if (result.purpose === 'confirm')
      return this.finishAsked(request, result, clear)
    if (result.purpose === 'pin')
      return this.afterForgotPin(request, result, clear)
    if (result.purpose !== 'web') return refused('expirou', [clear])
    const back = loginBack(result.payload)
    const signed = await signIn(result)
    if (!signed) return refused('indisponivel', [clear], back)
    if (signed.kind === 'claim') return refused('reivindicar', [clear], back)
    if (signed.kind === 'limited')
      return refused('muitas-contas', [clear], back)
    return redirect(signed.consentPending ? consentPath(back) : (back ?? '/'), [
      ...(await this.createSession(
        request,
        signed.account,
        signed.login,
        true,
      )),
      clear,
    ])
  }

  /** A Link de reivindicação's login (#521): the account becomes the
   * Pessoa and lands on her page, or goes back to the link with why not. */
  private async claim(
    request: Request,
    identity: GoogleIdentity & { payload: string },
    clear: string,
  ) {
    const done =
      (await this.options.claims?.claim(identity.payload, identity)) ?? null
    const landing = claimLanding(identity.payload, done)
    return landing.account === null
      ? redirect(landing.location, [clear])
      : redirect(landing.location, [
          ...(await this.createSession(
            request,
            landing.account,
            landing.login,
          )),
          clear,
        ])
  }

  /** The login's account, made only while the client's IP may still make
   * one this hour (#527), and then counted: the web login's and the MCP
   * connector's alike. */
  private async signIn(identity: GoogleIdentity, ip: string) {
    const signed = await this.options.accounts.signIn(identity, {
      newAccounts: await this.signUpsLeft(ip),
    })
    if (signed?.kind === 'account' && signed.created) this.countSignUp(ip)
    return signed
  }

  /** Deletes what waited for Google past its minutes (#3203), and the
   * sign-ups' IP summaries older than an hour (#527): before
   * each count, and on `startSignUpSweep`'s schedule, so none outlives the
   * hour the privacy policy gives it by more than the sweep's interval. */
  sweepSignUps() {
    // Before the first login there is no auth database, and so nothing to
    // sweep: opening it here would make it, or fail on a missing folder.
    if (!existsSync(this.options.databasePath)) return
    const db = this.database()
    try {
      db.prepare('DELETE FROM sign_ups WHERE at <= ?').run(this.now() - HOUR)
      this.sweepAsked(db)
    } finally {
      db.close()
    }
  }

  /** Whether the client's IP may still make a new account this hour
   * (#527); the rows older than an hour go first. */
  private async signUpsLeft(ip: string) {
    const limit = await this.options.accounts.signUpsPerHour()
    if (limit === null) return false
    this.sweepSignUps()
    const db = this.database()
    try {
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM sign_ups WHERE ip_hash = ?')
        .get(ip)
      return Number(row?.n ?? 0) < limit
    } finally {
      db.close()
    }
  }

  private countSignUp(ip: string) {
    const db = this.database()
    try {
      db.prepare('INSERT INTO sign_ups (ip_hash, at) VALUES (?, ?)').run(
        ip,
        this.now(),
      )
    } finally {
      db.close()
    }
  }

  /** A new login, in her own profile: its cookies. */
  private async createSession(
    request: Request,
    account: string,
    { email, person }: PersonLogin,
    confirmed = false,
  ) {
    const token = randomBytes(32).toString('base64url')
    const previous = readCookie(request, this.sessionName)
    closePages(request)
    const db = this.database()
    try {
      db.prepare(`DELETE FROM web_sessions WHERE ${LOGIN_ENDS} <= ?`).run(
        this.now(),
      )
      if (previous)
        db.prepare('DELETE FROM web_sessions WHERE token_hash = ?').run(
          hash(previous),
        )
      db.prepare(
        'INSERT INTO web_sessions (token_hash, email, expires_at, account) VALUES (?, ?, ?, ?)',
      ).run(hash(token), email, this.now() + SESSION_SECONDS * 1000, account)
    } finally {
      db.close()
    }
    const proof = await this.openOwn(hash(token), account, person)
    // After the profile, whose opening forgets a confirmation.
    if (confirmed) this.noteConfirmed(hash(token))
    return [this.cookie(token, SESSION_SECONDS), proof]
  }

  /** A deleted Conta (#606): every login of it, its MCP grants and their
   * tokens, and the connected services of the Pessoas that went leave
   * auth.sqlite, whose WAL is then emptied. The cookie that clears this
   * browser's. */
  eraseAccount(gone: {
    account: string
    email: string
    people: readonly string[]
  }) {
    const db = this.database()
    try {
      db.exec('BEGIN IMMEDIATE')
      db.prepare('DELETE FROM web_sessions WHERE account = ? OR email = ?').run(
        gone.account,
        gone.email,
      )
      db.prepare('DELETE FROM site_links WHERE account = ?').run(gone.account)
      // Each keeps its account since #524; one from before, only the e-mail.
      for (const table of ['oauth_grants', 'oauth_codes', 'oauth_device_codes'])
        db.prepare(
          `DELETE FROM ${table} WHERE account = ? OR (account IS NULL AND email = ?)`,
        ).run(gone.account, gone.email)
      for (const person of gone.people) forgetServices(db, person)
      db.exec('COMMIT')
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
      db.close()
    }
    return this.cookie('', 0)
  }

  private logout(request: Request) {
    const token = readCookie(request, this.sessionName)
    if (token) {
      const db = this.database()
      try {
        db.prepare('DELETE FROM web_sessions WHERE token_hash = ?').run(
          hash(token),
        )
      } finally {
        db.close()
      }
    }
    return redirect('/entrar', [this.cookie('', 0), this.proofCookie(null)])
  }
}

/** The app's Auth, from the environment (`server-env.ts`). Read on each call;
 * the Pessoas come from the process's engine. */
export function authFromEnvironment(
  variables = process.env,
  finishAsked?: FinishAsked,
) {
  const env = serverEnv(variables)
  // A stand-in for Google, for the e2e only: honoured on a local origin, so
  // a stray variable on the VPS cannot send the login elsewhere.
  const stub =
    env.GOOGLE_STUB_ORIGIN &&
    env.APP_ORIGIN &&
    LOCAL_ORIGIN.test(env.APP_ORIGIN)
      ? stubEndpoints(env.GOOGLE_STUB_ORIGIN)
      : undefined
  return new Auth({
    origin: env.APP_ORIGIN,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    databasePath: env.AUTH_DATABASE_PATH,
    accounts: accountsFromEngine(appEngine()),
    households: ownHouseholds(appEngine()),
    profiles: profilesFromEngine(appSignedEngine()),
    casa: (request) => casaProfile(appSignedEngine(), request),
    casaHanded: (handed) => stillHandedInCasa(appSignedEngine(), handed),
    claims: claimsFromEngine(appLinkEngine(), env.AUTH_DATABASE_PATH),
    finishAsked,
    endpoints: stub,
  })
}

/** How often the server sweeps the sign-ups' IP summaries: the privacy
 * policy's "apagado em até 10 minutos" after their hour (#2531). */
export const SIGN_UP_SWEEP_MS = 10 * 60 * 1000

/** Sweeps the sign-ups' IP summaries now and every `SIGN_UP_SWEEP_MS`,
 * without holding the process. A failure waits for the next sweep. */
export function startSignUpSweep() {
  const sweep = () => {
    try {
      authFromEnvironment().sweepSignUps()
    } catch (error) {
      console.error('sign-up sweep failed', error)
    }
  }
  sweep()
  setInterval(sweep, SIGN_UP_SWEEP_MS).unref()
}

/** `finishAsked` comes from the server's entry: the actions it runs import
 * this file. */
export const handleAuthRequest = (request: Request, finishAsked: FinishAsked) =>
  authFromEnvironment(process.env, finishAsked).handle(request)

/** What this request's session asked and still waits for Google (#3203). */
export const currentlyAsked = async (request: Request) =>
  authFromEnvironment().asked(request)

/** One reading of the session for all the request asks of it. */
const sessionOf = (request: Request) =>
  requestMemo('profile', () => authFromEnvironment().profileSession(request))

/** The Dono of this request, in her own profile: what every route asks unless
 * it opts in. In someone else's, it fails with a 403 (`ProfileRefused`). */
export const currentOwner = (request: Request) =>
  requestMemo('owner', async () =>
    authFromEnvironment().current(request, await sessionOf(request)),
  )

/** The Pessoa whose profile is in use, for an ordinary page or write (#3676):
 * hers are the pages, and hers what is written. What takes her own sign-in
 * asks `currentOwner`. */
export const currentActor = (request: Request) =>
  requestMemo('actor', async () =>
    authFromEnvironment().acting(request, await sessionOf(request)),
  )

/** `read` of an ordinary page or write, within the limit of the child whose
 * profile is in use (#3677). `asked` is what it was asked for. */
export const withinProfile = <A>(
  owner: Owner,
  asked: unknown,
  read: () => Promise<A>,
) => withinChild(appEngine(), owner, asked, read)

/** Whether `request` comes from a Casa's browser where nobody signed in
 * (#3679). What the Casa's own page asks is of whom it names, and not of the
 * profile in use. */
export const fromCasaBrowser = (request: Request) =>
  openHousehold(request) !== undefined &&
  authFromEnvironment().verifiedSession(request) === null

/** The mark of the login or of the stay in a Casa this browser is in, for what
 * its pages leave waiting on the device (ADR 0010). It opens nothing, says
 * nothing of whose it is, and the next login has another. */
export const startsAccess = (request: Request) => {
  const login = authFromEnvironment().browserRemote(request)
  return login && hash('starts ' + login).slice(0, 22)
}

/** Whether a page sends what waited on the device for another login. */
export function ofOtherAccess(request: Request) {
  const access = request.headers.get(PAGE_ACCESS)
  return access !== null && access !== startsAccess(request)
}

/** Whether the browser a TV of `household` remembers as `id` may still control
 * it: its login is in, or it is still in that Casa (#4068). */
export const remoteStands = async (id: string, household: string) =>
  authFromEnvironment().hasBrowserRemote(id) ||
  (await hasCasaRemote(appSignedEngine(), id, household))

/** Who may put a TV in a Casa (#4068): the Conta that signed in, in whatever
 * profile, in a Casa of its own; or a browser that is in one (`access`), as who
 * watches there, in that one alone. */
export type TvApprover = {
  readonly person: string
  readonly account?: string
  /** Whose profile is open, whose pages come next. */
  readonly watching?: string
  readonly access?: HouseholdAccess
}
/** With no profile open there is nobody: the page asks who is watching. */
export async function tvApprover(request: Request): Promise<TvApprover | null> {
  const session = await sessionOf(request)
  if (session.state === 'choose') throw new ProfileRefused(CHOOSE_PROFILE)
  if (session.state === 'none') return null
  const { person } = session.actor
  if (session.signed)
    return {
      person: session.signed.owner.person,
      account: session.signed.account,
      watching: person,
    }
  const access = casaAccess(request)
  return access && { person, access }
}

/** Who signed in and whose profile is in use, for what shows or changes it:
 * the only answer with a login whose profile closed. */
export const currentProfile = (request: Request) => sessionOf(request)

/** The Conta that signed in, the same in any profile and with none open
 * (#3678): for what goes on to another profile. It says nothing of the one in
 * use, nor whether there is one. */
const currentLogin = async (request: Request) => {
  const session = await sessionOf(request)
  return session.state === 'none' ? null : (session.signed?.account ?? null)
}

/** The faces the menu and the picker offer (#3678), of whoever signed in, in
 * whatever profile: never those of the one in use. On a Casa's browser they
 * are that Casa's (#3679). Null with neither. */
export async function openableFaces(request: Request) {
  const account = await currentLogin(request)
  if (account === null) return casaFaces(appSignedEngine(), request)
  const found = await appSignedEngine().run(openableProfiles, { account })
  if (found.exitCode === 0) return found.output
  logEngineError(found)
  throw new Error('unavailable')
}

/** The sign-up step this request's session still has to give (#2534). */
export const currentConsent = (request: Request) =>
  requestMemo('consent', () => authFromEnvironment().pendingConsent(request))

/** The Conta of this request for her data-subject rights (LGPD art. 18),
 * with or without the sign-up step. */
export const currentRightsHolder = (request: Request) =>
  requestMemo('rights', () => authFromEnvironment().rightsHolder(request))

/** The pages a session with the step pending still opens: the step, its
 * Excluir minha conta and Google's confirmation of it (#3203), the texts
 * it links to and the credits. The TV's guide and the APK's short address (#4021)
 * are open to anyone. */
const OPEN_BEFORE_CONSENT =
  /^\/(?:aceite(?:\/excluir-conta)?|confirmar|termos|privacidade|creditos|na-tv|apk)$/

/** A page asked by a session that has not given the sign-up step goes to
 * the step (#2534), and comes back to it after; null for any other
 * request. Nothing of the app is hers until then: the server functions and
 * forms find no Dono (`accountLogin`). */
export async function consentGate(request: Request): Promise<Response | null> {
  if (request.method !== 'GET') return null
  if (!(request.headers.get('accept') ?? '').includes('text/html')) return null
  const url = new URL(request.url)
  if (OPEN_BEFORE_CONSENT.test(url.pathname)) return null
  // Whose profile is in use is the page's to ask.
  if ((await currentProfile(request)).state !== 'none') return null
  if (!(await currentConsent(request))) return closedInCasa(request, url)
  // Excluir minha conta, back from its Google confirmation, is the step's.
  if (url.pathname === ACCOUNT_DELETION_PAGE)
    return redirect(CONSENT_DELETION_PAGE + url.search)
  return redirect(consentPath(loginBack(url.pathname + url.search)))
}

/** A Casa's browser whose profile closed (#3679) is sent to the login with the
 * page she asked for: she goes to "Quem está assistindo?" instead, once. */
function closedInCasa(request: Request, url: URL) {
  if (url.pathname !== '/entrar' || url.searchParams.has('recusa')) return null
  if (!fromCasaBrowser(request)) return null
  const path = reopenPath(request, tvBack(url.searchParams.get('voltar')))
  return path === null ? null : redirect(path)
}

/** How her Conta's switch and strip stand; null when the engine could not
 * say. */
export async function appFailureReportChoice(owner: Owner) {
  const read = await appEngine().run(failureReportChoice(owner.person), {
    owner: owner.person,
  })
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** Her strip shown or closed, or her switch turned, from a page of this
 * site. Fails when it was not saved. */
export async function serveFailureReportChoice(
  owner: Owner,
  request: Request,
  change: { automatic?: boolean; notice?: 'shown' | 'closed' },
) {
  if (!fromThisSite(request, serverEnv().APP_ORIGIN))
    throw new Error('Forbidden')
  const saved = await appEngine().run(
    setFailureReportChoice({ person: owner.person, ...change }),
    { owner: owner.person },
  )
  if (saved.exitCode === 0) return saved.output
  logEngineError(saved)
  throw new Error('Not saved')
}

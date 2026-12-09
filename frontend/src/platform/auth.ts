// The web login and the Dono gate. Any verified Google login is an account
// (#497, ADR 0010), Dono of her own Pessoa: the first one makes the account
// and the Pessoa, and lands on the home's setup guide. The gate is the
// account and runs again on every request: the session keeps the account,
// and `current` asks the engine for its Pessoa each time (#464), so a Pessoa
// who stops being Dono is out at once.
//
// Routes, all under `/auth/`:
//   GET  /auth/google    starts the Google login; `?voltar=` is the title's
//                        page it comes back to (#1175)
//   GET  /auth/callback  Google's return, shared by the web login and the
//                        MCP connector's `/oauth/authorize` (#120)
//   POST /auth/logout    ends the session
// A refusal goes back to `/entrar?recusa=<code>` (`LoginRefusal`).

import { randomBytes } from 'node:crypto'
import type { ClaimByLink, GoogleIdentity } from '@filmes/engine'
import { isClaimKey } from '#/content/claim-link-address'
import { loginBack } from '#/content/login-back'
import { claimLanding, claimsFromEngine } from './claim-link'
import { openAuthDatabase, tokenHash as hash } from './auth-database'
import {
  GoogleLogin,
  readCookie,
  stubEndpoints,
  type GoogleEndpoints,
} from './google-login'
import { appEngine, appLinkEngine } from './engine'
import { OAuthServer } from './oauth-server'
import { accountsFromEngine, type AccountDirectory, type Owner } from './owners'
import { requestMemo, setRequestAccount } from './request-scope'
import { serverEnv } from './server-env'
import type { LoginRefusal } from '#/content/login-refusal'

export type AuthOptions = {
  /** The site's own address: the Google redirect and the only origin a
   * POST may come from. Without it, login stays off. */
  origin?: string
  clientId?: string
  clientSecret?: string
  databasePath: string
  /** The accounts, of the web login and of the MCP connector's (#524). */
  accounts: AccountDirectory
  /** The Link de reivindicação's claim (#521); without it, off. */
  claims?: {
    claim(chave: string, identity: GoogleIdentity): Promise<ClaimByLink | null>
  }
  endpoints?: GoogleEndpoints
  fetch?: typeof fetch
  now?: () => number
}

const SESSION_SECONDS = 30 * 24 * 60 * 60
const HOUR = 60 * 60 * 1000

/** The hash of the client's IP: the last address of `X-Forwarded-For`, the
 * one Nginx appends (`nginx/filmes.conf`), since the client may write the
 * ones before it. Behind Cloudflare that address is the visitor's, which
 * Nginx takes from `CF-Connecting-IP` only on a connection from Cloudflare
 * (`nginx/cloudflare-ips.conf`, #893). Without the header (no Nginx in
 * front), one bucket. */
function clientIpHash(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for') ?? ''
  const ip = forwarded.split(',').at(-1)?.trim() || 'local'
  return hash(ip)
}
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

function redirect(location: string, cookies: string[] = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status: 303, headers })
}

const refused = (refusal: LoginRefusal, cookies: string[] = []) =>
  redirect(`/entrar?recusa=${refusal}`, cookies)

const plain = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'text/plain; charset=utf-8',
    },
  })

/** Server only. Never send the email or a token to the browser. */
export class Auth {
  private readonly options: AuthOptions
  private readonly now: () => number
  private readonly secure: boolean
  private readonly sessionName: string
  readonly google: GoogleLogin | null
  /** The MCP connector's authorization server (#120): on with the login. */
  readonly oauth: OAuthServer | null

  constructor(options: AuthOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.secure = options.origin?.startsWith('https://') ?? true
    this.sessionName = this.secure ? '__Host-session' : 'local-session'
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

  /** The live login cookie's account (null for a session from before
   * accounts), its e-mail and the cookie's hash. Not a gate: `current` is. */
  verifiedSession(
    request: Request,
  ): { email: string; account: string | null; hash: string } | null {
    const token = readCookie(request, this.sessionName)
    if (!token || !this.google) return null
    const sessionHash = hash(token)
    const db = this.database()
    let row: Record<string, unknown> | undefined
    try {
      row = db
        .prepare(
          'SELECT email, account FROM web_sessions WHERE token_hash = ? AND expires_at > ?',
        )
        .get(sessionHash, this.now())
    } finally {
      db.close()
    }
    if (typeof row?.email !== 'string') return null
    return {
      email: row.email,
      account: typeof row.account === 'string' ? row.account : null,
      hash: sessionHash,
    }
  }

  /** The Dono of this request: the session's account and its own Pessoa,
   * or null. */
  async current(request: Request): Promise<Owner | null> {
    const login = this.verifiedSession(request)
    if (!login) return null
    const account =
      login.account ?? (await this.options.accounts.idByEmail(login.email))
    if (!account) return null
    const owner = await this.options.accounts.login(account)
    // The rest of the request runs as her Conta (#516).
    if (owner) setRequestAccount(account)
    return owner
  }

  /** The answer for a `/auth/*` request, or null for any other path. */
  async handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/auth/')) return null
    if (url.pathname === '/auth/google' && request.method === 'GET')
      return this.start(
        url.searchParams.get('reivindicar'),
        url.searchParams.get('voltar'),
      )
    if (url.pathname === '/auth/callback' && request.method === 'GET')
      return this.callback(request)
    if (url.pathname === '/auth/logout' && request.method === 'POST')
      return request.headers.get('origin') === this.options.origin
        ? this.logout(request)
        : plain(403, 'Abra o filmes neste site e tente de novo.')
    return plain(404, 'Página não encontrada.')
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
    if (!result.ok)
      return refused(result.reason === 'expired' ? 'expirou' : 'google', [
        clear,
      ])
    const ip = clientIpHash(request)
    const signIn = (identity: GoogleIdentity) => this.signIn(identity, ip)
    // The MCP connector's login (`oauth-server.ts`) answers its client; it
    // makes the account too, as below, under the same limit.
    if (result.purpose === 'mcp' && this.oauth)
      return this.oauth.resume(result, result.payload, clear, signIn)
    if (result.purpose === 'claim') return this.claim(request, result, clear)
    if (result.purpose !== 'web') return refused('expirou', [clear])
    const signed = await signIn(result)
    if (!signed) return refused('indisponivel', [clear])
    if (signed.kind === 'claim') return refused('reivindicar', [clear])
    if (signed.kind === 'limited') return refused('muitas-contas', [clear])
    return redirect(loginBack(result.payload) ?? '/', [
      this.createSession(request, signed.login.email, signed.account),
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
          this.createSession(request, landing.email, landing.account),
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

  /** Whether the client's IP may still make a new account this hour
   * (#527); the rows older than an hour go first. */
  private async signUpsLeft(ip: string) {
    const limit = await this.options.accounts.signUpsPerHour()
    if (limit === null) return false
    const db = this.database()
    try {
      db.prepare('DELETE FROM sign_ups WHERE at <= ?').run(this.now() - HOUR)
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

  private createSession(request: Request, email: string, account: string) {
    const token = randomBytes(32).toString('base64url')
    const previous = readCookie(request, this.sessionName)
    const db = this.database()
    try {
      db.prepare('DELETE FROM web_sessions WHERE expires_at <= ?').run(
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
    return this.cookie(token, SESSION_SECONDS)
  }

  /** A deleted Conta (#606): every login of it, its MCP grants and their
   * tokens, and the Trakt attempts of the Pessoas that went leave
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
      // Each keeps its account since #524; one from before, only the e-mail.
      for (const table of ['oauth_grants', 'oauth_codes', 'oauth_device_codes'])
        db.prepare(
          `DELETE FROM ${table} WHERE account = ? OR (account IS NULL AND email = ?)`,
        ).run(gone.account, gone.email)
      for (const person of gone.people) {
        db.prepare('DELETE FROM trakt_attempts WHERE person = ?').run(person)
        db.prepare('DELETE FROM trakt_grants WHERE person = ?').run(person)
      }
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
    return redirect('/entrar', [this.cookie('', 0)])
  }
}

/** The app's Auth, from the environment (`server-env.ts`). Read on each call;
 * the Pessoas come from the process's engine. */
export function authFromEnvironment(variables = process.env) {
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
    claims: claimsFromEngine(appLinkEngine(), env.AUTH_DATABASE_PATH),
    endpoints: stub,
  })
}

export const handleAuthRequest = (request: Request) =>
  authFromEnvironment().handle(request)

export const currentOwner = (request: Request) =>
  requestMemo('owner', () => authFromEnvironment().current(request))
